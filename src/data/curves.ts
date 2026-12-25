import type { Row } from './types.ts';

/**
 * The game stores tunables as curves: sparse `[key, value]` points. Champion and item curves hold
 * their value until the next key ("step"). Trait curves, and augment curves with a value for each
 * stage, blend between keys ("linear"), which is how a tier without its own key gets a value.
 */
export type Interp = 'step' | 'linear';

export function rowAt(row: Row | undefined, key: number, interp: Interp = 'step'): number {
  if (row === undefined) return 0;
  if (typeof row === 'number') return row;
  const n = row.length;
  if (n === 0) return 0;
  const first = row[0]!;
  if (key <= first[0]) return first[1];
  for (let i = 1; i < n; i++) {
    const b = row[i]!;
    if (key === b[0]) return b[1];
    if (key < b[0]) {
      const a = row[i - 1]!;
      if (interp === 'step') return a[1];
      return a[1] + ((b[1] - a[1]) * (key - a[0])) / (b[0] - a[0]);
    }
  }
  return row[n - 1]![1];
}

/** Looks a tunable up by name. The game ignores case, and so do the names used in descriptions. */
export function findRow(rows: Record<string, Row>, name: string): Row | undefined {
  const exact = rows[name];
  if (exact !== undefined) return exact;
  const key = name.trim().toLowerCase();
  for (const k in rows) if (k.trim().toLowerCase() === key) return rows[k];
  return undefined;
}

/** Values for star levels 1-4. */
export function perStar(row: Row | undefined, interp: Interp = 'step'): number[] {
  return [1, 2, 3, 4].map((s) => rowAt(row, s, interp));
}

/** Collapses a constant curve to a single number to keep snapshots small. */
export function compactRow(points: [number, number][]): Row {
  if (points.length === 0) return 0;
  const v = points[0]![1];
  return points.every((p) => p[1] === v) ? v : points;
}
