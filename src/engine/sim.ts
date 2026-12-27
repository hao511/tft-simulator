import type { GameData, ItemDef, UnitDef } from '../data/types.ts';
import {
  alongRay,
  boardCell,
  CELLS,
  COLS,
  cellNear,
  direction,
  distance,
  distanceToRay,
  gap,
  NEIGHBORS,
  nextStep,
  type Point,
  pointOf,
  quickestGoals,
  span,
} from './hex.ts';
import { kitFor } from './kits/index.ts';
import type { Recorder } from './recorder.ts';
import { Rng } from './rng.ts';
import { withVariant } from './roster.ts';
import { DT, RULES } from './rules.ts';
import type { Kit, ParamValue } from './script.ts';
import { type AttackEvent, type DamageType, type Hit, type HitKind, type HookName, Unit } from './unit.ts';

export class Team {
  readonly id: 0 | 1;
  readonly sim: Sim;
  units: Unit[] = [];
  level = 8;
  health = 100;
  gold = 0;
  /** Active traits. `tier` counts reached breakpoints and is 0 when there are too few units. */
  readonly traits = new Map<string, { count: number; tier: number }>();
  augments: string[] = [];
  params: Record<string, Record<string, ParamValue>> = {};
  vars: Record<string, number> = {};
  /** Damage that belongs to no champion, by the trait or augment that dealt it. */
  readonly dealt: Record<string, Record<DamageType, number>> = {};

  constructor(sim: Sim, id: 0 | 1) {
    this.sim = sim;
    this.id = id;
  }
  get foe(): Team {
    return this.sim.teams[this.id === 0 ? 1 : 0];
  }
  get alive(): Unit[] {
    return this.sim.order.filter((u) => u.team === this && u.alive);
  }
  tier(trait: string): number {
    return this.traits.get(trait)?.tier ?? 0;
  }
  holders(trait: string): Unit[] {
    return this.units.filter((u) => u.alive && u.traits.has(trait));
  }
  has(augment: string): boolean {
    return this.augments.includes(augment);
  }
}

export interface DamageInput {
  src: Unit | null;
  tgt: Unit;
  amount: number;
  type: DamageType;
  kind?: HitKind;
  by?: string;
  amp?: number;
  mul?: number;
  pen?: number;
  critBonus?: number;
  /** Forces or forbids a critical strike. */
  crit?: boolean;
  /** The amount is a share of damage that was already amplified. */
  fixed?: boolean;
  /** Comes from something that stays on the board, not from a projectile. */
  lingering?: boolean;
  /** Radiates from the champion, so that R&B does not count it as damage of an ability. */
  aura?: boolean;
}

export interface SummonInput {
  team: Team;
  def: UnitDef;
  star: number;
  cell: number;
  /** One of the unit's alternative kits. */
  variant?: string;
  owner?: Unit | null;
  counts?: boolean;
  /** Replaces the unit's own script. */
  kit?: Kit;
}

interface Task {
  at: number;
  seq: number;
  fn: () => void;
}

// biome-ignore lint/suspicious/noExplicitAny: handler signatures are enforced by `on`
type AnyFn = (...args: any[]) => any;

const pickNumber = (u: Unit, v: number | ((u: Unit) => number) | undefined, def: number): number =>
  v === undefined ? def : typeof v === 'function' ? v(u) : v;

/** One fight. Deterministic for a given data set, scenario and seed. */
export class Sim {
  readonly data: GameData;
  readonly rng: Rng;
  readonly stage: number;
  readonly round: number;
  readonly teams: [Team, Team];
  readonly units: Unit[] = [];
  /**
   * Everyone in random order. It decides who acts first and which of several equally good targets is
   * taken. Neither may depend on the order in which the board was filled.
   */
  readonly order: Unit[] = [];
  readonly grid: (Unit | null)[] = new Array(CELLS).fill(null);
  readonly hooks = new Map<HookName, AnyFn[]>();
  readonly rec: Recorder | null;
  /** Collects names that scripts ask for but the data does not have. */
  diagnose: Set<string> | null = null;
  t = 0;
  overtimeStacks = 0;
  started = false;
  over = false;
  winner: 0 | 1 | -1 = -1;

  private tick = 0;
  private seq = 0;
  private tasks: Task[] = [];
  private readonly startFns: (() => void)[] = [];
  private depth = 0;
  /** Strength of the ability effect being resolved and whose it is. */
  private echo: { src: Unit; mul: number } | null = null;

  constructor(data: GameData, o: { seed: number; stage: number; round: number; recorder?: Recorder | null }) {
    this.data = data;
    this.rng = new Rng(o.seed);
    this.stage = o.stage;
    this.round = o.round;
    this.rec = o.recorder ?? null;
    this.teams = [new Team(this, 0), new Team(this, 1)];
  }

  // ---- set-up ------------------------------------------------------------------------------

  addUnit(team: Team, def: UnitDef, star: number, cell: number, kit: Kit): Unit {
    const u = new Unit(this, this.units.length, team, def, star, cell, kit);
    this.units.push(u);
    team.units.push(u);
    this.grid[cell] = u;
    this.order.splice(this.rng.int(this.order.length + 1), 0, u);
    return u;
  }

