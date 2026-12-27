import { findRow, rowAt } from '../data/curves.ts';
import type { AbilityDef, RoleRules, UnitDef, UnitStats } from '../data/types.ts';
import { type CalcSource, evalCalc } from './calc.ts';
import { type Point, pointOf } from './hex.ts';
import { RULES, WALK_SPEED } from './rules.ts';
import type { Kit, ParamValue } from './script.ts';
import type { Sim, Team } from './sim.ts';
import { type Bonus, type Buff, type BuffOptions, STAT_KEYS, type Stats, zeroStats } from './stats.ts';
import { type AttackTiming, attackTiming } from './timing.ts';

export type DamageType = 'physical' | 'magic' | 'true';
/** `proc` covers items, traits and augments; `dot` is damage over time that cannot trigger anything. */
export type HitKind = 'attack' | 'ability' | 'proc' | 'dot';

export interface Hit {
  src: Unit | null;
  tgt: Unit;
  type: DamageType;
  kind: HitKind;
  /** What dealt the damage: `attack`, `ability`, or the id of an item, trait or augment. */
  by: string;
  /** Damage before amplification and mitigation. Handlers may change it. */
  amount: number;
  crit: boolean;
  /** Extra Damage Amp for this hit (adds to the attacker's). */
  amp: number;
  /** Independent multiplier. */
  mul: number;
  /** Extra critical strike damage for this hit. */
  critBonus: number;
  /** Share of armor or magic resist ignored. */
  pen: number;
  /** Comes from something that stays on the board, not from a projectile. */
  lingering: boolean;
  /** Radiates from the champion, so that R&B does not count it as damage of an ability. */
  aura: boolean;
  /** What remains after extra durability for this hit (multiply into it). */
  keep: number;
  /** Somebody else takes a share of this hit instead. */
  redirect: { to: Unit; share: number } | null;
  /** The attacker's side only: base damage with critical strike and effect modifiers, without Damage Amp. */
  raw: number;
  /** After amplification, before mitigation. */
  pre: number;
  /** After mitigation, including what shields absorbed. */
  dealt: number;
  /** Health actually lost. */
  lost: number;
  /** Damage left over after the target died. */
  over: number;
  killed: boolean;
}

export interface AttackEvent {
  src: Unit;
  tgt: Unit;
  amount: number;
  type: DamageType;
  /** On-hit effectiveness, 1 for a regular attack. */
  eff: number;
  /** Damage multiplier. */
  mul: number;
  amp: number;
  pen: number;
  crit?: boolean;
  /** Extra on-hit magic damage etc. belongs in `hit` handlers; this one is for the kit's own rider. */
  onLand?: (h: Hit) => void;
  /** False for extra bolts and ricochets. */
  main: boolean;
  /** Counts as ability damage (e.g. an attack replaced by a spell). */
  ability?: boolean;
}

export type StatusKey =
  | 'stun'
  | 'airborne'
  | 'root'
  | 'disarm'
  | 'taunt'
  | 'captivate'
  | 'slow'
  | 'weaken'
  | 'vulnerable'
  | 'shred'
  | 'sunder'
  | 'burn'
  | 'wound'
  /** Cannot be targeted or hit by enemies at all. */
  | 'untargetable'
  /** Cannot be targeted by attacks. */
  | 'shroud'
  /** Immune to crowd control. */
  | 'unstoppable'
  | 'invulnerable';

interface StatusEntry {
  value: number;
  until: number;
  src: Unit | null;
}

export interface Shield {
  amount: number;
  start: number;
  until: number;
  /** Loses its strength evenly over its duration. */
  decay: number;
  by: string;
  src: Unit | null;
}

