import { describe, expect, it } from 'vitest';
import type { GameData, UnitDef } from '../src/data/types.ts';
import { augmentScript } from '../src/engine/effects/augments.ts';
import { ITEMS } from '../src/engine/effects/items.ts';
import { TRAITS } from '../src/engine/effects/traits.ts';
import { kitFor } from '../src/engine/kits/index.ts';
import { type FightResult, fight, summarize } from '../src/engine/results.ts';
import { Rng } from '../src/engine/rng.ts';
import { thresholds } from '../src/engine/roster.ts';
import { RULES } from '../src/engine/rules.ts';
import { emptyScenario, type Scenario, type TeamSetup, type UnitSetup } from '../src/engine/scenario.ts';
import type { ParamDef, ParamValue } from '../src/engine/script.ts';
import { createSim } from '../src/engine/setup.ts';
import { loadPatch, manifest, placed } from './helpers.ts';

/**
 * Runs everything the game has through real fights. These tests do not look at balance, so they
 * hold for every patch: nothing may crash, hang or produce numbers that make no sense.
 */

const check = (r: FightResult, label: string): void => {
  expect(r.time, label).toBeGreaterThan(0);
  expect(r.time, label).toBeLessThanOrEqual(RULES.endAt + 0.1);
  for (const u of r.units) {
    const { by, ...sums } = u.tally;
    for (const [k, v] of [...Object.entries(sums), ...Object.entries(by)]) {
      if (!Number.isFinite(v) || v < 0) expect.fail(`${label}: ${u.def} has ${k} = ${v}`);
    }
    if (!Number.isFinite(u.hpFrac)) expect.fail(`${label}: ${u.def} has no valid health`);
  }
};

const cost = (data: GameData, n: number) => data.units.filter((u) => u.shop && u.cost === n);
const byClass = (data: GameData, cls: string) =>
  data.units.find((u) => u.shop && u.role?.cls === cls && u.role.resource === 'Mana' && u.cost === 2) ??
  data.units.find((u) => u.shop && u.role?.cls === cls)!;

/** An ordinary board: front line, damage dealers, a few items. */
function opponents(data: GameData): UnitSetup[] {
  const tank = byClass(data, 'Tank');
  const items = data.items.filter((i) => i.kind === 'craftable').map((i) => i.id);
  return [
    placed(tank.id, 0, 2, { items: items.slice(0, 1) }),
    placed(tank.id, 0, 4),
    placed(byClass(data, 'Fighter').id, 1, 3),
    placed(byClass(data, 'Marksman').id, 3, 0, { items: items.slice(1, 3) }),
    placed(byClass(data, 'Caster').id, 3, 6),
  ];
}
function versus(data: GameData, own: UnitSetup[], more: Partial<TeamSetup> = {}): Scenario {
  const s = emptyScenario();
  Object.assign(s.teams[0], { units: own, ...more });
  s.teams[1].units = opponents(data);
  return s;
}
const lineUp = (units: UnitDef[], more: Partial<UnitSetup> = {}): UnitSetup[] =>
  units.map((u, i) => placed(u.id, u.stats.range > 2 ? 3 - (i % 2) : i % 2, (i * 2 + 1) % 7, more)).filter(distinct());
function distinct() {
  const seen = new Set<string>();
  return (u: UnitSetup) => {
    for (let i = 0; seen.has(`${u.row}:${u.col}`) && i < 28; i++) {
      u.col = (u.col + 1) % 7;
      if (u.col === 0) u.row = (u.row + 1) % 4;
    }
    seen.add(`${u.row}:${u.col}`);
    return true;
  };
}

/** Values worth trying for a setting: both ends and everything in a list. */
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

const live = manifest.latest;
const next = manifest.versions.find((v) => v.channel === 'pbe')?.id;

