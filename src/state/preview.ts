import type { GameData } from '../data/types.ts';
import { TRAITS } from '../engine/effects/traits.ts';
import { countTraits, type Resolved, resolveTeam, type TraitCount } from '../engine/roster.ts';
import type { Scenario } from '../engine/scenario.ts';
import { createSim } from '../engine/setup.ts';
import type { Unit } from '../engine/unit.ts';

/** What the boards amount to when the fight begins. The editor shows its numbers from here. */
export interface Preview {
  /** Champions in the state they enter the fight in, by scenario id. */
  units: Map<string, Unit>;
  /** Allies that traits, items and augments bring along. */
  extras: Unit[];
  resolved: [Resolved[], Resolved[]];
  traits: [TraitCount[], TraitCount[]];
  /** Set when a script failed. The boards can still be edited. */
  error: string | null;
}

export function makePreview(data: GameData, scenario: Scenario): Preview {
  const resolved = scenario.teams.map((t) => resolveTeam(t, data)) as [Resolved[], Resolved[]];
  const traits = scenario.teams.map((t, i) => countTraits(t, resolved[i]!, data, (trait) => TRAITS[trait]?.count)) as [
    TraitCount[],
    TraitCount[],
  ];
  try {
    const sim = createSim(data, scenario, { seed: 1 });
    sim.start();
    return {
      units: new Map(sim.units.filter((u) => u.setupId).map((u) => [u.setupId, u])),
      extras: sim.units.filter((u) => !u.setupId),
      resolved,
      traits,
      error: null,
    };
  } catch (err) {
    console.error(err);
    return { units: new Map(), extras: [], resolved, traits, error: err instanceof Error ? err.message : String(err) };
  }
}
