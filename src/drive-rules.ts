export const POLICE_FINE = 8;
/** Штраф при 1-м задержании за неостановку (ч. 2 ст. 12.25 КоАП РФ — 7 000–10 000 ₽). */
export const CHASE_FINE_FIRST = 10;
/** Штраф при 2-м задержании за повторную неостановку (ч. 4 ст. 12.25 КоАП РФ). */
export const CHASE_FINE_SECOND = 18;
export const START_COINS = 40;
export const YEAR_BONUS = 20;
export const DAYS_PER_SECOND = 2; // во сколько раз быстрее идут игровые дни
export const CHARGE_PER_KM = 10; // % заряда батареи на км
export const CHARGE_PRICE = 1; // монет за 10 % заряда в автосервисе
export const KASKO = 40;
export const REPAIR_PRICE = 2; // монет за 10 %
export const ROADSIDE_ASSISTANCE_PRICE = 25;
export const MOTO_HEALTH_COMPENSATION = 18; // возмещение за вред здоровью мотоциклиста (лимит ОСАГО 500 000 ₽)
/** Резервная ключевая ставка ЦБ РФ (% годовых), если сервис ЦБ временно недоступен. */
export const DEFAULT_CBR_RATE_PCT = 21;
/** Совместимость со старым экспортом константы. */
export const CBR_RATE_PCT = DEFAULT_CBR_RATE_PCT;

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
