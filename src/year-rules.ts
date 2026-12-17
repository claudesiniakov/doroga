import { getRepairPriceBase } from './drive-rules';

/** Схема полос участка дороги: 3 попутные, 2+2 со встречкой, 1+1 со встречкой. */
export type StaticRoadMode = 'oneway3' | 'twoway4' | 'twoway2';

/** Режим конфигурации дороги для страхового года. */
export type YearRoadMode = StaticRoadMode | 'mixed';

export interface YearProfile {
  year: number;
  shortTitle: string;
  roadMode: YearRoadMode;
  repairPrice: number;
  npcCutIn: boolean;
  shoulderHazards: boolean;
}

/**
 * Единый источник правды по эскалации страховых лет (тексты из doroga-texts-new.docx, раздел 3.1).
 */
export function getYearProfile(yearNo: number): YearProfile {
  const year = Math.max(1, Math.floor(yearNo));
  const repairPrice = getRepairPriceBase() + (year - 1);

  if (year === 1) {
    return {
      year,
      shortTitle: 'Первая поездка',
      roadMode: 'oneway3',
      repairPrice,
      npcCutIn: false,
      shoulderHazards: false,
    };
  }

  if (year === 2) {
    return {
      year,
      shortTitle: 'Плотный поток',
      roadMode: 'oneway3',
      repairPrice,
      npcCutIn: true,
      shoulderHazards: true,
    };
  }

  if (year === 3) {
    return {
      year,
      shortTitle: 'Встречное движение',
      roadMode: 'twoway4',
      repairPrice,
      npcCutIn: true,
      shoulderHazards: true,
    };
  }

  if (year === 4) {
    return {
      year,
      shortTitle: 'Дорога с\u00A0двумя полосами',
      roadMode: 'twoway2',
      repairPrice,
      npcCutIn: true,
      shoulderHazards: true,
    };
  }

  return {
    year,
    shortTitle: 'Участки с\u00A0двумя и\u00A0четырьмя полосами',
    roadMode: 'mixed',
    repairPrice,
    npcCutIn: true,
    shoulderHazards: true,
  };
}
