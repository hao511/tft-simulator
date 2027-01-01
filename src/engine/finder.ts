import type { GameData, UnitDef } from '../data/types.ts';
import { boardCell, COLS, toBoard } from './hex.ts';
import { fight } from './results.ts';
import { Rng } from './rng.ts';
import { resolveTeam } from './roster.ts';
import type { Scenario, TeamSetup } from './scenario.ts';

/**
 * Looks for a placement that wins more often. It starts with random ones, keeps changing the best
 * of them, and plays the winners again with new seeds: whoever comes out on top of many short
 * tests has been lucky as well.
 *
 * The opponent stands as entered in half of the fights and has moved in the other half. Otherwise
 * the search settles on placements that stop working as soon as one champion stands elsewhere.
 */

/** Hex on the own half. 0 is the front row. */
export interface Hex {
  row: number;
  col: number;
}
/** A hex for every champion of a team, in the order of the scenario. */
export type Placement = readonly Hex[];

/** One fight of the search. */
export interface Trial {
  mine: Placement;
  theirs: Placement;
  seed: number;
}
export interface Outcome {
  won: boolean;
  /** Champions left, minus those of the opponent, as a share of the larger team. */
  margin: number;
}

export interface Share {
  n: number;
  wins: number;
}
export interface Found {
  placement: Placement;
  /** Fights against the board as it was entered. */
  same: Share;
  /** Fights in which the opponent changed positions. */
  moved: Share;
}
export interface FinderResult {
  /** The placement the search began with. */
  before: Found;
  /** Better ones, best first and clearly different from each other. Empty when there are none. */
  found: Found[];
}

/** How much the search does. Tests get by with less. */
export const PLAN = {
  /** Random placements to begin with. */
  first: 32,
  /** Rounds in which `children` are made out of the best `parents`. */
  rounds: 8,
  parents: 8,
  children: 24,
  /** Fights per placement in every one of these rounds. */
  fights: 4,
  /** Different positions of the opponent that these fights go through. */
  moves: 12,
  /** Placements that are looked at more closely, and with how many fights. */
  semifinalists: 8,
  semifinal: 24,
  /** Placements that are shown, and their fights for each of the two win rates. */
  finalists: 3,
  final: 100,
};

/** Fights of a whole search. Very small teams need fewer. */
export const fightsOf = (p = PLAN): number =>
  (p.first + p.rounds * (p.parents + p.children)) * p.fights +
  p.semifinalists * p.semifinal +
  (p.finalists + 1) * p.final * 2;

/** Placements it looks at. */
export const triesOf = (p = PLAN): number => p.first + p.rounds * p.children;

/**
 * How often players put champions into each row, front to back. Rounded from the positions in
 * match statistics of Set 19.
 */
const ROWS = { tank: [9, 1, 0, 0], melee: [3, 2, 3, 2], short: [0, 5, 5, 0], ranged: [0, 0, 1, 9] };
/** Every row as often as its number above says, to draw one from. */
function usualRows({ role, stats }: UnitDef): number[] {
  const kind = role?.cls === 'Tank' ? 'tank' : stats.range <= 1 ? 'melee' : stats.range === 2 ? 'short' : 'ranged';
  return ROWS[kind].flatMap((times, row) => Array<number>(times).fill(row));
}

/**
 * How often a champion is tried in a row other than its usual ones. Without this the search never
 * looks at setups that go against the usual rows, such as a ranged carry alone in the front row or
 * the tanks in the back.
 */
const UNUSUAL = 0.25;

const key = (p: Placement): string => p.map((x) => x.row * COLS + x.col).join();

/** One team and the ways to line it up. */
class LineUp {
  readonly now: Placement;
  private readonly rows: number[][];
  /** Champions that stand on their own half. A recorded moment can have some on the other one. */
  private readonly free: number[];
  /** Hexes that are taken by champions who do not move. */
  private readonly blocked: Set<string>;
  private readonly rng: Rng;

  constructor(data: GameData, scenario: Scenario, side: 0 | 1, rng: Rng) {
    const { units } = scenario.teams[side];
    this.rng = rng;
    this.now = units.map(({ row, col }) => ({ row, col }));
    this.rows = resolveTeam(scenario.teams[side], data).map((r) => usualRows(r.def));
    this.free = units.flatMap((u, i) => (u.row >= 0 ? [i] : []));
    const foe = side ? 0 : 1;
    const strangers = scenario.teams[foe].units.filter((u) => u.row < 0);
    this.blocked = new Set(strangers.map((u) => key([toBoard(side, boardCell(foe, u.row, u.col))])));
  }

