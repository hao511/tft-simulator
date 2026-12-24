import type { GameData } from '../data/types.ts';
import { TRAITS } from '../engine/effects/traits.ts';
import { boardCell, cellNear, toBoard } from '../engine/hex.ts';
import { FRAME, type Replay } from '../engine/recorder.ts';
import { countTraits, resolveTeam } from '../engine/roster.ts';
import type { Scenario, TeamSetup } from '../engine/scenario.ts';

/** Index of the last frame at or before `t`. */
export function frameAt(frames: { t: number }[], t: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid]!.t <= t + 1e-6) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

const traitCounts = (team: TeamSetup, data: GameData): Map<string, number> =>
  new Map(
    countTraits(team, resolveTeam(team, data), data, (id) => TRAITS[id]?.count).map((x) => [x.trait.id, x.count]),
  );

/**
 * Turns a moment of a recorded fight back into boards: fallen champions are gone, everyone else
 * stands where they stood with the health and mana they had. Traits are fixed when a fight begins,
 * so the ones that lost members are topped up.
 */
export function scenarioAt(scenario: Scenario, replay: Replay, t: number, data: GameData): Scenario {
  const out = structuredClone(scenario);
  const { d } = replay.frames[frameAt(replay.frames, t)]!;
  const taken = new Set<number>();
  for (const side of [0, 1] as const) {
    const team = out.teams[side];
    team.units = team.units.filter((u) => {
      const r = replay.units.find((x) => x.setupId === u.uid);
      const o = r ? r.id * FRAME.size : -1;
      if (o < 0 || o >= d.length || !(d[o + FRAME.hp]! > 0)) return false;
      const cell = cellNear({ x: d[o + FRAME.x]!, y: d[o + FRAME.y]! });
      const at = toBoard(side, cell);
      u.row = at.row;
      u.col = at.col;
      u.hpPct = Math.max(0.01, Math.min(1, d[o + FRAME.hp]! / d[o + FRAME.maxHp]!));
      u.mana = Math.round(d[o + FRAME.mana]!);
      // Two champions can be on their way to neighboring hexes at the same time.
      if (taken.has(cell)) {
        const free = Array.from({ length: 28 }, (_, i) => i).find(
          (i) => !taken.has(boardCell(side, Math.floor(i / 7), i % 7)),
        );
        if (free === undefined) return false;
        u.row = Math.floor(free / 7);
        u.col = free % 7;
      }
      taken.add(boardCell(side, u.row, u.col));
      return true;
    });
    const left = traitCounts(team, data);
    for (const [id, count] of traitCounts(scenario.teams[side], data)) {
      const lost = count - (left.get(id) ?? 0);
      if (lost > 0) team.traitBonus[id] = (team.traitBonus[id] ?? 0) + lost;
    }
  }
  return out;
}
