import type { GameData, UnitDef } from '../data/types.ts';

/**
 * Units that appear in fights but are missing from the exported data. The numbers are
 * the last officially published ones: health by stage from the patch 14.6 notes, the rest from 14.7.
 */
export const VOIDSPAWN = {
  hp: [1000, 1000, 1500, 2000, 2500, 3000],
  star: [1, 1, 1, 2, 3, 3],
  ad: [80, 80, 80, 120, 180, 180],
};

export const EXTRA_UNITS: UnitDef[] = [
  {
    id: 'SIM_Voidspawn',
    name: { en: 'Voidspawn', zh: '虛空蟲' },
    cost: 0,
    traits: [],
    role: { cls: 'Tank', dmg: 'Attack', resource: 'None' },
    stats: {
      hp: [1000, 1800, 3240, 5832],
      ad: [80, 120, 180, 270],
      as: 0.75,
      armor: 30,
      mr: 30,
      range: 1,
      mana: 0,
      manaStart: 0,
      crit: 0.25,
      critDmg: 1.4,
    },
    ability: { name: { en: '', zh: '' }, desc: { en: '', zh: '' }, footer: [], rows: {}, calcs: {} },
    variants: {},
    shop: false,
    unlock: false,
  },
];

export const findUnit = (data: GameData, id: string): UnitDef | undefined =>
  data.units.find((u) => u.id === id) ?? EXTRA_UNITS.find((u) => u.id === id);