/** Events of one champion. Handlers registered on the simulation get the champion as first argument. */
export interface UnitHooks {
  /** An attack is being released. Handlers can change it. */
  attack: (e: AttackEvent) => void;
  /** An attack landed: apply on-hit effects scaled by `e.eff`. */
  hit: (e: AttackEvent, h: Hit) => void;
  attacked: (e: AttackEvent, h: Hit) => void;
  deal: (h: Hit) => void;
  take: (h: Hit) => void;
  dealt: (h: Hit) => void;
  taken: (h: Hit) => void;
  /** A Trickshot ricochet of the hit `from` reached `t` with a share of its damage. */
  ricochet: (from: Hit, t: Unit, share: number) => void;
  castStart: () => void;
  cast: () => void;
  mana: (spent: number) => void;
  kill: (victim: Unit) => void;
  takedown: (victim: Unit) => void;
  /** Lethal damage. Return true after restoring health to survive. */
  dying: (h: Hit | null) => unknown;
  death: (h: Hit | null) => void;
  /** Joined in the middle of the fight. */
  summoned: () => void;
  /** Received healing. */
  healed: (amount: number, overflow: number, from: Unit | null) => void;
  shielded: (amount: number, from: Unit | null) => void;
  /** Was hit by crowd control. */
  cc: (key: StatusKey, time: number, from: Unit | null) => void;
}
export type HookName = keyof UnitHooks;

export interface Move {
  from: Point;
  to: number;
  /** Progress from 0 to 1. */
  p: number;
  /** Hexes per second. */
  speed: number;
  dash: boolean;
  done?: () => void;
}

export interface Tally {
  physical: number;
  magic: number;
  true: number;
  /** Damage dealt by source. */
  by: Record<string, number>;
  taken: number;
  mitigated: number;
  absorbed: number;
  healing: number;
  shielding: number;
  kills: number;
  casts: number;
  attacks: number;
  cc: number;
  /** Seconds alive. */
  alive: number;
}

// biome-ignore lint/suspicious/noExplicitAny: handler signatures are enforced by `on` and `emit`
type AnyFn = (...args: any[]) => any;

const NEVER = Number.POSITIVE_INFINITY;

/** Adds a bonus to a set of attributes. Extra mana from all sources multiplies, the rest adds up. */
function accumulate(s: Stats, b: Bonus, stacks = 1): void {
  for (const k of STAT_KEYS) {
    const v = b[k];
    if (!v) continue;
    if (k === 'manaMul') s.manaMul = (1 + s.manaMul) * (1 + v * stacks) - 1;
    else s[k] += v * stacks;
  }
}

export class Unit implements CalcSource {
  readonly sim: Sim;
  readonly id: number;
  readonly team: Team;
  readonly def: UnitDef;
  star: number;
  kit: Kit;
  ability: AbilityDef;
  base: { hp: number; ad: number } & Omit<UnitStats, 'hp' | 'ad'>;
  role: RoleRules | null;
  readonly timing: AttackTiming;

  /** Id of the scenario entry this champion came from. */
  setupId = '';
  /** Champion it counts as, whatever an augment turned it into. */
  baseId: string;
  items: string[] = [];
  traits: Set<string>;
  params: Record<string, ParamValue> = {};
  owner: Unit | null = null;
  /** Summons and props that do not keep the fight going or hurt the player. */
  counts = true;
  summon = false;
  /** Stands still and never acts. */
  passive = false;
  /** Moves on its own instead of walking, over everybody else and without taking up a hex. */
  roams = false;

  hp = 0;
  mana = 0;
  /** Mana at the start of the fight. */
  startMana: number;
  /** Weakened copies have a share of the original's maximum health. */
  hpScale = 1;
  /** Never uses basic attacks. */
  noAttack = false;
  /** Attack speed never changes (the kit turns bonuses into something else). */
  fixedAttackSpeed = false;
  alive = true;
  diedAt = -1;
  shields: Shield[] = [];

  cell: number;
  startCell: number;
  pos: Point;
  move: Move | null = null;
  target: Unit | null = null;
  /** Champion that taunted this one. */
  tauntedBy: Unit | null = null;

