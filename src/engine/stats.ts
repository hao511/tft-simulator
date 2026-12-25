/**
 * Bonuses a champion can receive. Percentages are fractions (0.3 = 30%).
 * Durability is kept apart because its sources multiply instead of adding up.
 */
export interface Stats {
  /** Flat maximum health. */
  hp: number;
  /** Maximum health, percent of base plus flat. */
  hpPct: number;
  /** Increases bonus maximum health from every source. */
  hpMul: number;
  /** Bonus attack damage, percent of base. */
  ad: number;
  /** Bonus ability power (0.1 = 10 AP). */
  ap: number;
  /** Bonus attack speed, percent of base. */
  as: number;
  armor: number;
  mr: number;
  armorPct: number;
  mrPct: number;
  crit: number;
  critDmg: number;
  /** Damage Amp. */
  amp: number;
  /** Omnivamp. */
  vamp: number;
  /** Mana per second. */
  regen: number;
  /** Extra mana per attack. */
  attackMana: number;
  /** Strength of healing and shielding this champion provides. */
  support: number;
  /** Strength of healing and shielding this champion receives. */
  received: number;
  range: number;
  /** Bonus walking speed as a share of the base speed. */
  speed: number;
  /** Increases bonus attack damage from every source. */
  adMul: number;
  /** Increases bonus ability power from every source. */
  apMul: number;
  /** Mana from every source, multiplied together. */
  manaMul: number;
  /** Reduction of the ability's mana cost, percent. */
  manaCost: number;
  /** Reduction of the ability's mana cost, flat. */
  manaCostFlat: number;
  /** Flat reduction of every hit taken. */
  block: number;
}

export type StatKey = keyof Stats;

export const zeroStats = (): Stats => ({
  hp: 0,
  hpPct: 0,
  hpMul: 0,
  ad: 0,
  ap: 0,
  as: 0,
  armor: 0,
  mr: 0,
  armorPct: 0,
  mrPct: 0,
  crit: 0,
  critDmg: 0,
  amp: 0,
  vamp: 0,
  regen: 0,
  attackMana: 0,
  support: 0,
  received: 0,
  range: 0,
  speed: 0,
  adMul: 0,
  apMul: 0,
  manaMul: 0,
  manaCost: 0,
  manaCostFlat: 0,
  block: 0,
});

export const STAT_KEYS = Object.keys(zeroStats()) as StatKey[];

export type Bonus = Partial<Stats> & {
  /** Durability: share of damage ignored. */
  dur?: number;
};

export interface BuffOptions extends Bonus {
  /** Seconds. Leave out for the rest of the fight. */
  time?: number;
  /** Adds a stack instead of refreshing, up to this many. */
  max?: number;
  /** Fades out linearly over its duration. */
  decay?: boolean;
  /** Number of stacks to add (default 1). */
  stacks?: number;
  /** Runs when the buff expires or is removed. */
  onEnd?: () => void;
}

export interface Buff {
  id: string;
  stats: Bonus;
  stacks: number;
  start: number;
  until: number;
  decay: boolean;
  onEnd?: () => void;
}
