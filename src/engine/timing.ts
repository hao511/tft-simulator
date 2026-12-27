import timings from '../data/timings.json' with { type: 'json' };
import type { UnitDef } from '../data/types.ts';
import { HEX, RULES } from './rules.ts';

export interface AttackTiming {
  /** Seconds from the start of an attack to its release, at base attack speed. */
  windup: number;
  /** Hexes per second. */
  speed: number;
}

const TABLE = timings.attack as unknown as Record<string, [windup: number, speed: number]>;
/** Windups that broadcasts of patch 19.2b show differently from the files. */
const SEEN: Record<string, number> = { nidalee: 0.24 };

/** `DA_19_Ahri`, `TFT18_Ahri`, `DA_Ahri18_AP` -> `ahri`. */
export const championKey = (id: string): string =>
  id
    .toLowerCase()
    .replace(/^(da|tft\d*)_/, '')
    .replace(/^\d+_/, '')
    .replace(/_.*$/, '')
    .replace(/(kda)?\d+$/, '');

export function attackTiming(def: UnitDef): AttackTiming {
  const key = championKey(def.id);
  const [windup, speed] = TABLE[key] ?? [0, 0];
  return { windup: SEEN[key] || windup || RULES.attackWindup, speed: speed ? speed / HEX : RULES.projectileSpeed };
}
