import { findRow, rowAt } from '../data/curves.ts';
import type { GameData, ItemDef, ItemStats, Row, Rows } from '../data/types.ts';
import { AUGMENTS, augmentScript } from './effects/augments.ts';
import { ITEMS } from './effects/items.ts';
import { TRAITS } from './effects/traits.ts';
import { boardCell, CELLS, COLS } from './hex.ts';
import { kitFor } from './kits/index.ts';
import { strength } from './kits/lib.ts';
import { Recorder } from './recorder.ts';
import { countTraits, type Resolved, resolveTeam } from './roster.ts';
import { FIGHTER_STAGES } from './rules.ts';
import type { Scenario } from './scenario.ts';
import {
  type AugmentScript,
  type ItemCtx,
  type ItemScript,
  type ParamDef,
  type ParamValue,
  paramsFor,
  type RowReader,
  type TraitScript,
} from './script.ts';
import { Sim, type Team } from './sim.ts';
import type { Unit } from './unit.ts';

export interface SimOptions {
  seed: number;
  /** Collects a replay. Slower, so only for fights somebody watches. */
  record?: boolean;
  /** Collects tunables and formulas that scripts ask for but the data does not have. */
  diagnose?: Set<string>;
}

type Param = <T extends ParamValue>(key: string) => T;

/** Setting as the script expects it: the right type, within its limits, or the default. */
function readParam(v: ParamValue | undefined, def: ParamDef | undefined): ParamValue | undefined {
  if (!def || v === undefined) return def ? def.def : v;
  if (def.type !== 'number') {
    const list = def.type === 'cells' || def.type === 'champions';
    return Array.isArray(v) === list && (list || typeof v === typeof def.def) ? v : def.def;
  }
  return typeof v === 'number' ? Math.max(def.min ?? v, Math.min(def.max ?? v, v)) : def.def;
}

/** Reads settings, falling back to the defaults declared by the script. */
function paramReader(values: Record<string, ParamValue> | undefined, defs: ParamDef[] | undefined, prefix = ''): Param {
  return <T extends ParamValue>(key: string): T =>
    readParam(
      values?.[prefix + key],
      defs?.find((d) => d.key === key),
    ) as T;
}

/** Reads settings of a trait or augment. */
const teamParam = (team: Team, id: string, script: TraitScript | AugmentScript): Param => {
  const champions = team.units.map((u) => u.baseId);
  return paramReader(team.params[id], paramsFor(script.params, champions));
};

function rowReader(
  rows: Record<string, Row>,
  key: number,
  interp: 'step' | 'linear',
  owner: string,
  diagnose: Set<string> | undefined,
): RowReader {
  return (name, fallback) => {
    const r = findRow(rows, name);
    if (r === undefined) {
      if (fallback === undefined) diagnose?.add(`${owner}: row ${name}`);
      return fallback ?? 0;
    }
    return rowAt(r, key, interp);
  };
}

/** Hexes chosen by the player, given as row * 7 + column from their own side of the board. */
const cellReader =
  (param: Param, team: Team) =>
  (key: string): number[] => {
    const list = param<number[]>(key);
    if (!Array.isArray(list)) return [];
    const valid = list.filter((c) => Number.isInteger(c) && c >= 0 && c < CELLS / 2);
    return valid.map((c) => boardCell(team.id, Math.floor(c / COLS), c % COLS));
  };

/** Everyone on the team that fights, including allies that come with a trait. */
const fighters = (team: Team): Unit[] => team.units.filter((u) => u.def.role);

/** Champions the player picked by hand, or the strongest candidates when nothing was picked. */
function picker(param: Param, defs: ParamDef[] | undefined, pool: Unit[]) {
  return (key: string, from: Unit[] = pool): Unit[] => {
    const def = defs?.find((d) => d.key === key);
    const chosen = param<string[]>(key);
    const list = Array.isArray(chosen) ? from.filter((u) => chosen.includes(u.setupId)) : [];
    if (list.length) return list.slice(0, def?.count ?? list.length);
    return [...from].sort((a, b) => strength(b) - strength(a)).slice(0, def?.count ?? 1);
  };
}

