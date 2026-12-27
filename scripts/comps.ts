import { type Comp, type CompFile, pickComps } from '../src/data/comps.ts';
import type { GetJson } from '../src/data/live.ts';
import { SOURCES } from '../src/data/sources.ts';
import type { GameData } from '../src/data/types.ts';
import { fight } from '../src/engine/results.ts';
import { emptyScenario, type Scenario } from '../src/engine/scenario.ts';
import { arrange } from '../src/state/comps.ts';
import { setTeam } from '../src/state/edit.ts';

/** The strong comps of the day, and which of them are about even in the simulator. */
export async function fetchComps(getJson: GetJson, data: GameData): Promise<CompFile> {
  const { body } = (await getJson(SOURCES.comps))!;
  const comps = pickComps(body, data);
  return { updated: new Date().toISOString().slice(0, 10), comps, matches: closeMatches(comps, data) };
}

/** Pairs of comps that give a close fight. */
export function closeMatches(comps: readonly Comp[], data: GameData): [number, number][] {
  const matches: [number, number][] = [];
  for (let b = 1; b < comps.length; b++) {
    for (let a = 0; a < b; a++) {
      const s = emptyScenario();
      setTeam(s, 0, { units: arrange(comps[a]!.units, data) }, data);
      setTeam(s, 1, { units: arrange(comps[b]!.units, data) }, data);
      // Most pairs are far from even, and a few fights are enough to tell.
      if (isClose(data, s, 10, 0.2) && isClose(data, s, 40, 0.3)) matches.push([a, b]);
    }
  }
  return matches;
}

/** Whether both sides win at least the given share of so many fights. */
function isClose(data: GameData, scenario: Scenario, fights: number, share: number): boolean {
  const wins = [0, 0];
  for (let seed = 1; seed <= fights; seed++) {
    const { winner } = fight(data, scenario, seed);
    if (winner >= 0) wins[winner]!++;
  }
  return Math.min(...wins) >= fights * share;
}
