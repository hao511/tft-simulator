/**
 * The arena: 8 rows of 7 hexes. Rows 0-3 belong to team 1 (top), rows 4-7 to team 0 (bottom).
 * Odd rows are shifted half a hex to the right. Cells are numbered row * 7 + column.
 */
export const COLS = 7;
export const ROWS = 8;
export const CELLS = COLS * ROWS;
const ROW_HEIGHT = Math.sqrt(3) / 2;
/** Takes away the noise in the last digits, so that equal lengths are equal in every direction. */
const round = (length: number): number => Math.round(length * 1e6) / 1e6;

export interface Point {
  x: number;
  y: number;
}

export const cellAt = (row: number, col: number): number => row * COLS + col;
export const rowOf = (cell: number): number => Math.floor(cell / COLS);
export const colOf = (cell: number): number => cell % COLS;

/** The middle of the arena, between the front rows of both teams. */
export const MIDDLE: Point = { x: (COLS - 0.5) / 2, y: ((ROWS - 1) * ROW_HEIGHT) / 2 };

/** Center of a cell, measured in hex widths. */
export const pointOf = (cell: number): Point => CENTERS[cell]!;

const CENTERS: Point[] = Array.from({ length: CELLS }, (_, i) => ({
  x: colOf(i) + (rowOf(i) & 1) * 0.5,
  y: rowOf(i) * ROW_HEIGHT,
}));

const CUBE = Array.from({ length: CELLS }, (_, i) => {
  const r = rowOf(i);
  const q = colOf(i) - (r - (r & 1)) / 2;
  return { q, r, s: -q - r };
});

const DIST = new Uint8Array(CELLS * CELLS);
for (let a = 0; a < CELLS; a++) {
  for (let b = 0; b < CELLS; b++) {
    const p = CUBE[a]!;
    const q = CUBE[b]!;
    DIST[a * CELLS + b] = Math.max(Math.abs(p.q - q.q), Math.abs(p.r - q.r), Math.abs(p.s - q.s));
  }
}

/** Steps between two cells. */
export const distance = (a: number, b: number): number => DIST[a * CELLS + b]!;

const SPAN = Float64Array.from({ length: CELLS * CELLS }, (_, i) =>
  gap(CENTERS[Math.floor(i / CELLS)]!, CENTERS[i % CELLS]!),
);

/** Straight-line distance between the centers of two cells in hex widths. */
export const span = (a: number, b: number): number => SPAN[a * CELLS + b]!;

export const NEIGHBORS: readonly number[][] = Array.from({ length: CELLS }, (_, a) =>
  Array.from({ length: CELLS }, (_, b) => b).filter((b) => distance(a, b) === 1),
);

/** All cells, nearest first, for every cell. */
export const BY_DISTANCE: readonly number[][] = Array.from({ length: CELLS }, (_, a) =>
  Array.from({ length: CELLS }, (_, b) => b).sort((b, c) => distance(a, b) - distance(a, c) || span(a, b) - span(a, c)),
);

/** Straight-line distance in hex widths. */
export function gap(a: Point, b: Point): number {
  return round(Math.hypot(a.x - b.x, a.y - b.y));
}

/** Where a champion placed at (row from the front, column) from its owner's view stands. */
export function boardCell(team: 0 | 1, row: number, col: number): number {
  return team === 0 ? cellAt(4 + row, col) : cellAt(3 - row, COLS - 1 - col);
}

/** Inverse of `boardCell`. Rows can be negative when a champion crossed the middle. */
export function toBoard(team: 0 | 1, cell: number): { row: number; col: number } {
  return team === 0
    ? { row: rowOf(cell) - 4, col: colOf(cell) }
    : { row: 3 - rowOf(cell), col: COLS - 1 - colOf(cell) };
}

/** Closest cell to a point. */
export function cellNear(p: Point): number {
  let best = 0;
  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i < CELLS; i++) {
    const d = gap(p, CENTERS[i]!);
    if (d < min) {
      min = d;
      best = i;
    }
  }
  return best;
}

/** Distance from `p` to the segment that starts at `from`, points at `dir` (unit) and has `length`. */
export function distanceToRay(p: Point, from: Point, dir: Point, length: number): number {
  const dx = p.x - from.x;
  const dy = p.y - from.y;
  const along = Math.max(0, Math.min(length, dx * dir.x + dy * dir.y));
  return round(Math.hypot(dx - along * dir.x, dy - along * dir.y));
}

/** How far `p` is along the line that starts at `from` and points at `dir` (unit), and how far beside it. */
export function alongRay(p: Point, from: Point, dir: Point): { way: number; side: number } {
  const dx = p.x - from.x;
  const dy = p.y - from.y;
  return { way: round(dx * dir.x + dy * dir.y), side: round(Math.abs(dx * dir.y - dy * dir.x)) };
}

export function direction(from: Point, to: Point): Point {
  const d = gap(from, to);
  return d < 1e-6 ? { x: 0, y: -1 } : { x: (to.x - from.x) / d, y: (to.y - from.y) / d };
}

/** Indexes of the goals that come within `reach` (straight line) after the fewest steps through free cells. */
export function quickestGoals(
  start: number,
  goals: readonly number[],
  reach: number,
  blocked: (cell: number) => boolean,
): number[] {
  const seen = new Uint8Array(CELLS);
  seen[start] = 1;
  let frontier = [start];
  while (frontier.length) {
    const found = goals.flatMap((goal, i) => (frontier.some((cell) => span(cell, goal) <= reach) ? [i] : []));
    if (found.length) return found;
    const next: number[] = [];
    for (const cell of frontier) {
      for (const n of NEIGHBORS[cell]!) {
        if (seen[n] || blocked(n)) continue;
        seen[n] = 1;
        next.push(n);
      }
    }
    frontier = next;
  }
  return [];
}

/**
 * First step of a shortest path from `start` to a free cell within `reach` (straight line) of `goal`, or -1.
 * Among equally short paths the one that stays closest to the goal wins. `first` lists the cells
 * around `start`: when even that leaves several paths, the earliest one in the list is taken.
 */
export function nextStep(
  start: number,
  goal: number,
  reach: number,
  blocked: (cell: number) => boolean,
  first: readonly number[] = NEIGHBORS[start]!,
): number {
  const prev = new Int16Array(CELLS).fill(-1);
  prev[start] = start;
  let frontier = [start];
  while (frontier.length) {
    const next: number[] = [];
    let found = -1;
    let foundGap = Number.POSITIVE_INFINITY;
    for (const cell of frontier) {
      for (const n of cell === start ? first : NEIGHBORS[cell]!) {
        if (prev[n] !== -1 || blocked(n)) continue;
        prev[n] = cell;
        next.push(n);
        const length = span(n, goal);
        if (length <= reach) {
          if (length < foundGap) {
            foundGap = length;
            found = n;
          }
        }
      }
    }
    if (found >= 0) {
      let cell = found;
      while (prev[cell] !== start) cell = prev[cell]!;
      return cell;
    }
    next.sort((a, b) => span(a, goal) - span(b, goal));
    frontier = next;
  }
  return -1;
}
