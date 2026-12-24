import type { GameData, ItemDef, UnitDef } from '../data/types.ts';
import { TRAITS } from '../engine/effects/traits.ts';
import { countTraits, resolveTeam } from '../engine/roster.ts';
import type { Scenario, TeamSetup } from '../engine/scenario.ts';
import { addUnit, type Side } from '../state/edit.ts';

/** Builds believable boards out of whatever the current set offers, so it never goes out of date. */

const roll = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const isTank = (u: UnitDef): boolean => u.role?.cls === 'Tank' || (u.role?.cls === 'Fighter' && u.stats.range <= 1);

/** Sum of reached breakpoints, which is what a player tries to maximize. */
function synergy(units: UnitDef[], data: GameData): number {
  const team = {
    units: units.map((u) => ({ uid: u.id, id: u.id, star: 1, row: 0, col: 0, items: [] })),
    augments: [],
    traitBonus: {},
    params: {},
  } as unknown as TeamSetup;
  const counted = countTraits(team, resolveTeam(team, data), data, (id) => TRAITS[id]?.count);
  return counted.reduce((s, t) => s + (t.trait.unique ? 0.3 : t.tier * 1.5) + (t.tier ? 0 : 0.1 * t.count), 0);
}

function pickUnits(data: GameData, size: number): UnitDef[] {
  const shop = data.units.filter((u) => u.shop && !u.unlock && u.role);
  const cores = data.traits.filter((t) => !t.unique && shop.filter((u) => u.traits.includes(t.id)).length >= 4);
  const core = roll(cores.length ? cores : data.traits);
  const members = shop.filter((u) => u.traits.includes(core.id)).sort(() => Math.random() - 0.5);
  const mins = core.tiers.map((x) => x.min).filter((m) => m <= Math.min(size - 2, members.length));
  const out = members.slice(0, mins.length ? roll(mins) : 2);
  while (out.length < size) {
    const needTank = out.filter(isTank).length < size / 2 - 1;
    const pool = shop.filter((u) => !out.includes(u) && (!needTank || isTank(u)));
    let best: UnitDef | undefined;
    let top = Number.NEGATIVE_INFINITY;
    for (const u of pool) {
      const score = synergy([...out, u], data) + u.cost * 0.12 + Math.random() * 0.5;
      if (score > top) [best, top] = [u, score];
    }
    if (!best) break;
    out.push(best);
  }
  return out;
}

function pickItems(data: GameData, u: UnitDef, n: number): string[] {
  const wanted = isTank(u) ? 'Tank' : u.role?.cls === 'Caster' || u.role?.dmg === 'Magic' ? 'Magic' : 'Attack';
  const fits = (i: ItemDef) =>
    i.kind === 'craftable' && !i.trait && i.tags.includes(`Category.${wanted}`) && Object.keys(i.stats).length > 0;
  const pool = data.items.filter(fits).sort(() => Math.random() - 0.5);
  return pool.slice(0, n).map((i) => i.id);
}

/** Fills one side with a random board. */
export function randomTeam(data: GameData, s: Scenario, side: Side): void {
  const team = s.teams[side];
  team.units = [];
  team.augments = [];
  team.params = {};
  team.traitBonus = {};
  const units = pickUnits(data, Math.max(3, Math.min(10, team.level)));
  const byWorth = [...units].sort((a, b) => b.cost - a.cost);
  const holders = [byWorth.find((u) => !isTank(u)), byWorth.find(isTank), byWorth.filter((u) => !isTank(u))[1]].filter(
    (u) => u !== undefined,
  );
  for (const u of units.sort((a, b) => Number(isTank(b)) - Number(isTank(a)) || b.cost - a.cost)) {
    addUnit(s, u, side, null);
    const placed = team.units[team.units.length - 1];
    if (placed && holders.includes(u)) placed.items = pickItems(data, u, 3);
  }
}

/** Two boards to try the simulator with. */
export function exampleScenario(data: GameData, from: Scenario): Scenario {
  const s = structuredClone(from);
  randomTeam(data, s, 0);
  randomTeam(data, s, 1);
  return s;
}
