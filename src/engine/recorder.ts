import type { Point } from './hex.ts';
import type { Sim } from './sim.ts';
import type { DamageType, Hit, HitKind, StatusKey, Unit } from './unit.ts';

/** Values stored per champion in every frame. */
export const FRAME = {
  x: 0,
  y: 1,
  hp: 2,
  maxHp: 3,
  shield: 4,
  mana: 5,
  maxMana: 6,
  flags: 7,
  target: 8,
  size: 9,
} as const;
/** Values stored per champion in every attribute snapshot. */
export const SHEET = {
  ad: 0,
  ap: 1,
  as: 2,
  armor: 3,
  mr: 4,
  crit: 5,
  critDmg: 6,
  amp: 7,
  dur: 8,
  vamp: 9,
  range: 10,
  regen: 11,
  stack: 12,
  size: 13,
} as const;

/** Status effects packed into the `flags` value of a frame, by bit. */
export const FLAG_KEYS: StatusKey[] = [
  'stun',
  'airborne',
  'untargetable',
  'shroud',
  'burn',
  'wound',
  'shred',
  'sunder',
  'captivate',
  'unstoppable',
  'slow',
  'weaken',
  'vulnerable',
  'invulnerable',
  'taunt',
  'root',
  'disarm',
];
export const FLAG_CASTING = 1 << FLAG_KEYS.length;

export interface ReplayEvent {
  t: number;
  k: 'hit' | 'heal' | 'shield' | 'cast' | 'death' | 'spawn' | 'status' | 'note';
  /** Acting champion, -1 when there is none. */
  s: number;
  /** Affected champion. */
  d: number;
  /** Amount, or duration for status effects. */
  v: number;
  by?: string;
  type?: DamageType;
  kind?: HitKind;
  crit?: boolean;
  key?: StatusKey;
}

export interface FxEvent {
  t: number;
  k: 'missile' | 'area' | 'line';
  team: 0 | 1;
  x: number;
  y: number;
  /** Seconds on screen. */
  time: number;
  /** Target champion (missiles), or the one it moves with (areas). */
  d?: number;
  x2?: number;
  y2?: number;
  /** Radius in hexes (areas) or half width (lines). */
  r?: number;
  style?: string;
}

export interface ReplayUnit {
  id: number;
  team: 0 | 1;
  def: string;
  star: number;
  setupId: string;
  items: string[];
  traits: string[];
  summon: boolean;
  bornAt: number;
}

export interface Replay {
  units: ReplayUnit[];
  frames: { t: number; d: Float32Array }[];
  sheets: { t: number; d: Float32Array }[];
  events: ReplayEvent[];
  fx: FxEvent[];
}

const FRAME_EVERY = 2;
const SHEET_EVERY = 15;

/** Collects everything needed to play a fight back. Attached only when somebody wants to watch. */
export class Recorder {
  readonly replay: Replay = { units: [], frames: [], sheets: [], events: [], fx: [] };
  private n = 0;

  frame(sim: Sim, force: boolean): void {
    for (let i = this.replay.units.length; i < sim.units.length; i++) this.addUnit(sim, sim.units[i]!);
    const n = this.n++;
    if (!force && n % FRAME_EVERY !== 0) return;
    const d = new Float32Array(sim.units.length * FRAME.size);
    for (const u of sim.units) {
      const o = u.id * FRAME.size;
      d[o + FRAME.x] = u.pos.x;
      d[o + FRAME.y] = u.pos.y;
      d[o + FRAME.hp] = u.alive ? Math.max(u.hp, 0.01) : 0;
      d[o + FRAME.maxHp] = u.maxHp;
      d[o + FRAME.shield] = u.shield;
      d[o + FRAME.mana] = u.mana;
      d[o + FRAME.maxMana] = u.maxMana;
      d[o + FRAME.flags] = flagsOf(u);
      d[o + FRAME.target] = u.target ? u.target.id : -1;
    }
    this.replay.frames.push({ t: sim.t, d });
    if (force || n % SHEET_EVERY === 0) this.sheet(sim);
  }

