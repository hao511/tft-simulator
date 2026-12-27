import type { AugmentDef, GameData, TraitDef, UnitDef } from '../../data/types.ts';
import type { Replay, ReplayUnit } from '../../engine/recorder.ts';
import type { Translate } from '../../i18n/index.ts';

/** What a champion has done up to a point in the replay, or a trait or an augment that deals damage by itself. */
export interface Row {
  /** Missing when the damage belongs to no champion. */
  unit: ReplayUnit | null;
  team: 0 | 1;
  /** Id of the champion, trait or augment. */
  def: string;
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
  const add = (team: 0 | 1, def: string, unit: ReplayUnit | null): Row => {
    const key = unit?.setupId || `${team}:${def}`;
    const old = rows.get(key);
    if (old) return old;
    const sums = { physical: 0, magic: 0, true: 0, taken: 0, healing: 0, shielding: 0, kills: 0, casts: 0 };
    const row = { unit, team, def, count: 0, ...sums, by: new Map<string, number>() };
    rows.set(key, row);
    return row;
  };
  for (const unit of replay.units) {
    const row = add(unit.team, unit.def, unit);
    row.count++;
    rowOf.set(unit.id, row);
  }
  for (const e of replay.events) {
    if (e.t > t + 1e-6) break;
    const src = rowOf.get(e.s);
    const tgt = rowOf.get(e.d);
    if (e.k === 'hit') {
      if (tgt) tgt.taken += e.v;
      const by = e.by ?? 'attack';
      const row = src ?? (tgt && add(tgt.team ? 0 : 1, by, null));
      if (!row) continue;
      row[e.type ?? 'true'] += e.v;
      row.by.set(by, (row.by.get(by) ?? 0) + e.v);
    } else if (e.k === 'heal') {
      const row = src ?? tgt;
      if (row) row.healing += e.v;
    } else if (e.k === 'shield') {
      const row = src ?? tgt;
      if (row) row.shielding += e.v;
    } else if (e.k === 'death' && src) src.kills++;
    else if (e.k === 'cast' && src) src.casts++;
  }
  return [...rows.values()].filter((r) => r.unit?.setupId || dealt(r) || r.taken || r.healing || r.shielding);
}

/** Trait or augment that deals damage by itself. */
export const findEffect = (data: GameData, id: string): TraitDef | AugmentDef | undefined =>
  data.traits.find((x) => x.id === id) ?? data.augments.find((x) => x.id === id);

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
  const known = data.items.find((x) => x.id === by) ?? findEffect(data, by) ?? data.units.find((x) => x.id === by);
  return known ? loc(known.name) : by;
}
