import { describe, expect, it } from 'vitest';
import {
  augmentFights,
  championFights,
  itemFights,
  type Showcase,
  settingFights,
  traitFights,
} from '../scripts/content.ts';
import type { GameData } from '../src/data/types.ts';
import { AUGMENTS, augmentFidelity } from '../src/engine/effects/augments.ts';
import { TRAITS } from '../src/engine/effects/traits.ts';
import { toBoard } from '../src/engine/hex.ts';
import { heroVariant, kitFor } from '../src/engine/kits/index.ts';
import { type FightResult, fight, summarize } from '../src/engine/results.ts';
import { Rng } from '../src/engine/rng.ts';
import { RULES } from '../src/engine/rules.ts';
import { emptyScenario, type Scenario, type UnitSetup } from '../src/engine/scenario.ts';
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

const live = manifest.latest;
const next = manifest.versions.find((v) => v.channel === 'pbe')?.id;

describe.each([live, next].filter((id) => id !== undefined))('patch %s', (id) => {
  const data = loadPatch(id);
  const all: [string, (data: GameData) => Generator<Showcase>, number][] = [
    ['champion at every star level', championFights, 300],
    ['item', itemFights, 100],
    ['trait at every breakpoint', traitFights, 50],
    ['augment', augmentFights, 200],
    ['setting from one end to the other', settingFights, 100],
  ];

  it.each(all)('runs every %s', (_name, fights, atLeast) => {
    let n = 0;
    for (const { label, scenario } of fights(data)) check(fight(data, scenario, ++n), label);
    expect(n).toBeGreaterThan(atLeast);
  });

  it('changes the fight with every trait at every breakpoint', () => {
    // Their rules live in the scripts of the champions, so there is nothing to switch off here.
    const inKit = TRAITS.DA_EDM19!.apply;
    const idle: string[] = [];
    let n = 0;
    for (const { label, scenario } of traitFights(data)) {
      const trait = label.split(' ')[0]!;
      const script = TRAITS[trait];
      if (!script || script.fidelity === 'noncombat' || script.apply === inKit) continue;
      // Some of them need somebody else on the team.
      const mate = data.units.find((u) => u.shop && u.stats.range > 2 && !u.traits.includes(trait))!;
      scenario.teams[0].units.push(placed(mate.id, 2, 3));
      // Long enough for everything that takes time.
      for (const u of scenario.teams.flatMap((t) => t.units)) u.bonus = { hp: 3000 };
      const highest = script.params?.flatMap((x) => (x.type === 'number' ? [[x.key, x.max ?? 100]] : [])) ?? [];
      const team = scenario.teams[0];
      team.params[trait] = { ...Object.fromEntries(highest), ...team.params[trait] };
      const outcome = () => {
        const r = fight(data, scenario, 1);
        return JSON.stringify([r.time, r.units.map((u) => [u.def, u.hpFrac, u.tally])]);
      };
      const active = outcome();
      const { prepare: _, ...rest } = script;
      TRAITS[trait] = { ...rest, apply: () => {} };
      try {
        if (active === outcome()) idle.push(label);
      } finally {
        TRAITS[trait] = script;
      }
      n++;
    }
    expect(idle).toEqual([]);
    expect(n).toBeGreaterThan(50);
  });

  it('changes the fight with every augment that has a script', () => {
    const shop = data.units.filter((u) => u.shop);
    const some = (cost: number, cls = '') =>
      (shop.find((u) => u.cost === cost && u.role?.cls === cls) ?? shop.find((u) => u.cost === cost))!.id;
    const holding = (id: string, row: number, col: number, ...items: string[]) => placed(id, row, col, { items });
    const emblem = data.items.find((i) => i.kind === 'emblem')!.id;
    // Between them, these meet the condition of every augment that is not tied to a trait.
    const boards: UnitSetup[][] = [
      [
        holding(some(2, 'Tank'), 0, 3, 'DA_SteadfastHeart', 'DA_GargoyleStoneplate', 'DA_ProtectorsVow'),
        holding(some(3, 'Tank'), 1, 3, 'DA_SpiritVisage', 'DA_Artifact_MogulsMail', 'DA_HandOfJustice'),
        holding(some(3, 'Marksman'), 3, 1, 'DA_Deathblade', 'DA_HextechGunblade', 'DA_Artifact_InfinityForce'),
        holding(some(3, 'Caster'), 3, 5, 'DA_RabadonsDeathcap', 'DA_ArchangelsStaff', emblem),
        holding(
          some(1, 'Marksman'),
          3,
          6,
          ...['BFSword', 'NeedlesslyLargeRod', 'GiantsBelt'].map((x) => `DA_Component_${x}`),
        ),
        holding(some(1, 'Caster'), 3, 0, 'DA_Component_Spatula'),
      ],
      [
        placed(some(5), 3, 6),
        holding(some(4, 'Tank'), 0, 3, 'DA_SpiritVisage'),
        placed(some(4, 'Tank'), 0, 4),
        placed(some(3, 'Fighter'), 1, 0),
        placed(some(3, 'Fighter'), 2, 0),
      ],
      [placed(some(4, 'Marksman'), 3, 3, { star: 3 })],
    ];
    const pair = ['DA_Kaisa19', 'DA_Evelynn19'].map((id, i) => placed(id, 3 - i * 3, 3));
    const sturdy = (units: UnitSetup[]) => units.map((u) => ({ ...u, bonus: { hp: 8000 } }));
    const idle: string[] = [];
    for (const a of data.augments) {
      const script = AUGMENTS[a.id];
      if (!script || script.fidelity === 'noncombat') continue;
      const own = shop.filter((u) => a.traits.some((t) => u.traits.includes(t)));
      const crew = (n: number) => own.slice(0, n).map((u, i) => placed(u.id, i % 2 ? 3 : 0, i));
      // All of the bands at once for whoever counts them, few members and many for the rest.
      const bands = ['DA_KDA19', 'DA_Heartsteel19'].flatMap((t) =>
        shop.filter((u) => u.traits.includes(t)).slice(0, 4),
      );
      const mixed = bands.map((u, i) => placed(u.id, Math.floor(i / 4), i % 4));
      // Once so that somebody dies early, once long enough for everything that takes time.
      const tries = [crew(3), crew(7), ...boards, pair, mixed].flatMap((x) => [x, sturdy(x)]);
      const changes = tries.some((units) => {
        if (!units.length) return false;
        const s = emptyScenario();
        Object.assign(s, { stage: 4 });
        Object.assign(s.teams[0], { units, health: 60, level: 8, params: { [a.id]: { stacks: 100 } } });
        s.teams[1].units = [0, 2, 4, 6].map((c) => ({
          ...placed(some(2, c % 4 ? 'Fighter' : 'Tank'), 0, c),
          uid: `f${c}`,
        }));
        for (const u of s.teams[1].units) if (units[0]!.bonus) u.bonus = { hp: 4000 };
        const outcome = () => {
          const sim = createSim(data, s, { seed: 1 });
          sim.start();
          const before = sim.teams[0].units.map((u) => [u.def.id, u.maxHp, u.adRatio, u.ap, u.bonusAs, u.armor, u.s]);
          sim.run();
          return JSON.stringify([before, sim.t, sim.units.map((u) => [u.def.id, u.hpFrac, u.tally])]);
        };
        const without = outcome();
        s.teams[0].augments = [a.id];
        return without !== outcome();
      });
      if (!changes) idle.push(a.id);
    }
    expect(idle).toEqual([]);
  });

  it('puts allies that come with something on the same hexes for both sides', () => {
    let n = 0;
    for (const [, fights] of all) {
      for (const { label, scenario } of fights(data)) {
        const [team] = scenario.teams;
        const sim = createSim(data, { ...scenario, teams: [team, structuredClone(team)] }, { seed: 1 });
        const [own, foe] = sim.teams.map((t) =>
          t.units.filter((u) => u.summon).map((u) => ({ id: u.def.id, ...toBoard(t.id, u.cell) })),
        );
        expect(foe, label).toEqual(own);
        n += own!.length;
      }
    }
    expect(n).toBeGreaterThan(10);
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

  it('marks hero augments like the ability they swap in', () => {
    for (const a of data.augments) {
      const hero = heroVariant(a.id, data);
      const unit = hero && (hero.def ?? data.units.find((u) => u.id === hero.unit));
      if (unit) expect(augmentFidelity(a), a.id).toBe(kitFor(unit, hero.variant).fidelity ?? 'full');
    }
  });
});