describe.each([live, next].filter((id) => id !== undefined))('patch %s', (id) => {
  const data = loadPatch(id);

  it('runs every champion at every star level', () => {
    for (const u of data.units.filter((x) => x.role)) {
      const forms = ['', ...Object.keys(u.variants)];
      for (const variant of forms) {
        for (const star of variant ? [2] : [1, 2, 3, 4]) {
          const params = variant ? { params: { variant } } : {};
          const s = versus(data, [placed(u.id, u.stats.range > 2 ? 3 : 0, 3, { star, ...params })]);
          check(fight(data, s, star), `${u.id} ${variant} ${star}*`);
        }
      }
    }
  });

  it('runs every item on different kinds of champions', () => {
    const holders = ['Marksman', 'Caster', 'Tank'].map((c) => byClass(data, c));
    for (const i of data.items) {
      const own = holders.map((h, n) => placed(h.id, n === 2 ? 0 : 3, n * 2, { items: [i.id] }));
      check(fight(data, versus(data, own), 7), i.id);
    }
  });

  it('runs every trait at every breakpoint', () => {
    for (const t of data.traits) {
      const units = lineUp(data.units.filter((u) => u.shop && u.traits.includes(t.id)).slice(0, 9));
      if (!units.length) continue;
      const { mins, prismatic } = thresholds(t);
      for (const [n, min] of mins.entries()) {
        const last = prismatic && n === mins.length - 1;
        for (const done of last ? [false, true] : [false]) {
          const s = versus(data, units, {
            level: 10,
            traitBonus: { [t.id]: Math.max(0, min - units.length) },
            params: { [t.id]: { prismatic: done } },
          });
          check(fight(data, s, 3), `${t.id} ${min}${done ? ' prismatic' : ''}`);
        }
      }
    }
  });

  it('runs every augment', () => {
    const regulars = [byClass(data, 'Tank'), byClass(data, 'Marksman'), byClass(data, 'Caster')];
    for (const a of data.augments) {
      const hero = data.units.find((u) => a.id.startsWith(`${u.id}_`));
      const kin = data.units.filter((u) => u.shop && a.traits.some((t) => u.traits.includes(t))).slice(0, 5);
      const own = lineUp([...new Set([...(hero?.role ? [hero] : []), ...kin, ...regulars])]);
      check(fight(data, versus(data, own, { augments: [a.id] }), 5), a.id);
    }
  });

  it('accepts every setting from one end to the other', () => {
    const tank = byClass(data, 'Tank');
    const run = (
      p: ParamDef,
      own: UnitSetup[],
      apply: (v: ParamValue) => Partial<TeamSetup> | undefined,
      name: string,
    ) => {
      for (const v of samples(
        p,
        data,
        own.map((u) => u.uid),
      )) {
        const more = apply(v);
        check(fight(data, versus(data, own, more), 11), `${name} ${p.key}=${JSON.stringify(v)}`);
      }
    };
    for (const u of data.units.filter((x) => x.role)) {
      for (const p of kitFor(u).params ?? []) {
        const own = [placed(u.id, 0, 3)];
        run(
          p,
          own,
          (v) => {
            own[0]!.params = { [p.key]: v };
            return {};
          },
          u.id,
        );
      }
    }
    for (const i of data.items) {
      for (const p of ITEMS[i.id]?.params ?? []) {
        const own = [placed(tank.id, 0, 3, { items: [i.id] })];
        run(
          p,
          own,
          (v) => {
            own[0]!.params = { [`${i.id}:${p.key}`]: v };
            return {};
          },
          i.id,
        );
      }
    }
    for (const t of data.traits) {
      const units = lineUp(data.units.filter((u) => u.shop && u.traits.includes(t.id)).slice(0, 9));
      for (const p of TRAITS[t.id]?.params ?? []) {
        run(p, units, (v) => ({ traitBonus: { [t.id]: 5 }, params: { [t.id]: { [p.key]: v } } }), t.id);
      }
    }
    for (const a of data.augments) {
      const kin = data.units.filter((u) => u.shop && a.traits.some((t) => u.traits.includes(t))).slice(0, 6);
      const own = lineUp([...new Set([...kin, tank, ...cost(data, 4).slice(0, 2)])]);
      for (const p of augmentScript(a)?.params ?? []) {
        run(p, own, (v) => ({ augments: [a.id], params: { [a.id]: { [p.key]: v } } }), a.id);
      }
    }
  });
});

describe('random boards', () => {
  const data = loadPatch();
  const shop = data.units.filter((u) => u.shop);
  const items = data.items.filter((i) => i.kind !== 'consumable');

  const random = (rng: Rng): Scenario => {
    const s = emptyScenario();
    s.stage = 1 + rng.int(7);
    for (const team of s.teams) {
      const cells = rng.shuffle(Array.from({ length: 28 }, (_, i) => i));
      team.level = 1 + rng.int(11);
      team.gold = rng.int(100);
      team.augments = Array.from({ length: rng.int(5) }, () => rng.pick(data.augments)!.id);
      team.units = Array.from({ length: 1 + rng.int(11) }, (_, i) =>
        placed(rng.pick(shop)!.id, Math.floor(cells[i]! / 7), cells[i]! % 7, {
          star: 1 + rng.int(4),
          items: Array.from({ length: rng.int(4) }, () => rng.pick(items)!.id),
        }),
      );
    }
    return s;
  };

  it('fight without surprises', () => {
    for (let seed = 1; seed <= 150; seed++) check(fight(data, random(new Rng(seed)), seed), `board ${seed}`);
  });

  it('repeat exactly with the same seed, recorded or not', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = random(new Rng(seed));
      const first = fight(data, s, seed);
      expect(fight(data, s, seed)).toEqual(first);
      const sim = createSim(data, s, { seed, record: true });
      sim.run();
      expect(summarize(sim, seed)).toEqual(first);
    }
  });

  it('do not change the scenario they run on', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = random(new Rng(seed));
      const before = JSON.stringify(s);
      fight(data, s, seed);
      expect(JSON.stringify(s)).toBe(before);
    }
  });
});
