import type { Comp, CompFile, CompUnit } from '../data/comps.ts';
import type { GameData, TraitDef, UnitDef } from '../data/types.ts';
import { TRAITS } from '../engine/effects/traits.ts';
import { countTraits, resolveTeam, type TraitCount } from '../engine/roster.ts';
import { newUid, type TeamSetup, type UnitSetup } from '../engine/scenario.ts';

/** Everything around ready-made comps that is not specific to a view. */

export interface CompList {
  comps: Comp[];
  /** Comps that give a close fight against each other. */
  matches: [Comp, Comp][];
}

/** The comps that can be put together with the given data. A new set leaves none of the old ones. */
export function compsFor(file: CompFile | null, data: GameData): CompList {
  const items = new Set(data.items.map((i) => i.id));
  const units = new Map(data.units.map((u) => [u.id, u]));
  const exists = (u: CompUnit) => {
    const def = units.get(u.id);
    return !!def && (!u.form || u.form in def.variants) && u.items.every((i) => items.has(i));
  };
  const fits = (c: Comp | undefined): c is Comp => !!c?.units.every(exists);
  return {
    comps: file?.comps.filter(fits) ?? [],
    matches: file?.matches.map((m) => m.map((i) => file.comps[i]) as [Comp, Comp]).filter((m) => m.every(fits)) ?? [],
  };
}

const CENTER = [3, 2, 4, 1, 5, 0, 6];
const CORNERS = [6, 0, 5, 1, 4, 2, 3];
/** Champions that hold the front row before anybody else has to join them. */
const FRONT = 4;

/**
 * Hexes where players usually have their champions: tanks in the middle of the front row, melee
 * damage dealers behind them, everybody with range in the last row and those with items in its
 * corners.
 */
export function arrange(units: readonly CompUnit[], data: GameData): UnitSetup[] {
  const defs = new Map(data.units.map((u) => [u.id, u]));
  const taken = new Set<string>();
  const out: UnitSetup[] = [];
  const put = (list: CompUnit[], rows: number[], cols: number[]) => {
    const free = rows.flatMap((row) => cols.map((col) => ({ row, col })));
    for (const u of list) {
      const at = free.find((x) => !taken.has(`${x.row}-${x.col}`));
      if (!at) return;
      taken.add(`${at.row}-${at.col}`);
      const params = u.form ? { params: { variant: u.form } } : {};
      out.push({ uid: newUid(), id: u.id, star: u.star, ...at, items: [...u.items], ...params });
    }
  };
  const byItems = [...units].sort((a, b) => b.items.length - a.items.length);
  const reach = (u: CompUnit) => defs.get(u.id)?.stats.range ?? 1;
  const tanks = byItems.filter((u) => defs.get(u.id)?.role?.cls === 'Tank');
  const spare = byItems.filter((u) => !tanks.includes(u) && reach(u) <= 1 && !u.items.length);
  const front = [...tanks, ...spare.slice(0, Math.max(0, FRONT - tanks.length))];
  const others = byItems.filter((u) => !front.includes(u));
  put(front, [0, 1, 2, 3], CENTER);
  put(
    others.filter((u) => reach(u) <= 2),
    [1, 2, 0, 3],
    CENTER,
  );
  put(
    others.filter((u) => reach(u) > 2),
    [3, 2, 1, 0],
    CORNERS,
  );
  return out;
}

/** Traits of a team, the strongest first. */
export const teamTraits = (team: TeamSetup, data: GameData): TraitCount[] =>
  countTraits(team, resolveTeam(team, data), data, (id) => TRAITS[id]?.count);

/** What players name a team after: its strongest trait and the champions its damage comes from. */
export function teamLeads(team: TeamSetup, data: GameData): { trait: TraitDef | undefined; carries: UnitDef[] } {
  const traits = teamTraits(team, data).filter((c) => c.tier > 0);
  const worth = (u: UnitSetup) => u.items.length * 10 + (data.units.find((d) => d.id === u.id)?.cost ?? 0);
  const dealers = [...team.units]
    .sort((a, b) => worth(b) - worth(a))
    .map((u) => ({ items: u.items.length, def: data.units.find((d) => d.id === u.id) }))
    .filter((u): u is { items: number; def: UnitDef } => !!u.def && u.def.role?.cls !== 'Tank');
  const equipped = dealers.filter((u) => u.items >= 2);
  return {
    trait: (traits.find((c) => !c.trait.unique) ?? traits[0])?.trait,
    carries: (equipped.length ? equipped.slice(0, 2) : dealers.slice(0, 1)).map((u) => u.def),
  };
}