  /** Main and secondary counters used by abilities (`Stack` and `Stack2` in formulas). */
  stack = 0;
  stack2 = 0;
  vars: Record<string, number> = {};
  casts = 0;
  attacks = 0;
  /** Number of Precision sources. */
  precision = 0;

  /** Progress of the attack cycle, 1 = ready. */
  cycle = 1;
  windingUp = false;
  /** The follow-through of the last attack ends here. */
  recoverUntil = 0;
  /** No attack begins before this moment. */
  attackFrom: number = RULES.attackDelay;
  casting: { fireAt: number; target: Unit | null } | null = null;
  busyUntil = 0;
  manaLockUntil = 0;
  /** Waits for a path until then. */
  stuckUntil = 0;
  /** Changes to upcoming attacks, consumed one per attack. */
  empowered: { left: number; fn: (e: AttackEvent) => void; done?: () => void }[] = [];

  tally: Tally = {
    physical: 0,
    magic: 0,
    true: 0,
    by: {},
    taken: 0,
    mitigated: 0,
    absorbed: 0,
    healing: 0,
    shielding: 0,
    kills: 0,
    casts: 0,
    attacks: 0,
    cc: 0,
    alive: 0,
  };
  readonly hurtBy = new Map<Unit, number>();
  /** Status effects that never stick. */
  readonly immune = new Set<StatusKey>();
  nextBurn = 0;

  private readonly perm: Stats = zeroStats();
  private permKeep = 1;
  readonly buffs = new Map<string, Buff>();
  private readonly live: { fn: (u: Unit) => Bonus; order: number }[] = [];
  private stats: Stats = zeroStats();
  private keep = 1;
  private dirty = true;
  private knownMaxHp = 0;
  private readonly statuses = new Map<StatusKey, StatusEntry[]>();
  private readonly hooks = new Map<HookName, AnyFn[]>();
  private thresholds: { frac: number; fn: () => void }[] = [];

  constructor(sim: Sim, id: number, team: Team, def: UnitDef, star: number, cell: number, kit: Kit) {
    this.sim = sim;
    this.id = id;
    this.team = team;
    this.def = def;
    this.baseId = def.id;
    this.star = star;
    this.kit = kit;
    this.ability = def.ability;
    const i = star - 1;
    this.base = { ...def.stats, hp: def.stats.hp[i]!, ad: def.stats.ad[i]! };
    this.startMana = def.stats.manaStart;
    this.role = def.role ? sim.data.roles[def.role.cls] : null;
    if (def.role) this.perm.speed = (RULES.roleSpeed[def.role.cls] ?? 0) / WALK_SPEED;
    this.timing = attackTiming(def);
    this.traits = new Set(def.traits);
    this.cell = cell;
    this.startCell = cell;
    this.pos = { ...pointOf(cell) };
    this.refresh();
    this.hp = this.maxHp;
    this.knownMaxHp = this.maxHp;
  }

  // ---- stats -------------------------------------------------------------------------------

  /** Permanent bonus for this fight. */
  add(b: Bonus): void {
    accumulate(this.perm, b);
    if (b.dur) this.permKeep *= 1 - b.dur;
    this.dirty = true;
    this.syncHealth();
  }

  /** Changes maximum health by exactly this much, whatever percentages the champion has. */
  shiftMaxHp(amount: number): void {
    const { hpPct, hpMul } = this.s;
    this.add({ hp: amount / ((1 + hpPct) * (1 + hpMul) * this.hpScale) });
  }

  /** Temporary, stacking or replaceable bonus. */
  buff(id: string, o: BuffOptions): Buff {
    const { time, max, decay, stacks = 1, onEnd, ...stats } = o;
    const now = this.sim.t;
    const until = time === undefined ? NEVER : now + time;
    const old = this.buffs.get(id);
    const count = max === undefined ? stacks : Math.min(max, (old?.stacks ?? 0) + stacks);
    const b: Buff = { id, stats, stacks: count, start: now, until, decay: Boolean(decay), ...(onEnd ? { onEnd } : {}) };
    this.buffs.set(id, b);
    this.dirty = true;
    this.syncHealth();
    return b;
  }

