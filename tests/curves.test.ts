import { describe, expect, it } from 'vitest';
import { compactRow, findRow, perStar, rowAt } from '../src/data/curves.ts';
import type { Calcs } from '../src/data/types.ts';
import { type CalcSource, evalCalc } from '../src/engine/calc.ts';

describe('curves', () => {
  const row: [number, number][] = [
    [1, 10],
    [3, 30],
    [4, 100],
  ];

  it('holds values until the next key, or blends between keys', () => {
    expect([0, 1, 2, 3, 4, 9].map((k) => rowAt(row, k))).toEqual([10, 10, 10, 30, 100, 100]);
    expect([1, 2, 3, 4].map((k) => rowAt(row, k, 'linear'))).toEqual([10, 20, 30, 100]);
    expect(perStar(row, 'linear')).toEqual([10, 20, 30, 100]);
  });

  it('treats constants and missing rows alike everywhere', () => {
    expect(rowAt(7, 3)).toBe(7);
    expect(rowAt(undefined, 3)).toBe(0);
    expect(rowAt([], 3)).toBe(0);
  });

  it('looks names up like the game does, ignoring case and stray spaces', () => {
    const rows = { 'Damage ': 5, Heal: 1 };
    expect(findRow(rows, 'damage')).toBe(5);
    expect(findRow(rows, 'Heal')).toBe(1);
    expect(findRow(rows, 'Shield')).toBeUndefined();
  });

  it('collapses constant curves', () => {
    expect(
      compactRow([
        [1, 5],
        [2, 5],
      ]),
    ).toBe(5);
    expect(compactRow(row)).toEqual(row);
  });
});

describe('formulas', () => {
  const src = (star: number, stats: Record<string, number>): CalcSource => ({
    star,
    scaling: (name) => stats[name],
    runtime: () => 12,
  });
  const stats = { AbilityPower: 1.5, HealthMax: 2000 };

  it('adds terms, then multiplies and divides, then adds the final ones', () => {
    const calcs: Calcs = {
      Damage: [
        { op: 'add', k: [1, 2, 3, 4] },
        { op: 'add', by: 'AbilityPower', k: [100, 200, 300, 400] },
        { op: 'multiply', k: [2, 2, 2, 2] },
        { op: 'divide', k: [4, 4, 4, 4] },
        { op: 'addFinal', k: [7, 7, 7, 7] },
      ],
    };
    expect(evalCalc(calcs, 'Damage', src(2, stats))).toBe(((2 + 300) * 2) / 4 + 7);
  });

  it('follows references to other formulas and applies pre and post terms', () => {
    const calcs: Calcs = {
      Bonus: [{ op: 'add', by: 'HealthMax', k: [0.1, 0.1, 0.1, 0.1] }],
      Total: [{ op: 'add', by: 'Bonus', pre: [50, 50, 50, 50], k: [2, 2, 2, 2], post: [1, 1, 1, 1] }],
    };
    expect(evalCalc(calcs, 'Total', src(1, stats))).toBe((200 + 50) * 2 + 1);
  });

  it('lets an override win and asks the game for runtime values', () => {
    const override: Calcs = {
      A: [
        { op: 'add', k: [5, 5, 5, 5] },
        { op: 'override', k: [9, 9, 9, 9] },
      ],
    };
    expect(evalCalc(override, 'A', src(1, stats))).toBe(9);
    expect(evalCalc({ A: [{ op: 'add', runtime: true }] }, 'A', src(1, stats))).toBe(12);
  });

  it('survives unknown names and circular references', () => {
    expect(evalCalc({}, 'Nope', src(1, stats))).toBe(0);
    expect(evalCalc({ A: [{ op: 'add', by: 'A', k: [1, 1, 1, 1] }] }, 'A', src(1, stats))).toBe(0);
  });
});