function addItemStats(u: Unit, stats: ItemStats): void {
  const { mana, ...bonus } = stats;
  u.add(bonus);
  if (mana) u.startMana += mana;
}

/** Random item that suits the champion's role and that it does not hold yet. */
function recommendedItem(u: Unit, kind: 'craftable' | 'radiant'): ItemDef | undefined {
  const { data, rng } = u.sim;
  const role = u.def.role;
  const wanted =
    !role || role.cls === 'Tank' ? 'Tank' : role.cls === 'Caster' || role.dmg === 'Magic' ? 'Magic' : 'Attack';
  return rng.pick(
    data.items.filter(
      (i) =>
        i.kind === kind &&
        i.tags.includes(`Category.${wanted}`) &&
        Object.keys(i.stats).length > 0 &&
        !GLOVES[i.id] &&
        !u.items.includes(i.id),
    ),
  );
}

/**
 * Items that hand out random items every round. Slots the player filled in by hand are kept, so a
 * round can be rebuilt exactly; the rest is drawn from what suits the champion's role.
 */
const GLOVES: Record<string, { n: number; kind: 'craftable' | 'radiant' }> = {
  DA_ThiefsGloves: { n: 2, kind: 'craftable' },
  DA_ThiefsGlovesRadiant: { n: 2, kind: 'radiant' },
  DA_Heavenscale19_HeavenlyPrayer: { n: 1, kind: 'craftable' },
};
function fillGloves(u: Unit): void {
  const id = u.items.find((x) => GLOVES[x]);
  if (!id) return;
  const { n, kind } = GLOVES[id]!;
  while (u.items.length < n + 1) {
    const item = recommendedItem(u, kind);
    if (!item) return;
    u.items.push(item.id);
  }
}

/** Fighters attack faster the longer the game goes on. */
function applyRole(u: Unit, stage: number): void {
  const [from, to] = u.role?.asByStage ?? [0, 0];
  if (!to) return;
  const [first, last] = FIGHTER_STAGES;
  const f = Math.max(0, Math.min(1, (stage - first) / (last - first)));
  u.add({ as: from + (to - from) * f });
}

/** Builds a fight from a scenario. Everything is in place, but the clock has not started. */
export function createSim(data: GameData, scenario: Scenario, o: SimOptions): Sim {
  const sim = new Sim(data, {
    seed: o.seed,
    stage: scenario.stage,
    round: scenario.round,
    recorder: o.record ? new Recorder() : null,
  });
  if (o.diagnose) sim.diagnose = o.diagnose;
  sim.recommend = recommendedItem;
  const items = new Map(data.items.map((i) => [i.id, i]));
  const rosters: Resolved[][] = [];

  for (const id of [0, 1] as const) {
    const setup = scenario.teams[id];
    const team = sim.teams[id];
    team.level = setup.level;
    team.health = setup.health;
    team.gold = setup.gold;
    team.augments = [...setup.augments];
    team.params = structuredClone(setup.params);
    const roster = resolveTeam(setup, data);
    rosters.push(roster);
    for (const r of roster) {
      const cell = boardCell(id, r.setup.row, r.setup.col);
      const u = sim.addUnit(team, r.def, r.setup.star, cell, kitFor(r.def, r.variant));
      u.setupId = r.setup.uid;
      u.baseId = r.base.id;
      u.items = [...r.setup.items];
      u.params = { ...r.setup.params };
      for (const d of u.kit.params ?? []) {
        if (u.params[d.key] !== undefined) u.params[d.key] = readParam(u.params[d.key], d)!;
      }
      if (r.setup.hpPct !== undefined) u.params.hpPct = r.setup.hpPct;
      for (const t of r.traits) u.traits.add(t);
    }
    for (const t of countTraits(setup, roster, data, (trait) => TRAITS[trait]?.count)) {
      team.traits.set(t.trait.id, { count: t.count, tier: t.tier });
    }
  }

  const itemCtx = (u: Unit, item: ItemDef, script: ItemScript): ItemCtx => {
    const param = paramReader(u.params, script.params, `${item.id}:`);
    return {
      u,
      sim,
      item,
      row: rowReader(item.rows, 1, 'step', item.id, o.diagnose),
      staged: rowReader(item.rows, scenario.stage, 'step', item.id, o.diagnose),
      param,
      cells: cellReader(param, u.team),
    };
  };
  const eachItem = (list: Unit[], fn: (c: ItemCtx, script: ItemScript) => void) => {
    for (const u of list) {
      for (const id of u.items) {
        const item = items.get(id);
        const script = ITEMS[id];
        if (item && script) fn(itemCtx(u, item, script), script);
      }
    }
  };
  for (const team of sim.teams) prepare(team, data, o.diagnose);
  for (const u of sim.units) fillGloves(u);
  eachItem([...sim.units], (c, script) => {
    if (!c.u.owner) script.prepare?.(c);
  });

  // Champions first, then what they hold, then the team-wide effects that build on both.
  const starters = [...sim.units];
  for (const u of starters) u.kit.init?.(u);
  for (const u of starters) {
    for (const id of u.items) {
      const item = items.get(id);
      if (item) addItemStats(u, item.stats);
    }
    applyRole(u, scenario.stage);
  }
  for (const team of sim.teams) applyTraits(sim, team, data, o.diagnose);
  for (const team of sim.teams) applyAugments(sim, team, data, o.diagnose);
  eachItem(starters, (c, script) => script.apply(c));

  // Hand-made adjustments come last so they are exactly what the player typed in.
  for (const id of [0, 1] as const) {
    for (const r of rosters[id]!) {
      const u = sim.teams[id].units.find((x) => x.setupId === r.setup.uid);
      if (!u) continue;
      if (r.setup.bonus) u.add(r.setup.bonus);
      if (r.setup.mana !== undefined) u.startMana = r.setup.mana;
    }
  }
  return sim;
}