  unbuff(id: string): void {
    const b = this.buffs.get(id);
    if (!b) return;
    this.buffs.delete(id);
    this.dirty = true;
    b.onEnd?.();
    this.syncHealth();
  }

  buffStacks(id: string): number {
    return this.buffs.get(id)?.stacks ?? 0;
  }

  /**
   * Bonus that is recomputed continuously, for example from missing health. If it is calculated
   * from other attributes, it needs a higher `order` than the live bonuses it has to include:
   * 1 for items that convert attributes, 2 for champions that do, 3 for everything that only reads.
   */
  addLive(fn: (u: Unit) => Bonus, order = 0): void {
    this.live.push({ fn, order });
    this.live.sort((a, b) => a.order - b.order);
    this.dirty = true;
  }

  private refresh(): void {
    if (!this.dirty) return;
    this.dirty = false;
    const s = { ...this.perm };
    let keep = this.permKeep;
    const now = this.sim.t;
    for (const b of this.buffs.values()) {
      const f = b.decay ? Math.max(0, (b.until - now) / (b.until - b.start)) * b.stacks : b.stacks;
      accumulate(s, b.stats, f);
      if (b.stats.dur) keep *= b.decay ? 1 - b.stats.dur * f : (1 - b.stats.dur) ** b.stacks;
    }
    this.stats = s;
    this.keep = keep;
    for (const { fn } of this.live) {
      const b = fn(this);
      accumulate(s, b);
      if (b.dur) this.keep *= 1 - b.dur;
    }
  }

  /** Keeps current health in step when maximum health changes. */
  private syncHealth(): void {
    const max = this.maxHp;
    if (max === this.knownMaxHp) return;
    if (max > this.knownMaxHp) this.hp += max - this.knownMaxHp;
    this.hp = Math.min(this.hp, max);
    this.knownMaxHp = max;
  }

  get s(): Stats {
    this.refresh();
    return this.stats;
  }

  get maxHp(): number {
    const s = this.s;
    const bonus = (this.base.hp + s.hp) * (1 + s.hpPct) - this.base.hp;
    return Math.max(1, (this.base.hp + bonus * (1 + s.hpMul)) * this.hpScale);
  }
  get hpFrac(): number {
    return this.hp / this.maxHp;
  }
  get ad(): number {
    return this.base.ad * this.adRatio;
  }
  /** 1 + bonus attack damage. */
  get adRatio(): number {
    const s = this.s;
    return Math.max(0, 1 + s.ad * (1 + s.adMul));
  }
  /** Ability power as a ratio (1 = 100 AP). */
  get ap(): number {
    const s = this.s;
    return Math.max(0, 1 + s.ap * (1 + s.apMul));
  }
  /** Bonus attack speed from every source, overtime included. */
  get bonusAs(): number {
    return this.s.as + this.sim.overtimeStacks * RULES.overtime.attackSpeed;
  }
  get as(): number {
    if (this.fixedAttackSpeed) return this.base.as * (1 - this.statusValue('slow'));
    const raw = this.base.as * (1 + Math.max(-0.9, this.bonusAs));
    return Math.min(RULES.maxAttackSpeed, raw * (1 - this.statusValue('slow')));
  }
  get armor(): number {
    const s = this.s;
    return (this.base.armor + s.armor) * (1 + s.armorPct);
  }
  get mr(): number {
    const s = this.s;
    return (this.base.mr + s.mr) * (1 + s.mrPct);
  }
  get range(): number {
    return this.base.range + this.s.range;
  }
  get maxMana(): number {
    const s = this.s;
    if (!this.base.mana) return 0;
    return Math.max(1, (this.base.mana - s.manaCostFlat) * (1 - s.manaCost));
  }
  get critChance(): number {
    return this.base.crit + this.s.crit;
  }
  /** Damage multiplier of a critical strike, including converted excess chance. */
  get critMultiplier(): number {
    const extra = Math.max(0, this.critChance - 1) * RULES.critOverflow;
    return this.base.critDmg + this.s.critDmg + extra + Math.max(0, this.precision - 1) * RULES.extraPrecision;
  }
  /** Share of damage that gets through durability. */
  get durabilityKeep(): number {
    this.refresh();
    return this.keep;
  }
  get attackMana(): number {
    if (!this.role || this.def.role?.resource !== 'Mana') return 0;
    return this.role.attackMana + this.s.attackMana;
  }
  get shield(): number {
    let sum = 0;
    for (const s of this.shields) sum += s.amount;
    return sum;
  }

