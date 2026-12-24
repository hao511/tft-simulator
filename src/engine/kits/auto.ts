import { type Token, tokenize, type ValueToken } from '../../data/text.ts';
import type { AbilityDef } from '../../data/types.ts';
import type { Kit } from '../script.ts';
import type { DamageType, Unit } from '../unit.ts';
import { around, beam, closest, heal, knockup, magic, ring, shield, stun, toward } from './lib.ts';

/**
 * Fallback for champions without a script, for example right after a new set is released. It
 * reads the English description, which follows a strict house style, and plays the ability from
 * it: who is hit, by how much, how often, and for how long shields and stuns last.
 */

type Shape = 'target' | 'adjacent' | 'area' | 'line' | 'cone' | 'nearest' | 'all';

interface Effect {
  kind: 'damage' | 'shield' | 'heal' | 'stun' | 'knockup';
  /** Formula or tunable with the amount or duration. */
  calc: string;
  shape: Shape;
  /** Tunable with the radius or the number of enemies. */
  size?: string;
  /** Tunable with the number of repetitions. */
  times?: string;
  /** Tunable with the duration. */
  time?: string;
  /** Shared by everyone hit instead of dealt to each. */
  split: boolean;
  /** Dealt every second for the duration, instead of in total. */
  perSecond: boolean;
  allies: boolean;
}

interface Sentence {
  passive: boolean;
  tokens: Token[];
}

const isRef = (x: Token | undefined): x is ValueToken => x?.t === 'row' || x?.t === 'calc';

function sentences(source: string): Sentence[] {
  const out: Sentence[] = [];
  let passive = false;
  let cur: Token[] = [];
  const flush = () => {
    if (cur.some((x) => x.t !== 'text' || x.v.trim())) out.push({ passive, tokens: cur });
    cur = [];
  };
  for (const x of tokenize(source)) {
    if (x.t === 'break') {
      flush();
      continue;
    }
    if (x.t !== 'text') {
      cur.push(x);
      continue;
    }
    for (const part of x.v.split(/(?<=[.!])\s+|(?=Passive:|Active:)/)) {
      if (/^Passive:/.test(part.trim())) {
        flush();
        passive = true;
      } else if (/^Active:/.test(part.trim())) {
        flush();
        passive = false;
      }
      cur.push({ ...x, v: part });
      if (/[.!]\s*$/.test(part)) flush();
    }
  }
  flush();
  return out;
}

const words = (list: Token[]): string =>
  list.map((x) => (x.t === 'text' ? x.v : isRef(x) ? ` #${x.id}# ` : ' ')).join('');
const find = (s: string, re: RegExp): string | undefined => re.exec(s)?.[1];

