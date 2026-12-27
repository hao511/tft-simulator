/**
 * Normalized game data. One `GameData` document describes one patch of one set and is
 * everything the engine and the UI need. It is produced by `normalize.ts` from the public
 * data sources, either ahead of time (scripts/update-data.ts) or live in the browser.
 */

/** A localized string. `zh` is Traditional Chinese (zh-TW). */
export interface Loc {
  en: string;
  zh: string;
}

/** A tunable value: a constant, or `[key, value]` points keyed by star, tier or stage. */
export type Row = number | [number, number][];
export type Rows = Record<string, Row>;

export type CalcOp = 'add' | 'multiply' | 'divide' | 'override' | 'addFinal';

/** One term of a damage/heal/shield formula. */
export interface CalcTerm {
  op: CalcOp;
  /** Stat (`AbilityPower`, `HealthMax`, ...) or another calc this term scales with. Absent = flat. */
  by?: string;
  /** Coefficient (scaled) or value (flat), per star level 1-4. */
  k?: number[];
  /** Curve row the numbers came from. Lets overrides and tooltips refer back to it. */
  row?: string;
  /** The value is only known while the game runs (a script supplies it). */
  runtime?: true;
  pre?: number[];
  post?: number[];
}
export type Calcs = Record<string, CalcTerm[]>;

/** One scaling breakdown line of a tooltip, and the curve row whose values it lists. */
export interface FooterLine extends Loc {
  row?: string;
}

export interface AbilityDef {
  name: Loc;
  desc: Loc;
  /** Scaling breakdown lines shown under the description. */
  footer: FooterLine[];
  rows: Rows;
  calcs: Calcs;
}

export type RoleClass = 'Tank' | 'Fighter' | 'Assassin' | 'Marksman' | 'Caster' | 'Specialist';
export type RoleDamage = 'Attack' | 'Magic' | 'Hybrid';
export type ResourceKind = 'Mana' | 'Ammo' | 'Rage' | 'Time' | 'None';

/** What a champion's role does, read from its description so rule changes carry over. */
export interface RoleRules {
  desc: Loc;
  /** Mana per basic attack. */
  attackMana: number;
  /** Mana per second. */
  regen: number;
  /** Share of damage ignored from enemies other than the current target. */
  offTargetDr: number;
  /** Bonus attack speed at the first and the last stage it scales over. */
  asByStage: [number, number];
  /** Gains mana from taking damage. */
  damageMana: boolean;
  /** Preferred target among equally distant ones. */
  taunting: boolean;
}

export interface UnitStats {
  /** Health per star level 1-4. */
  hp: number[];
  /** Attack damage per star level 1-4. */
  ad: number[];
  as: number;
  armor: number;
  mr: number;
  range: number;
  mana: number;
  manaStart: number;
  crit: number;
  critDmg: number;
}

export interface UnitVariant extends AbilityDef {
  stats?: Partial<UnitStats>;
  traits?: string[];
}

export interface UnitDef {
  id: string;
  name: Loc;
  /** The tier in the shop, which also decides the pool, the color and the odds. */
  cost: number;
  /** Gold it costs, where that is more than its tier. */
  price?: number;
  traits: string[];
  role: { cls: RoleClass; dmg: RoleDamage; resource: ResourceKind } | null;
  stats: UnitStats;
  ability: AbilityDef;
  /** Alternative kits: hero augments, transformations, feature variants. */
  variants: Record<string, UnitVariant>;
  /** Sold in the shop (as opposed to summons and props). */
  shop: boolean;
  /** Has to be unlocked during the game before it shows up in the shop. */
  unlock: boolean;
  /** Hex digits this champion uses in official Team Planner codes. */
  code?: string;
  img?: string;
}

export interface TraitTier {
  /** Units needed. */
  min: number;
  /** 1 bronze, 3 silver, 4 gold, 5 prismatic, 6 unique. */
  style: number;
  desc: Loc;
}

export interface TraitDef {
  id: string;
  name: Loc;
  desc: Loc;
  unique: boolean;
  tiers: TraitTier[];
  rows: Rows;
  calcs: Calcs;
  units: string[];
  img?: string;
}

export type ItemKind =
  'component' | 'craftable' | 'radiant' | 'artifact' | 'emblem' | 'support' | 'special' | 'consumable';

/** Stats an item grants just by being held. */
export interface ItemStats {
  hp?: number;
  hpPct?: number;
  ad?: number;
  ap?: number;
  as?: number;
  armor?: number;
  mr?: number;
  crit?: number;
  critDmg?: number;
  amp?: number;
  dur?: number;
  vamp?: number;
  regen?: number;
  mana?: number;
}

export interface ItemDef {
  id: string;
  name: Loc;
  desc: Loc;
  kind: ItemKind;
  from: string[];
  /** Trait granted to the holder (emblems). */
  trait?: string;
  unique: boolean;
  tags: string[];
  stats: ItemStats;
  rows: Rows;
  calcs: Calcs;
  img?: string;
}

export interface AugmentDef {
  id: string;
  name: Loc;
  desc: Loc;
  tier: 'silver' | 'gold' | 'prismatic';
  tags: string[];
  traits: string[];
  rows: Rows;
  /** Listed by the game's own catalog (not a placeholder or a hidden follow-up). */
  listed: boolean;
  img?: string;
}

export interface Hotfix {
  id: string;
  row: string;
  from: number[];
  to: number[];
  source: string;
}

export interface GameData {
  schema: number;
  set: number;
  setKey: string;
  /** Game patch, for example `19.2`. */
  patch: string;
  /** Client build the data was exported from. */
  build: string;
  /** `live` is what players have, `pbe` is a preview of the next patch. */
  channel: 'live' | 'pbe';
  /** When the source exported the data. */
  exportedAt: string;
  /** Data Dragon version that images are loaded from. */
  ddragon: string;
  /** Mid-patch balance changes applied on top of the export. */
  hotfixes: Hotfix[];
  roles: Record<RoleClass, RoleRules>;
  units: UnitDef[];
  traits: TraitDef[];
  items: ItemDef[];
  augments: AugmentDef[];
}

export interface ManifestEntry {
  id: string;
  file: string;
  set: number;
  patch: string;
  build: string;
  channel: 'live' | 'pbe';
  exportedAt: string;
  addedAt: string;
  hotfixes: number;
  /** Content hash, used to detect real changes. */
  hash: string;
  /** `Last-Modified` of the upstream export. */
  upstreamModified: string;
}

export interface Manifest {
  schema: number;
  /** Id of the entry the app opens by default. */
  latest: string;
  versions: ManifestEntry[];
}

export const DATA_SCHEMA = 4;
