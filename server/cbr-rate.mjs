/**
 * Парсер ключевой ставки Банка России через официальный SOAP-сервис DailyInfo (KeyRateXML).
 * Учитывает обе ловушки ЦБ РФ:
 * 1) кодировку windows-1251 (декодируем сырой ArrayBuffer через TextDecoder);
 * 2) десятичную запятую (например "16,50" -> 16.5).
 */

export const DEFAULT_CBR_RATE_PCT = 21;
const CBR_ENDPOINT = 'https://www.cbr.ru/DailyInfoWebServ/DailyInfo.asmx';
const CBR_SOAP_ACTION = 'http://web.cbr.ru/KeyRateXML';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 часов
const FETCH_TIMEOUT_MS = 8000;

function formatSoapDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}T00:00:00`;
}

export function buildKeyRateSoapEnvelope(fromDate, toDate) {
  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <KeyRateXML xmlns="http://web.cbr.ru/">
      <fromDate>${fromDate}</fromDate>
      <ToDate>${toDate}</ToDate>
    </KeyRateXML>
  </soap:Body>
</soap:Envelope>`;
}

/**
 * Декодирует сырой SOAP-ответ ЦБ РФ с учётом windows-1251 / utf-8.
 */
export function decodeCbrBuffer(buffer, contentType = '') {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const headerLower = String(contentType || '').toLowerCase();
  let encoding = 'utf-8';
  if (headerLower.includes('windows-1251') || headerLower.includes('cp1251')) {
    encoding = 'windows-1251';
  } else {
    // Проверяем XML-пролог в первых 160 байтах (ASCII-совместимо)
    const prolog = Buffer.from(bytes.subarray(0, Math.min(160, bytes.length))).toString('latin1').toLowerCase();
    if (prolog.includes('windows-1251') || prolog.includes('cp1251')) {
      encoding = 'windows-1251';
    }
  }
  return new TextDecoder(encoding).decode(bytes);
}

/**
 * Извлекает самое свежее значение ключевой ставки из XML-ответа KeyRateXML.
 * Безопасно парсит десятичную запятую ("16,50" -> 16.5) и точку ("16.50" -> 16.5).
 */
export function parseKeyRateXml(xmlText) {
  if (typeof xmlText !== 'string' || !xmlText) return null;
  const entries = [];
  const krRegex = /<KR\b[^>]*>([\s\S]*?)<\/KR>/gi;
  let match;
  while ((match = krRegex.exec(xmlText)) !== null) {
    const block = match[1];
    const dtMatch = /<DT>([^<]+)<\/DT>/i.exec(block);
    const rateMatch = /<Rate>([^<]+)<\/Rate>/i.exec(block);
    if (!dtMatch || !rateMatch) continue;
    const rawDt = dtMatch[1].trim();
    const rawRate = rateMatch[1].trim().replace(/\s+/g, '').replace(',', '.');
    const rate = Number.parseFloat(rawRate);
    const ts = Date.parse(rawDt);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100) continue;
    entries.push({
      rate: Math.round(rate * 100) / 100,
      date: rawDt.slice(0, 10),
      ts: Number.isFinite(ts) ? ts : 0,
    });
  }
  if (!entries.length) return null;
  entries.sort((a, b) => b.ts - a.ts);
  return { rate: entries[0].rate, date: entries[0].date };
}

/**
 * Выполняет реальный SOAP-запрос KeyRateXML к Банку России за последние 90 дней.
 */
export async function fetchCbrKeyRate(fetchImpl = fetch, nowDate = new Date()) {
  const to = new Date(nowDate.getTime() + 24 * 60 * 60 * 1000);
  const from = new Date(nowDate.getTime() - 90 * 24 * 60 * 60 * 1000);
  const body = buildKeyRateSoapEnvelope(formatSoapDate(from), formatSoapDate(to));
  const response = await fetchImpl(CBR_ENDPOINT, {
    method: 'POST',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: `"${CBR_SOAP_ACTION}"`,
      'User-Agent': 'DorogaGame/1.0 (+https://absolutins.ru)',
    },
    body,
  });
  if (!response.ok) {
    throw new Error(`CBR SOAP HTTP ${response.status}`);
  }
  const buf = await response.arrayBuffer();
  const xml = decodeCbrBuffer(buf, response.headers.get('content-type') || '');
  const parsed = parseKeyRateXml(xml);
  if (!parsed) {
    throw new Error('CBR SOAP response contained no valid <KR> entries');
  }
  return {
    rate: parsed.rate,
    date: parsed.date,
    source: 'cbr',
    fetchedAt: new Date(nowDate.getTime()).toISOString(),
  };
}

/**
 * Создаёт кэширующий сервис ключевой ставки ЦБ (RAM + опциональный SQLite).
 */
export function createCbrRateService(database = null, fetchImpl = fetch) {
  let saveStmt = null;
  let loadStmt = null;
  if (database) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS cbr_key_rate (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        rate REAL NOT NULL,
        date TEXT NOT NULL,
        fetched_at INTEGER NOT NULL
      );
    `);
    saveStmt = database.prepare(`
      INSERT INTO cbr_key_rate (id, rate, date, fetched_at)
      VALUES (1, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        rate = excluded.rate,
        date = excluded.date,
        fetched_at = excluded.fetched_at
    `);
    loadStmt = database.prepare('SELECT rate, date, fetched_at FROM cbr_key_rate WHERE id = 1');
  }

  let mem = null;
  let inflight = null;

  const hydrateFromDb = () => {
    if (mem || !loadStmt) return;
    try {
      const row = loadStmt.get();
      if (row && Number.isFinite(row.rate)) {
        mem = {
          rate: row.rate,
          date: row.date,
          fetchedAtMs: row.fetched_at,
          source: 'cache',
        };
      }
    } catch { /* игнорируем ошибки чтения кэша */ }
  };

  return {
    async getRate() {
      hydrateFromDb();
      const now = Date.now();
      if (mem && now - mem.fetchedAtMs < CACHE_TTL_MS) {
        return {
          rate: mem.rate,
          date: mem.date,
          source: mem.source,
          fetchedAt: new Date(mem.fetchedAtMs).toISOString(),
        };
      }
      if (!inflight) {
        inflight = fetchCbrKeyRate(fetchImpl)
          .then((fresh) => {
            const fetchedAtMs = Date.now();
            mem = { rate: fresh.rate, date: fresh.date, fetchedAtMs, source: 'cbr' };
            try { saveStmt?.run(fresh.rate, fresh.date, fetchedAtMs); } catch { /* кэш опционален */ }
            return { ...fresh, source: 'cbr' };
          })
          .catch(() => {
            if (mem) {
              return {
                rate: mem.rate,
                date: mem.date,
                source: 'cache',
                fetchedAt: new Date(mem.fetchedAtMs).toISOString(),
              };
            }
            return {
              rate: DEFAULT_CBR_RATE_PCT,
              date: '',
              source: 'fallback',
              fetchedAt: new Date().toISOString(),
            };
          })
          .finally(() => { inflight = null; });
      }
      return inflight;
    },
  };
}
