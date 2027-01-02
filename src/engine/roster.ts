import type { GameData, TraitDef, UnitDef } from '../data/types.ts';
import { heroVariant, kitFor } from './kits/index.ts';
import type { TeamSetup, UnitSetup } from './scenario.ts';
import { paramsFor, readParam } from './script.ts';

/**
 * Works out what a board really consists of: which champions are changed by hero augments or
 * chosen variants, which traits they have and how far each trait is developed. The engine and
 * the editor share this, so what the editor shows is what gets simulated.
 */

export interface Resolved {
  setup: UnitSetup;
  /** Definition with the variant's attributes, ability and traits applied. */
  def: UnitDef;
  /** Definition the champion counts as. */
  base: UnitDef;
  variant?: string;
  /** Own traits plus those from emblems. */
  traits: string[];
}

export interface TraitCount {
  trait: TraitDef;
  count: number;
  /** Number of breakpoints reached, 0 when inactive. */
  tier: number;
  /** Units needed for the next breakpoint. */
  next: number | null;
}

const cost = (d: UnitDef): number => d.cost;

/** Best copy first: star level, then items, then position. */
const byStrength = (a: UnitSetup, b: UnitSetup): number => b.star - a.star || b.items.length - a.items.length;

const merged = new WeakMap<UnitDef, Map<string, UnitDef>>();

/** A champion with one of its alternative kits. */
export function withVariant(def: UnitDef, variant: string | undefined, role?: UnitDef['role']): UnitDef {
  const v = variant ? def.variants[variant] : undefined;
  if (!v || !variant) return def;
  let cache = merged.get(def);
  if (!cache) {
    cache = new Map();
    merged.set(def, cache);
  }
  let out = cache.get(variant);
  if (!out) {
    out = {
      ...def,
      stats: { ...def.stats, ...v.stats },
      ability: {
        name: v.name.en ? v.name : def.ability.name,
        desc: v.desc,
        footer: v.footer,
        rows: v.rows,
        calcs: v.calcs,
      },
      traits: v.traits ?? def.traits,
      role: role ?? def.role,
    };
    cache.set(variant, out);
  }
  return out;
}

export function resolveTeam(team: TeamSetup, data: GameData): Resolved[] {
  const units = new Map(data.units.map((u) => [u.id, u]));
  const items = new Map(data.items.map((i) => [i.id, i]));
  const out: Resolved[] = [];
  for (const setup of team.units) {
    const base = units.get(setup.id);
    if (!base) continue;
    const form = paramsFor(kitFor(base).params, team.units)?.find((d) => d.key === 'variant');
    const chosen = readParam(setup.params?.variant, form);
    const variant = typeof chosen === 'string' && chosen ? chosen : undefined;
    out.push({ setup, base, def: withVariant(base, variant), ...(variant ? { variant } : {}), traits: [] });
  }
  for (const id of team.augments) {
    const hero = heroVariant(id, data);
    if (!hero) continue;
    const best = out.filter((r) => r.base.id === hero.unit).sort((a, b) => byStrength(a.setup, b.setup))[0];
    if (!best) continue;
    if (hero.def) {
      best.def = { ...hero.def, traits: best.base.traits, role: hero.role ?? hero.def.role, cost: cost(best.base) };
      best.variant = hero.def.id;
    } else if (hero.variant) {
      best.def = withVariant(best.base, hero.variant, hero.role);
      best.variant = hero.variant;
    }
  }
  for (const r of out) {
    const traits = new Set([...r.def.traits, ...(r.setup.traits ?? [])]);
    for (const id of r.setup.items) {
      const trait = items.get(id)?.trait;
      if (trait) traits.add(trait);
    }
    r.traits = [...traits];
  }
  return out;
}

/** Team slots that a board takes up. Baron Nashor needs two of them, dummies and summons none. */
export function teamSize(team: TeamSetup, data: GameData): number {
  let size = 0;
  for (const { id } of team.units) {
    const def = data.units.find((d) => d.id === id);
    if (def?.shop) size += def.traits.includes('DA_BaronNashor19_UniqueTrait') ? 2 : 1;
  }
  return size;
}

/** Distinct thresholds of a trait. A second entry at the same threshold is its prismatic form. */
export function thresholds(trait: TraitDef): { mins: number[]; prismatic: boolean } {
  const mins = [...new Set(trait.tiers.map((t) => t.min).filter((m) => m > 0))].sort((a, b) => a - b);
  const top = mins[mins.length - 1];
  const last = trait.tiers.filter((t) => t.min === top);
  return { mins, prismatic: last.some((t) => t.style === 5) && last.some((t) => t.style < 5) };
}

/** What the script of a trait says about counting it. */
interface Counting {
  count?: (holders: { star: number }[]) => number;
  params?: { key: string }[];
}

/** Active and inactive traits of a team, most developed first. */
export function countTraits(
  team: TeamSetup,
  resolved: Resolved[],
  data: GameData,
  scripts: (trait: string) => Counting | undefined = () => undefined,
): TraitCount[] {
  const holders = new Map<string, Map<string, UnitSetup>>();
  for (const r of resolved) {
    for (const t of r.traits) {
      let m = holders.get(t);
      if (!m) {
        m = new Map();
        holders.set(t, m);
      }
      // Copies of a champion count once; the best one represents them.
      const old = m.get(r.base.id);
      if (!old || r.setup.star > old.star) m.set(r.base.id, r.setup);
    }
  }
  const out: TraitCount[] = [];
  for (const trait of data.traits) {
    const list = [...(holders.get(trait.id)?.values() ?? [])];
    const bonus = team.traitBonus[trait.id] ?? 0;
    if (!list.length && !bonus) continue;
    const script = scripts(trait.id);
    const count = (script?.count?.(list) ?? list.length) + bonus;
    const { prismatic, ...all } = thresholds(trait);
    const unlocked = team.params[trait.id]?.prismatic === true;
    // Ten members of Ionic Spark stay golden until the quest is done. K/DA has no quest and only needs the stars.
    const locked = !prismatic && !unlocked && script?.params?.some((p) => p.key === 'prismatic');
    const mins = locked ? all.mins.filter((m) => trait.tiers.some((t) => t.min === m && t.style < 5)) : all.mins;
    let tier = mins.filter((m) => m <= count).length;
    if (!mins.length && list.length) tier = 1;
    if (prismatic && tier === mins.length && unlocked) tier++;
    out.push({ trait, count, tier, next: mins.find((m) => m > count) ?? null });
  }
  return out.sort((a, b) => Number(b.tier > 0) - Number(a.tier > 0) || b.tier - a.tier || b.count - a.count);
}