function shapeOf(s: string): { shape: Shape; size?: string } {
  const radius = find(s, /within #(\w+)# hex/i) ?? find(s, /#(\w+)# hex(?:es)? (?:radius|area)/i);
  if (radius) return { shape: 'area', size: radius };
  if (/adjacent|within 1 hex/i.test(s)) return { shape: 'adjacent' };
  if (/within (\d) hex/i.test(s)) return { shape: 'area' };
  if (/\bcone\b/i.test(s)) return { shape: 'cone' };
  const n =
    find(s, /#(\w+)# (?:\w+ )?(?:nearest|closest|nearby) enem/i) ?? find(s, /(?:nearest|closest|nearby) #(\w+)# enem/i);
  if (n) return { shape: 'nearest', size: n };
  if (/\bline\b|pass(?:es|ing)? through|enemies hit/i.test(s)) return { shape: 'line' };
  if (/all enemies|every enemy/i.test(s)) return { shape: 'all' };
  if (/nearby enem|enemies around/i.test(s)) return { shape: 'area' };
  return { shape: 'target' };
}

const DAMAGE = /^(Magic|Physical|True)Damage/;

function read(ability: AbilityDef): { active: Effect[]; onHit: string[] } {
  const active: Effect[] = [];
  const onHit: string[] = [];
  for (const { passive, tokens } of sentences(ability.desc.en)) {
    const whole = words(tokens);
    const duration = find(whole, /(?:for|over|lasting) #(\w*Duration\w*)#/i);
    const times = find(whole, /#(Num\w+)# (?:\w+ ){0,3}(?:times|missiles|bolts|shots|bullets|arrows|strikes|slashes)/i);
    tokens.forEach((x, i) => {
      if (!isRef(x)) return;
      const next = tokens.findIndex((y, j) => j > i && isRef(y) && y.t === 'calc');
      const after = words(tokens.slice(i + 1, next < 0 ? undefined : next));
      const before = words(tokens.slice(0, i));
      if (x.t === 'calc' && DAMAGE.test(x.id)) {
        if (/attacks? (?:also )?deals? $/i.test(before) || (passive && /attack/i.test(before))) {
          onHit.push(x.id);
          return;
        }
        if (passive) return;
        const local = shapeOf(after);
        const shape = local.shape === 'target' && !/target/i.test(after) ? shapeOf(whole) : local;
        active.push({
          kind: 'damage',
          calc: x.id,
          ...shape,
          split: /split/i.test(after),
          perSecond: /(?:each|per|every) second/i.test(whole),
          allies: false,
          ...(times ? { times } : {}),
          ...(duration && /over #|each second|per second|every second/i.test(whole) ? { time: duration } : {}),
        });
      } else if (passive) {
        return;
      } else if (x.t === 'calc' && x.id.startsWith('Shield')) {
        const time = find(after, /for #(\w+)#/i) ?? duration;
        active.push({
          kind: 'shield',
          calc: x.id,
          shape: 'target',
          split: false,
          perSecond: false,
          allies: /all(?:y|ies)/i.test(`${before.slice(-40)}${after}`),
          ...(time ? { time } : {}),
        });
      } else if (x.t === 'calc' && x.id.startsWith('Health')) {
        active.push({
          kind: 'heal',
          calc: x.id,
          shape: 'target',
          split: false,
          perSecond: false,
          allies: /all(?:y|ies)/i.test(after),
        });
      } else if (x.t === 'row' && /(?:stun|knock)[^.#]*for $/i.test(before)) {
        active.push({
          kind: /knock[^.#]*for $/i.test(before) ? 'knockup' : 'stun',
          calc: x.id,
          ...shapeOf(whole),
          split: false,
          perSecond: false,
          allies: false,
        });
      }
    });
  }
  return { active, onHit };
}

function victims(u: Unit, t: Unit, e: Effect): Unit[] {
  const { sim } = u;
  const size = e.size ? Math.max(1, Math.round(u.row(e.size))) : 0;
  switch (e.shape) {
    case 'adjacent':
      return u.range <= 1 ? sim.foesNear(u, u.cell, 1) : [t, ...around(u, t, 1)];
    case 'area':
      return u.range <= 1 ? sim.foesNear(u, u.cell, size || 2) : [t, ...around(u, t, size || 2)];
    case 'line':
      return sim.foesInLine(u, u.pos, t.pos, Math.max(4, u.range + 1));
    case 'cone':
      return sim.foesInCone(u, t.pos, Math.max(2, u.range), 60);
    case 'nearest':
      return closest(u, size || 2);
    case 'all':
      return sim.foes(u);
    default:
      return [t];
  }
}

export function autoKit(ability: AbilityDef): Kit {
  const { active, onHit } = read(ability);
  const damageType = (calc: string): DamageType =>
    calc.startsWith('Physical') ? 'physical' : calc.startsWith('True') ? 'true' : 'magic';
  const selfOnly = active.length > 0 && active.every((e) => e.kind === 'shield' || e.kind === 'heal');
  return {
    fidelity: 'auto',
    ...(selfOnly ? { castRange: Number.POSITIVE_INFINITY } : {}),
    init(u) {
      for (const calc of onHit) {
        u.on('hit', (e) => void u.sim.spell(u, e.tgt, u.calc(calc) * e.eff, damageType(calc)));
      }
    },
    ...(active.length
      ? {
          cast(u: Unit, t: Unit | null) {
            const { sim } = u;
            for (const e of active) {
              if (e.kind === 'shield') {
                const list = e.allies ? closest(u, 2, sim.allies(u)) : [u];
                for (const x of list) shield(u, e.calc, e.time ? u.row(e.time) : 4, x);
                continue;
              }
              if (e.kind === 'heal') {
                const pal = e.allies ? [...sim.allies(u)].sort((a, b) => a.hpFrac - b.hpFrac)[0]! : u;
                heal(u, e.calc, pal);
                continue;
              }
              if (!t) continue;
              if (e.kind !== 'damage') {
                for (const x of victims(u, t, e)) (e.kind === 'stun' ? stun : knockup)(u, x, u.row(e.calc));
                continue;
              }
              const time = e.time ? u.row(e.time) : 0;
              const n = time ? Math.max(1, Math.round(time)) : e.times ? Math.max(1, Math.round(u.row(e.times))) : 1;
              const share = time && !e.perSecond ? 1 / n : 1;
              if (e.shape === 'line') beam(u, u.pos, toward(u.pos, t.pos, Math.max(4, u.range)));
              else if (e.shape !== 'target') ring(u, u.range <= 1 ? u.cell : t.cell, 1.5);
              sim.every(
                time ? 1 : Math.min(0.15, 1 / n),
                () => {
                  const aim = t.targetable ? t : (closest(u, 1)[0] ?? null);
                  if (!aim) return;
                  const hits = victims(u, aim, e);
                  for (const x of hits) {
                    const amount = (u.calc(e.calc) * share) / (e.split ? hits.length : 1);
                    if (damageType(e.calc) === 'magic') magic(u, x, amount);
                    else sim.spell(u, x, amount, damageType(e.calc));
                  }
                },
                { owner: u, times: n, first: 0 },
              );
            }
          },
        }
      : {}),
  };
}
