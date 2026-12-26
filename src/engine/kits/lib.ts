import { distance, gap, type Point, pointOf, rowOf, span } from '../hex.ts';
import type { ParamDef } from '../script.ts';
import type { DamageInput } from '../sim.ts';
import type { DamageType, Hit, Unit } from '../unit.ts';

/**
 * How long casting takes, counted from the attack that fills the mana. The export has no cast times. Scripts
 * with times of their own have them from broadcasts of patch 19.2b. The other abilities are only grouped, by the
 * length that TFTraits lists for the current set (https://tftraits.com/cast-timelines/): without a group they use
 * the defaults in `rules.ts`. INSTANT abilities have no animation, so the champion keeps attacking.
 */
export const INSTANT = { windup: 0, time: 0 };
export const QUICK = { windup: 0.2, time: 0.5 };
export const SLOW = { windup: 0.5, time: 1.5 };

/** Shared vocabulary for champion scripts. Amounts can be numbers or formula names. */
type Amount = number | string;
const value = (u: Unit, a: Amount): number => (typeof a === 'number' ? a : u.calc(a));

export function deal(u: Unit, t: Unit, a: Amount, type: DamageType, extra?: Partial<DamageInput>): Hit {
  return u.sim.spell(u, t, value(u, a), type, extra);
}
export const magic = (u: Unit, t: Unit, a: Amount = 'MagicDamageCalc1', extra?: Partial<DamageInput>): Hit =>
  deal(u, t, a, 'magic', extra);
export const physical = (u: Unit, t: Unit, a: Amount = 'PhysicalDamageCalc1', extra?: Partial<DamageInput>): Hit =>
  deal(u, t, a, 'physical', extra);

export const heal = (u: Unit, a: Amount = 'HealthCalc1', t: Unit = u): number => u.sim.heal(u, t, value(u, a));
export const shield = (u: Unit, a: Amount, time: number, t: Unit = u): number => u.sim.shield(u, t, value(u, a), time);
export const stun = (u: Unit, t: Unit, time: number): boolean => u.sim.cc(u, t, 'stun', time);
export const knockup = (u: Unit, t: Unit, time: number): boolean => u.sim.cc(u, t, 'airborne', time);
export const captivate = (u: Unit, t: Unit, time: number): void => u.sim.debuff(u, t, 'captivate', 1, time);

/** Heals a total amount evenly over time. */
export function healOver(u: Unit, total: number, time: number, tick = 0.5, t: Unit = u): void {
  const n = Math.max(1, Math.round(time / tick));
  u.sim.every(tick, () => void u.sim.heal(u, t, total / n), { owner: t, times: n });
}

/** Repeats `fn` every `tick` seconds for `time` seconds while the champion lives. */
export function pulse(u: Unit, time: number, tick: number, fn: (n: number) => void, first = tick): void {
  u.sim.every(tick, (n) => fn(n), { owner: u, times: Math.max(1, Math.round(time / tick)), first });
}

export function maxBy<T>(list: readonly T[], score: (x: T) => number): T | null {
  let best: T | null = null;
  let top = Number.NEGATIVE_INFINITY;
  for (const x of list) {
    const s = score(x);
    if (s > top) {
      top = s;
      best = x;
    }
  }
  return best;
}
export const minBy = <T>(list: readonly T[], score: (x: T) => number): T | null => maxBy(list, (x) => -score(x));

export const totalDealt = (u: Unit): number => u.tally.physical + u.tally.magic + u.tally.true;
export const missing = (u: Unit): number => 1 - Math.min(1, u.hpFrac);
export const lowest = (list: readonly Unit[]): Unit | null => minBy(list, (x) => x.hpFrac);
export const farthest = (u: Unit, list: readonly Unit[]): Unit | null => maxBy(list, (x) => gap(u.pos, x.pos));
/** Closest enemies to a champion, nearest first. */
export const closest = (u: Unit, n: number, list: Unit[] = u.sim.foes(u)): Unit[] =>
  u.sim.byDistance(u.cell, list).slice(0, n);
/** Enemies next to `t`, without `t`. */
export const around = (u: Unit, t: Unit, r = 1): Unit[] => u.sim.foesNear(u, t.cell, r).filter((x) => x !== t);

/** Strongest first: star level, then number of items, then cost. */
export const strength = (u: Unit): number => u.star * 100 + u.items.length * 10 + u.def.cost + u.maxHp / 1e5;
export const isStrongest = (u: Unit): boolean =>
  maxBy(
    u.team.units.filter((x) => x.baseId === u.baseId && !x.summon),
    strength,
  ) === u;

