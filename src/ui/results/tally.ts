import type { GameData, UnitDef } from '../../data/types.ts';
import type { Replay, ReplayUnit } from '../../engine/recorder.ts';
import type { Translate } from '../../i18n/index.ts';

/** What a champion has done up to a point in the replay. */
export interface Row {
  unit: ReplayUnit;
  /** Identical summons share a row. */
  count: number;
  physical: number;
  magic: number;
  true: number;
  taken: number;
  healing: number;
  shielding: number;
  kills: number;
  casts: number;
  /** Damage by what caused it. */
  by: Map<string, number>;
}

export const dealt = (r: Row): number => r.physical + r.magic + r.true;

export function tallyUntil(replay: Replay, t: number): Row[] {
  const rows = new Map<string, Row>();
  const rowOf = new Map<number, Row>();
  for (const unit of replay.units) {
    const key = unit.setupId || `${unit.team}:${unit.def}`;
    let row = rows.get(key);
    if (row) row.count++;
    else {
      row = {
        unit,
        count: 1,
        physical: 0,
        magic: 0,
        true: 0,
        taken: 0,
        healing: 0,
        shielding: 0,
        kills: 0,
        casts: 0,
        by: new Map(),
      };
      rows.set(key, row);
    }
    rowOf.set(unit.id, row);
  }
  for (const e of replay.events) {
    if (e.t > t + 1e-6) break;
    const src = rowOf.get(e.s);
    const tgt = rowOf.get(e.d);
    if (e.k === 'hit') {
      if (tgt) tgt.taken += e.v;
      if (!src) continue;
      src[e.type ?? 'true'] += e.v;
      const by = e.by ?? 'attack';
      src.by.set(by, (src.by.get(by) ?? 0) + e.v);
    } else if (e.k === 'heal') {
      const row = src ?? tgt;
      if (row) row.healing += e.v;
    } else if (e.k === 'shield') {
      const row = src ?? tgt;
      if (row) row.shielding += e.v;
    } else if (e.k === 'death' && src) src.kills++;
    else if (e.k === 'cast' && src) src.casts++;
  }
  return [...rows.values()].filter((r) => r.unit.setupId || dealt(r) || r.taken || r.healing || r.shielding);
}

/** Readable name of what caused damage or healing. */
export function sourceName(
  by: string,
  data: GameData,
  def: UnitDef | undefined,
  t: Translate,
  loc: (x: { en: string; zh: string } | undefined) => string,
): string {
  if (by === 'attack') return t('attack');
  if (by === 'ability') return loc(def?.ability.name) || t('ability');
  if (by === 'burn') return t('burnSource');
  if (by === 'vamp') return t('vampSource');
  if (by === 'passive') return t('passiveSource');
  const known =
    data.items.find((x) => x.id === by) ??
    data.traits.find((x) => x.id === by) ??
    data.augments.find((x) => x.id === by) ??
    data.units.find((x) => x.id === by);
  return known ? loc(known.name) : by;
}
