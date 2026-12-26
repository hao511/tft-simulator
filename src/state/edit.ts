import type { GameData, ItemDef, UnitDef } from '../data/types.ts';
import { BY_DISTANCE, boardCell, COLS, toBoard } from '../engine/hex.ts';
import { teamSize } from '../engine/roster.ts';
import { newUid, type Scenario, type TeamSetup, type UnitSetup } from '../engine/scenario.ts';

/** Changes to a scenario. All of them modify the draft they are given. */

export type Side = 0 | 1;
export interface Spot {
  side: Side;
  /** 0 is the front row. */
  row: number;
  col: number;
}

export const MAX_ITEMS = 3;
export const MAX_AUGMENTS = 8;
export const MAX_LEVEL = 11;

export function findUnit(s: Scenario, uid: string | null): { unit: UnitSetup; side: Side } | null {
  if (!uid) return null;
  for (const side of [0, 1] as const) {
    const unit = s.teams[side].units.find((u) => u.uid === uid);
    if (unit) return { unit, side };
  }
  return null;
}

/** Whoever stands on a hex, no matter which side they belong to. */
export function occupant(s: Scenario, at: Spot): { unit: UnitSetup; side: Side } | null {
  const cell = boardCell(at.side, at.row, at.col);
  for (const side of [0, 1] as const) {
    const unit = s.teams[side].units.find((u) => boardCell(side, u.row, u.col) === cell);
    if (unit) return { unit, side };
  }
  return null;
}

const FROM_CENTER = [3, 2, 4, 1, 5, 0, 6];

/** Sensible free hex: melee champions in front, ranged ones in the back. */
export function freeSpot(s: Scenario, side: Side, def: UnitDef): Spot | null {
  const rows = def.stats.range <= 1 ? [0, 1, 2, 3] : def.stats.range === 2 ? [1, 0, 2, 3] : [3, 2, 1, 0];
  for (const row of rows) {
    for (const col of FROM_CENTER) if (!occupant(s, { side, row, col })) return { side, row, col };
  }
  return null;
}

/** Boards with more champions than the level allows usually mean the level was not set yet. */
function raiseLevel(t: TeamSetup, data: GameData): void {
  t.level = Math.min(MAX_LEVEL, Math.max(t.level, teamSize(t, data)));
}

export function addUnit(s: Scenario, def: UnitDef, side: Side, at: Spot | null, data: GameData): string | null {
  const spot = at && !occupant(s, at) ? at : freeSpot(s, side, def);
  if (!spot) return null;
  const uid = newUid();
  const team = s.teams[side];
  team.units.push({ uid, id: def.id, star: def.cost >= 5 ? 1 : 2, row: spot.row, col: spot.col, items: [] });
  raiseLevel(team, data);
  return uid;
}

export function removeUnit(s: Scenario, uid: string): void {
  for (const t of s.teams) {
    t.units = t.units.filter((u) => u.uid !== uid);
    for (const p of Object.values(t.params)) {
      for (const [k, v] of Object.entries(p)) {
        if (Array.isArray(v)) p[k] = (v as string[]).filter((x) => x !== uid);
      }
    }
  }
}

export function moveUnit(s: Scenario, uid: string, to: Spot, data: GameData): void {
  const found = findUnit(s, uid);
  if (!found) return;
  const { unit, side } = found;
  const other = occupant(s, to);
  if (other?.unit.uid === uid) return;
  // Champions from a recorded moment may stand on the far half; they stay with their team.
  const crossed = unit.row < 0;
  if (other) {
    if (other.side !== side && !crossed) {
      swapTeams(s, unit, side, other.unit, other.side);
      return;
    }
    if (other.side === side) {
      [unit.row, unit.col, other.unit.row, other.unit.col] = [other.unit.row, other.unit.col, unit.row, unit.col];
    }
    return;
  }
  if (to.side !== side && crossed) {
    // Same hex seen from the owner's side.
    unit.row = -1 - to.row;
    unit.col = COLS - 1 - to.col;
    return;
  }
  if (to.side !== side) {
    s.teams[side].units = s.teams[side].units.filter((u) => u !== unit);
    s.teams[to.side].units.push(unit);
    raiseLevel(s.teams[to.side], data);
  }
  unit.row = to.row;
  unit.col = to.col;
}

function swapTeams(s: Scenario, a: UnitSetup, sideA: Side, b: UnitSetup, sideB: Side): void {
  s.teams[sideA].units = s.teams[sideA].units.map((u) => (u === a ? b : u));
  s.teams[sideB].units = s.teams[sideB].units.map((u) => (u === b ? a : u));
  [a.row, a.col, b.row, b.col] = [b.row, b.col, a.row, a.col];
}