  /** Any hex on the own half. */
  private anywhere(): Hex {
    return { row: this.rng.int(4), col: this.rng.int(COLS) };
  }

  /** Hex in a row that suits the champion, and now and then any hex at all. */
  private pick(i: number): Hex {
    return this.rng.chance(UNUSUAL) ? this.anywhere() : { row: this.rng.pick(this.rows[i]!)!, col: this.rng.int(COLS) };
  }

  random(): Placement {
    const out = [...this.now];
    const taken = new Set(this.blocked);
    for (const i of this.rng.shuffle(this.free)) {
      let at = this.pick(i);
      // Its rows can be full, and then any other hex will do.
      for (let tries = 0; taken.has(key([at])); tries++) {
        at = tries < 50 ? this.pick(i) : this.anywhere();
      }
      taken.add(key([at]));
      out[i] = at;
    }
    return out;
  }

  /** Puts one champion somewhere else. Whoever stands there takes its place. */
  change(p: Placement): Placement {
    const i = this.rng.pick(this.free);
    if (i === undefined) return p;
    for (let tries = 0; tries < 50; tries++) {
      const to = this.pick(i);
      const from = p[i]!;
      if (this.blocked.has(key([to])) || key([to]) === key([from])) continue;
      const other = p.findIndex((x) => key([x]) === key([to]));
      return p.map((x, k) => (k === i ? to : k === other ? from : x));
    }
    return p;
  }

  /** Swaps left and right. */
  mirror(p: Placement): Placement {
    const out = p.map((x, i) => (this.free.includes(i) ? { row: x.row, col: COLS - 1 - x.col } : x));
    return out.some((x) => this.blocked.has(key([x]))) ? p : out;
  }

  /** Turns the rows around: the front becomes the back and the other way round. */
  flip(p: Placement): Placement {
    const out = p.map((x, i) => (this.free.includes(i) ? { row: 3 - x.row, col: x.col } : x));
    return out.some((x) => this.blocked.has(key([x]))) ? p : out;
  }
}

interface Candidate {
  placement: Placement;
  n: number;
  wins: number;
  margin: number;
}

/**
 * The search. It yields the fights it wants to see, and expects their outcomes in the same order.
 * The same seed gives the same result, no matter how the fights are spread over the cores.
 */