  /** Share of the attack cycle that passes before the hit or projectile is released. */
  get windup(): number {
    return Math.min(0.6, this.timing.windup * this.base.as);
  }

  /** Changes the star level before the fight. */
  setStar(star: number): void {
    this.star = star;
    this.base.hp = this.def.stats.hp[star - 1]!;
    this.base.ad = this.def.stats.ad[star - 1]!;
    this.add({});
  }

  /** Clears everything that belongs to the moment: position, actions, status effects. */
  reset(cell: number): void {
    this.cell = cell;
    this.pos = { ...pointOf(cell) };
    this.move = null;
    this.target = null;
    this.tauntedBy = null;
    this.casting = null;
    this.windingUp = false;
    this.cycle = 1;
    this.recoverUntil = this.busyUntil = this.manaLockUntil = this.sim.t;
    this.shields = [];
    this.statuses.clear();
    this.hurtBy.clear();
  }

  /** Bonus attributes compared to the champion's own. */
  get bonusHp(): number {
    return this.maxHp - this.base.hp;
  }

  // ---- data --------------------------------------------------------------------------------

  /** Tunable of the ability at the current star level. Ones that not every patch has get a fallback. */
  row(name: string, fallback?: number): number {
    const r = findRow(this.ability.rows, name);
    if (r !== undefined) return rowAt(r, this.star);
    if (fallback === undefined) this.sim.diagnose?.add(`${this.def.id}: row ${name}`);
    return fallback ?? 0;
  }
  hasRow(name: string): boolean {
    return findRow(this.ability.rows, name) !== undefined;
  }
  /** Current value of one of the ability's formulas. */
  calc(name: string): number {
    if (this.sim.diagnose && !this.ability.calcs[name]) this.sim.diagnose.add(`${this.def.id}: formula ${name}`);
    return evalCalc(this.ability.calcs, name, this);
  }
  hasCalc(name: string): boolean {
    return this.ability.calcs[name] !== undefined;
  }
  scaling(name: string): number | undefined {
    switch (name) {
      case 'AbilityPower':
        return this.ap;
      case 'AttackDamage':
        return this.adRatio;
      case 'HealthMax':
        return this.maxHp;
      case 'Health':
        return this.hp;
      case 'Armor':
        return this.armor;
      case 'MagicResist':
        return this.mr;
      case 'AttackSpeed':
        return this.as;
      case 'Level':
        return this.team.level;
      case 'Gold':
        return this.team.gold;
      case 'Stack':
        return this.stack;
      case 'Stack2':
        return this.stack2;
      case 'ManaPerAttack':
        return this.attackMana;
      default:
        return undefined;
    }
  }
  runtime(calc: string): number {
    return this.vars[calc] ?? 0;
  }

  param<T extends ParamValue>(key: string, fallback: T): T {
    const v = this.params[key];
    return (v === undefined ? fallback : v) as T;
  }

  // ---- events ------------------------------------------------------------------------------

