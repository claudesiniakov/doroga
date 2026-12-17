/** Базовые константы по умолчанию (используются до ответа /api/config и при автономной игре). */
export const POLICE_FINE = 8;
/** Штраф при 1-м задержании за неостановку (ч. 2 ст. 12.25 КоАП РФ — 7 000–10 000 ₽). */
export const CHASE_FINE_FIRST = 10;
/** Штраф при 2-м задержании за повторную неостановку (ч. 4 ст. 12.25 КоАП РФ). */
export const CHASE_FINE_SECOND = 18;
export const START_COINS = 40;
export const YEAR_BONUS = 20;
export const DAYS_PER_SECOND = 2; // максимальный темп игровых дней (на скорости 100: 0,5 с = 1 день)
export const CHARGE_PER_KM = 7; // базовый % заряда батареи на км (при темпе 20)
export const CHARGE_PER_KM_AERO = 13; // доп. % заряда на км при темпе 100 (квадратичный рост)

/** Сколько реальных секунд длится 1 игровой день при условном темпе 0–100 (20→2,5с, 40→2с, 60→1,5с, 80→1с, 100→0,5с; год на 100 = 3 мин). */
export function secondsPerDayForPace(pace: number): number {
  const clamped = Math.min(100, Math.max(20, pace));
  return (6 - clamped / 20) * 0.5;
}

/** Скорость хода игровых дней (дней в секунду) при условном темпе 0–100. */
export function daysPerSecondForPace(pace: number): number {
  return 1 / secondsPerDayForPace(pace);
}

/** Расход заряда (% на км) с квадратичным ростом сопротивления на высокой скорости. */
export function chargePerKmForPace(pace: number): number {
  const t = Math.min(1, Math.max(0, (pace - 20) / 80));
  return CHARGE_PER_KM + CHARGE_PER_KM_AERO * t * t;
}
export const CHARGE_PRICE = 1; // монет за 10 % заряда в автосервисе
export const KASKO = 40;
export const REPAIR_PRICE = 2; // монет за 10 %
export const ROADSIDE_ASSISTANCE_PRICE = 25;
export const MOTO_HEALTH_COMPENSATION = 18; // возмещение за вред здоровью мотоциклиста (лимит ОСАГО 500 000 ₽)
/** Резервная ключевая ставка ЦБ РФ (% годовых), если сервис ЦБ временно недоступен. */
export const DEFAULT_CBR_RATE_PCT = 21;
/** Совместимость со старым экспортом константы. */
export const CBR_RATE_PCT = DEFAULT_CBR_RATE_PCT;

/** Динамическая конфигурация из админки (GET /api/config). */
export interface RuntimeGameConfig {
  osagoStartPrice: number;
  kaskoStartPrice: number;
  fineNoOsago: number;
  fineChaseFirst: number;
  fineChaseSecond: number;
  repairPriceBase: number;
  chargePrice: number;
  towPrice: number;
}

const runtimeConfig: RuntimeGameConfig = {
  osagoStartPrice: 10,
  kaskoStartPrice: KASKO,
  fineNoOsago: POLICE_FINE,
  fineChaseFirst: CHASE_FINE_FIRST,
  fineChaseSecond: CHASE_FINE_SECOND,
  repairPriceBase: REPAIR_PRICE,
  chargePrice: CHARGE_PRICE,
  towPrice: ROADSIDE_ASSISTANCE_PRICE,
};

const posInt = (v: unknown, fallback: number, min = 1, max = 1000) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : fallback;
};

export function getRuntimeConfig(): Readonly<RuntimeGameConfig> {
  return runtimeConfig;
}

export function applyRuntimeConfig(partial: Partial<RuntimeGameConfig>): void {
  runtimeConfig.osagoStartPrice = posInt(partial.osagoStartPrice, runtimeConfig.osagoStartPrice);
  runtimeConfig.kaskoStartPrice = posInt(partial.kaskoStartPrice, runtimeConfig.kaskoStartPrice);
  runtimeConfig.fineNoOsago = posInt(partial.fineNoOsago, runtimeConfig.fineNoOsago);
  runtimeConfig.fineChaseFirst = posInt(partial.fineChaseFirst, runtimeConfig.fineChaseFirst);
  runtimeConfig.fineChaseSecond = posInt(partial.fineChaseSecond, runtimeConfig.fineChaseSecond);
  runtimeConfig.repairPriceBase = posInt(partial.repairPriceBase, runtimeConfig.repairPriceBase);
  runtimeConfig.chargePrice = posInt(partial.chargePrice, runtimeConfig.chargePrice);
  runtimeConfig.towPrice = posInt(partial.towPrice, runtimeConfig.towPrice);
}

export async function loadRuntimeConfig(): Promise<Readonly<RuntimeGameConfig>> {
  try {
    const res = await fetch('./api/config', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object') applyRuntimeConfig(data as Partial<RuntimeGameConfig>);
    }
  } catch { /* автономный режим — остаются дефолтные значения */ }
  return runtimeConfig;
}

export const getPoliceFine = () => runtimeConfig.fineNoOsago;
export const getChaseFineFirst = () => runtimeConfig.fineChaseFirst;
export const getChaseFineSecond = () => runtimeConfig.fineChaseSecond;
export const getKaskoStartPrice = () => runtimeConfig.kaskoStartPrice;
export const getRepairPriceBase = () => runtimeConfig.repairPriceBase;
export const getChargePrice = () => runtimeConfig.chargePrice;
export const getTowPrice = () => runtimeConfig.towPrice;
export const getOsagoStartPrice = () => runtimeConfig.osagoStartPrice;

/** Рост цены каско на +50 % (×1,5) за каждый страховой год, в котором было хотя бы одно ДТП. */
export function calcNextKaskoPrice(currentPrice: number, yearCrashes: number): number {
  if (yearCrashes <= 0) return currentPrice;
  return Math.max(1, Math.round(currentPrice * 1.5));
}

/** Агрегатный лимит каско на 3-й год с ДТП: 1 полный ремонт (100 % кузова) + 1 эвакуация. */
export function calcKaskoAggregateLimit(repairPriceForYear: number): number {
  return 10 * repairPriceForYear + getTowPrice();
}

let liveCbrRatePct = DEFAULT_CBR_RATE_PCT;

export function getCbrRatePct(): number {
  return liveCbrRatePct;
}

export function setCbrRatePct(rate: number): void {
  if (Number.isFinite(rate) && rate > 0 && rate <= 100) {
    liveCbrRatePct = Math.round(rate * 100) / 100;
  }
}

export function formatCbrRatePct(rate = liveCbrRatePct): string {
  return Number.isInteger(rate) ? String(rate) : String(rate).replace('.', ',');
}

/** Годовой процент по ключевой ставке ЦБ, если после годовой премии баланс остаётся в минусе. */
export function calcDebtInterest(balanceAfterBonus: number, ratePct = liveCbrRatePct): number {
  if (balanceAfterBonus >= 0) return 0;
  return Math.max(1, Math.round((Math.abs(balanceAfterBonus) * ratePct) / 100));
}
