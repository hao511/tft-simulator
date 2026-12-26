import { describe, expect, it } from 'vitest';
import { boardCell } from '../src/engine/hex.ts';
import { teamSize } from '../src/engine/roster.ts';
import type { Scenario } from '../src/engine/scenario.ts';
import {
  addItem,
  addUnit,
  duplicateUnit,
  findUnit,
  freeSpot,
  lineUp,
  MAX_AUGMENTS,
  mirrorTeam,
  moveUnit,
  occupant,
  removeItem,
  removeUnit,
  sameButPositions,
  setTeam,
  toggleAugment,
} from '../src/state/edit.ts';
import { champion, gameData, item, placed, scenario } from './helpers.ts';

const melee = champion('Melee', { range: 1 });
const ranged = champion('Ranged', { range: 4 }, { cost: 5 });
const dummy = champion('Dummy', {}, { shop: false });
const baron = champion('Baron', { range: 2 }, { cost: 5, traits: ['DA_BaronNashor19_UniqueTrait'] });
const data = gameData({
  units: [melee, ranged, dummy, baron],
  items: [
    item('Sword', { kind: 'component' }),
    item('Bow', { kind: 'component' }),
    item('Blade', { from: ['Sword', 'Sword'] }),
    item('Slayer', { from: ['Bow', 'Sword'], unique: true }),
    item('Emblem', { kind: 'emblem', trait: 'Band' }),
  ],
});
const get = (id: string) => data.items.find((i) => i.id === id)!;
const cells = (s: Scenario) =>
  s.teams.flatMap((t, side) => t.units.map((u) => boardCell(side as 0 | 1, u.row, u.col))).sort((a, b) => a - b);

describe('placing champions', () => {
  it('puts melee champions in front and ranged ones in the back', () => {
    const s = scenario([], []);
    const a = findUnit(s, addUnit(s, melee, 0, null, data))!.unit;
    const b = findUnit(s, addUnit(s, ranged, 0, null, data))!.unit;
    expect([a.row, a.star, b.row, b.star]).toEqual([0, 2, 3, 1]);
  });

  it('uses the chosen hex, or the next best one when it is taken', () => {
    const s = scenario([], []);
    const at = { side: 1, row: 2, col: 5 } as const;
    const first = addUnit(s, melee, 1, at, data);
    expect(occupant(s, at)?.unit.uid).toBe(first);
    addUnit(s, melee, 1, at, data);
    expect(new Set(cells(s)).size).toBe(2);
  });

  it('raises the level with the size of the board and stops when it is full', () => {
    const s = scenario([], []);
    s.teams[0].level = 1;
    for (let i = 0; i < 28; i++) expect(addUnit(s, melee, 0, null, data)).not.toBeNull();
    expect(s.teams[0].level).toBe(11);
    expect(addUnit(s, melee, 0, null, data)).toBeNull();
    expect(freeSpot(s, 0, melee)).toBeNull();
    expect(new Set(cells(s)).size).toBe(28);
  });

  it('gives Baron Nashor two team slots and a dummy none', () => {
    const s = scenario([], []);
    s.teams[0].level = 1;
    for (const def of [melee, dummy, dummy]) addUnit(s, def, 0, null, data);
    expect([teamSize(s.teams[0], data), s.teams[0].level]).toEqual([1, 1]);
    addUnit(s, baron, 0, null, data);
    expect([teamSize(s.teams[0], data), s.teams[0].level]).toEqual([3, 3]);
  });
});

describe('moving champions', () => {
  it('to a free hex or in exchange with somebody else', () => {
    const [a, b] = [placed('Melee', 0, 0), placed('Ranged', 3, 3)];
    const s = scenario([a, b], []);
    moveUnit(s, a.uid, { side: 0, row: 1, col: 1 }, data);
    expect([a.row, a.col]).toEqual([1, 1]);
    moveUnit(s, a.uid, { side: 0, row: 3, col: 3 }, data);
    expect([a.row, a.col, b.row, b.col]).toEqual([3, 3, 1, 1]);
  });

  it('to the other side, on its own or in exchange with an opponent', () => {
    const [a, b] = [placed('Melee', 0, 0), placed('Ranged', 3, 3)];
    const s = scenario([a], [b]);
    moveUnit(s, a.uid, { side: 1, row: 3, col: 3 }, data);
    expect(findUnit(s, a.uid)?.side).toBe(1);
    expect(findUnit(s, b.uid)?.side).toBe(0);
    moveUnit(s, a.uid, { side: 0, row: 2, col: 2 }, data);
    expect(s.teams.map((t) => t.units.length)).toEqual([2, 0]);
  });

  it('that crossed the middle in a recorded fight keep their team', () => {
    const a = placed('Melee', -2, 1);
    const s = scenario([a], []);
    moveUnit(s, a.uid, { side: 1, row: 3, col: 0 }, data);
    expect(findUnit(s, a.uid)?.side).toBe(0);
    expect(boardCell(0, a.row, a.col)).toBe(boardCell(1, 3, 0));
  });
});

describe('copies', () => {
  it('of a champion get an id of their own', () => {
    const a = placed('Melee', 0, 0, { items: ['Blade'] });
    const s = scenario([a], []);
    const uid = duplicateUnit(s, a.uid, melee, data)!;
    expect(uid).not.toBe(a.uid);
    expect(findUnit(s, uid)!.unit.items).toEqual(['Blade']);
    expect(new Set(cells(s)).size).toBe(2);
  });

  it('of a board refer to the copied champions', () => {
    const a = placed('Melee', 0, 0);
    const s = scenario([a], [placed('Ranged', 0, 0)]);
    s.teams[0].params = { Band: { biases: [a.uid], cells: [3] } };
    mirrorTeam(s, data);
    const copy = s.teams[1].units[0]!;
    expect(copy.uid).not.toBe(a.uid);
    expect(s.teams[1].params).toEqual({ Band: { biases: [copy.uid], cells: [3] } });
  });

  it('leave nothing behind when a champion is removed', () => {
    const a = placed('Melee', 0, 0);
    const s = scenario([a], []);
    s.teams[0].params = { Band: { biases: [a.uid] } };
    removeUnit(s, a.uid);
    expect(s.teams[0].units).toHaveLength(0);
    expect(s.teams[0].params.Band).toEqual({ biases: [] });
  });
});

