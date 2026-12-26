import type { CompUnit } from '../data/comps.ts';
import type { GameData, ItemDef, UnitDef } from '../data/types.ts';
import { emptyTeam, type Scenario } from '../engine/scenario.ts';
import { arrange, type CompList, teamTraits } from '../state/comps.ts';
import { type Side, setTeam } from '../state/edit.ts';

/**
 * Boards to try the simulator with. They are strong comps of the patch. While there are none, as
 * in the first hours of a new set, believable ones are built out of whatever the set offers.
 */

const roll = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const isTank = (u: UnitDef): boolean => u.role?.cls === 'Tank' || (u.role?.cls === 'Fighter' && u.stats.range <= 1);

/** Sum of reached breakpoints, which is what a player tries to maximize. */
function synergy(units: UnitDef[], data: GameData): number {
  const team = {
    ...emptyTeam(),
    units: units.map((u) => ({ uid: u.id, id: u.id, star: 1, row: 0, col: 0, items: [] })),
  };
  return teamTraits(team, data).reduce(
    (s, t) => s + (t.trait.unique ? 0.3 : t.tier * 1.5) + (t.tier ? 0 : 0.1 * t.count),
    0,
  );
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

function invent(data: GameData, size: number): CompUnit[] {
  const units = pickUnits(data, size);
  const byWorth = [...units].sort((a, b) => b.cost - a.cost);
  const holders = [byWorth.find((u) => !isTank(u)), byWorth.find(isTank), byWorth.filter((u) => !isTank(u))[1]];
  return units.map((u) => ({
    id: u.id,
    star: u.cost >= 5 ? 1 : 2,
    items: holders.includes(u) ? pickItems(data, u, 3) : [],
  }));
}

/** Fills one side with a random board, and not with the one it already has. */
export function randomTeam(data: GameData, { comps }: CompList, s: Scenario, side: Side): void {
  const team = s.teams[side];
  const ids = (units: { id: string }[]) =>
    units
      .map((u) => u.id)
      .sort()
      .join();
  const others = comps.filter((c) => ids(c.units) !== ids(team.units));
  const units = others.length ? roll(others).units : invent(data, Math.max(3, Math.min(10, team.level)));
  setTeam(s, side, { units: arrange(units, data) }, data);
}

/** Two boards that give a close fight. */
export function exampleScenario(data: GameData, list: CompList, from: Scenario): Scenario {
  const s = structuredClone(from);
  if (list.matches.length) {
    const match = roll(list.matches);
    const first = roll([0, 1] as const);
    setTeam(s, 0, { units: arrange(match[first]!.units, data) }, data);
    setTeam(s, 1, { units: arrange(match[1 - first]!.units, data) }, data);
  } else {
    randomTeam(data, list, s, 0);
    randomTeam(data, list, s, 1);
  }
  return s;
}
