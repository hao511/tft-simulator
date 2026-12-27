import { type CSSProperties, useEffect, useMemo, useRef } from 'react';
import type { GameData, UnitDef } from '../../data/types.ts';
import { findUnit } from '../../engine/extra.ts';
import { direction, type Point } from '../../engine/hex.ts';
import { FLAG_CASTING, FLAG_KEYS, FRAME, type FxEvent, type Replay, type ReplayUnit } from '../../engine/recorder.ts';
import { resolveTeam } from '../../engine/roster.ts';
import { useLang } from '../../i18n/index.ts';
import { STATUS_NAMES } from '../../i18n/messages.ts';
import { frameAt } from '../../state/moment.ts';
import { usePlayer } from '../../state/player.ts';
import type { Watched } from '../../state/runner.ts';
import { useStore } from '../../state/store.ts';
import { BOARD, boardPoint } from '../drag.ts';
import { whole } from '../format.ts';
import { BoardFrame } from './BoardFrame.tsx';
import { Bars, Portrait, placeAt } from './Token.tsx';

/** Where and how a champion is at a point in time, blended between two recorded frames. */
interface Look {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  shield: number;
  mana: number;
  maxMana: number;
  flags: number;
}

export function lookAt(replay: Replay, id: number, t: number): Look | null {
  const { frames } = replay;
  const i = frameAt(frames, t);
  const a = frames[i]!;
  const b = frames[i + 1] ?? a;
  const o = id * FRAME.size;
  if (o >= a.d.length) return null;
  const f = b === a || o >= b.d.length ? 0 : Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1)));
  const at = (k: number) => a.d[o + k]!;
  const mix = (k: number) => (f ? at(k) + (b.d[o + k]! - at(k)) * f : at(k));
  return {
    x: mix(FRAME.x),
    y: mix(FRAME.y),
    hp: at(FRAME.hp),
    maxHp: at(FRAME.maxHp),
    shield: at(FRAME.shield),
    mana: at(FRAME.mana),
    maxMana: at(FRAME.maxMana),
    flags: at(FRAME.flags),
  };
}

/** Status effects with a text label on the board; the rest are listed in the champion panel. */
const LABELED = ['airborne', 'stun', 'captivate', 'taunt', 'root', 'disarm', 'invulnerable'] as const;
/** Shown as colored dots next to the portrait. */
const DOTS = ['burn', 'wound', 'shred', 'sunder', 'slow', 'weaken', 'vulnerable'] as const;

const FADE = 0.6;

/** Moments that move a champion on the board without changing its hex: melee swings and casts. */
interface Marks {
  death: Map<number, number>;
  swings: Map<number, { t: number; d: number }[]>;
  casts: Map<number, number[]>;
}

function collect(replay: Replay): Marks {
  const death = new Map<number, number>();
  const swings = new Map<number, { t: number; d: number }[]>();
  const casts = new Map<number, number[]>();
  const push = <T,>(m: Map<number, T[]>, k: number, v: T) => {
    const list = m.get(k);
    if (list) list.push(v);
    else m.set(k, [v]);
  };
  for (const e of replay.events) {
    if (e.k === 'death') death.set(e.d, e.t);
    else if (e.k === 'spawn') death.delete(e.d);
    else if (e.k === 'cast') push(casts, e.s, e.t);
    else if (e.k === 'hit' && e.kind === 'attack' && e.s >= 0) push(swings, e.s, { t: e.t, d: e.d });
  }
  return { death, swings, casts };
}

/** Definitions of recorded champions, with whatever kit they fought with. */
export function useDefs(data: GameData, { scenario, replay }: Watched): Map<number, UnitDef> {
  return useMemo(() => {
    const own = new Map(scenario.teams.flatMap((x) => resolveTeam(x, data)).map((r) => [r.setup.uid, r.def]));
    const out = new Map<number, UnitDef>();
    for (const u of replay.units) {
      const def = own.get(u.setupId) ?? findUnit(data, u.def);
      if (def) out.set(u.id, def);
    }
    return out;
  }, [data, scenario, replay]);
}