  /**
   * Adds an ally that comes with a trait or augment before the fight. It gets team-wide bonuses like
   * everyone else, but surviving ones do not hurt the enemy player. When its hex is taken it moves
   * to the closest free one. Before the fight that is always the same, because the editor shows it.
   */
  enlist(o: SummonInput): Unit | null {
    let { cell } = o;
    if (this.grid[cell]) {
      const wanted = pointOf(cell);
      cell = this.started ? this.freeCell(cell) : this.ownCell(o.team, (c) => -gap(wanted, pointOf(c)));
    }
    if (cell < 0) return null;
    const u = this.addUnit(o.team, withVariant(o.def, o.variant), o.star, cell, o.kit ?? kitFor(o.def, o.variant));
    u.summon = true;
    u.owner = o.owner ?? null;
    u.counts = o.counts ?? true;
    return u;
  }

  /** Random completed item that suits a champion's role. Provided by the setup. */
  recommend: (u: Unit, kind: 'craftable' | 'radiant') => ItemDef | undefined = () => undefined;

  /** Free hex on the team's own half that scores best, or -1. The same one on both halves. */
  ownCell(team: Team, score: (cell: number) => number): number {
    let best = -1;
    let top = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < CELLS / 2; i++) {
      const c = boardCell(team.id, Math.floor(i / COLS), i % COLS);
      if (this.grid[c]) continue;
      const s = score(c);
      if (s > top) {
        top = s;
        best = c;
      }
    }
    return best;
  }

  /** Runs when the fight begins, after every bonus from traits, items and augments is in place. */
  onStart(fn: () => void): void {
    if (this.started) fn();
    else this.startFns.push(fn);
  }

  on<K extends HookName>(
    name: K,
    fn: (u: Unit, ...args: Parameters<import('./unit.ts').UnitHooks[K]>) => unknown,
  ): void {
    const list = this.hooks.get(name);
    if (list) list.push(fn);
    else this.hooks.set(name, [fn]);
  }

  // ---- time --------------------------------------------------------------------------------

  after(delay: number, fn: () => void): void {
    this.tasks.push({ at: this.t + Math.max(0, delay), seq: this.seq++, fn });
  }

  /**
   * Repeats while `owner` lives (or until the fight ends without one). Return false to stop.
   * The first run happens after `first` seconds, one interval by default.
   */
  every(interval: number, fn: (n: number) => unknown, o: { owner?: Unit; first?: number; times?: number } = {}): void {
    // Counted from the start: an interval that ends between two steps would otherwise get longer each time.
    const start = this.t + (o.first ?? interval);
    let n = 0;
    const run = () => {
      if (this.over || (o.owner && !o.owner.alive)) return;
      if (fn(n++) === false) return;
      if (o.times !== undefined && n >= o.times) return;
      this.after(start + n * interval - this.t, run);
    };
    if (o.times === undefined || o.times > 0) this.after(start - this.t, run);
  }

  start(): void {
    for (const u of this.units) {
      u.hp = u.maxHp * u.param('hpPct', 1);
      u.mana = u.startMana;
    }
    this.started = true;
    for (const fn of this.startFns) fn();
    // Nobody has moved yet when champions with range choose their first target.
    for (const u of this.order) if (u.range > 1) u.target = this.pickTarget(u);
    this.rec?.frame(this, true);
  }

  run(until = Number.POSITIVE_INFINITY): void {
    if (!this.started) this.start();
    while (!this.over && this.t < until) this.step();
  }

  step(): void {
    this.tick++;
    this.t = this.tick * DT;
    if (this.t >= RULES.overtimeAt) this.overtimeStacks = Math.floor(this.t - RULES.overtimeAt + 1e-6) + 1;
    this.runTasks();
    // Alternate the order so neither side always acts first.
    const n = this.order.length;
    const forward = this.tick & 1;
    const queue = this.order.slice();
    for (let i = 0; i < n; i++) {
      const u = queue[forward ? i : n - 1 - i]!;
      if (!u.alive) continue;
      u.upkeep();
      this.tickUnit(u);
      if (u.alive) this.act(u);
    }
    this.rec?.frame(this, false);
    this.checkEnd();
  }

  private runTasks(): void {
    if (!this.tasks.length) return;
    let guard = 0;
    for (;;) {
      const due = this.tasks.filter((x) => x.at <= this.t + 1e-9);
      if (!due.length || guard++ > 50) return;
      this.tasks = this.tasks.filter((x) => x.at > this.t + 1e-9);
      due.sort((a, b) => a.at - b.at || a.seq - b.seq);
      for (const x of due) x.fn();
    }
  }

  private checkEnd(): void {
    const [a, b] = this.teams.map((team) => team.units.some((u) => u.alive && u.counts));
    const timeout = this.t >= RULES.endAt - 1e-6;
    if (a && b && !timeout) return;
    this.over = true;
    this.winner = a && b ? -1 : a ? 0 : b ? 1 : -1;
    for (const u of this.units) if (u.alive) u.tally.alive = this.t;
    this.rec?.frame(this, true);
  }

  // ---- queries -----------------------------------------------------------------------------

  /** Living enemies that can be hit by abilities, in random order. */
  foes(u: Unit): Unit[] {
    return this.order.filter((x) => x.team !== u.team && x.targetable);
  }
  /** Living allies in random order, including the champion itself. */
  allies(u: Unit): Unit[] {
    return u.team.alive;
  }
  near(cell: number, radius: number, list: Unit[]): Unit[] {
    return list.filter((x) => distance(cell, x.cell) <= radius);
  }
  foesNear(u: Unit, cell: number, radius: number): Unit[] {
    return this.near(cell, radius, this.foes(u));
  }
  /** Sorted by distance from a cell. */
  byDistance(cell: number, list: Unit[]): Unit[] {
    const p = pointOf(cell);
    return [...list].sort((a, b) => distance(cell, a.cell) - distance(cell, b.cell) || gap(p, a.pos) - gap(p, b.pos));
  }
  /** Enemies in a straight line from `from` towards `to`. */
  foesInLine(u: Unit, from: Point, to: Point, length: number, halfWidth = 0.55): Unit[] {
    const dir = direction(from, to);
    return this.foes(u)
      .filter((x) => distanceToRay(x.pos, from, dir, length) <= halfWidth)
      .sort((a, b) => gap(from, a.pos) - gap(from, b.pos));
  }
  /**
   * Enemies up to `halfWidth` beside the middle of a wide line, the closest first. Those next to its start or behind
   * it are not hit. `way` is how far along the line somebody stands.
   */
  foesInBand(u: Unit, from: Point, to: Point, length: number, halfWidth: number): { foe: Unit; way: number }[] {
    const dir = direction(from, to);
    return this.foes(u)
      .map((foe) => ({ foe, ...alongRay(foe.pos, from, dir) }))
      .filter(({ way, side }) => way > 0.2 && way <= length && side <= halfWidth)
      .sort((a, b) => a.way - b.way);
  }
  /** Enemies in a cone. `angle` is the full opening angle in degrees. */
  foesInCone(u: Unit, to: Point, length: number, angle: number): Unit[] {
    const dir = direction(u.pos, to);
    const min = Math.cos((angle * Math.PI) / 360);
    return this.foes(u).filter((x) => {
      const d = gap(u.pos, x.pos);
      if (d > length + 0.35) return false;
      const v = direction(u.pos, x.pos);
      return d < 0.2 || v.x * dir.x + v.y * dir.y >= min - 0.02;
    });
  }
  /**
   * Free cells in random order, so that chance decides between equally good ones. The number of a
   * cell would favor the same direction every time.
   */
  freeCells(): number[] {
    return this.rng.shuffle(this.grid.flatMap((u, c) => (u ? [] : [c])));
  }
  /** Closest free cell to `cell`, on the side of `prefer`. */
  freeCell(cell: number, prefer: Point = pointOf(cell)): number {
    let best = -1;
    let bestD = 99;
    let bestGap = Number.POSITIVE_INFINITY;
    for (const c of this.freeCells()) {
      const d = distance(cell, c);
      if (d > bestD) continue;
      const g = gap(prefer, pointOf(c));
      if (d === bestD && g >= bestGap) continue;
      best = c;
      bestD = d;
      bestGap = g;
    }
    return best;
  }

  // ---- damage and healing ------------------------------------------------------------------

  damage(o: DamageInput): Hit {
    const { src, tgt } = o;
    const h: Hit = {
      src,
      tgt,
      type: o.type,
      kind: o.kind ?? 'ability',
      by: o.by ?? (o.kind === 'attack' ? 'attack' : 'ability'),
      amount: o.amount,
      crit: false,
      amp: o.amp ?? 0,
      mul: o.mul ?? 1,
      critBonus: o.critBonus ?? 0,
      pen: o.pen ?? 0,
      lingering: o.lingering ?? false,
      aura: o.aura ?? false,
      keep: 1,
      redirect: null,
      raw: 0,
      pre: 0,
      dealt: 0,
      lost: 0,
      over: 0,
      killed: false,
    };
    if (!tgt.alive || tgt.has('untargetable') || o.amount <= 0 || this.depth > 6) return h;
    this.depth++;
    try {
      this.resolve(h, o);
    } finally {
      this.depth--;
    }
    return h;
  }

  private resolve(h: Hit, { crit: forced, fixed }: DamageInput): void {
    const { src, tgt } = h;
    let amp = 1 + h.amp;
    if (src && this.echo?.src === src && h.kind === 'ability') h.mul *= this.echo.mul;
    if (src && !fixed) {
      if (h.kind !== 'dot') src.emit('deal', h);
      // True damage included, as Vayne and Thresh show in patch 19.2b. Only Burn stays as it is.
      if (h.by !== 'burn') amp = 1 + h.amp + src.s.amp;
      const canCrit = h.kind === 'attack' || (h.kind === 'ability' && src.precision > 0);
      if (canCrit && forced !== false && (forced || this.rng.chance(src.critChance))) {
        h.crit = true;
        h.mul *= src.critMultiplier + h.critBonus;
      }
    }
    h.raw = h.amount * h.mul;
    if (!fixed) {
      if (src) h.mul *= 1 - src.statusValue('weaken');
      if (this.overtimeStacks) h.mul *= 1 + this.overtimeStacks * RULES.overtime.damage;
      h.mul *= 1 + tgt.statusValue('vulnerable');
    }
    if (h.kind !== 'dot') tgt.emit('take', h);
    h.pre = Math.max(0, h.amount * Math.max(0, amp) * h.mul);
    if (h.redirect?.to.alive) {
      const { to, share } = h.redirect;
      this.damage({ src, tgt: to, amount: h.pre * share, type: h.type, kind: 'dot', by: h.by, fixed: true });
      h.pre *= 1 - share;
    }

    let post = h.pre;
    if (tgt.has('invulnerable')) post = 0;
    if (h.type !== 'true') {
      const physical = h.type === 'physical';
      const resist =
        (physical ? tgt.armor : tgt.mr) * (1 - tgt.statusValue(physical ? 'sunder' : 'shred')) * (1 - h.pen);
      post *= 100 / (100 + Math.max(0, resist));
      post *= tgt.durabilityKeep * h.keep;
      if (src && tgt.role?.offTargetDr && tgt.target !== src) post *= 1 - tgt.role.offTargetDr;
      if (tgt.s.block) post = Math.max(0, post - tgt.s.block);
    }
    h.dealt = post;
    tgt.tally.mitigated += Math.max(0, h.pre - post);

    let left = post;
    if (tgt.shields.length && left > 0) {
      const list = [...tgt.shields].sort((a, b) => a.until - b.until);
      for (const s of list) {
        const used = Math.min(s.amount, left);
        s.amount -= used;
        left -= used;
        tgt.tally.absorbed += used;
        if (left <= 0) break;
      }
      tgt.shields = tgt.shields.filter((s) => s.amount > 0.01);
    }
    h.lost = Math.min(left, tgt.hp);
    h.over = left - h.lost;
    tgt.hp -= left;
    tgt.tally.taken += post;
    if (src) tgt.hurtBy.set(src, this.t);
    this.credit(h);

    if (tgt.role?.damageMana && tgt.def.role?.resource === 'Mana') {
      const r = RULES.damageMana;
      this.gainMana(tgt, Math.min(r.cap, h.pre * r.pre + post * r.post), 'damage');
    }
    const lethal = tgt.hp <= 0.001;
    if (lethal) h.killed = true;
    if (src && h.kind !== 'dot') {
      const vamp = src.s.vamp;
      if (vamp > 0 && src.alive && post > 0) this.heal(src, src, post * vamp, 'vamp', true);
    }
    if (lethal) {
      if (tgt.emit('dying', h) && tgt.hp > 0) h.killed = false;
      else this.kill(tgt, h);
    }
    if (h.kind !== 'dot') {
      src?.emit('dealt', h);
      if (tgt.alive) tgt.emit('taken', h);
    }
    if (tgt.alive) tgt.checkThresholds();
  }

  /** Traits and augments that deal damage themselves have a row of their own in the statistics, as in the game. */
  private credit(h: Hit): void {
    const { src, tgt, type, by, dealt } = h;
    if (src) {
      src.tally[type] += dealt;
      src.tally.by[by] = (src.tally.by[by] ?? 0) + dealt;
    } else {
      tgt.team.foe.dealt[by] ??= { physical: 0, magic: 0, true: 0 };
      tgt.team.foe.dealt[by][type] += dealt;
    }
    this.rec?.hit(this, h);
  }

  /** Everything `fn` makes the champion's ability deal is scaled by `mul`. */
  weakened(src: Unit, mul: number, fn: () => void): void {
    const before = this.echo;
    this.echo = { src, mul };
    try {
      fn();
    } finally {
      this.echo = before;
    }
  }

  /** Ability damage at the champion's current stats. */
  spell(src: Unit, tgt: Unit, amount: number, type: DamageType, extra: Partial<DamageInput> = {}): Hit {
    return this.damage({ src, tgt, amount, type, kind: 'ability', ...extra });
  }

  heal(src: Unit | null, tgt: Unit, amount: number, by = 'ability', flat = false): number {
    if (!tgt.alive || !(amount > 0)) return 0;
    // Wound and the bonuses to healing received add up, as in the recordings.
    let a = amount * (1 + tgt.s.received - tgt.statusValue('wound')) * (1 - this.antiHeal);
    if (!flat && src) a *= 1 + src.s.support;
    const real = Math.min(a, Math.max(0, tgt.maxHp - tgt.hp));
    tgt.hp += real;
    if (src) src.tally.healing += real;
    if (real >= 1) this.rec?.heal(this, src, tgt, real, by);
    tgt.emit('healed', real, a - real, src);
    return real;
  }

  shield(
    src: Unit | null,
    tgt: Unit,
    amount: number,
    time = Number.POSITIVE_INFINITY,
    by = 'ability',
    decay = false,
  ): number {
    if (!tgt.alive || !(amount > 0)) return 0;
    const a = amount * (1 + tgt.s.received) * (1 + (src?.s.support ?? 0)) * (1 - this.antiHeal);
    tgt.shields.push({
      amount: a,
      start: this.t,
      until: this.t + time,
      decay: decay && Number.isFinite(time) ? a / time : 0,
      by,
      src,
    });
    if (src) src.tally.shielding += a;
    this.rec?.shield(this, src, tgt, a, by);
    tgt.emit('shielded', a, src);
    return a;
  }

  /** Adds to a shield that lasts until it is used up and never exceeds `cap`. Used for excess healing. */
  bank(tgt: Unit, amount: number, cap: number, by: string): void {
    if (!tgt.alive || amount <= 0) return;
    const old = tgt.shields.find((s) => s.by === by);
    if (old) old.amount = Math.min(cap, old.amount + amount);
    else {
      const until = Number.POSITIVE_INFINITY;
      tgt.shields.push({ amount: Math.min(cap, amount), start: this.t, until, decay: 0, by, src: null });
    }
  }

  get antiHeal(): number {
    return Math.min(RULES.overtime.antiHealCap, this.overtimeStacks * RULES.overtime.antiHeal);
  }

  /** Ends a champion outright, ignoring shields and durability. */
  execute(src: Unit | null, tgt: Unit, by: string): void {
    if (!tgt.alive) return;
    const amount = tgt.hp;
    const h: Hit = {
      src,
      tgt,
      type: 'true',
      kind: 'proc',
      by,
      amount,
      crit: false,
      amp: 0,
      mul: 1,
      critBonus: 0,
      pen: 0,
      lingering: false,
      aura: false,
      keep: 1,
      redirect: null,
      raw: amount,
      pre: amount,
      dealt: amount,
      lost: amount,
      over: 0,
      killed: true,
    };
    tgt.tally.taken += amount;
    tgt.hp = 0;
    this.credit(h);
    if (tgt.emit('dying', h) && tgt.hp > 0) return;
    this.kill(tgt, h);
  }

  /** Loss of health that cannot kill and triggers nothing. */
  drain(u: Unit, amount: number): void {
    if (!u.alive || amount <= 0) return;
    const real = Math.min(amount, Math.max(0, u.hp - 1));
    u.hp -= real;
    u.tally.taken += real;
    u.checkThresholds();
  }

  kill(u: Unit, h: Hit | null = null): void {
    if (!u.alive) return;
    u.alive = false;
    u.hp = 0;
    u.shields = [];
    u.diedAt = this.t;
    u.tally.alive = this.t;
    u.move = null;
    u.casting = null;
    if (this.grid[u.cell] === u) this.grid[u.cell] = null;
    this.rec?.death(this, u, h);
    u.emit('death', h);
    const killer = h?.src;
    if (killer && killer.team !== u.team) {
      killer.tally.kills++;
      killer.emit('kill', u);
    }
    for (const [x, at] of u.hurtBy) if (x.alive && this.t - at <= RULES.takedownWindow) x.emit('takedown', u);
  }

  /** Takes something off the board that is not a champion. Unlike a death it sets off nothing. */
  remove(u: Unit): void {
    if (!u.alive) return;
    u.alive = false;
    u.hp = 0;
    u.diedAt = this.t;
    u.tally.alive = this.t;
    if (this.grid[u.cell] === u) this.grid[u.cell] = null;
  }

  /**
   * Mana above the maximum is kept for the next cast, but only from the gain that fills the bar and
   * never from damage taken. A full bar gains nothing until the cast.
   */
  gainMana(u: Unit, amount: number, from: 'attack' | 'regen' | 'damage' | 'effect' = 'effect'): void {
    if (!u.alive || amount <= 0 || !u.base.mana || u.def.role?.resource === 'None') return;
    if (u.casting || this.t < u.manaLockUntil || (u.kit.lockEmpowered && u.empowered.length)) return;
    // Champions behind a shield from their own ability do not gain mana.
    if (u.shields.some((s) => s.src === u && s.by === 'ability')) return;
    if (from !== 'effect' && u.def.role && u.def.role.resource !== 'Mana') return;
    const max = u.maxMana;
    if (u.mana >= max) return;
    u.mana = Math.min(from === 'damage' ? max : max * 2, u.mana + amount * (1 + u.s.manaMul));
  }

  // ---- status effects ----------------------------------------------------------------------

  /** Crowd control. Blocked by Unstoppable and shortened in overtime. */
  cc(src: Unit | null, tgt: Unit, key: 'stun' | 'airborne' | 'root' | 'disarm' | 'taunt', time: number): boolean {
    if (!tgt.targetable || tgt.has('unstoppable') || tgt.immune.has(key) || time <= 0) return false;
    const real = time * (1 - Math.min(RULES.overtime.ccCutCap, this.overtimeStacks * RULES.overtime.ccCut));
    tgt.setStatus(key, 1, real, src);
    if (key === 'stun' || key === 'airborne') {
      if (tgt.windingUp) {
        tgt.windingUp = false;
        tgt.cycle = 1;
      }
      if (src) src.tally.cc += real;
    }
    if (key === 'taunt') {
      tgt.tauntedBy = src;
      if (src) tgt.target = src;
    }
    this.rec?.status(this, src, tgt, key, real);
    tgt.emit('cc', key, real, src);
    return true;
  }

  /** Debuffs that only change numbers. */
  debuff(
    src: Unit | null,
    tgt: Unit,
    key: 'captivate' | 'slow' | 'weaken' | 'vulnerable' | 'shred' | 'sunder' | 'wound',
    value: number,
    time: number,
  ): void {
    if (!tgt.targetable || time <= 0) return;
    const fresh = !tgt.has(key);
    tgt.setStatus(key, value, time, src);
    if (fresh) this.rec?.status(this, src, tgt, key, time);
    if (key === 'captivate') tgt.emit('cc', key, time, src);
  }

  /** Burn deals a share of maximum health as true damage every second. Wound cuts healing. */
  burn(src: Unit | null, tgt: Unit, burn: number, wound: number, time: number): void {
    if (!tgt.targetable || time <= 0) return;
    if (burn > 0) {
      if (!tgt.has('burn')) tgt.nextBurn = this.t + RULES.burnTick;
      tgt.setStatus('burn', burn, time, src);
    }
    if (wound > 0) this.debuff(src, tgt, 'wound', wound, time);
  }

  /** Untargetable and immune for a moment. Drops the attention of everyone aiming at the champion. */
  vanish(u: Unit, time: number): void {
    u.setStatus('untargetable', 1, time, u);
    for (const x of u.team.foe.units) if (x.target === u) x.target = null;
  }

  cleanse(u: Unit): void {
    u.clearStatus('stun', 'airborne', 'root', 'disarm', 'taunt', 'slow', 'weaken', 'shred', 'sunder', 'burn', 'wound');
  }

  private tickUnit(u: Unit): void {
    const regen = u.s.regen + (u.role?.regen ?? 0);
    if (regen > 0) this.gainMana(u, regen * DT, 'regen');
    if (u.has('burn')) {
      if (this.t >= u.nextBurn) {
        u.nextBurn += RULES.burnTick;
        const src = u.statusSource('burn');
        this.damage({ src, tgt: u, amount: u.maxHp * u.statusValue('burn'), type: 'true', kind: 'dot', by: 'burn' });
      }
    }
  }

  // ---- movement ----------------------------------------------------------------------------

  /** Moves quickly to a free cell. */
  dash(u: Unit, cell: number, o: { speed?: number; done?: () => void } = {}): void {
    if (!u.alive) return;
    if (cell < 0 || (this.grid[cell] && this.grid[cell] !== u)) {
      o.done?.();
      return;
    }
    if (this.grid[u.cell] === u) this.grid[u.cell] = null;
    this.grid[cell] = u;
    u.cell = cell;
    u.windingUp = false;
    u.move = {
      from: { ...u.pos },
      to: cell,
      p: 0,
      speed: o.speed ?? RULES.dashSpeed,
      dash: true,
      ...(o.done ? { done: o.done } : {}),
    };
  }

  /** Pushes or pulls an enemy to the free cell closest to `cell`. */
  displace(tgt: Unit, cell: number, speed = 8): void {
    if (!tgt.alive || tgt.has('unstoppable')) return;
    const free = this.grid[cell] ? this.freeCell(cell, tgt.pos) : cell;
    if (free >= 0 && free !== tgt.cell) this.dash(tgt, free, { speed });
  }

  teleport(u: Unit, cell: number): void {
    if (!u.alive || cell < 0 || this.grid[cell]) return;
    if (this.grid[u.cell] === u) this.grid[u.cell] = null;
    this.grid[cell] = u;
    u.cell = cell;
    u.pos = { ...pointOf(cell) };
    u.move = null;
    u.windingUp = false;
  }

  /** Puts a champion that roams at any point of the arena. */
  drift(u: Unit, to: Point): void {
    if (this.grid[u.cell] === u) this.grid[u.cell] = null;
    u.pos = to;
    u.cell = cellNear(to);
  }

  /** Moves on for one step. Returns the share of a hex that is left of the step after arriving on foot. */
  private advance(u: Unit): number {
    const m = u.move!;
    const to = pointOf(m.to);
    const length = Math.max(0.01, gap(m.from, to));
    const boost = m.dash ? 1 : 1 + u.s.speed + (this.overtimeStacks ? RULES.overtime.speed : 0);
    m.p += (m.speed * boost * DT) / length;
    if (m.p < 1) {
      u.pos = { x: m.from.x + (to.x - m.from.x) * m.p, y: m.from.y + (to.y - m.from.y) * m.p };
      return 0;
    }
    u.pos = { ...to };
    u.move = null;
    m.done?.();
    // Take a fresh look around after every hex.
    if (m.dash) return 0;
    u.attackFrom = this.t + RULES.attackDelay;
    if (u.target && !this.reaches(u, u.target)) u.target = this.pickTarget(u) ?? u.target;
    return (m.p - 1) * length;
  }

  /** Sets out for the next hex, of which the share `ahead` is already behind the champion. */
  private walk(u: Unit, ahead: number): void {
    if (this.t < u.stuckUntil || u.has('root')) return;
    const blocked = (c: number) => this.grid[c] !== null;
    const around = this.rng.shuffle(NEIGHBORS[u.cell]!);
    const reach = u.range + RULES.attackReach;
    let step = nextStep(u.cell, u.target!.cell, reach, blocked, around);
    if (step < 0) {
      // The way is blocked: go for somebody else who can be reached.
      const other = this.pickOnFoot(u);
      if (other) {
        u.target = other;
        step = nextStep(u.cell, other.cell, reach, blocked, around);
      }
    }
    if (step < 0) {
      u.stuckUntil = this.t + 0.2;
      return;
    }
    this.grid[u.cell] = null;
    this.grid[step] = u;
    u.cell = step;
    u.move = { from: { ...u.pos }, to: step, p: ahead, speed: RULES.moveSpeed, dash: false };
  }

  // ---- targeting ---------------------------------------------------------------------------

  /** Whether `u` can attack `x` from where it stands, or from another cell. */
  reaches(u: Unit, x: Unit, range = u.range, from = u.cell): boolean {
    return span(from, x.cell) <= range + RULES.attackReach;
  }

  private attackable(u: Unit): Unit[] {
    return this.foes(u).filter((x) => !x.has('shroud'));
  }

  /**
   * The closest enemy in range. If there is none, the enemy that can be attacked after the fewest steps
   * around everyone else.
   */
  pickTarget(u: Unit): Unit | null {
    return this.pickInRange(u) ?? this.pickOnFoot(u) ?? this.closestOf(u, this.attackable(u));
  }

  private pickInRange(u: Unit): Unit | null {
    return this.closestOf(
      u,
      this.attackable(u).filter((x) => this.reaches(u, x)),
    );
  }

  private pickOnFoot(u: Unit): Unit | null {
    const foes = this.attackable(u);
    const cells = foes.map((x) => x.cell);
    const near = quickestGoals(u.cell, cells, u.range + RULES.attackReach, (c) => this.grid[c] !== null);
    return this.closestOf(
      u,
      near.map((i) => foes[i]!),
      () => 0,
    );
  }

  /** At equal distance champions that draw attention come first, then the nearer one in a straight line. */
  private closestOf(u: Unit, list: Unit[], steps = (x: Unit) => distance(u.cell, x.cell)): Unit | null {
    let best: Unit | null = null;
    let bestD = 0;
    let bestTank = false;
    let bestGap = 0;
    for (const x of list) {
      const d = steps(x);
      const tank = Boolean(x.role?.taunting);
      const g = gap(u.pos, x.pos);
      if (best) {
        if (d > bestD) continue;
        const better =
          d < bestD || (tank !== bestTank ? tank : Math.abs(g - bestGap) > 0.01 ? g < bestGap : this.rng.chance(0.5));
        if (!better) continue;
      }
      best = x;
      bestD = d;
      bestTank = tank;
      bestGap = g;
    }
    return best;
  }

  private retarget(u: Unit): void {
    if (u.tauntedBy) {
      if (u.has('taunt') && u.tauntedBy.targetable) {
        u.target = u.tauntedBy;
        return;
      }
      u.tauntedBy = null;
    }
    const t = u.target;
    if (!t?.targetable || t.has('shroud')) {
      u.target = this.pickTarget(u);
      return;
    }
    // A target that left attack range is only followed when nobody else is in range.
    if (!this.reaches(u, t)) u.target = this.pickInRange(u) ?? t;
  }

  // ---- actions -----------------------------------------------------------------------------

  private act(u: Unit): void {
    let ahead = 0;
    if (u.move) {
      if (u.disabled && !u.move.dash) return;
      ahead = this.advance(u);
      if (u.move || !u.alive) return;
    }
    if (u.disabled) {
      if (u.casting) {
        u.casting.fireAt += DT;
        u.busyUntil += DT;
        u.manaLockUntil += DT;
      }
      return;
    }
    const step = u.as * DT;
    u.cycle = u.windingUp ? u.cycle + step : Math.min(1 + step, u.cycle + step);
    if (u.casting && this.t >= u.casting.fireAt) this.release(u);
    if (!u.alive || u.passive) return;
    if (this.t < u.busyUntil) {
      u.recoverUntil = Math.max(u.recoverUntil, u.busyUntil + RULES.castRecovery);
      return;
    }

    this.retarget(u);
    // A cast does not wait for an attack that is still drawn back, it takes its place.
    if (this.readyToCast(u)) {
      this.beginCast(u);
      if (u.casting || u.move || !u.alive) return;
    }
    // Only attacks and steps wait for the end of the last movement, a cast does not.
    if (this.t < u.recoverUntil) return;
    const t = u.target;
    if (!t) {
      u.windingUp = false;
      return;
    }
    const inRange = this.reaches(u, t);
    if (u.windingUp) {
      if (!inRange) {
        u.windingUp = false;
        u.cycle = 1;
      } else if (u.cycle >= u.windup) {
        u.windingUp = false;
        u.recoverUntil = this.t + RULES.attackRecovery / u.as;
        this.attack(u, t);
      }
      return;
    }
    if (!inRange) {
      if (!u.roams) this.walk(u, ahead);
    } else if (u.cycle >= 1 && this.t >= u.attackFrom && !u.noAttack && !u.has('disarm')) {
      u.windingUp = true;
      u.cycle -= 1;
    }
  }

  private readyToCast(u: Unit): boolean {
    const { kit } = u;
    if (!kit.cast || !u.base.mana || u.mana < u.maxMana - 1e-6) return false;
    if (u.def.role && u.def.role.resource !== 'Mana') return false;
    if (kit.castRange === Number.POSITIVE_INFINITY) return true;
    return u.target !== null && this.reaches(u, u.target, kit.castRange);
  }

  beginCast(u: Unit, free = false): void {
    const { kit } = u;
    const windup = pickNumber(u, kit.windup, RULES.castWindup);
    const cost = u.maxMana;
    if (!free) u.mana = kit.overflow === false ? 0 : Math.max(0, u.mana - cost);
    u.casts++;
    u.tally.casts++;
    const time = Math.max(windup, pickNumber(u, kit.time, RULES.castTime));
    u.casting = { fireAt: this.t + windup, target: u.target };
    u.busyUntil = this.t + time;
    u.manaLockUntil = u.busyUntil;
    if (time > 0) {
      // The next attack does not wait for the attack speed, only for the end of the cast.
      u.windingUp = false;
      u.cycle = 1;
    }
    this.rec?.cast(this, u, u.target);
    kit.start?.(u);
    u.emit('castStart');
    if (!free && cost > 0) u.emit('mana', cost);
    // Effects that punish casting can kill the champion before anything is released.
    if (time === 0 && u.casting) this.release(u);
  }

  private release(u: Unit): void {
    const { target } = u.casting!;
    u.casting = null;
    u.manaLockUntil = Math.max(u.manaLockUntil, this.t + pickNumber(u, u.kit.lock, 0));
    let t = target?.targetable ? target : u.target?.targetable ? u.target : null;
    if (!t) t = this.byDistance(u.cell, this.foes(u))[0] ?? null;
    u.kit.cast!(u, t);
    if (u.alive) u.emit('cast');
  }

  /** Releases a basic attack: on-attack effects, mana, then the hit or projectile. */
  attack(u: Unit, t: Unit): void {
    u.attacks++;
    u.tally.attacks++;
    const e: AttackEvent = {
      src: u,
      tgt: t,
      amount: u.ad,
      type: 'physical',
      eff: 1,
      mul: 1,
      amp: 0,
      pen: 0,
      main: true,
    };
    const buff = u.empowered[0];
    if (buff) {
      buff.fn(e);
      if (--buff.left <= 0) {
        u.empowered.shift();
        buff.done?.();
      }
    }
    const handled = u.kit.attack?.(u, e) === false;
    u.emit('attack', e);
    if (!buff || u.kit.lockEmpowered !== 'all') this.gainMana(u, u.attackMana, 'attack');
    if (!handled) this.fire(e);
  }

  /** Sends an attack on its way. Melee attacks land at once. */
  fire(e: AttackEvent, speed: number = e.src.timing.speed): void {
    const d = gap(e.src.pos, e.tgt.pos);
    if (e.src.range <= 1 || d < 1.2) {
      this.land(e);
      return;
    }
    const time = d / speed;
    this.rec?.missile(this, e.src.pos, e.tgt, time, e.ability ? 'ability' : 'attack', e.src);
    this.after(time, () => this.land(e));
  }

  /**
   * Some abilities count as attacks every few hits: on-attack and on-hit effects trigger, but no
   * attack damage is dealt and no mana is gained.
   */
  simulateAttack(u: Unit, t: Unit, h: Hit): void {
    const e: AttackEvent = { src: u, tgt: t, amount: 0, type: 'physical', eff: 1, mul: 1, amp: 0, pen: 0, main: false };
    u.emit('attack', e);
    if (t.targetable) u.emit('hit', e, h);
  }

  /** Applies an attack to its target together with on-hit effects. */
  land(e: AttackEvent): Hit | null {
    if (!e.tgt.targetable) return null;
    const h = this.damage({
      src: e.src,
      tgt: e.tgt,
      amount: e.amount,
      type: e.type,
      kind: e.ability ? 'ability' : 'attack',
      by: e.ability ? 'ability' : 'attack',
      amp: e.amp,
      mul: e.mul,
      pen: e.pen,
      ...(e.crit === undefined ? {} : { crit: e.crit }),
    });
    if (e.eff > 0) {
      e.onLand?.(h);
      e.src.emit('hit', e, h);
      e.tgt.emit('attacked', e, h);
    }
    return h;
  }

  /** Extra bolt fired outside the attack cycle, for example a second arrow. */
  strike(src: Unit, tgt: Unit, o: Partial<AttackEvent> = {}, from: Point = src.pos): void {
    const e: AttackEvent = {
      src,
      tgt,
      amount: src.ad,
      type: 'physical',
      eff: 1,
      mul: 1,
      amp: 0,
      pen: 0,
      main: false,
      ...o,
    };
    const d = gap(from, tgt.pos);
    if (d < 1.2) this.land(e);
    else {
      const time = d / src.timing.speed;
      this.rec?.missile(this, from, tgt, time, 'attack', src);
      this.after(time, () => this.land(e));
    }
  }

  /**
   * Ability projectile. Nothing happens when the target dies first, unless `lost` is given.
   * Champions with `vars.encore` send a weaker copy after it, except when `echo` is false.
   */
  missile(
    src: Unit,
    tgt: Unit,
    hit: (t: Unit, strength: number) => void,
    o: { speed?: number; from?: Point; lost?: () => void; delay?: number; echo?: boolean } = {},
  ): void {
    const encore = o.echo === false ? 0 : (src.vars.encore ?? 0);
    if (encore > 0) {
      const { lost: _, ...rest } = o;
      const copy = (t: Unit) => this.weakened(src, encore, () => hit(t, encore));
      this.missile(src, tgt, copy, { ...rest, delay: (o.delay ?? 0) + RULES.encoreDelay, echo: false });
    }
    const launch = () => {
      if (!tgt.targetable) {
        o.lost?.();
        return;
      }
      const from = o.from ?? src.pos;
      const time = Math.max(0.05, gap(from, tgt.pos) / (o.speed ?? RULES.projectileSpeed));
      this.rec?.missile(this, from, tgt, time, 'ability', src);
      this.after(time, () => {
        if (tgt.targetable) hit(tgt, 1);
        else o.lost?.();
      });
    };
    if (o.delay) this.after(o.delay, launch);
    else launch();
  }

  // ---- summons -----------------------------------------------------------------------------

  /** Adds an ally in the middle of the fight. */
  summon(o: SummonInput): Unit | null {
    const u = this.enlist(o);
    if (!u) return null;
    u.kit.init?.(u);
    u.mana = u.startMana;
    u.hp = u.maxHp;
    this.rec?.spawn(this, u);
    u.emit('summoned');
    return u;
  }

  /** Brings a fallen champion back, close to where it died unless `at` names another hex. */
  revive(u: Unit, hpFrac: number, at = u.cell): boolean {
    const cell = this.grid[at] ? this.freeCell(at) : at;
    if (u.alive || this.over || cell < 0) return false;
    u.alive = true;
    u.reset(cell);
    u.hp = u.maxHp * hpFrac;
    this.grid[cell] = u;
    this.rec?.spawn(this, u);
    return true;
  }
}
