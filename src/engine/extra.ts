import type { GameData, UnitDef } from '../data/types.ts';

/**
 * Units that appear in fights but are missing from the exported data. Health and star level of the
 * Voidspawn by stage, its attack damage and attack speed were measured in broadcasts of 19.2b. Armor and
 * magic resist are the last ones that were published, in the patch 14.7 notes.
 */
export const VOIDSPAWN = {
  hp: [1400, 1400, 1800, 2400, 2750, 3250],
  star: [1, 1, 1, 2, 2, 3],
};

export const EXTRA_UNITS: UnitDef[] = [
  {
    id: 'SIM_Voidspawn',
    name: { en: 'Voidspawn', zh: '虛空蟲' },
    cost: 0,
    traits: [],
    role: { cls: 'Tank', dmg: 'Attack', resource: 'None' },
    stats: {
      hp: [1400, 2400, 3250, 3250],
      ad: [90, 135, 202.5, 303.75],
      as: 0.7,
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
