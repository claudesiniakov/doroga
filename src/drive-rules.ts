export const POLICE_FINE = 8;
export const START_COINS = 40;
export const YEAR_BONUS = 20;
export const DAYS_PER_SECOND = 2; // во сколько раз быстрее идут игровые дни
export const CHARGE_PER_KM = 10; // % заряда батареи на км
export const CHARGE_PRICE = 1; // монет за 10 % заряда в автосервисе
export const KASKO = 40;
export const REPAIR_PRICE = 2; // монет за 10 %
export const ROADSIDE_ASSISTANCE_PRICE = 25;
export const MOTO_HEALTH_COMPENSATION = 18; // возмещение за вред здоровью мотоциклиста (лимит ОСАГО 500 000 ₽)
export const CBR_RATE_PCT = 21; // ключевая ставка ЦБ РФ (% годовых на перенесённый долг)

/** Годовой процент по ключевой ставке ЦБ, если после годовой премии баланс остаётся в минусе. */
export function calcDebtInterest(balanceAfterBonus: number): number {
  if (balanceAfterBonus >= 0) return 0;
  return Math.max(1, Math.round((Math.abs(balanceAfterBonus) * CBR_RATE_PCT) / 100));
}
