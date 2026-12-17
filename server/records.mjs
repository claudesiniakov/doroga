import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createCbrRateService } from './cbr-rate.mjs';
import { pathToFileURL } from 'node:url';

function json(response, status, body, extraHeaders = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders });
  response.end(JSON.stringify(body));
}

const DAYS_PER_SECOND = 2;
const RUN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MASK = '∙∙∙∙';

export function maskEmail(raw) {
  const trimmed = String(raw || '').trim();
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return trimmed;
  const local = [...trimmed.slice(0, at)];
  const domain = trimmed.slice(at + 1).toLowerCase();
  const maskedLocal = local.length > 4
    ? local.slice(0, 2).join('') + MASK + local.slice(-2).join('')
    : local.length >= 3
      ? local.slice(0, 2).join('') + MASK
      : local.slice(0, 1).join('') + MASK;
  return `${maskedLocal}@${domain}`;
}

function parseCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

async function readJson(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= 16384) chunks.push(chunk);
  }
  if (size > 16384) return null;
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

/** Локальный dev-fallback (в проде заменяется на backend-java + PostgreSQL + Laravel Orchid). */
export function openRecords(databasePath) {
  const database = new DatabaseSync(databasePath);
  database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS time_records (
      id INTEGER PRIMARY KEY,
      submission TEXT NOT NULL UNIQUE,
      nickname TEXT NOT NULL,
      durationMs INTEGER NOT NULL CHECK (durationMs > 0),
      email TEXT,
      session_id TEXT,
      created_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS time_record_runs (
      token TEXT PRIMARY KEY,
      started_at INTEGER NOT NULL,
      durationMs INTEGER CHECK (durationMs > 0),
      session_id TEXT
    );
  `);
  for (const ddl of [
    'ALTER TABLE time_records ADD COLUMN email TEXT',
    'ALTER TABLE time_records ADD COLUMN session_id TEXT',
    'ALTER TABLE time_records ADD COLUMN created_at INTEGER',
    'ALTER TABLE time_record_runs ADD COLUMN session_id TEXT',
  ]) {
    try { database.exec(ddl); } catch { /* уже существует */ }
  }

  const createRun = database.prepare('INSERT INTO time_record_runs (token, started_at, session_id) VALUES (?, ?, ?)');
  const pruneRuns = database.prepare('DELETE FROM time_record_runs WHERE started_at < ?');
  const findRun = database.prepare('SELECT started_at, durationMs AS score, session_id FROM time_record_runs WHERE token = ?');
  const finishRun = database.prepare('UPDATE time_record_runs SET durationMs = ? WHERE token = ? AND durationMs IS NULL');
  const leaders = database.prepare('SELECT id, nickname, email, durationMs FROM time_records ORDER BY durationMs DESC, id ASC LIMIT 50');
  const insert = database.prepare('INSERT INTO time_records (submission, nickname, durationMs, email, session_id, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (submission) DO NOTHING');
  const bySubmission = database.prepare('SELECT id, nickname, email, durationMs AS score FROM time_records WHERE submission = ?');
  const rank = database.prepare('SELECT count(*) + 1 AS place FROM time_records WHERE durationMs > ? OR (durationMs = ? AND id < ?)');
  const cbrRateService = createCbrRateService(database);

  const defaultConfig = {
    osagoStartPrice: 10,
    kaskoStartPrice: 40,
    fineNoOsago: 8,
    fineChaseFirst: 10,
    fineChaseSecond: 18,
    repairPriceBase: 2,
    chargePrice: 1,
    towPrice: 25,
  };

  const handle = async (request, response) => {
    const pathname = (request.url || '').split('?', 1)[0];
    if (pathname === '/api/config' && request.method === 'GET') {
      return json(response, 200, defaultConfig);
    }
    if (pathname === '/api/cbr-rate') {
      if (request.method !== 'GET') return json(response, 405, { error: 'method_not_allowed' });
      try {
        return json(response, 200, await cbrRateService.getRate());
      } catch (error) {
        console.error(error);
        return json(response, 500, { error: 'server_error' });
      }
    }
    if (pathname === '/api/leaderboard' && request.method === 'GET') {
      const rows = leaders.all().map((r, i) => ({
        rank: i + 1,
        id: r.id,
        display: r.email ? maskEmail(r.email) : (r.nickname?.includes('@') ? maskEmail(r.nickname) : r.nickname),
        durationMs: r.durationMs,
        days: Math.floor(r.durationMs / 1000),
      }));
      return json(response, 200, { updatedAt: new Date().toISOString(), nextUpdateAt: null, entries: rows });
    }
    const isRecords = pathname === '/api/records' || pathname.startsWith('/api/runs/');
    if (!isRecords) return json(response, 404, { error: 'not_found' });

    try {
      if (request.method === 'GET') {
        const rows = leaders.all().map((r, i) => ({
          rank: i + 1,
          id: r.id,
          display: r.email ? maskEmail(r.email) : (r.nickname?.includes('@') ? maskEmail(r.nickname) : r.nickname),
          durationMs: r.durationMs,
        }));
        return json(response, 200, rows);
      }
      if (request.method !== 'POST') return json(response, 405, { error: 'method_not_allowed' });
      const entry = await readJson(request);
      const now = Date.now();
      let sid = parseCookie(request.headers.cookie, 'doroga_sid');
      const headers = {};
      if (!sid) {
        sid = randomUUID();
        headers['Set-Cookie'] = `doroga_sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`;
      }
      if (entry?.action === 'start' || pathname === '/api/runs/start') {
        const run = randomUUID().replaceAll('-', '');
        pruneRuns.run(now - RUN_TTL_MS);
        createRun.run(run, now, sid);
        return json(response, 201, { run }, headers);
      }
      const run = entry?.run;
      if (typeof run !== 'string' || !/^[a-f0-9]{32}$/.test(run)) return json(response, 400, { error: 'invalid_run' });
      const started = findRun.get(run);
      if (!started || started.started_at < now - RUN_TTL_MS) return json(response, 404, { error: 'run_not_found' });
      if (entry?.action === 'finish' || pathname === '/api/runs/finish') {
        const score = entry.durationMs;
        if (started.score !== null) return started.score === score ? json(response, 200, {}) : json(response, 409, { error: 'run_already_finished' });
        const elapsed = now - started.started_at;
        const maximum = elapsed * DAYS_PER_SECOND + 8000;
        if (!Number.isSafeInteger(score) || score <= 0 || score > maximum) return json(response, 400, { error: 'invalid_duration' });
        finishRun.run(score, run);
        return json(response, 200, {});
      }
      const email = typeof entry?.email === 'string' ? entry.email.trim().slice(0, 120) : '';
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(response, 400, { error: 'invalid_email' });
      if (started.score === null) return json(response, 409, { error: 'run_not_finished' });
      const display = maskEmail(email);
      const result = insert.run(run, display, started.score, email, sid, now);
      const stored = bySubmission.get(run);
      const placement = rank.get(stored.score, stored.score, stored.id);
      return json(response, result.changes ? 201 : 200, { ...placement, id: stored.id, display, delayed: true }, headers);
    } catch (error) {
      console.error(error);
      return json(response, 500, { error: 'server_error' });
    }
  };
  return { handle, close: () => database.close() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = '127.0.0.1';
  const port = Number(process.env.DOROGA_RECORDS_PORT ?? 8094);
  const { handle } = openRecords(process.env.DOROGA_RECORDS_DB ?? '.doroga-records.sqlite');
  const server = createServer(handle);
  server.requestTimeout = 10000;
  server.listen(port, host, () => console.log(`Doroga records listening on ${host}:${port}`));
}