/** Lets traits and augments add to the board before anything is calculated. */
function prepare(team: Team, data: GameData, diagnose?: Set<string>): void {
  const run = (id: string, script: TraitScript | AugmentScript | undefined, rows: Rows | undefined, tier: number) => {
    if (!script?.prepare || !rows) return;
    const param = teamParam(team, id, script);
    script.prepare({
      team,
      sim: team.sim,
      tier,
      row: rowReader(rows, tier, id in TRAITS ? 'linear' : 'step', id, diagnose),
      param,
      holders: fighters(team).filter((u) => u.traits.has(id)),
      cells: cellReader(param, team),
    });
  };
  for (const [id, { tier }] of team.traits) {
    if (tier) run(id, TRAITS[id], data.traits.find((t) => t.id === id)?.rows, tier);
  }
  for (const id of team.augments) run(id, AUGMENTS[id], data.augments.find((a) => a.id === id)?.rows, 1);
}

function applyTraits(sim: Sim, team: Team, data: GameData, diagnose?: Set<string>): void {
  for (const [id, { count, tier }] of team.traits) {
    const script = TRAITS[id];
    const trait = data.traits.find((t) => t.id === id);
    if (!tier || !script || !trait) continue;
    const allies = fighters(team);
    const holders = allies.filter((u) => u.traits.has(id));
    const param = teamParam(team, id, script);
    script.apply({
      team,
      foe: team.foe,
      sim,
      trait,
      count,
      tier,
      row: rowReader(trait.rows, tier, 'linear', id, diagnose),
      holders,
      allies,
      param,
      picked: picker(param, script.params, holders),
      cells: cellReader(param, team),
      augment: (id) => {
        const def = team.has(id) ? data.augments.find((a) => a.id === id) : undefined;
        return def ? rowReader(def.rows, 1, 'step', id, diagnose) : null;
      },
    });
  }
}

function applyAugments(sim: Sim, team: Team, data: GameData, diagnose?: Set<string>): void {
  for (const id of team.augments) {
    const augment = data.augments.find((a) => a.id === id);
    const script = augment && augmentScript(augment);
    if (!script) continue;
    const allies = fighters(team);
    const param = teamParam(team, id, script);
    script.apply({
      team,
      foe: team.foe,
      sim,
      augment,
      row: rowReader(augment.rows, 1, 'step', id, diagnose),
      staged: rowReader(augment.rows, sim.stage, 'step', id, diagnose),
      allies,
      param,
      picked: picker(param, script.params, allies),
      cells: cellReader(param, team),
    });
  }
}
