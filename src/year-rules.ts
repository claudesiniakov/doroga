import type { ICON } from './icons';

/** Схема полос участка дороги: 3 попутные, 2+2 со встречкой, 1+1 со встречкой. */
export type StaticRoadMode = 'oneway3' | 'twoway4' | 'twoway2';

/** Режим конфигурации дороги для страхового года. */
export type YearRoadMode = StaticRoadMode | 'mixed';

export interface YearEscalationBullet {
  icon: keyof typeof ICON;
  text: string;
}

export interface YearProfile {
  year: number;
  shortTitle: string;
  roadMode: YearRoadMode;
  repairPrice: number;
  npcCutIn: boolean;
  shoulderHazards: boolean;
  bullets: readonly YearEscalationBullet[];
}

/**
 * Единый источник правды по эскалации страховых лет:
 * используется на экране продления, в итогах года, в трафике и в генерации трассы.
 */
export function getYearProfile(yearNo: number): YearProfile {
  const year = Math.max(1, Math.floor(yearNo));
  const repairPrice = 2 + (year - 1);

  if (year === 1) {
    return {
      year,
      shortTitle: 'Знакомство с трассой',
      roadMode: 'oneway3',
      repairPrice,
      npcCutIn: false,
      shoulderHazards: false,
      bullets: [
        { icon: 'traffic', text: '3 полосы в одну сторону' },
        { icon: 'shield', text: 'Накопите на полный пакет ОСАГО + КАСКО ко 2-му году' },
      ],
    };
  }

  if (year === 2) {
    return {
      year,
      shortTitle: 'Плотный поток и ремонт по ОСАГО',
      roadMode: 'oneway3',
      repairPrice,
      npcCutIn: true,
      shoulderHazards: true,
      bullets: [
        { icon: 'traffic', text: `Плотнее трафик, ремонт ${repairPrice} монеты за 10 %` },
        { icon: 'shield', text: 'Подрезания на трассе — ремонт по вашему ОСАГО' },
        { icon: 'hazard', text: 'На обочинах стоят машины на аварийке' },
      ],
    };
  }

  if (year === 3) {
    return {
      year,
      shortTitle: 'Встречное движение 2+2',
      roadMode: 'twoway4',
      repairPrice,
      npcCutIn: true,
      shoulderHazards: true,
      bullets: [
        { icon: 'oncoming', text: 'Переход по знакам 5.6 и 1.21: 2 полосы туда, 2 обратно' },
        { icon: 'alert', text: 'Левые полосы за двойной сплошной — встречный поток' },
        { icon: 'wrench', text: `Ремонт ${repairPrice} монеты за 10 %, реже попадаются заряды` },
      ],
    };
  }

  if (year === 4) {
    return {
      year,
      shortTitle: 'Двухполосная трасса 1+1',
      roadMode: 'twoway2',
      repairPrice,
      npcCutIn: true,
      shoulderHazards: true,
      bullets: [
        { icon: 'roadNarrow', text: 'Сужение до 1 полосы туда, 1 обратно и обочин' },
        { icon: 'oncoming', text: 'Обгон медленных машин — с выездом на встречку «в\u00A0лоб»' },
        { icon: 'wrench', text: `Ремонт ${repairPrice} монет за 10 %, выше плотность потока` },
      ],
    };
  }

  return {
    year,
    shortTitle: 'Смена полос и встречка',
    roadMode: 'mixed',
    repairPrice,
    npcCutIn: true,
    shoulderHazards: true,
    bullets: [
      { icon: 'oncoming', text: 'Чередование участков 2+2 и 1+1 с дорожными знаками' },
      { icon: 'hazard', text: 'Плотный встречный поток и машины на аварийке' },
      { icon: 'wrench', text: `Ремонт ${repairPrice} монет за 10 % · редкие батарейки` },
    ],
  };
}