export function* findPlacements(
  data: GameData,
  scenario: Scenario,
  side: 0 | 1,
  seed: number,
  plan = PLAN,
): Generator<Trial[], FinderResult, Outcome[]> {
  const rng = new Rng(seed);
  const team = new LineUp(data, scenario, side, rng);
  const foe = new LineUp(data, scenario, side ? 0 : 1, rng);
  /** What the opponent might do: one champion stands elsewhere, or left and right are swapped. */
  const move = (k: number): Placement => (k % 4 === 3 ? foe.mirror(foe.now) : foe.change(foe.now));

  let nextSeed = seed;
  function* play(fights: Omit<Trial, 'seed'>[]): Generator<Trial[], Outcome[], Outcome[]> {
    return fights.length ? yield fights.map((f) => ({ ...f, seed: nextSeed++ })) : [];
  }

  const pool = new Map<string, Candidate>();
  const enter = (placement: Placement): Candidate | null => {
    const k = key(placement);
    if (pool.has(k)) return null;
    const c = { placement, n: 0, wins: 0, margin: 0 };
    pool.set(k, c);
    return c;
  };
  // Everybody meets the same opponents, so that luck with them does not decide.
  const others = Array.from({ length: plan.moves }, (_, k) => move(k));
  function* test(list: Candidate[], n: number) {
    const fights = list.flatMap((c) => Array.from({ length: n }, (_, i) => ({ c, i: c.n + i })));
    const outcomes = yield* play(
      fights.map(({ c, i }) => ({ mine: c.placement, theirs: (i % 2 && others[(i >> 1) % others.length]) || foe.now })),
    );
    fights.forEach(({ c }, k) => {
      c.n++;
      if (outcomes[k]!.won) c.wins++;
      c.margin += outcomes[k]!.margin;
    });
  }
  /** Best first. A few lucky fights are not enough, and the margin decides between equals. */
  const ranked = (): Candidate[] => {
    const all = [...pool.values()].filter((c) => c.n);
    const usual = all.reduce((s, c) => s + c.wins, 0) / all.reduce((s, c) => s + c.n, 0);
    const score = (c: Candidate) => (c.wins + 3 * usual) / (c.n + 3) + (0.05 * c.margin) / c.n;
    return all.sort((a, b) => score(b) - score(a));
  };
  /** Up to `n` new placements. Small teams run out of them. */
  const gather = (n: number, make: () => Placement): Candidate[] => {
    const out: Candidate[] = [];
    for (let tries = 0; out.length < n && tries < n * 20; tries++) {
      const c = enter(make());
      if (c) out.push(c);
    }
    return out;
  };

  // The current board, its mirror image and its turned-around rows, to try the opposite of a usual setup too.
  const start = [team.now, team.mirror(team.now), team.flip(team.now), team.flip(team.mirror(team.now))]
    .map(enter)
    .filter((c) => c !== null);
  yield* test([...start, ...gather(plan.first - start.length, () => team.random())], plan.fights);
  for (let round = 0; round < plan.rounds; round++) {
    const parents = ranked().slice(0, plan.parents);
    const children = gather(plan.children, () => {
      // The better ones more often.
      const p = parents[Math.floor(rng.next() * rng.next() * parents.length)]!.placement;
      if (rng.chance(0.08)) return team.mirror(p);
      if (rng.chance(0.08)) return team.flip(p);
      return rng.chance(0.4) ? team.change(team.change(p)) : team.change(p);
    });
    yield* test([...parents, ...children], plan.fights);
  }
  yield* test(ranked().slice(0, plan.semifinalists), plan.semifinal);

  // Several variations of one idea are no choice, so the ones shown differ by a third of the team.
  const apart = Math.max(1, Math.round(team.now.length / 3));
  const differences = (a: Placement, b: Placement) => a.filter((x, i) => key([x]) !== key([b[i]!])).length;
  const chosen: Placement[] = [];
  for (const { placement } of ranked()) {
    if (chosen.length === plan.finalists) break;
    if (key(placement) === key(team.now)) continue;
    if (chosen.every((x) => differences(x, placement) >= apart)) chosen.push(placement);
  }
  const finals: Found[] = [team.now, ...chosen].map((placement) => ({
    placement,
    same: { n: plan.final, wins: 0 },
    moved: { n: plan.final, wins: 0 },
  }));
  const last = Array.from({ length: plan.final }, (_, k) => move(k));
  const outcomes = yield* play(
    finals.flatMap((f) =>
      [foe.now, ...last].flatMap((theirs, k) =>
        k ? [{ mine: f.placement, theirs }] : last.map(() => ({ mine: f.placement, theirs })),
      ),
    ),
  );
  outcomes.forEach(({ won }, i) => {
    const f = finals[Math.floor(i / (2 * plan.final))]!;
    if (won) (i % (2 * plan.final) < plan.final ? f.same : f.moved).wins++;
  });
  const wins = (f: Found) => f.same.wins + f.moved.wins;
  const before = finals[0]!;
  const found = finals.filter((f) => wins(f) > wins(before)).sort((a, b) => wins(b) - wins(a));
  return { before, found };
}

/** Plays one fight of the search. */
export function tryOut(data: GameData, scenario: Scenario, side: 0 | 1, trial: Trial): Outcome {
  const line = (t: TeamSetup, p: Placement): TeamSetup => ({
    ...t,
    units: t.units.map((u, i) => ({ ...u, ...p[i]! })),
  });
  const [a, b] = scenario.teams;
  const teams: Scenario['teams'] = side
    ? [line(a, trial.theirs), line(b, trial.mine)]
    : [line(a, trial.mine), line(b, trial.theirs)];
  const { winner, survivors } = fight(data, { ...scenario, teams }, trial.seed);
  const size = Math.max(a.units.length, b.units.length, 1);
  return { won: winner === side, margin: (survivors[side] - survivors[side ? 0 : 1]) / size };
}
