import { getCbrRatePct, setCbrRatePct } from './drive-rules';

export interface CbrRateInfo {
  rate: number;
  date: string;
  source: 'cbr' | 'cache' | 'fallback';
}

const endpoint = './api/cbr-rate';

/**
 * Неблокирующая загрузка актуальной ключевой ставки ЦБ РФ через серверный SOAP-парсер /api/cbr-rate.
 * При недоступности сети безопасно оставляет резервную ставку.
 */
export async function loadCbrKeyRate(): Promise<CbrRateInfo> {
  try {
    const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json() as Partial<CbrRateInfo>;
    if (typeof data.rate === 'number' && Number.isFinite(data.rate) && data.rate > 0 && data.rate <= 100) {
      setCbrRatePct(data.rate);
      return {
        rate: getCbrRatePct(),
        date: typeof data.date === 'string' ? data.date : '',
        source: data.source === 'cbr' || data.source === 'cache' ? data.source : 'fallback',
      };
    }
  } catch { /* офлайн или локальный файл — оставляем текущую ставку */ }
  return { rate: getCbrRatePct(), date: '', source: 'fallback' };
}
