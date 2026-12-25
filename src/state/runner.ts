import type { GameData } from '../data/types.ts';
import { type FinderResult, fightsOf, findPlacements, type Outcome, type Trial } from '../engine/finder.ts';
import type { Replay } from '../engine/recorder.ts';
import { emptySeries, type FightResult, mergeSeries, type SeriesResult, summarize } from '../engine/results.ts';
import type { Scenario } from '../engine/scenario.ts';
import { createSim } from '../engine/setup.ts';
import type { WorkerReply, WorkerRequest } from '../worker/sim.worker.ts';
import type { Side } from './edit.ts';

export interface Watched {
  seed: number;
  scenario: Scenario;
  replay: Replay;
  result: FightResult;
}

/** One fight with everything needed to play it back. Takes a few milliseconds. */
export function watchFight(data: GameData, scenario: Scenario, seed: number): Watched {
  const sim = createSim(data, scenario, { seed, record: true });
  sim.run();
  return { seed, scenario, replay: sim.rec!.replay, result: summarize(sim, seed) };
}

export const randomSeed = (): number => Math.floor(Math.random() * 1_000_000);

interface Pool {
  data: GameData;
  workers: Worker[];
}
let pool: Pool | null = null;
let job = 0;

function getPool(data: GameData): Pool {
  if (pool?.data === data) return pool;
  if (pool) for (const w of pool.workers) w.terminate();
  const n = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
  const workers = Array.from({ length: n }, () => {
    const w = new Worker(new URL('../worker/sim.worker.ts', import.meta.url), { type: 'module' });
    w.postMessage({ type: 'data', data } satisfies WorkerRequest);
    return w;
  });
  pool = { data, workers };
  return pool;
}

/** Runs many fights on all cores. `onPart` gets the running total; the returned function stops it. */
export function runSeries(
  data: GameData,
  scenario: Scenario,
  seeds: number[],
  onPart: (total: SeriesResult, done: boolean) => void,
  onError: (message: string) => void,
): () => void {
  const { workers } = getPool(data);
  const id = ++job;
  const total = emptySeries();
  const shares = workers.map((_, i) => seeds.filter((_s, k) => k % workers.length === i));
  let left = shares.filter((x) => x.length).length;
  const finish = () => {
    for (const w of workers) w.onmessage = null;
  };
  workers.forEach((w, i) => {
    w.onmessage = ({ data: m }: MessageEvent<WorkerReply>) => {
      if (m.job !== id) return;
      if (m.type === 'error') {
        finish();
        onError(m.message);
      } else if (m.type === 'part') {
        mergeSeries(total, m.part);
        if (m.done) left--;
        if (!left) finish();
        onPart(total, !left);
      }
    };
    if (shares[i]!.length) w.postMessage({ type: 'run', job: id, scenario, seeds: shares[i]! } satisfies WorkerRequest);
  });
  return () => {
    finish();
    for (const w of workers) w.postMessage({ type: 'stop' } satisfies WorkerRequest);
  };
}

/** Fights that are handed to a core at a time: often enough to keep all of them busy to the end. */
const TASK = 4;

/** Looks for better positions on all cores. The returned function stops the search. */
export function runFinder(
  data: GameData,
  scenario: Scenario,
  side: Side,
  seed: number,
  onProgress: (share: number) => void,
  onDone: (result: FinderResult) => void,
  onError: (message: string) => void,
): () => void {
  const { workers } = getPool(data);
  const id = ++job;
  const search = findPlacements(data, scenario, side, seed);
  const goal = fightsOf();
  let played = 0;
  let trials: Trial[] = [];
  let outcomes: Outcome[] = [];
  /** First of the trials nobody works on yet. */
  let next = 0;
  let left = 0;

  const finish = () => {
    for (const w of workers) w.onmessage = null;
  };
  const hand = (w: Worker) => {
    if (next >= trials.length) return;
    const task = trials.slice(next, next + TASK);
    w.postMessage({ type: 'try', job: id, scenario, side, first: next, trials: task } satisfies WorkerRequest);
    next += task.length;
  };
  const advance = () => {
    const step = search.next(outcomes);
    if (step.done) {
      finish();
      onDone(step.value);
      return;
    }
    trials = step.value;
    outcomes = [];
    next = 0;
    left = trials.length;
    workers.forEach(hand);
  };
  for (const w of workers) {
    w.onmessage = ({ data: m }: MessageEvent<WorkerReply>) => {
      if (m.job !== id) return;
      if (m.type === 'error') {
        finish();
        onError(m.message);
      } else if (m.type === 'tried') {
        m.outcomes.forEach((o, i) => {
          outcomes[m.first + i] = o;
        });
        left -= m.outcomes.length;
        played += m.outcomes.length;
        onProgress(Math.min(1, played / goal));
        if (left) hand(w);
        else advance();
      }
    };
  }
  advance();
  return finish;
}