export function duplicateUnit(s: Scenario, uid: string, def: UnitDef, data: GameData): string | null {
  const found = findUnit(s, uid);
  const spot = found && freeSpot(s, found.side, def);
  if (!found || !spot) return null;
  const copy = { ...structuredClone(found.unit), uid: newUid(), row: spot.row, col: spot.col };
  s.teams[found.side].units.push(copy);
  raiseLevel(s.teams[found.side], data);
  return copy.uid;
}

/** Component pairs become the item they build, as they do in the game. */
function combine(a: ItemDef, b: ItemDef, data: GameData): ItemDef | undefined {
  return data.items.find(
    (i) =>
      (i.kind === 'craftable' || i.kind === 'emblem') &&
      i.from.length === 2 &&
      ((i.from[0] === a.id && i.from[1] === b.id) || (i.from[0] === b.id && i.from[1] === a.id)),
  );
}

export type AddItemResult = 'ok' | 'full' | 'unique';

export function addItem(u: UnitSetup, item: ItemDef, data: GameData): AddItemResult {
  if (item.kind === 'component') {
    const i = u.items.findIndex((id) => data.items.find((x) => x.id === id)?.kind === 'component');
    const made = i >= 0 ? combine(data.items.find((x) => x.id === u.items[i])!, item, data) : undefined;
    if (made) {
      if ((made.unique || made.trait) && u.items.includes(made.id)) return 'unique';
      u.items[i] = made.id;
      return 'ok';
    }
  }
  if ((item.unique || item.trait) && u.items.includes(item.id)) return 'unique';
  if (u.items.length >= MAX_ITEMS) return 'full';
  u.items.push(item.id);
  return 'ok';
}

/** Drops an item and the answers that belonged to it. */
export function removeItem(u: UnitSetup, index: number): void {
  const [id] = u.items.splice(index, 1);
  if (!id || u.items.includes(id) || !u.params) return;
  for (const k of Object.keys(u.params)) if (k.startsWith(`${id}:`)) delete u.params[k];
}

export function toggleAugment(t: TeamSetup, id: string): 'ok' | 'full' {
  if (t.augments.includes(id)) {
    t.augments = t.augments.filter((x) => x !== id);
    delete t.params[id];
    return 'ok';
  }
  if (t.augments.length >= MAX_AUGMENTS) return 'full';
  t.augments.push(id);
  return 'ok';
}

const fresh = (t: TeamSetup): TeamSetup => {
  const copy = structuredClone(t);
  const ids = new Map(copy.units.map((u) => [u.uid, newUid()]));
  for (const u of copy.units) u.uid = ids.get(u.uid)!;
  for (const p of Object.values(copy.params)) {
    for (const [k, v] of Object.entries(p)) {
      if (Array.isArray(v)) p[k] = (v as string[]).map((x) => ids.get(x) ?? x);
    }
  }
  return copy;
};

/**
 * Replaces a side with a ready-made team. Level, health and gold stay unless the team comes with
 * its own, everything that belonged to the old champions goes.
 */
export function setTeam(
  s: Scenario,
  side: Side,
  team: Partial<TeamSetup> & Pick<TeamSetup, 'units'>,
  data: GameData,
): void {
  const { units, ...rest } = fresh({ ...s.teams[side], augments: [], params: {}, traitBonus: {}, ...team });
  s.teams[side] = { ...rest, units: [] };
  for (const u of units) {
    // Boards from a recorded moment can have champions in the way. The next free hex does as well.
    const wanted = boardCell(side, u.row, u.col);
    const at = BY_DISTANCE[wanted]!.map((cell) => ({ cell, side, ...toBoard(side, cell) })).find(
      (x) => (x.cell === wanted || x.row >= 0) && !occupant(s, x),
    );
    if (at) s.teams[side].units.push({ ...u, row: at.row, col: at.col });
  }
  raiseLevel(s.teams[side], data);
}

/** Gives the opponent the same board. */
export const mirrorTeam = (s: Scenario, data: GameData): void => setTeam(s, 1, s.teams[0], data);

/** Moves a whole team: one hex of its half for every champion, in their order. */
export function lineUp(s: Scenario, side: Side, hexes: readonly { row: number; col: number }[]): void {
  s.teams[side].units.forEach((u, i) => {
    Object.assign(u, hexes[i]);
  });
}

/** Whether nothing but the positions of one team differs. Champions beyond the middle do not count as part of it. */
export function sameButPositions(a: Scenario, b: Scenario, side: Side): boolean {
  const rest = (s: Scenario) => {
    const units = s.teams[side].units.map((u) => (u.row < 0 ? u : { ...u, row: 0, col: 0 }));
    return JSON.stringify([s.stage, s.round, s.teams[side ? 0 : 1], { ...s.teams[side], units }]);
  };
  return a === b || rest(a) === rest(b);
}
