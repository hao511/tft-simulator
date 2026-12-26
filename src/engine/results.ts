import type { GameData } from '../data/types.ts';
import { RULES } from './rules.ts';
import type { Scenario } from './scenario.ts';
import { createSim } from './setup.ts';
import type { Sim } from './sim.ts';
import type { DamageType, Tally } from './unit.ts';

export interface UnitResult {
  id: number;
  team: 0 | 1;
  def: string;
  star: number;
  /** Id of the scenario entry, empty for summons. */
  setupId: string;
  items: string[];
  summon: boolean;
  alive: boolean;
  /** Remaining health as a share of the maximum. */
  hpFrac: number;
  tally: Tally;
}

/** Damage that a trait or an augment dealt by itself. */
export interface EffectResult extends Record<DamageType, number> {
  team: 0 | 1;
  id: string;
}

export interface FightResult {
  seed: number;
  /** -1 when time ran out or both sides fell together: a loss for both. */
  winner: 0 | 1 | -1;
  /** Length of the fight in seconds. */
  time: number;
  /** Champions left standing, summons excluded. */
  survivors: [number, number];
  /** Health each player loses. */
  playerDamage: [number, number];
  units: UnitResult[];
  effects: EffectResult[];
}

export const totalDamage = (t: Tally): number => t.physical + t.magic + t.true;

export function summarize(sim: Sim, seed: number): FightResult {
  const survivors = sim.teams.map((t) => t.units.filter((u) => u.alive && u.counts && !u.summon).length) as [
    number,
    number,
  ];
  const table = RULES.stageDamage;
  const base = table[Math.max(0, Math.min(table.length, sim.stage) - 1)]!;
  const playerDamage = sim.teams.map((t) => {
    if (sim.winner === t.id) return 0;
    const crown = t.has('DA_CursedCrown') ? 2 : 1;
    return (base + survivors[t.foe.id]!) * crown;
  }) as [number, number];
  return {
    seed,
    winner: sim.winner,
    time: sim.t,
    survivors,
    playerDamage,
    units: sim.units
      .filter((u) => u.def.role)
      .map((u) => ({
        id: u.id,
        team: u.team.id,
        def: u.def.id,
        star: u.star,
        setupId: u.setupId,
        items: [...u.items],
        summon: u.summon,
        alive: u.alive,
        hpFrac: u.alive ? u.hpFrac : 0,
        tally: u.tally,
      })),
    effects: sim.teams.flatMap((t) => Object.entries(t.dealt).map(([id, sum]) => ({ team: t.id, id, ...sum }))),
  };
}

/** Plays one fight to the end. */
export function fight(data: GameData, scenario: Scenario, seed: number): FightResult {
  const sim = createSim(data, scenario, { seed });
  sim.run();
  return summarize(sim, seed);
}

/** Averages of one champion over many fights, or of a trait or an augment that dealt damage by itself. */
export interface UnitAverage {
  setupId: string;
  /** Id of the champion, trait or augment. */
  def: string;
  team: 0 | 1;
  star: number;
  physical: number;
  magic: number;
  true: number;
  taken: number;
  healing: number;
  shielding: number;
  kills: number;
  casts: number;
  alive: number;
  /** Share of fights it survived. */
  survived: number;
}

export interface SeriesResult {
  n: number;
  wins: [number, number];
  draws: number;
  /** Sums; divide by `n`. */
  time: number;
  playerDamage: [number, number];
  survivors: [number, number];
  /** Outcome of every fight, so that a particular one can be watched. */
  fights: { seed: number; winner: 0 | 1 | -1; time: number; survivors: [number, number] }[];
  units: Record<string, UnitAverage>;
}

export const emptySeries = (): SeriesResult => ({
  n: 0,
  wins: [0, 0],
  draws: 0,
  time: 0,
  playerDamage: [0, 0],
  survivors: [0, 0],
  fights: [],
  units: {},
});

const SUMMED = ['physical', 'magic', 'true', 'taken', 'healing', 'shielding', 'kills', 'casts', 'alive'] as const;

/** Adds a fight to a series. Unit values are sums, too. */
export function addFight(s: SeriesResult, r: FightResult): void {
  s.n++;
  if (r.winner < 0) s.draws++;
  else s.wins[r.winner as 0 | 1]++;
  s.time += r.time;
  for (const t of [0, 1] as const) {
    s.playerDamage[t] += r.playerDamage[t];
    s.survivors[t] += r.survivors[t];
  }
  s.fights.push({ seed: r.seed, winner: r.winner, time: r.time, survivors: r.survivors });
  for (const u of r.units) {
    const a = averageOf(s, u);
    for (const k of SUMMED) a[k] += u.tally[k];
    if (u.alive) a.survived++;
  }
  for (const e of r.effects) {
    const a = averageOf(s, { setupId: '', def: e.id, team: e.team, star: 0 });
    for (const k of ['physical', 'magic', 'true'] as const) a[k] += e[k];
  }
}

function averageOf(s: SeriesResult, u: Pick<UnitAverage, 'setupId' | 'def' | 'team' | 'star'>): UnitAverage {
  // Summons are booked on whoever brought them when that is known.
  const id = u.setupId.split('+')[0] || `${u.team}:${u.def}`;
  s.units[id] ??= {
    setupId: u.setupId,
    def: u.def,
    team: u.team,
    star: u.star,
    physical: 0,
    magic: 0,
    true: 0,
    taken: 0,
    healing: 0,
    shielding: 0,
    kills: 0,
    casts: 0,
    alive: 0,
    survived: 0,
  };
  return s.units[id];
}

export function mergeSeries(a: SeriesResult, b: SeriesResult): void {
  a.n += b.n;
  a.draws += b.draws;
  a.time += b.time;
  for (const t of [0, 1] as const) {
    a.wins[t] += b.wins[t];
    a.playerDamage[t] += b.playerDamage[t];
    a.survivors[t] += b.survivors[t];
  }
  a.fights.push(...b.fights);
  for (const [id, u] of Object.entries(b.units)) {
    const old = a.units[id];
    if (!old) {
      a.units[id] = { ...u };
      continue;
    }
    for (const k of SUMMED) old[k] += u[k];
    old.survived += u.survived;
  }
}

/** 95% confidence half-width of a share, in percent points (Wilson interval). */
export function margin(share: number, n: number): number {
  if (!n) return 0;
  const z = 1.96;
  const d = 1 + (z * z) / n;
  return (100 * (z * Math.sqrt((share * (1 - share)) / n + (z * z) / (4 * n * n)))) / d;
}
