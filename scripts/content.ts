import type { GameData, UnitDef } from '../src/data/types.ts';
import { augmentScript } from '../src/engine/effects/augments.ts';
import { ITEMS } from '../src/engine/effects/items.ts';
import { TRAITS } from '../src/engine/effects/traits.ts';
import { kitFor } from '../src/engine/kits/index.ts';
import { thresholds } from '../src/engine/roster.ts';
import { emptyScenario, type Scenario, type TeamSetup, type UnitSetup } from '../src/engine/scenario.ts';
import type { ParamDef, ParamValue } from '../src/engine/script.ts';

/**
 * Fights that show everything the game has: champions at every star level, items, traits at every
 * breakpoint, augments and settings. The tests make sure that none of them breaks, the coverage
 * report looks for scripts that no longer match the data. Nothing here depends on a patch.
 */
export interface Showcase {
  label: string;
  scenario: Scenario;
}

const put = (id: string, row: number, col: number, more: Partial<UnitSetup> = {}): UnitSetup => ({
  uid: `${id}:${row}:${col}`,
  id,
  star: 2,
  row,
  col,
  items: [],
  ...more,
});

const byClass = (data: GameData, cls: string): UnitDef =>
  data.units.find((u) => u.shop && u.role?.cls === cls && u.role.resource === 'Mana' && u.cost === 2) ??
  data.units.find((u) => u.shop && u.role?.cls === cls)!;

/** An ordinary board: front line, damage dealers, a few items. */
function opponents(data: GameData): UnitSetup[] {
  const tank = byClass(data, 'Tank');
  const items = data.items.filter((i) => i.kind === 'craftable').map((i) => i.id);
  return [
    put(tank.id, 0, 2, { items: items.slice(0, 1) }),
    put(tank.id, 0, 4),
    put(byClass(data, 'Fighter').id, 1, 3),
    put(byClass(data, 'Marksman').id, 3, 0, { items: items.slice(1, 3) }),
    put(byClass(data, 'Caster').id, 3, 6),
  ];
}

function versus(data: GameData, own: UnitSetup[], more: Partial<TeamSetup> = {}): Scenario {
  const s = emptyScenario();
  Object.assign(s.teams[0], { units: structuredClone(own), ...more });
  s.teams[1].units = opponents(data).map((u) => ({ ...u, uid: `foe:${u.uid}` }));
  return s;
}

/** Places champions next to each other, melee ones in front. */
function lineUp(units: UnitDef[]): UnitSetup[] {
  const taken = new Set<number>();
  return [...new Set(units)].map((u, i) => {
    let cell = (u.stats.range > 2 ? 21 : 0) + ((i * 2 + 1) % 7);
    while (taken.has(cell)) cell = (cell + 1) % 28;
    taken.add(cell);
    return put(u.id, Math.floor(cell / 7), cell % 7);
  });
}

const members = (data: GameData, traits: string[], n: number): UnitDef[] =>
  data.units.filter((u) => u.shop && traits.some((t) => u.traits.includes(t))).slice(0, n);

const fighters = (data: GameData): UnitDef[] => data.units.filter((u) => u.role);
const alone = (u: UnitDef, more: Partial<UnitSetup> = {}): UnitSetup[] => [
  put(u.id, u.stats.range > 2 ? 3 : 0, 3, more),
];

export function* championFights(data: GameData): Generator<Showcase> {
  for (const u of fighters(data)) {
    for (const star of [1, 2, 3, 4]) {
      yield { label: `${u.id} ${star}*`, scenario: versus(data, alone(u, { star })) };
    }
    for (const variant of Object.keys(u.variants)) {
      yield { label: `${u.id} as ${variant}`, scenario: versus(data, alone(u, { params: { variant } })) };
    }
  }
}

export function* itemFights(data: GameData): Generator<Showcase> {
  const holders = ['Marksman', 'Tank', 'Caster'].map((c) => byClass(data, c));
  for (const i of data.items) {
    const own = lineUp(holders).map((u) => ({ ...u, items: [i.id] }));
    yield { label: i.id, scenario: versus(data, own) };
  }
}

export function* traitFights(data: GameData): Generator<Showcase> {
  for (const t of data.traits) {
    const units = lineUp(members(data, [t.id], 9));
    if (!units.length) continue;
    const { mins, prismatic } = thresholds(t);
    for (const [n, min] of mins.entries()) {
      for (const done of prismatic && n === mins.length - 1 ? [false, true] : [false]) {
        const traitBonus = { [t.id]: Math.max(0, min - units.length) };
        yield {
          label: `${t.id} ${min}${done ? ' prismatic' : ''}`,
          scenario: versus(data, units, { level: 10, traitBonus, params: { [t.id]: { prismatic: done } } }),
        };
      }
    }
  }
}

export function* augmentFights(data: GameData): Generator<Showcase> {
  const regulars = [byClass(data, 'Tank'), byClass(data, 'Marksman'), byClass(data, 'Caster')];
  for (const a of data.augments) {
    const hero = fighters(data).filter((u) => a.id.startsWith(`${u.id}_`));
    const own = lineUp([...hero.slice(0, 1), ...members(data, a.traits, 5), ...regulars]);
    yield { label: a.id, scenario: versus(data, own, { augments: [a.id] }) };
  }
}

/** Values worth trying: both ends, everything in a list, and one that is far too large. */
function samples(p: ParamDef, data: GameData, uids: string[]): ParamValue[] {
  switch (p.type) {
    case 'number':
      return [p.min ?? 0, p.max ?? 100, 1e9];
    case 'toggle':
      return [true, false];
    case 'select':
      return (p.options ?? []).map((o) => o.value);
    case 'trait':
      return data.traits.slice(0, 3).map((t) => t.id);
    case 'cells':
      return [[0], Array.from({ length: p.count ?? 28 }, (_, i) => 27 - i)];
    case 'champions':
      return [uids.slice(0, 1), uids];
  }
}

export function* settingFights(data: GameData): Generator<Showcase> {
  const tank = byClass(data, 'Tank');
  function* each(owner: string, defs: ParamDef[] | undefined, own: UnitSetup[], make: Maker): Generator<Showcase> {
    for (const p of defs ?? []) {
      const uids = own.map((u) => u.uid);
      for (const v of samples(p, data, uids)) {
        yield { label: `${owner} ${p.key}=${JSON.stringify(v)}`, scenario: make(p.key, v) };
      }
    }
  }
  type Maker = (key: string, v: ParamValue) => Scenario;

  for (const u of fighters(data)) {
    yield* each(u.id, kitFor(u).params, alone(u), (key, v) => versus(data, alone(u, { params: { [key]: v } })));
  }
  for (const i of data.items) {
    const holder = (params: Record<string, ParamValue>) => alone(tank, { items: [i.id], params });
    yield* each(i.id, ITEMS[i.id]?.params, holder({}), (key, v) => versus(data, holder({ [`${i.id}:${key}`]: v })));
  }
  for (const t of data.traits) {
    const own = lineUp(members(data, [t.id], 9));
    yield* each(t.id, TRAITS[t.id]?.params, own, (key, v) =>
      versus(data, own, { traitBonus: { [t.id]: 5 }, params: { [t.id]: { [key]: v } } }),
    );
  }
  const strong = data.units.filter((u) => u.shop && u.cost === 4).slice(0, 2);
  for (const a of data.augments) {
    const own = lineUp([...members(data, a.traits, 6), tank, ...strong]);
    yield* each(a.id, augmentScript(a)?.params, own, (key, v) =>
      versus(data, own, { augments: [a.id], params: { [a.id]: { [key]: v } } }),
    );
  }
}
