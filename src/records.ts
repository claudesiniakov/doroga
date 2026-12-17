import { maskEmail } from './email-mask';

export const MAX_EMAIL_LENGTH = 120;

export interface RecordEntry {
  id: number;
  display: string;
  durationMs: number;
  days?: number;
  rank?: number;
}

export interface LeaderboardResponse {
  updatedAt: string | null;
  nextUpdateAt: string | null;
  entries: RecordEntry[];
}

export interface YearPolicyStat {
  yearNo: number;
  hadOsago: boolean;
  hadKasko: boolean;
  kaskoAggregateLimit: boolean;
  kaskoLimitCoins: number;
  osagoPrice: number;
  kaskoPrice: number;
  crashes: number;
  atFaultCrashes: number;
  kbmClassStart: string;
  kbmClassEnd: string;
  avgSpeedKmh: number;
  coinsCollected: number;
}

export interface RunTelemetryPayload {
  endReason: 'wreck' | 'charge' | 'arrest' | 'quit';
  crashesTotal: number;
  atFaultCrashes: number;
  avgSpeedKmh: number;
  coinsCollected: number;
  kbmStartClass: string;
  kbmEndClass: string;
  yearsCompleted: number;
  years: YearPolicyStat[];
}

const recordsEndpoint = './api/records?metric=time';
const leaderboardEndpoint = './api/leaderboard';

function normalizeEntry(raw: Record<string, unknown>, idx: number): RecordEntry {
  const id = Number(raw.id ?? idx + 1);
  const durationMs = Number(raw.durationMs ?? 0);
  const rawDisplay = typeof raw.display === 'string' && raw.display.trim()
    ? raw.display.trim()
    : typeof raw.emailMasked === 'string' && raw.emailMasked.trim()
      ? raw.emailMasked.trim()
      : typeof raw.email === 'string' && raw.email.trim()
        ? maskEmail(raw.email)
        : typeof raw.nickname === 'string' && raw.nickname.trim()
          ? (raw.nickname.includes('@') ? maskEmail(raw.nickname) : raw.nickname.trim())
          : '—';
  return {
    id,
    display: rawDisplay,
    durationMs,
    days: typeof raw.days === 'number' ? raw.days : Math.floor(durationMs / 1000),
    rank: typeof raw.rank === 'number' ? raw.rank : idx + 1,
  };
}

export async function loadLeaderboard(): Promise<LeaderboardResponse> {
  // Пробуем основной эндпоинт Java-бэка (/api/leaderboard), с фолбэком на /api/records?metric=time
  for (const url of [leaderboardEndpoint, recordsEndpoint]) {
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        credentials: 'include',
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) continue;
      const data = await response.json();
      if (Array.isArray(data)) {
        return {
          updatedAt: null,
          nextUpdateAt: null,
          entries: data.slice(0, 50).map((r, i) => normalizeEntry(r as Record<string, unknown>, i)),
        };
      }
      if (data && typeof data === 'object' && Array.isArray((data as { entries?: unknown }).entries)) {
        const obj = data as { updatedAt?: string | null; nextUpdateAt?: string | null; entries: Record<string, unknown>[] };
        return {
          updatedAt: obj.updatedAt ?? null,
          nextUpdateAt: obj.nextUpdateAt ?? null,
          entries: obj.entries.slice(0, 50).map((r, i) => normalizeEntry(r, i)),
        };
      }
    } catch { /* пробуем следующий эндпоинт */ }
  }
  throw new Error('Не удалось загрузить рейтинг');
}

export async function loadRecords(): Promise<RecordEntry[]> {
  const { entries } = await loadLeaderboard();
  return entries;
}

async function postRecord(body: object) {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('shot')) {
    return { run: '0'.repeat(32), ok: true };
  }
  const response = await fetch(recordsEndpoint, {
    method: 'POST',
    credentials: 'include',
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let reason = '';
    try {
      const data = await response.json();
      if (typeof data?.reason === 'string') reason = data.reason;
    } catch { /* тело не JSON */ }
    throw new Error(reason || 'Не удалось сохранить результат');
  }
  return response.json();
}

export async function startRecordRun(): Promise<string> {
  const { run } = await postRecord({ action: 'start' });
  if (typeof run !== 'string' || !/^[a-f0-9]{32}$/.test(run)) throw new Error('Заезд не зарегистрирован');
  return run;
}

export async function finishRecordRun(run: string, durationMs: number, telemetry?: RunTelemetryPayload): Promise<void> {
  await postRecord({ action: 'finish', run, durationMs, ...(telemetry ? { telemetry } : {}) });
}

export async function saveRecord(
  email: string,
  run: string,
  telemetry?: RunTelemetryPayload,
): Promise<{ place?: number; id: number; display?: string; delayed?: boolean }> {
  const cleanEmail = email.trim();
  return postRecord({
    action: 'submit',
    run,
    email: cleanEmail,
    ...(telemetry ? { telemetry } : {}),
  });
}

const daysFormat = new Intl.NumberFormat('ru', { style: 'unit', unit: 'day', unitDisplay: 'long' });

export function formatRecordDays(durationMs: number) {
  // Одна секунда активного заезда соответствует одному игровому дню.
  return daysFormat.format(Math.floor(durationMs / 1000));
}