export function ReplayBoard({ data, watched }: { data: GameData; watched: Watched }) {
  const { lang, loc } = useLang();
  const t = usePlayer((s) => s.t);
  const { focus, setFocus } = useStore();
  const { replay } = watched;
  const defs = useDefs(data, watched);
  const marks = useMemo(() => collect(replay), [replay]);

  return (
    <BoardFrame className={t >= 30 ? 'overtime' : ''} onCell={() => setFocus(null)}>
      <Effects replay={replay} />
      {replay.units.map((u) => {
        const def = defs.get(u.id);
        const look = lookAt(replay, u.id, t);
        if (!def || !look || u.bornAt > t + 1e-6) return null;
        const diedAt = look.hp > 0 ? undefined : (marks.death.get(u.id) ?? 0);
        if (diedAt !== undefined && t - diedAt > FADE) return null;
        const has = (k: (typeof FLAG_KEYS)[number]) => Boolean(look.flags & (1 << FLAG_KEYS.indexOf(k)));
        const label = LABELED.find(has);
        const swing = def.stats.range <= 1 ? swingOffset(replay, marks, u, look, t) : null;
        const x = look.x + (swing?.x ?? 0);
        const y = look.y + (swing?.y ?? 0);
        const cls = [
          'token',
          `team-${u.team}`,
          u.id === focus && 'selected',
          u.summon && 'summon',
          has('untargetable') && 'untargetable',
          has('shroud') && 'shrouded',
          (look.flags & FLAG_CASTING) !== 0 && 'casting',
          has('stun') && 'stunned',
          has('airborne') && 'airborne',
        ];
        const style: CSSProperties = {
          ...placeAt(x, y),
          zIndex: 10 + Math.round(look.y * 10),
          ...(diedAt !== undefined ? { opacity: Math.max(0, 1 - (t - diedAt) / FADE) } : {}),
        };
        return (
          <button
            key={u.id}
            type="button"
            className={cls.filter(Boolean).join(' ')}
            style={style}
            aria-label={`${loc(def.name)} ${u.star}★`}
            aria-pressed={u.id === focus}
            onClick={() => setFocus(u.id === focus ? null : u.id)}
          >
            <Portrait data={data} def={def} star={u.star} items={u.items} />
            <Bars
              hp={look.hp / look.maxHp}
              shield={look.shield / look.maxHp}
              mana={look.maxMana ? Math.min(1, look.mana / look.maxMana) : null}
              ticks={look.maxHp / 300}
            />
            <span className="dots">
              {DOTS.filter(has).map((k) => (
                <i key={k} className={`dot-${k}`} />
              ))}
            </span>
            {label && <span className={`status-label is-${label}`}>{STATUS_NAMES[label]![lang]}</span>}
          </button>
        );
      })}
    </BoardFrame>
  );
}

const SWING = 0.16;

/** Melee champions lean into their target when they strike. */
function swingOffset(replay: Replay, marks: Marks, u: ReplayUnit, at: Look, t: number): Point | null {
  const list = marks.swings.get(u.id);
  if (!list) return null;
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i]!;
    if (s.t > t + SWING) continue;
    const p = (t - s.t) / SWING;
    if (p > 1) return null;
    const target = lookAt(replay, s.d, t);
    if (!target) return null;
    const dir = direction(at, target);
    const size = 0.22 * (1 - Math.abs(p));
    return { x: dir.x * size, y: dir.y * size };
  }
  return null;
}

// ---- projectiles, areas and numbers ------------------------------------------------------------

const COLORS: Record<string, string> = {
  attack: '#f3e3c3',
  ability: '#8fd0ff',
  magic: '#62b3ff',
  physical: '#ff9a5c',
  heal: '#6fe08a',
  spark: '#ffd86b',
  shield: '#e8eef2',
  fire: '#ff7b45',
};
const NUMBER_TIME = 0.8;
/** Seconds in which a zone vanishes at its end. */
const FIELD_FADE = 0.2;
/** Numbers below this share of an average champion's health would only cover the board. */
const MIN_NUMBER = 0.02;
/** Room above the board, in hexes, for numbers of champions in the top row. */
const HEADROOM = 0.45;

/** Everything drawn on top of the arena that is not a champion. */
function Effects({ replay }: { replay: Replay }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const numbers = useMemo(() => mergeNumbers(replay), [replay]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const draw = () => {
      const { t } = usePlayer.getState();
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const unit = w / BOARD.width;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.translate(0, HEADROOM * unit);
      for (const f of replay.fx) {
        if (f.t > t) break;
        if (t - f.t < f.time) drawFx(ctx, unit, replay, f, t);
      }
      drawNumbers(ctx, unit, replay, numbers, t);
    };
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    const stop = usePlayer.subscribe(draw);
    return () => {
      stop();
      resize.disconnect();
    };
  }, [replay, numbers]);
  return <canvas ref={ref} className="effects" style={{ '--headroom': HEADROOM } as CSSProperties} />;
}

