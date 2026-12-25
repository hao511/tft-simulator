import type { GameData, UnitDef } from './types.ts';

/**
 * Strong boards of the current patch. They come from the match statistics of tactics.tools: which
 * champions end a game together, how many stars they usually have and what they carry.
 */

/** A champion without its hex, which the statistics do not know. */
export interface CompUnit {
  id: string;
  star: number;
  items: string[];
  /** What the champion has usually become by then, as the id of one of its variants. */
  form?: string;
}

export interface Comp {
  units: CompUnit[];
  /** Average placement of everybody who ended a game with a board like this. */
  place: number;
}

/** `public/data/comps.json` */
export interface CompFile {
  /** Day the comps were picked, as YYYY-MM-DD. */
  updated: string;
  comps: Comp[];
  /** Pairs of comps, by index, that give a close fight. */
  matches: [number, number][];
}

/** A group of similar boards in the statistics, reduced to the parts that are used here. */
interface Group {
  /** Number of boards and their average placement. */
  count: number;
  place: number;
  /** The most common boards in full. `spatItems` are emblems. */
  comps: { units: string[]; spatItems: string[]; count: number }[];
  /** Champion, stars, number of boards. */
  units: [string, number, number, ...number[]][];
  /** Trait, breakpoint, number of boards. */
  traits: [string, number, number, ...number[]][];
  /** Number of boards on which a champion held so many items, by `<champion>-<items>`. */
  unitItemCounts: Record<string, number[]>;
  unitItems: { unitId: string; itemId: string; count: number }[];
  unitItemPairs: { unitId: string; items: string[]; count: number }[];
}

const MAX_COMPS = 12;
const MIN_COMPS = 6;
/** Boards the statistics have to cover. It takes about a day after a patch until they do. */
const MIN_BOARDS = 20_000;
/** Share of all boards that makes a group common enough to trust its placement. */
const MIN_SHARE = 0.005;
/** Champions with a full build, which is what the items of a game are enough for at level 8. */
const HOLDERS = 3;

/** The strongest comps first. Throws when the statistics do not say enough yet. */
export function pickComps(raw: unknown, data: GameData): Comp[] {
  const { groups, count } = raw as { groups: { full: Group }[]; count: number };
  if (count < MIN_BOARDS) throw new Error(`the statistics only cover ${count} boards so far`);
  // The statistics write a few ids with other capitals.
  const ids = new Map([...data.units, ...data.items].map((x) => [x.id.toLowerCase(), x.id]));
  const known = (id: string) => ids.get(id.toLowerCase());
  const champions = new Map(data.units.map((u) => [u.id, u]));
  const unique = new Set(data.traits.filter((t) => t.unique).map((t) => t.id));
  const craftable = new Set(data.items.filter((i) => i.kind === 'craftable').map((i) => i.id));

  const comps: Comp[] = [];
  for (const { full: g } of [...groups].sort((a, b) => a.full.place - b.full.place)) {
    if (g.count < count * MIN_SHARE) continue;
    const board = g.comps
      .filter((c) => !c.spatItems.length && c.units.every(known) && new Set(c.units).size === c.units.length)
      .sort((a, b) => b.count - a.count)[0];
    if (!board) continue;
    const equipped = (id: string) => g.unitItemCounts[`${id}-3`]?.[0] ?? 0;
    const holders = [...board.units].sort((a, b) => equipped(b) - equipped(a)).slice(0, HOLDERS);
    comps.push({
      place: Math.round(g.place * 100) / 100,
      units: board.units.map((id) => {
        const form = usualForm(g, champions.get(known(id)!)!);
        return {
          id: known(id)!,
          star: g.units.filter((u) => u[0] === id).sort((a, b) => b[2] - a[2])[0]?.[1] ?? 1,
          items: holders.includes(id) ? usualItems(g, id) : [],
          ...(form ? { form } : {}),
        };
      }),
    });
  }
  if (comps.length < MIN_COMPS) throw new Error(`the statistics only contain ${comps.length} usable comps`);
  return comps.slice(0, MAX_COMPS);

  /**
   * The variant a champion mostly appears as, or nothing when that is how it starts out. Only
   * variants with a unique trait of their own can be told apart, such as the career of Seraphine.
   */
  function usualForm(g: Group, u: UnitDef): string | undefined {
    const boards = (traits: string[] | undefined) =>
      Math.max(0, ...g.traits.filter(([id]) => unique.has(id) && traits?.includes(id)).map((t) => t[2]));
    let best: string | undefined;
    let most = boards(u.traits);
    for (const [id, { traits }] of Object.entries(u.variants)) {
      const n = boards(traits);
      if (n > most) [best, most] = [id, n];
    }
    return best;
  }

  /** The most common pair of items, and whatever is most often combined with both of them. */
  function usualItems(g: Group, unit: string): string[] {
    const usable = (items: string[]) => items.every((i) => craftable.has(known(i) ?? ''));
    const pairs = g.unitItemPairs.filter((p) => p.unitId === unit && usable(p.items)).sort((a, b) => b.count - a.count);
    const pair = pairs[0]?.items ?? [];
    const together = (a: string, b: string) =>
      pairs.find((p) => (p.items[0] === a && p.items[1] === b) || (p.items[0] === b && p.items[1] === a))?.count ?? 0;
    const rest = g.unitItems
      .filter((x) => x.unitId === unit && usable([x.itemId]) && !pair.includes(x.itemId))
      .map((x) => ({ ...x, fits: Math.min(...pair.map((i) => together(i, x.itemId))) }))
      .sort((a, b) => b.fits - a.fits || b.count - a.count)
      .map((x) => x.itemId);
    return [...pair, ...rest].slice(0, 3).map((i) => known(i)!);
  }
}
