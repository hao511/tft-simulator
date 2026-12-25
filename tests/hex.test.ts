import { describe, expect, it } from 'vitest';
import {
  BY_DISTANCE,
  boardCell,
  CELLS,
  cellAt,
  cellNear,
  direction,
  distance,
  distanceToRay,
  gap,
  NEIGHBORS,
  nextStep,
  pointOf,
  quickestGoals,
  span,
  toBoard,
} from '../src/engine/hex.ts';

const cells = Array.from({ length: CELLS }, (_, i) => i);
/** Where a cell ends up when the arena is turned by 180 degrees, so that the sides swap places. */
const turn = (c: number): number => CELLS - 1 - c;

describe('hex grid', () => {
  it('measures distance symmetrically and in single steps', () => {
    for (const a of cells) {
      expect(distance(a, a)).toBe(0);
      for (const b of cells) {
        expect(distance(a, b)).toBe(distance(b, a));
        for (const n of NEIGHBORS[b]!) expect(Math.abs(distance(a, b) - distance(a, n))).toBeLessThanOrEqual(1);
      }
    }
  });

  it('knows that the two halves of the arena are eight rows apart at most', () => {
    expect(distance(cellAt(0, 0), cellAt(7, 0))).toBe(7);
    expect(distance(cellAt(0, 0), cellAt(0, 6))).toBe(6);
    expect(distance(cellAt(3, 3), cellAt(4, 3))).toBe(1);
  });

  it('gives inner cells six neighbors one hex width away', () => {
    const inner = cellAt(3, 3);
    expect(NEIGHBORS[inner]).toHaveLength(6);
    for (const n of NEIGHBORS[inner]!) expect(gap(pointOf(inner), pointOf(n))).toBeCloseTo(1);
  });

  it('lists every cell by distance', () => {
    for (const a of cells) {
      const list = BY_DISTANCE[a]!;
      expect(new Set(list).size).toBe(CELLS);
      for (let i = 1; i < list.length; i++) {
        expect(distance(a, list[i]!)).toBeGreaterThanOrEqual(distance(a, list[i - 1]!));
      }
    }
  });

  it('turns board positions into arena cells and back', () => {
    const seen = new Set<number>();
    for (const team of [0, 1] as const) {
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 7; col++) {
          const cell = boardCell(team, row, col);
          expect(toBoard(team, cell)).toEqual({ row, col });
          seen.add(cell);
        }
      }
    }
    expect(seen.size).toBe(CELLS);
    // Both front rows meet in the middle, and the opponent's board is turned by 180 degrees.
    expect(boardCell(0, 0, 0)).toBe(cellAt(4, 0));
    expect(boardCell(1, 0, 0)).toBe(cellAt(3, 6));
  });

  it('looks the same from both sides', () => {
    // Not even the last digit may differ, or it would decide who is the closest.
    const beam = (from: number, to: number, x: number) =>
      distanceToRay(pointOf(x), pointOf(from), direction(pointOf(from), pointOf(to)), 9);
    for (const a of cells) {
      for (const n of NEIGHBORS[a]!) expect(gap(pointOf(a), pointOf(n))).toBe(1);
      for (const b of cells) {
        expect(gap(pointOf(turn(a)), pointOf(turn(b)))).toBe(gap(pointOf(a), pointOf(b)));
        const x = (a * 5 + b * 3) % CELLS;
        if (a !== b) expect(beam(turn(a), turn(b), turn(x))).toBe(beam(a, b, x));
      }
    }
  });

  it('finds the closest cell to a point', () => {
    for (const c of cells) {
      const p = pointOf(c);
      expect(cellNear({ x: p.x + 0.2, y: p.y - 0.2 })).toBe(c);
    }
  });

  it('measures the distance to a beam of limited length', () => {
    const from = { x: 0, y: 0 };
    const right = { x: 1, y: 0 };
    expect(distanceToRay({ x: 2, y: 1 }, from, right, 5)).toBeCloseTo(1);
    expect(distanceToRay({ x: 7, y: 0 }, from, right, 5)).toBeCloseTo(2);
    expect(distanceToRay({ x: -3, y: 0 }, from, right, 5)).toBeCloseTo(3);
  });
});

describe('path finding', () => {
  const walk = (start: number, goal: number, reach: number, walls: Set<number>): number[] => {
    const path = [start];
    while (span(path.at(-1)!, goal) > reach && path.length < 50) {
      const step = nextStep(path.at(-1)!, goal, reach, (c) => walls.has(c) || c === goal);
      if (step < 0) return [];
      path.push(step);
    }
    return path;
  };

  it('takes a shortest path and stops in range', () => {
    const start = cellAt(7, 0);
    const goal = cellAt(0, 3);
    expect(walk(start, goal, 1, new Set())).toHaveLength(distance(start, goal));
    expect(walk(start, goal, 4, new Set())).toHaveLength(distance(start, goal) - 3);
  });

  it('walks around obstacles', () => {
    const wall = new Set([0, 1, 2, 3, 4, 5].map((c) => cellAt(4, c)));
    const path = walk(cellAt(6, 0), cellAt(2, 0), 1, wall);
    expect(path).toContain(cellAt(4, 6));
    expect(path.some((c) => wall.has(c))).toBe(false);
  });

  it('knows which goals are in range after the fewest steps', () => {
    const goals = [cellAt(2, 0), cellAt(6, 6), cellAt(2, 6), cellAt(0, 0)];
    const start = cellAt(6, 0);
    const quickest = (range: number, walls: Set<number>) => quickestGoals(start, goals, range, (c) => walls.has(c));
    expect(quickest(1, new Set())).toEqual([0]);
    expect(quickest(6, new Set())).toEqual([0, 1, 3]);
    // Behind this wall the closest one is the farthest on foot.
    expect(quickest(1, new Set([0, 1, 2, 3, 4, 5].map((c) => cellAt(4, c))))).toEqual([1]);
    expect(quickest(1, new Set(NEIGHBORS[start]!))).toEqual([]);
  });

  it('leaves nothing but the order of the first steps to decide between equally short paths', () => {
    const walls = new Set([cellAt(2, 3), cellAt(3, 2), cellAt(3, 4), cellAt(4, 3), cellAt(5, 1), cellAt(5, 5)]);
    const blocked = (c: number) => walls.has(c);
    for (const start of cells) {
      for (const goal of cells) {
        for (const range of [1, 4]) {
          if (span(start, goal) <= range) continue;
          const first = NEIGHBORS[start]!;
          const step = nextStep(start, goal, range, blocked, first);
          const turned = nextStep(turn(start), turn(goal), range, (c) => blocked(turn(c)), first.map(turn));
          expect(turned).toBe(step < 0 ? step : turn(step));
        }
      }
    }
  });

  it('gives up when there is no way through', () => {
    const wall = new Set([0, 1, 2, 3, 4, 5, 6].map((c) => cellAt(4, c)));
    expect(walk(cellAt(6, 0), cellAt(2, 0), 1, wall)).toEqual([]);
  });
});