function drawFx(ctx: CanvasRenderingContext2D, u: number, replay: Replay, f: FxEvent, t: number): void {
  const p = (t - f.t) / f.time;
  const color = COLORS[f.style ?? 'magic'] ?? COLORS.magic!;
  const target = f.d === undefined ? null : lookAt(replay, f.d, t);
  // An area around a champion moves with them and ends with them.
  if (f.k === 'area' && target && target.hp <= 0) return;
  const from = boardPoint(f.k === 'area' && target ? target : f);
  ctx.save();
  if (f.k === 'missile') {
    if (target) {
      const to = boardPoint(target);
      const x = (from.x + (to.x - from.x) * p) * u;
      const y = (from.y + (to.y - from.y) * p) * u;
      const dir = direction(from, to);
      const size = (f.style === 'attack' ? 0.055 : 0.085) * u;
      const tail = ctx.createLinearGradient(x - dir.x * size * 5, y - dir.y * size * 5, x, y);
      tail.addColorStop(0, 'transparent');
      tail.addColorStop(1, color);
      ctx.strokeStyle = tail;
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - dir.x * size * 5, y - dir.y * size * 5);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (f.k === 'area') {
    const r = Math.max(0.35, (f.r ?? 1) + 0.35) * u;
    // A zone stays visible as long as it works, everything else fades from the start.
    const fade = f.style === 'field' ? Math.min(1, (f.t + f.time - t) / FIELD_FADE) : 1 - p;
    // The larger the area, the fainter, so that it never hides who stands in it.
    ctx.globalAlpha = Math.min(0.5, 0.42 / Math.sqrt(f.r || 1)) * fade;
    const glow = ctx.createRadialGradient(from.x * u, from.y * u, r * 0.2, from.x * u, from.y * u, r);
    glow.addColorStop(0, 'transparent');
    glow.addColorStop(1, color);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(from.x * u, from.y * u, r * (0.75 + 0.25 * Math.min(1, p * 3)), 0, Math.PI * 2);
    ctx.fill();
  } else {
    const to = boardPoint({ x: f.x2 ?? f.x, y: f.y2 ?? f.y });
    ctx.globalAlpha = 0.75 * (1 - p);
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.05, (f.r ?? 0.1) * 0.8) * u;
    ctx.beginPath();
    ctx.moveTo(from.x * u, from.y * u);
    ctx.lineTo(to.x * u, to.y * u);
    ctx.stroke();
  }
  ctx.restore();
}

interface FloatingNumber {
  t: number;
  d: number;
  v: number;
  color: string;
  crit: boolean;
  /** Offsets numbers that show up at the same time. */
  lane: number;
}

/** Hits on the same champion within a blink are added up, otherwise fast attackers bury the board. */
function mergeNumbers({ events, frames }: Replay): FloatingNumber[] {
  const out: FloatingNumber[] = [];
  const open = new Map<string, FloatingNumber>();
  let lane = 0;
  for (const e of events) {
    if (e.k !== 'hit' && e.k !== 'heal') continue;
    const color =
      e.k === 'heal'
        ? COLORS.heal!
        : e.type === 'physical'
          ? COLORS.physical!
          : e.type === 'magic'
            ? COLORS.magic!
            : '#ffffff';
    const key = `${e.d}${color}`;
    const last = open.get(key);
    if (last && e.t - last.t < 0.12) {
      last.v += e.v;
      last.crit ||= Boolean(e.crit);
      continue;
    }
    const n = { t: e.t, d: e.d, v: e.v, color, crit: Boolean(e.crit), lane: lane++ % 5 };
    open.set(key, n);
    out.push(n);
  }
  const start = frames[0]!.d;
  let health = 0;
  for (let o = 0; o < start.length; o += FRAME.size) health += start[o + FRAME.maxHp]!;
  const min = (MIN_NUMBER * health * FRAME.size) / (start.length || 1);
  return out.filter((n) => n.v >= min);
}

function drawNumbers(ctx: CanvasRenderingContext2D, u: number, replay: Replay, list: FloatingNumber[], t: number) {
  ctx.textAlign = 'center';
  for (const n of list) {
    if (n.t > t) break;
    const age = t - n.t;
    if (age > NUMBER_TIME) continue;
    const at = lookAt(replay, n.d, t);
    if (!at) continue;
    const p = boardPoint(at);
    const size = (0.17 + Math.min(0.17, n.v / 6000)) * (n.crit ? 1.25 : 1) * u;
    ctx.globalAlpha = age > 0.5 ? 1 - (age - 0.5) / (NUMBER_TIME - 0.5) : 1;
    ctx.font = `700 ${size.toFixed(1)}px system-ui, sans-serif`;
    const x = (p.x + (n.lane - 2) * 0.13) * u;
    const y = (p.y - 0.42 - age * 0.55) * u;
    ctx.lineWidth = size * 0.22;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(8, 12, 15, 0.85)';
    const text = `${whole(n.v)}${n.crit ? '!' : ''}`;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = n.color;
    ctx.fillText(text, x, y);
  }
  ctx.globalAlpha = 1;
}