describe('ready-made teams', () => {
  it('replace the champions and what belonged to them, but not the player', () => {
    const s = scenario([placed('Melee', 0, 0)], [placed('Ranged', 3, 3)]);
    Object.assign(s.teams[0], {
      level: 1,
      health: 30,
      gold: 7,
      augments: ['A'],
      params: { A: {} },
      traitBonus: { Band: 1 },
    });
    const next = [placed('Ranged', 3, 0), placed('Ranged', 3, 1)];
    setTeam(s, 0, { units: next }, data);
    expect(s.teams[0]).toMatchObject({ level: 2, health: 30, gold: 7, augments: [], params: {}, traitBonus: {} });
    expect(s.teams[0].units.map((u) => [u.id, u.row, u.col])).toEqual([
      ['Ranged', 3, 0],
      ['Ranged', 3, 1],
    ]);
    expect(s.teams[0].units[0]!.uid).not.toBe(next[0]!.uid);
    expect(s.teams[1].units).toHaveLength(1);
    setTeam(s, 1, { units: [], health: 55 }, data);
    expect(s.teams[1]).toMatchObject({ units: [], health: 55 });
  });

  it('make room for opponents that crossed the middle in a recorded fight', () => {
    const s = scenario([], [placed('Melee', -1, 3), placed('Melee', -1, 2)]);
    setTeam(s, 0, { units: [placed('Melee', 0, 3), placed('Ranged', 0, 4), placed('Ranged', 3, 0)] }, data);
    expect(s.teams[0].units).toHaveLength(3);
    expect(new Set(cells(s)).size).toBe(5);
    expect(s.teams[0].units.every((u) => u.row >= 0)).toBe(true);
    expect(s.teams[0].units[2]).toMatchObject({ row: 3, col: 0 });
  });
});

describe('items and augments', () => {
  it('combine components the way the game does', () => {
    const u = placed('Melee', 0, 0);
    expect(addItem(u, get('Sword'), data)).toBe('ok');
    expect(addItem(u, get('Sword'), data)).toBe('ok');
    expect(u.items).toEqual(['Blade']);
    addItem(u, get('Sword'), data);
    addItem(u, get('Bow'), data);
    expect(u.items).toEqual(['Blade', 'Slayer']);
  });

  it('respect the limits', () => {
    const u = placed('Melee', 0, 0, { items: ['Slayer', 'Blade', 'Blade'] });
    expect(addItem(u, get('Blade'), data)).toBe('full');
    u.items.pop();
    expect(addItem(u, get('Slayer'), data)).toBe('unique');
    expect(addItem(u, get('Emblem'), data)).toBe('ok');
    const s = scenario([], []);
    for (let i = 0; i < MAX_AUGMENTS; i++) expect(toggleAugment(s.teams[0], `A${i}`)).toBe('ok');
    expect(toggleAugment(s.teams[0], 'B')).toBe('full');
    expect(toggleAugment(s.teams[0], 'A0')).toBe('ok');
    expect(s.teams[0].augments).toHaveLength(MAX_AUGMENTS - 1);
  });

  it('forget the settings of what was taken off', () => {
    const u = placed('Melee', 0, 0, { items: ['Blade', 'Slayer'], params: { 'Blade:stacks': 5, stacks: 1 } });
    removeItem(u, 0);
    expect(u.items).toEqual(['Slayer']);
    expect(u.params).toEqual({ stacks: 1 });
  });
});

describe('lining a team up', () => {
  const boards = () =>
    scenario([placed('Melee', 0, 3), placed('Ranged', 3, 0)], [placed('Melee', 0, 1), placed('Ranged', 3, 5)]);

  it('gives every champion its hex and leaves the rest alone', () => {
    const s = boards();
    const before = structuredClone(s);
    lineUp(s, 0, [
      { row: 1, col: 6 },
      { row: 0, col: 3 },
    ]);
    expect(s.teams[0].units.map((u) => [u.id, u.row, u.col])).toEqual([
      ['Melee', 1, 6],
      ['Ranged', 0, 3],
    ]);
    expect(s.teams[1]).toEqual(before.teams[1]);
    expect(sameButPositions(s, before, 0)).toBe(true);
    expect(sameButPositions(s, before, 1)).toBe(false);
  });

  it('notices every other change', () => {
    const s = boards();
    const changes: ((x: Scenario) => void)[] = [
      (x) => {
        x.stage++;
      },
      (x) => {
        x.teams[0].units[0]!.star++;
      },
      (x) => {
        x.teams[0].units.pop();
      },
      (x) => {
        x.teams[0].augments.push('Any');
      },
      (x) => {
        x.teams[1].units[0]!.col++;
      },
    ];
    for (const change of changes) {
      const x = structuredClone(s);
      change(x);
      expect(sameButPositions(x, s, 0), String(change)).toBe(false);
    }
    // Champions that have crossed the middle are not moved by a search, so moving them counts.
    const crossed = structuredClone(s);
    crossed.teams[0].units[0]!.row = -1;
    const elsewhere = structuredClone(crossed);
    elsewhere.teams[0].units[0]!.col++;
    expect(sameButPositions(crossed, elsewhere, 0)).toBe(false);
  });
});
