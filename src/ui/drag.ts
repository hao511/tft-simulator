import type { PointerEvent as ReactPointerEvent } from 'react';
import { create } from 'zustand';
import { boardCell, CELLS, colOf, gap, pointOf, rowOf, toBoard } from '../engine/hex.ts';
import { addItem, addUnit, findUnit, moveUnit, occupant, removeItem, removeUnit, type Spot } from '../state/edit.ts';
import { useStore } from '../state/store.ts';
import { useTipStore } from './tip.tsx';

/** What is being dragged: a champion from the list or the board, or an item. */
export type Payload =
  | { kind: 'new'; id: string }
  | { kind: 'unit'; uid: string }
  | { kind: 'item'; id: string; from?: { uid: string; index: number } };

interface DragState {
  payload: Payload | null;
  x: number;
  y: number;
  /** Hex below the pointer. */
  over: number | null;
}
export const useDrag = create<DragState>(() => ({ payload: null, x: 0, y: 0, over: null }));

/** Size of the board in hexes, including the half-hex offset. `half` is the height of one side. */
export const BOARD = {
  width: 7.5,
  height: 7 * (Math.sqrt(3) / 2) + 2 / Math.sqrt(3),
  half: 3 * (Math.sqrt(3) / 2) + 2 / Math.sqrt(3),
};
/** Position of a hex center inside the board, in hex widths. */
export const boardPoint = (p: { x: number; y: number }) => ({ x: p.x + 0.5, y: p.y + 1 / Math.sqrt(3) });

let boardElement: HTMLElement | null = null;
export const setBoardElement = (el: HTMLElement | null): void => {
  boardElement = el;
};

/** Hex at a position on the screen. */
export function cellAtPoint(x: number, y: number): number | null {
  const r = boardElement?.getBoundingClientRect();
  if (!r?.width) return null;
  const scale = r.width / BOARD.width;
  const p = { x: (x - r.left) / scale - 0.5, y: (y - r.top) / scale - 1 / Math.sqrt(3) };
  let best: number | null = null;
  let min = 0.6;
  for (let c = 0; c < CELLS; c++) {
    const d = gap(p, pointOf(c));
    if (d < min) {
      min = d;
      best = c;
    }
  }
  return best;
}

/** A hex seen from the side whose half it is on. */
export function spotOf(cell: number): Spot {
  const side = rowOf(cell) >= 4 ? 0 : 1;
  return { side, ...toBoard(side, cell) };
}
export const cellOf = (s: Spot): number => boardCell(s.side, s.row, s.col);

const outsideBoard = (x: number, y: number): boolean => {
  const r = boardElement?.getBoundingClientRect();
  return !r || x < r.left - 12 || x > r.right + 12 || y < r.top - 12 || y > r.bottom + 12;
};

/** Equips an item and says why when it does not work. */
export function giveItem(uid: string, id: string, from?: { uid: string; index: number }): void {
  const { data, edit, notify, scenario } = useStore.getState();
  const item = data?.items.find((i) => i.id === id);
  const found = findUnit(scenario, uid);
  if (!data || !item || !found || from?.uid === uid) return;
  const def = data.units.find((u) => u.id === found.unit.id);
  const outcome = edit(
    (s) => {
      const u = findUnit(s, uid)!.unit;
      const r = addItem(u, item, data);
      if (r === 'ok' && from) removeItem(findUnit(s, from.uid)!.unit, from.index);
      return r;
    },
    undefined,
    (r) => r === 'ok',
  );
  if (outcome === 'unique') notify('oneEach', undefined, true);
  if (outcome === 'full') notify('itemsFull', { name: def?.name[useStore.getState().lang] ?? '' }, true);
}

export function placeChampion(id: string, at: Spot | null): void {
  const { data, edit, notify, select, side } = useStore.getState();
  const def = data?.units.find((u) => u.id === id);
  if (!data || !def) return;
  const uid = edit(
    (s) => addUnit(s, def, at?.side ?? side, at, data),
    undefined,
    (r) => r !== null,
  );
  if (uid) select(uid);
  else notify('boardFull', undefined, true);
}

function drop(payload: Payload, x: number, y: number): void {
  const { data, edit, select, scenario } = useStore.getState();
  const cell = cellAtPoint(x, y);
  if (payload.kind === 'new') {
    if (cell !== null) placeChampion(payload.id, spotOf(cell));
    return;
  }
  if (payload.kind === 'unit') {
    if (cell !== null && data) {
      edit((s) => moveUnit(s, payload.uid, spotOf(cell), data));
      select(payload.uid);
    } else if (outsideBoard(x, y)) {
      edit((s) => removeUnit(s, payload.uid));
      select(null);
    }
    return;
  }
  const target = cell === null ? null : occupant(scenario, spotOf(cell));
  if (target) {
    giveItem(target.unit.uid, payload.id, payload.from);
    select(target.unit.uid);
  } else if (payload.from && outsideBoard(x, y)) {
    const { uid, index } = payload.from;
    edit((s) => removeItem(findUnit(s, uid)!.unit, index));
  }
}

/** Pixels the pointer has to travel before a press becomes a drag. */
const THRESHOLD = 6;

/**
 * Starts tracking a press. It turns into a drag once the pointer moves; a plain click is left to
 * the element's own click handler.
 */
export function press(e: ReactPointerEvent, payload: Payload): void {
  if (e.button !== 0) return;
  const { pointerId, clientX, clientY } = e;
  let active = false;
  const move = (m: PointerEvent) => {
    if (m.pointerId !== pointerId) return;
    if (!active && Math.hypot(m.clientX - clientX, m.clientY - clientY) < THRESHOLD) return;
    if (!active) {
      active = true;
      useTipStore.getState().hide();
      document.body.classList.add('dragging');
    }
    m.preventDefault();
    useDrag.setState({ payload, x: m.clientX, y: m.clientY, over: cellAtPoint(m.clientX, m.clientY) });
  };
  const end = (m: PointerEvent) => {
    if (m.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    document.body.classList.remove('dragging');
    if (!active) return;
    useDrag.setState({ payload: null, over: null });
    // The click that follows a drag belongs to the drag.
    const swallow = (c: MouseEvent) => {
      c.stopPropagation();
      c.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true));
    if (m.type === 'pointerup') drop(payload, m.clientX, m.clientY);
  };
  window.addEventListener('pointermove', move, { passive: false });
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/** Moves a champion one hex with the arrow keys. */
export function nudge(uid: string, dRow: number, dCol: number): void {
  const { data, scenario, edit } = useStore.getState();
  const found = findUnit(scenario, uid);
  if (!data || !found) return;
  const cell = boardCell(found.side, found.unit.row, found.unit.col);
  const row = rowOf(cell) + dRow;
  const col = colOf(cell) + dCol;
  if (row < 0 || row > 7 || col < 0 || col > 6) return;
  const to = spotOf(row * 7 + col);
  // Arrow keys never hand a champion to the other side.
  if (to.side !== found.side && found.unit.row >= 0) return;
  edit((s) => moveUnit(s, uid, to, data), `move:${uid}`);
}
