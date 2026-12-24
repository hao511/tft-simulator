import type { GameData, UnitDef } from '../data/types.ts';

/**
 * Codes of the in-game Team Planner: a version, ten champion slots and the set. A champion takes
 * three hex digits and an empty slot is `000`.
 */
const SLOTS = 10;
const PATTERN = /^0([12])((?:[0-9a-f]{2,3})+)(TFTSet\w+)$/i;

export function exportPlanner(units: readonly UnitDef[], data: GameData): string {
  const codes = [...new Set(units.map((u) => u.code).filter((c) => c !== undefined))].slice(0, SLOTS);
  while (codes.length < SLOTS) codes.push('000');
  return `02${codes.join('')}${data.setKey}`;
}

export type PlannerResult = { units: UnitDef[] } | { error: 'badCode' | 'wrongSet' };

export function importPlanner(code: string, data: GameData): PlannerResult {
  const m = PATTERN.exec(code.trim());
  if (!m) return { error: 'badCode' };
  if (m[3]!.toLowerCase() !== data.setKey.toLowerCase()) return { error: 'wrongSet' };
  const width = m[1] === '1' ? 2 : 3;
  const digits = m[2]!.toLowerCase();
  if (digits.length !== width * SLOTS) return { error: 'badCode' };
  // Transformed versions share the code of the champion that is sold in the shop.
  const list = data.units.filter((u) => u.code).sort((a, b) => Number(a.shop) - Number(b.shop));
  const known = new Map(list.map((u) => [u.code!.toLowerCase().padStart(3, '0'), u]));
  const units: UnitDef[] = [];
  for (let i = 0; i < digits.length; i += width) {
    const u = known.get(digits.slice(i, i + width).padStart(3, '0'));
    if (u) units.push(u);
  }
  return units.length ? { units } : { error: 'badCode' };
}