  on<K extends HookName>(name: K, fn: UnitHooks[K]): () => void {
    const list = this.hooks.get(name);
    if (list) list.push(fn);
    else this.hooks.set(name, [fn]);
    return () => {
      const l = this.hooks.get(name);
      if (l)
        this.hooks.set(
          name,
          l.filter((x) => x !== fn),
        );
    };
  }

  emit<K extends HookName>(name: K, ...args: Parameters<UnitHooks[K]>): boolean {
    let result = false;
    const own = this.hooks.get(name);
    if (own) for (const fn of own) if (fn(...args) === true) result = true;
    const shared = this.sim.hooks.get(name);
    if (shared) for (const fn of shared) if (fn(this, ...args) === true) result = true;
    return result;
  }

  /** Runs once when health falls below a share of the maximum. */
  onBelow(frac: number, fn: () => void): void {
    this.thresholds.push({ frac, fn });
  }
  checkThresholds(): void {
    if (!this.thresholds.length) return;
    const f = this.hpFrac;
    const due = this.thresholds.filter((x) => f < x.frac);
    if (!due.length) return;
    this.thresholds = this.thresholds.filter((x) => f >= x.frac);
    for (const x of due) if (this.alive) x.fn();
  }

  /** Changes the next `n` attacks. */
  empower(n: number, fn: (e: AttackEvent) => void, done?: () => void): void {
    this.empowered.push({ left: n, fn, ...(done ? { done } : {}) });
  }

  // ---- status effects ----------------------------------------------------------------------

  has(key: StatusKey): boolean {
    const list = this.statuses.get(key);
    if (!list) return false;
    const now = this.sim.t;
    for (const e of list) if (e.until > now) return true;
    return false;
  }
  /** Strongest active instance; the same effect does not add up. */
  statusValue(key: StatusKey): number {
    const list = this.statuses.get(key);
    if (!list) return 0;
    const now = this.sim.t;
    let best = 0;
    for (const e of list) if (e.until > now && e.value > best) best = e.value;
    return best;
  }
  /** Whoever the strongest active instance came from, and among equals the one that lasts longest. */
  statusSource(key: StatusKey): Unit | null {
    const list = (this.statuses.get(key) ?? []).filter((e) => e.until > this.sim.t);
    return list.sort((a, b) => b.value - a.value || b.until - a.until)[0]?.src ?? null;
  }
  statusUntil(key: StatusKey): number {
    let until = 0;
    for (const e of this.statuses.get(key) ?? []) until = Math.max(until, e.until);
    return until;
  }
  /** Low-level: `Sim` applies immunities and duration changes before calling this. */
  setStatus(key: StatusKey, value: number, time: number, src: Unit | null): void {
    if (this.immune.has(key)) return;
    const until = this.sim.t + time;
    const list = (this.statuses.get(key) ?? []).filter((e) => e.until > this.sim.t);
    const same = list.find((e) => e.src === src && e.value === value);
    if (same) same.until = Math.max(same.until, until);
    else list.push({ value, until, src });
    this.statuses.set(key, list);
  }
  clearStatus(...keys: StatusKey[]): void {
    for (const k of keys) this.statuses.delete(k);
  }
  get disabled(): boolean {
    return this.has('stun') || this.has('airborne');
  }
  get targetable(): boolean {
    return this.alive && !this.has('untargetable');
  }

  // ---- upkeep ------------------------------------------------------------------------------

  /** Expires buffs and shields. Called every tick. */
  upkeep(): void {
    const now = this.sim.t;
    if (this.live.length) this.dirty = true;
    for (const b of this.buffs.values()) {
      if (b.decay) this.dirty = true;
      if (b.until <= now) this.unbuff(b.id);
    }
    if (this.shields.length) {
      const dt = 1 / RULES.tickRate;
      for (const s of this.shields) if (s.decay) s.amount = Math.max(0, s.amount - s.decay * dt);
      this.shields = this.shields.filter((s) => s.until > now && s.amount > 0.01);
    }
    if (this.dirty) this.syncHealth();
  }
}