  private sheet(sim: Sim): void {
    const d = new Float32Array(sim.units.length * SHEET.size);
    for (const u of sim.units) {
      const o = u.id * SHEET.size;
      d[o + SHEET.ad] = u.ad;
      d[o + SHEET.ap] = u.ap * 100;
      d[o + SHEET.as] = u.as;
      d[o + SHEET.armor] = u.armor * (1 - u.statusValue('sunder'));
      d[o + SHEET.mr] = u.mr * (1 - u.statusValue('shred'));
      d[o + SHEET.crit] = u.critChance;
      d[o + SHEET.critDmg] = u.critMultiplier;
      d[o + SHEET.amp] = u.s.amp;
      d[o + SHEET.dur] = 1 - u.durabilityKeep;
      d[o + SHEET.vamp] = u.s.vamp;
      d[o + SHEET.range] = u.range;
      d[o + SHEET.regen] = u.s.regen + (u.role?.regen ?? 0);
      d[o + SHEET.stack] = u.stack;
    }
    this.replay.sheets.push({ t: sim.t, d });
  }

  private addUnit(sim: Sim, u: Unit): void {
    this.replay.units.push({
      id: u.id,
      team: u.team.id,
      def: u.def.id,
      star: u.star,
      setupId: u.setupId,
      items: [...u.items],
      traits: [...u.traits],
      summon: u.summon,
      bornAt: sim.t,
    });
  }

  hit(sim: Sim, h: Hit): void {
    this.replay.events.push({
      t: sim.t,
      k: 'hit',
      s: h.src?.id ?? -1,
      d: h.tgt.id,
      v: h.dealt,
      by: h.by,
      type: h.type,
      kind: h.kind,
      ...(h.crit ? { crit: true } : {}),
    });
  }
  heal(sim: Sim, src: Unit | null, tgt: Unit, amount: number, by: string): void {
    this.replay.events.push({ t: sim.t, k: 'heal', s: src?.id ?? -1, d: tgt.id, v: amount, by });
  }
  shield(sim: Sim, src: Unit | null, tgt: Unit, amount: number, by: string): void {
    this.replay.events.push({ t: sim.t, k: 'shield', s: src?.id ?? -1, d: tgt.id, v: amount, by });
  }
  cast(sim: Sim, u: Unit, tgt: Unit | null): void {
    this.replay.events.push({ t: sim.t, k: 'cast', s: u.id, d: tgt?.id ?? -1, v: u.casts });
  }
  death(sim: Sim, u: Unit, h: Hit | null): void {
    this.replay.events.push({ t: sim.t, k: 'death', s: h?.src?.id ?? -1, d: u.id, v: 0, ...(h ? { by: h.by } : {}) });
  }
  spawn(sim: Sim, u: Unit): void {
    this.replay.events.push({ t: sim.t, k: 'spawn', s: u.owner?.id ?? -1, d: u.id, v: 0 });
  }
  status(sim: Sim, src: Unit | null, tgt: Unit, key: StatusKey, time: number): void {
    this.replay.events.push({ t: sim.t, k: 'status', s: src?.id ?? -1, d: tgt.id, v: time, key });
  }
  /** Something worth reading in the log, for example an item or trait going off. */
  note(sim: Sim, u: Unit | null, by: string, v = 0): void {
    this.replay.events.push({ t: sim.t, k: 'note', s: u?.id ?? -1, d: u?.id ?? -1, v, by });
  }

  missile(sim: Sim, from: Point, tgt: Unit, time: number, style: string, src: Unit): void {
    this.replay.fx.push({ t: sim.t, k: 'missile', team: src.team.id, x: from.x, y: from.y, d: tgt.id, time, style });
  }
  area(sim: Sim, team: 0 | 1, at: Point, r: number, time: number, style = 'magic', d?: number): void {
    this.replay.fx.push({ t: sim.t, k: 'area', team, x: at.x, y: at.y, d, r, time, style });
  }
  line(sim: Sim, team: 0 | 1, from: Point, to: Point, r: number, time: number, style = 'magic'): void {
    this.replay.fx.push({ t: sim.t, k: 'line', team, x: from.x, y: from.y, x2: to.x, y2: to.y, r, time, style });
  }
}

function flagsOf(u: Unit): number {
  let f = 0;
  for (let i = 0; i < FLAG_KEYS.length; i++) if (u.has(FLAG_KEYS[i]!)) f |= 1 << i;
  if (u.casting) f |= FLAG_CASTING;
  return f;
}
