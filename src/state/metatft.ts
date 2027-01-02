import type { GameData } from '../data/types.ts';
import type { Scenario, TeamSetup, UnitSetup } from '../engine/scenario.ts';

/**
 * Local helper (`metatft_bridge.py`) that reads MetaTFT's match history on this computer. A web page
 * cannot open the Overwolf / browser IndexedDB of metatft.com itself, so the helper serves it on
 * loopback. It only listens on 127.0.0.1 and sends no data anywhere.
 */
export const METATFT_BRIDGE = 'http://127.0.0.1:8765';

export interface MetaTftMatch {
  id: string;
  datetime: number;
  set: string;
  placement: number | null;
  summoner: string;
  tagline: string;
  queue: number | null;
  rounds: number;
  units: string[];
}

export interface MetaTftRound {
  index: number;
  code: string;
  stage: number;
  round: number;
  name: string;
  type: string;
  own: number;
  opp: number;
  outcome: string;
  opponent: string;
}

export interface MetaTftPiece {
  name?: string;
  level?: string | number;
  tier?: string | number;
  cell?: string;
  item_1?: string;
  item_2?: string;
  item_3?: string;
  items?: string[];
}

export interface MetaTftPlayer {
  index: number;
  summoner: string;
  tagline?: string;
  pieces: Record<string, MetaTftPiece>;
}

export interface MetaTftRoundDetail {
  match: { id: string; datetime: number; set: string; placement: number | null; summoner: string; tagline: string };
  round: { code: string; stage: number; round: number; name: string; type: string };
  outcome: string;
  opponent: string;
  own: {
    pieces: Record<string, MetaTftPiece>;
    level?: string | number | null;
    health?: string | number | null;
    gold?: string | number | null;
  };
  opp: { pieces: Record<string, MetaTftPiece>; name: string };
  players: MetaTftPlayer[];
}

async function fetchJson<T>(path: string, timeoutMs = 60000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${METATFT_BRIDGE}${path}`, { signal: ctrl.signal });
    const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok || !body) throw new Error(body?.error ?? `HTTP ${res.status}`);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export interface MetaTftListing {
  matches: MetaTftMatch[];
  source?: string;
}

export const listMetaTftMatches = (): Promise<MetaTftListing> => fetchJson<MetaTftListing>('/matches');

export async function listMetaTftRounds(id: string): Promise<MetaTftRound[]> {
  const body = await fetchJson<{ rounds: MetaTftRound[] }>(`/match/${encodeURIComponent(id)}/rounds`);
  return body.rounds;
}

export const getMetaTftRound = (id: string, index: number): Promise<MetaTftRoundDetail> =>
  fetchJson<MetaTftRoundDetail>(`/match/${encodeURIComponent(id)}/round/${index}`);

const toInt = (v: unknown, fallback: number): number => {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : fallback;
};

/**
 * MetaTFT's `cell_1..28`: cell_1..7 is the back row (row 3 here) and cell_22..28 the front row.
 * Columns count from the viewer's left to right on both boards; the simulator keeps each side from its
 * own point of view (`boardCell` turns the opponent around), so the opponent's columns are mirrored.
 */
const cellHex = (key: string, piece: MetaTftPiece, team: 0 | 1): { row: number; col: number } => {
  const m = /(\d+)/.exec(piece.cell ?? key);
  const n = Math.max(1, Math.min(28, m ? Number(m[1]) : 1));
  const col = (n - 1) % 7;
  return { row: 3 - Math.floor((n - 1) / 7), col: team ? 6 - col : col };
};

export interface MetaTftConversion {
  scenario: Scenario;
  /** Units whose id is not in the loaded patch. */
  droppedUnits: string[];
  /** Items whose id is not in the loaded patch. */
  droppedItems: string[];
}

/**
 * Turns one round of MetaTFT's match history into a simulator scenario: both boards with star
 * levels, items and positions, the round, and the player's level, health and gold. MetaTFT does not
 * record augments or the opponent's level (the player's level is used for both) or the Heartsteel
 * Bias.
 */
export function convertMetaTftRound(
  data: GameData,
  detail: MetaTftRoundDetail,
  opponentIndex: number | null = null,
): MetaTftConversion {
  const unitIds = new Set(data.units.map((u) => u.id));
  const variants = new Map<string, string>();
  for (const u of data.units) {
    for (const id of Object.keys(u.variants ?? {})) variants.set(id, u.id);
  }
  const itemIds = new Set(data.items.map((i) => i.id));
  const droppedUnits = new Set<string>();
  const droppedItems = new Set<string>();

  const board = (pieces: Record<string, MetaTftPiece>, team: 0 | 1): UnitSetup[] => {
    const out: UnitSetup[] = [];
    for (const [key, piece] of Object.entries(pieces ?? {})) {
      const name = piece?.name;
      if (!name) continue;
      const id = unitIds.has(name) ? name : variants.get(name);
      if (!id) {
        droppedUnits.add(name);
        continue;
      }
      const { row, col } = cellHex(key, piece, team);
      const star = Math.max(1, Math.min(4, toInt(piece.level ?? piece.tier ?? 1, 1)));
      // item_1..3 and items hold the same slots; take one of them so two copies of an item both stay.
      const slots = [piece.item_1, piece.item_2, piece.item_3].filter((x): x is string => Boolean(x));
      const raw = slots.length
        ? slots
        : Array.isArray(piece.items)
          ? piece.items.filter((x): x is string => Boolean(x))
          : [];
      const held: string[] = [];
      for (const it of raw) {
        if (itemIds.has(it)) held.push(it);
        else droppedItems.add(it);
      }
      const unit: UnitSetup = {
        uid: `${team ? 'e' : 'y'}${out.length + 1}`,
        id,
        star,
        row,
        col,
        items: held.slice(0, 3),
      };
      if (id !== name) unit.params = { variant: name };
      out.push(unit);
    }
    return out;
  };

  const ours = board(detail.own.pieces, 0);
  const opponentPieces =
    opponentIndex !== null ? (detail.players.find((p) => p.index === opponentIndex)?.pieces ?? {}) : detail.opp.pieces;
  const theirs = board(opponentPieces, 1);
  const level = Math.max(1, Math.min(11, toInt(detail.own.level, 0) || Math.max(1, ours.length)));
  const health = Math.max(0, Math.min(100, toInt(detail.own.health, 100)));
  const gold = Math.max(0, toInt(detail.own.gold, 0));
  const empty = { augments: [], traitBonus: {}, params: {} };
  const mine: TeamSetup = { level, health, gold, units: ours, ...empty };
  const enemy: TeamSetup = { level, health: 100, gold: 0, units: theirs, ...empty };
  const scenario: Scenario = {
    v: 1,
    stage: Math.max(1, Math.min(8, toInt(detail.round.stage, 1))),
    round: Math.max(1, Math.min(7, toInt(detail.round.round, 1))),
    teams: [mine, enemy],
  };
  return { scenario, droppedUnits: [...droppedUnits], droppedItems: [...droppedItems] };
}
