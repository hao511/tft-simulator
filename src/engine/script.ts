import type { AugmentDef, ItemDef, Loc, TraitDef } from '../data/types.ts';
import type { Sim, Team } from './sim.ts';
import type { AttackEvent, Unit } from './unit.ts';

/** How closely a script follows the real thing. Shown in the UI. */
export type Fidelity =
  /** Implemented from the official description. */
  | 'full'
  /** Implemented, but some timing, targeting or number is an estimate. */
  | 'approx'
  /** No script: derived from the data by the fallback interpreter. */
  | 'auto'
  /** Has no effect during a fight (economy, shops, ...). */
  | 'noncombat'
  /** Affects combat but is not simulated yet. */
  | 'missing';

export type ParamValue = number | boolean | string | string[] | number[];

/** Something about an effect that the player has to tell us, such as stacks from earlier rounds. */
export interface ParamDef {
  key: string;
  label: Loc;
  type: 'number' | 'toggle' | 'select' | 'trait' | 'champions' | 'cells';
  def: ParamValue;
  /** Default while a champion is on the team that can only be there once it has come to this, by id. */
  defWith?: Record<string, ParamValue>;
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: Loc }[];
  /** For `champions`: only holders of this trait can be picked. */
  trait?: string;
  /** For `champions`: only champions of this cost can be picked. */
  cost?: number;
  /** For `champions` and `cells`: how many can be picked. */
  count?: number;
  /** For `cells`: what stands on them. */
  unit?: string;
  hint?: Loc;
}

/** Settings with the defaults that fit the champions on the team. */
export const paramsFor = (defs: readonly ParamDef[] | undefined, champions: readonly string[]) =>
  defs?.map((d) => {
    const id = Object.keys(d.defWith ?? {}).find((x) => champions.includes(x));
    return id ? { ...d, def: d.defWith![id]! } : d;
  });

/** Combat behaviour of a champion. */
export interface Kit {
  fidelity?: Fidelity;
  params?: ParamDef[];
  /** Seconds from the start of the cast to its effect. */
  windup?: number | ((u: Unit) => number);
  /** Seconds until the champion can act again. */
  time?: number | ((u: Unit) => number);
  /** Seconds without mana gain after the effect. */
  lock?: number | ((u: Unit) => number);
  /** No mana is gained while empowered attacks from the last cast are left. */
  lockEmpowered?: boolean;
  /** How close the target has to be to start casting. Defaults to the attack range. */
  castRange?: number;
  /** Runs once before the fight, before traits, items and augments are applied. */
  init?(u: Unit): void;
  /** Releases the ability. `t` is the current target and can be missing for self casts. */
  cast?(u: Unit, t: Unit | null): void;
  /** Extra condition for casting. */
  canCast?(u: Unit): boolean;
  /** Changes a basic attack before it is released. Return false to replace it completely. */
  attack?(u: Unit, e: AttackEvent): unknown;
}

/** Reads a tunable by name. Missing ones are 0 unless there is a fallback. */
export type RowReader = (name: string, fallback?: number) => number;

export interface ItemCtx {
  u: Unit;
  sim: Sim;
  item: ItemDef;
  row: RowReader;
  /** Tunable whose values are listed by stage. */
  staged: (name: string) => number;
  param: <T extends ParamValue>(key: string) => T;
  cells: (key: string) => number[];
}
export interface ItemScript {
  fidelity?: Fidelity;
  params?: ParamDef[];
  /** Adds allies that come with the item, before anything is calculated. */
  prepare?(c: ItemCtx): void;
  apply(c: ItemCtx): void;
}

/** What a script gets before champions are set up, when it can still add to the board. */
export interface PrepareCtx {
  team: Team;
  sim: Sim;
  tier: number;
  row: RowReader;
  param: <T extends ParamValue>(key: string) => T;
  /** Champions with the trait. */
  holders: Unit[];
  /** Hexes chosen by the player in a `cells` setting. */
  cells: (key: string) => number[];
}

export interface TraitCtx {
  team: Team;
  foe: Team;
  sim: Sim;
  trait: TraitDef;
  /** Number of units counted. */
  count: number;
  /** Active breakpoint, counted from 1. */
  tier: number;
  row: RowReader;
  /** Champions with the trait. */
  holders: Unit[];
  /** Whole team at the start of the fight. */
  allies: Unit[];
  param: <T extends ParamValue>(key: string) => T;
  /** Champions chosen by the player in a `champions` setting, or the strongest ones by default. */
  picked: (key: string, from?: Unit[]) => Unit[];
  cells: (key: string) => number[];
  /** Tunables of an augment that changes this trait, or null when the team does not have it. */
  augment: (id: string) => RowReader | null;
}
export interface TraitScript {
  fidelity?: Fidelity;
  params?: ParamDef[];
  /** Adds allies that come with the trait, or changes champions before anything else is applied. */
  prepare?(c: PrepareCtx): void;
  /** Runs before the fight when at least one breakpoint is active. */
  apply(c: TraitCtx): void;
  /** Counts something other than unique champions. */
  count?: (holders: { star: number }[]) => number;
}

export interface AugmentCtx {
  team: Team;
  foe: Team;
  sim: Sim;
  augment: AugmentDef;
  row: RowReader;
  /** Tunable whose values are listed by stage. */
  staged: (name: string) => number;
  allies: Unit[];
  param: <T extends ParamValue>(key: string) => T;
  picked: (key: string, from?: Unit[]) => Unit[];
  cells: (key: string) => number[];
}
export interface AugmentScript {
  fidelity?: Fidelity;
  params?: ParamDef[];
  prepare?(c: PrepareCtx): void;
  apply(c: AugmentCtx): void;
}
