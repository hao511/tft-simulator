import { readFileSync } from 'node:fs';
import type { AugmentDef, GameData, ItemDef, Manifest, RoleRules, TraitDef, UnitDef } from '../src/data/types.ts';
import { DATA_SCHEMA } from '../src/data/types.ts';
import { cellAt } from '../src/engine/hex.ts';
import { emptyScenario, type Scenario, type UnitSetup } from '../src/engine/scenario.ts';
import type { Kit } from '../src/engine/script.ts';
import { Sim } from '../src/engine/sim.ts';
import type { Unit } from '../src/engine/unit.ts';

const root = new URL('../public/data/', import.meta.url);
export const readData = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, root), 'utf8')) as T;

export const manifest = readData<Manifest>('manifest.json');
/** Snapshot of a patch as the app loads it, the live one by default. */
export const loadPatch = (id = manifest.latest): GameData =>
  readData<GameData>(manifest.versions.find((v) => v.id === id)!.file);

const text = (s: string) => ({ en: s, zh: s });
const role = (x: Partial<RoleRules> = {}): RoleRules => ({
  desc: text(''),
  attackMana: 10,
  regen: 0,
  offTargetDr: 0,
  asByStage: [0, 0],
  damageMana: false,
  taunting: false,
  ...x,
});

type Stats = Partial<Omit<UnitDef['stats'], 'hp' | 'ad'>> & { hp?: number; ad?: number };

/**
 * Champion with round numbers. Rule tests use these instead of real ones, so they keep passing
 * when a patch changes the balance.
 */
export function champion(id: string, stats: Stats = {}, more: Partial<UnitDef> = {}): UnitDef {
  const { hp = 1000, ad = 100, ...rest } = stats;
  return {
    id,
    name: text(id),
    cost: 1,
    traits: [],
    role: { cls: 'Marksman', dmg: 'Attack', resource: 'Mana' },
    stats: {
      hp: [hp, hp * 2, hp * 4, hp * 8],
      ad: [ad, ad * 2, ad * 4, ad * 8],
      as: 1,
      armor: 0,
      mr: 0,
      range: 1,
      mana: 0,
      manaStart: 0,
      crit: 0,
      critDmg: 1.4,
      ...rest,
    },
    ability: { name: text(''), desc: text(''), footer: [], rows: {}, calcs: {} },
    variants: {},
    shop: true,
    unlock: false,
    ...more,
  };
}

export function gameData(x: Partial<GameData> = {}): GameData {
  return {
    schema: DATA_SCHEMA,
    set: 99,
    setKey: 'TFTSet99',
    patch: '99.1',
    build: '1',
    channel: 'live',
    exportedAt: '',
    ddragon: '1',
    hotfixes: [],
    roles: {
      Tank: role({ attackMana: 5, damageMana: true, taunting: true }),
      Fighter: role({ asByStage: [0.05, 0.3] }),
      Assassin: role({ offTargetDr: 0.15 }),
      Marksman: role(),
      Caster: role({ attackMana: 7, regen: 2 }),
      Specialist: role(),
    },
    units: [],
    traits: [],
    items: [],
    augments: [],
    ...x,
  };
}

export const trait = (id: string, mins: number[], more: Partial<TraitDef> = {}): TraitDef => ({
  id,
  name: text(id),
  desc: text(''),
  unique: false,
  tiers: mins.map((min, i) => ({ min, style: i + 1, desc: text('') })),
  rows: {},
  calcs: {},
  units: [],
  ...more,
});

export const item = (id: string, more: Partial<ItemDef> = {}): ItemDef => ({
  id,
  name: text(id),
  desc: text(''),
  kind: 'craftable',
  from: [],
  unique: false,
  tags: [],
  stats: {},
  rows: {},
  calcs: {},
  ...more,
});

export const augment = (id: string, more: Partial<AugmentDef> = {}): AugmentDef => ({
  id,
  name: text(id),
  desc: text(''),
  tier: 'gold',
  tags: [],
  traits: [],
  rows: {},
  listed: true,
  ...more,
});

/** Kit of a champion that only attacks. */
export const PLAIN: Kit = {};

export interface Arena {
  sim: Sim;
  /** Adds a champion at an arena cell given as row (0 at the top) and column. */
  put(team: 0 | 1, def: UnitDef, row: number, col: number, kit?: Kit, star?: number): Unit;
  /** Runs until a point in time. */
  until(t: number): void;
}

/** Bare simulation without traits, items or augments. */
export function arena(o: { seed?: number; stage?: number; data?: GameData } = {}): Arena {
  const sim = new Sim(o.data ?? gameData(), { seed: o.seed ?? 1, stage: o.stage ?? 2, round: 1 });
  return {
    sim,
    put: (team, def, row, col, kit = PLAIN, star = 1) => sim.addUnit(sim.teams[team], def, star, cellAt(row, col), kit),
    until: (t) => sim.run(t - 1e-6),
  };
}

let n = 0;
export const placed = (id: string, row: number, col: number, more: Partial<UnitSetup> = {}): UnitSetup => ({
  uid: `t${n++}`,
  id,
  star: 2,
  row,
  col,
  items: [],
  ...more,
});

export function scenario(own: UnitSetup[], foe: UnitSetup[], more: Partial<Scenario> = {}): Scenario {
  const s = { ...emptyScenario(), ...more };
  s.teams[0].units = own;
  s.teams[1].units = foe;
  return s;
}
