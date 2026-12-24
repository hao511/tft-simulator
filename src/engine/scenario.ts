import type { GameData } from '../data/types.ts';
import { boardCell, COLS } from './hex.ts';
import type { ParamValue } from './script.ts';
import type { Bonus } from './stats.ts';

/** A champion on the board, as the player sets it up. */
export interface UnitSetup {
  /** Stable id inside the scenario. */
  uid: string;
  /** Champion id. */
  id: string;
  star: number;
  /** 0 is the front row. Negative rows are on the far half, for boards taken from a running fight. */
  row: number;
  col: number;
  items: string[];
  /** Traits beyond the champion's own and those from emblems, such as this game's Collab members. */
  traits?: string[];
  /** Starting health as a share of the maximum. */
  hpPct?: number;
  /** Starting mana, instead of the champion's own. */
  mana?: number;
  /** Extra attributes, for example from permanent stacks. */
  bonus?: Bonus;
  /** Answers to the champion's and its items' questions (stacks, chosen form, ...). */
  params?: Record<string, ParamValue>;
}

export interface TeamSetup {
  level: number;
  health: number;
  gold: number;
  units: UnitSetup[];
  augments: string[];
  /** Units added to a trait's count on top of what the board provides. */
  traitBonus: Record<string, number>;
  /** Settings of traits and augments, by id. */
  params: Record<string, Record<string, ParamValue>>;
}

export interface Scenario {
  v: 1;
  stage: number;
  round: number;
  teams: [TeamSetup, TeamSetup];
}

export const emptyTeam = (): TeamSetup => ({
  level: 8,
  health: 100,
  gold: 50,
  units: [],
  augments: [],
  traitBonus: {},
  params: {},
});

export const emptyScenario = (): Scenario => ({ v: 1, stage: 4, round: 2, teams: [emptyTeam(), emptyTeam()] });

let counter = 0;
export const newUid = (): string => `${Date.now().toString(36)}${(counter++).toString(36)}`;

const clamp = (x: unknown, lo: number, hi: number, def: number): number => {
  const n = typeof x === 'number' && Number.isFinite(x) ? x : def;
  return Math.max(lo, Math.min(hi, n));
};

export interface CleanReport {
  scenario: Scenario;
  /** Ids that do not exist in this patch and were dropped. */
  dropped: string[];
}

/** Validates untrusted input (imports, links, older saves) against the loaded patch. */
export function cleanScenario(input: unknown, data: GameData): CleanReport {
  const dropped: string[] = [];
  const src = (input ?? {}) as Partial<Scenario>;
  const units = new Set(data.units.map((u) => u.id));
  const items = new Set(data.items.map((i) => i.id));
  const augments = new Set(data.augments.map((a) => a.id));
  const traits = new Set(data.traits.map((t) => t.id));
  const taken = new Set<number>();
  const team = (raw: unknown, side: 0 | 1): TeamSetup => {
    const t = (raw ?? {}) as Partial<TeamSetup>;
    const out: UnitSetup[] = [];
    for (const u of Array.isArray(t.units) ? t.units : []) {
      if (!u || !units.has(u.id)) {
        if (u?.id) dropped.push(String(u.id));
        continue;
      }
      const row = Math.round(clamp(u.row, -4, 3, 0));
      const col = Math.round(clamp(u.col, 0, COLS - 1, 0));
      const cell = boardCell(side, row, col);
      if (taken.has(cell)) continue;
      taken.add(cell);
      const held = (Array.isArray(u.items) ? u.items : []).filter((i) => {
        if (items.has(i)) return true;
        dropped.push(String(i));
        return false;
      });
      out.push({
        uid: typeof u.uid === 'string' && u.uid ? u.uid : newUid(),
        id: u.id,
        star: Math.round(clamp(u.star, 1, 4, 1)),
        row,
        col,
        items: held.slice(0, 3),
        ...(Array.isArray(u.traits) && u.traits.length ? { traits: u.traits.filter((x) => traits.has(x)) } : {}),
        ...(u.hpPct === undefined ? {} : { hpPct: clamp(u.hpPct, 0.01, 1, 1) }),
        ...(u.mana === undefined ? {} : { mana: clamp(u.mana, 0, 1000, 0) }),
        ...(u.bonus && typeof u.bonus === 'object' ? { bonus: cleanBonus(u.bonus) } : {}),
        ...(u.params && typeof u.params === 'object' ? { params: cleanParams(u.params) } : {}),
      });
    }
    return {
      level: Math.round(clamp(t.level, 1, 11, 8)),
      health: Math.round(clamp(t.health, 1, 200, 100)),
      gold: Math.round(clamp(t.gold, 0, 999, 50)),
      units: out,
      augments: (Array.isArray(t.augments) ? t.augments : [])
        .filter((a) => {
          if (augments.has(a)) return true;
          dropped.push(String(a));
          return false;
        })
        .slice(0, 8),
      traitBonus: t.traitBonus && typeof t.traitBonus === 'object' ? { ...t.traitBonus } : {},
      params: Object.fromEntries(
        Object.entries(t.params && typeof t.params === 'object' ? t.params : {}).map(([k, v]) => [k, cleanParams(v)]),
      ),
    };
  };
  const list = Array.isArray(src.teams) ? src.teams : [];
  return {
    scenario: {
      v: 1,
      stage: Math.round(clamp(src.stage, 1, 8, 4)),
      round: Math.round(clamp(src.round, 1, 7, 2)),
      teams: [team(list[0], 0), team(list[1], 1)],
    },
    dropped: [...new Set(dropped)],
  };
}

function cleanParams(params: unknown): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  if (!params || typeof params !== 'object') return out;
  const simple = (x: unknown) => typeof x === 'string' || typeof x === 'boolean' || Number.isFinite(x);
  for (const [k, v] of Object.entries(params)) {
    if (simple(v) || (Array.isArray(v) && v.length <= 64 && v.every(simple))) out[k] = v as ParamValue;
  }
  return out;
}

function cleanBonus(b: Bonus): Bonus {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(b)) if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  return out as Bonus;
}