/** Circle on the ground, for replays only. Around a champion it moves with them. */
export function ring(u: Unit, at: number | Point | Unit, r: number, time = 0.4, style = 'magic'): void {
  const who = typeof at === 'object' && 'pos' in at ? at : null;
  const spot = who ? who.pos : typeof at === 'number' ? pointOf(at) : (at as Point);
  u.sim.rec?.area(u.sim, u.team.id, spot, r, time, style, who?.id);
}
/** Beam on the ground, for replays only. */
export function beam(u: Unit, from: Point, to: Point, r = 0.3, time = 0.35, style = 'magic'): void {
  u.sim.rec?.line(u.sim, u.team.id, from, to, r, time, style);
}
/** Point `length` hexes from `from` in the direction of `to`. */
export function toward(from: Point, to: Point, length: number): Point {
  const d = gap(from, to) || 1;
  return { x: from.x + ((to.x - from.x) / d) * length, y: from.y + ((to.y - from.y) / d) * length };
}

export function rotate(d: Point, degrees: number): Point {
  const a = (degrees * Math.PI) / 180;
  return { x: d.x * Math.cos(a) - d.y * Math.sin(a), y: d.x * Math.sin(a) + d.y * Math.cos(a) };
}

/** Center cell that catches the most enemies within `r` hexes, close enough to reach. */
export function bestCluster(u: Unit, r: number, reach = 99, weight: (x: Unit) => number = () => 1): Unit | null {
  const foes = u.sim.foes(u);
  return maxBy(
    foes.filter((x) => distance(u.cell, x.cell) <= reach),
    (x) =>
      foes.reduce((s, y) => s + (distance(x.cell, y.cell) <= r ? weight(y) : 0), 0) - distance(u.cell, x.cell) * 0.01,
  );
}

/**
 * Free cell `min` to `max` steps away that is the farthest from the closest enemy and keeps `t` in attack
 * range. Of equally safe ones the row farthest back wins, then the nearest cell, then chance.
 */
export function safeCell(u: Unit, t: Unit | null, min: number, max: number): number | null {
  const { sim } = u;
  const foes = sim.foes(u);
  const cells = sim.freeCells().filter((c) => {
    const steps = distance(u.cell, c);
    return steps >= min && steps <= max && (!t || sim.reaches(u, t, u.range, c));
  });
  const safety = (c: number) => Math.min(...foes.map((x) => span(c, x.cell)));
  const back = (c: number) => (u.team.id === 0 ? rowOf(c) : -rowOf(c));
  // The factors are far enough apart that the later rules only decide between equals.
  return maxBy(cells, (c) => safety(c) * 1000 + back(c) - span(u.cell, c) / 100);
}

/** Straight line from the champion that hits the most enemies. */
export function bestLine(u: Unit, length: number, halfWidth = 0.55): { aim: Unit; hits: Unit[] } | null {
  let best: { aim: Unit; hits: Unit[] } | null = null;
  for (const aim of u.sim.foes(u)) {
    const hits = u.sim.foesInLine(u, u.pos, aim.pos, length, halfWidth);
    if (!best || hits.length > best.hits.length || (hits.length === best.hits.length && aim === u.target)) {
      best = { aim, hits };
    }
  }
  return best;
}

/**
 * End of the line from the champion that hits the most enemies, out of 36 directions ten degrees apart.
 * Chance decides between equally good ones.
 */
export function bestDirection(u: Unit, length: number, halfWidth: number): Point {
  const ends = Array.from({ length: 36 }, (_, i) => {
    const d = rotate({ x: length, y: 0 }, 10 * i);
    return { x: u.pos.x + d.x, y: u.pos.y + d.y };
  });
  return maxBy(u.sim.rng.shuffle(ends), (end) => u.sim.foesInLine(u, u.pos, end, length, halfWidth).length)!;
}

/** Counter the player can set because it carries over from earlier rounds. */
export const stacksParam = (en: string, zh: string, max = 999, def = 0, step = 1): ParamDef => ({
  key: 'stacks',
  label: { en, zh },
  type: 'number',
  def,
  min: 0,
  max,
  step,
  ...(def === 0 && { hint: { en: 'Counts as 0 until you enter it.', zh: '沒有填就以 0 計算。' } }),
});

/** True when the champion is one of its team's Heartsteel Biases. */
export const isBias = (u: Unit): boolean => Boolean(u.vars.bias);
