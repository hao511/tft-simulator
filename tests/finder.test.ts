import { describe, expect, it } from 'vitest';
import {
  type FinderResult,
  fightsOf,
  findPlacements,
  type Outcome,
  PLAN,
  type Placement,
  type Trial,
  tryOut,
} from '../src/engine/finder.ts';
import { boardCell } from '../src/engine/hex.ts';
import type { Scenario } from '../src/engine/scenario.ts';
import { champion, gameData, placed, scenario } from './helpers.ts';

const tank = champion('Tank', { hp: 2000 }, { role: { cls: 'Tank', dmg: 'Attack', resource: 'Mana' } });
const fighter = champion('Fighter', { range: 1 });
const archer = champion('Archer', { range: 4, ad: 150 });
const brute = champion('Brute', { range: 1, ad: 180 });
const data = gameData({ units: [tank, fighter, archer, brute] });

const board = (): Scenario =>
  scenario(
    [placed('Tank', 0, 3), placed('Fighter', 0, 2), placed('Archer', 3, 0), placed('Archer', 3, 6)],
    [placed('Tank', 0, 1), placed('Fighter', 1, 4), placed('Archer', 3, 3)],
  );

/** Runs a search with made-up fights and returns every trial it asked for. */
function search(s: Scenario, side: 0 | 1, seed: number, won: (t: Trial) => boolean, plan = PLAN) {
  const trials: Trial[] = [];
  const steps = findPlacements(data, s, side, seed, plan);
  let step = steps.next();
  while (!step.done) {
    trials.push(...step.value);
    step = steps.next(step.value.map((t): Outcome => ({ won: won(t), margin: 0 })));
  }
  return { result: step.value, trials };
}
const all = ({ before, found }: FinderResult) => [before, ...found];
const at = (p: Placement, i: number) => `${p[i]!.row}-${p[i]!.col}`;
/** Something like chance, but the same for every run. */
const coin = (t: Trial) => (t.seed * 7919) % 10 < 5;

describe('looking for positions', () => {
  it('finds the hexes that win', () => {
    // The fight is won when the first archer stands in one corner, and more often close to it.
    const luck = (t: Trial) => (t.seed * 7919) % 6 > Math.abs(t.mine[2]!.col - 5) + Math.abs(t.mine[2]!.row - 3);
    const { result } = search(board(), 0, 5, luck);
    expect(at(result.found[0]!.placement, 2)).toBe('3-5');
    expect(result.found[0]!.same.wins).toBeGreaterThan(result.before.same.wins);
    expect(at(result.before.placement, 2)).toBe('3-0');
  });

  it('only suggests boards that are allowed', () => {
    const { trials, result } = search(board(), 0, 1, coin);
    for (const p of [...trials.flatMap((t) => [t.mine, t.theirs]), ...all(result).map((f) => f.placement)]) {
      expect(new Set(p.map((_, i) => at(p, i))).size).toBe(p.length);
      for (const { row, col } of p) expect([row >= 0 && row < 4, col >= 0 && col < 7]).toEqual([true, true]);
    }
  });

  it('also tries champions in rows they usually do not stand in', () => {
    // Most placements keep the tank in front and the archers behind, but not all of them: setups
    // that work because they are unusual have to be tried as well.
    const { trials } = search(board(), 0, 1, coin);
    const own = trials.map((t) => t.mine);
    expect(own.some((p) => p[0]!.row > 1)).toBe(true);
    expect(own.some((p) => p[2]!.row < 2)).toBe(true);
    expect(own.some((p) => p[0]!.row === 0 && p[2]!.row === 3)).toBe(true);
  });

  it('finds a setup that goes against the usual rows', () => {
    // Winning needs the tank in the back row and one archer alone in the front row.
    const luck = (t: Trial) => t.mine[0]!.row === 3 && t.mine[2]!.row === 0;
    const { result } = search(board(), 0, 1, luck);
    expect(result.found.length).toBeGreaterThan(0);
    const best = result.found[0]!.placement;
    expect([best[0]!.row, best[2]!.row]).toEqual([3, 0]);
    expect(result.found[0]!.same.wins).toBe(PLAN.final);
    expect(result.before.same.wins).toBe(0);
  });

  it('repeats itself with the same seed only', () => {
    expect(search(board(), 0, 3, coin)).toEqual(search(board(), 0, 3, coin));
    expect(search(board(), 0, 3, coin).trials).not.toEqual(search(board(), 0, 4, coin).trials);
  });

  it('shows different ideas, each with fresh fights of its own', () => {
    // Everything but the first placement has a chance.
    const s = board();
    const luck = (t: Trial) => coin(t) && at(t.mine, 2) !== '3-0';
    const { result, trials } = search(s, 0, 2, luck);
    expect(result.found).toHaveLength(PLAN.finalists);
    expect(new Set(all(result).map((f) => JSON.stringify(f.placement))).size).toBe(PLAN.finalists + 1);
    expect(new Set(trials.map((t) => t.seed)).size).toBe(trials.length);
    expect(trials).toHaveLength(fightsOf());
    const last = trials.slice(-2 * PLAN.final * (PLAN.finalists + 1));
    for (const f of all(result)) {
      const own = last.filter((t) => t.mine === f.placement);
      const unmoved = own.filter((t) => JSON.stringify(t.theirs) === JSON.stringify(own[0]!.theirs));
      expect([own.length, unmoved.length]).toEqual([2 * PLAN.final, PLAN.final]);
      expect([f.same.n, f.moved.n]).toEqual([PLAN.final, PLAN.final]);
      expect(f.same.wins + f.moved.wins).toBe(own.filter(luck).length);
    }
  });

  it('suggests nothing when the board is as good as it gets', () => {
    const s = board();
    const now = JSON.stringify(s.teams[0].units.map(({ row, col }) => ({ row, col })));
    const { result } = search(s, 0, 1, (t) => JSON.stringify(t.mine) === now);
    expect(result.found).toEqual([]);
    expect(result.before.same.wins).toBe(PLAN.final);
  });

  it('leaves champions beyond the middle alone and keeps off their hexes', () => {
    const s = board();
    // Both have crossed, as in boards that were taken from a running fight.
    Object.assign(s.teams[0].units[1]!, { row: -2, col: 4 });
    Object.assign(s.teams[1].units[1]!, { row: -1, col: 2 });
    const { trials } = search(s, 0, 1, coin);
    for (const { mine, theirs } of trials) {
      expect([at(mine, 1), at(theirs, 1)]).toEqual(['-2-4', '-1-2']);
      const cells = [...mine.map((x) => boardCell(0, x.row, x.col)), ...theirs.map((x) => boardCell(1, x.row, x.col))];
      expect(new Set(cells).size).toBe(cells.length);
    }
  });

  it('copes with very small and very large teams', () => {
    const one = search(scenario([placed('Archer', 3, 3)], [placed('Tank', 0, 3)]), 0, 1, coin);
    expect(one.trials.length).toBeLessThan(fightsOf());
    expect(new Set(one.trials.map((t) => at(t.mine, 0))).size).toBeGreaterThan(7);
    const full = Array.from({ length: 28 }, (_, i) => placed('Tank', Math.floor(i / 7), i % 7));
    const many = search(scenario(full, [placed('Tank', 0, 3)]), 0, 1, coin);
    expect(new Set(many.trials.at(-1)!.mine.map((x) => `${x.row}-${x.col}`)).size).toBe(28);
  });
});

describe('a fight of the search', () => {
  it('counts for the side it is about', () => {
    const s = scenario(
      [placed('Archer', 3, 3)],
      [placed('Tank', 0, 0), placed('Archer', 3, 1), placed('Archer', 3, 5)],
    );
    const lines = s.teams.map((t) => t.units.map(({ row, col }) => ({ row, col })));
    const mine = tryOut(data, s, 0, { mine: lines[0]!, theirs: lines[1]!, seed: 1 });
    const theirs = tryOut(data, s, 1, { mine: lines[1]!, theirs: lines[0]!, seed: 1 });
    expect([mine.won, theirs.won]).toEqual([false, true]);
    expect(theirs.margin).toBeGreaterThan(0);
    expect(mine.margin).toBe(-theirs.margin);
  });

  it('is played where the placement says', () => {
    // The brute wins at close quarters, but not when it has to walk across the arena under fire.
    const s = scenario([placed('Archer', 3, 0)], [placed('Brute', 3, 0)]);
    const far = tryOut(data, s, 0, { mine: [{ row: 3, col: 0 }], theirs: [{ row: 3, col: 0 }], seed: 1 });
    const near = tryOut(data, s, 0, { mine: [{ row: 0, col: 3 }], theirs: [{ row: 0, col: 3 }], seed: 1 });
    expect([far.won, near.won]).toEqual([true, false]);
    // The boards themselves are left as they were.
    expect(s.teams[0].units[0]).toMatchObject({ row: 3, col: 0 });
  });
});
