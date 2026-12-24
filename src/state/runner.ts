import type { GameData } from '../data/types.ts';
import type { Replay } from '../engine/recorder.ts';
import { emptySeries, type FightResult, mergeSeries, type SeriesResult, summarize } from '../engine/results.ts';
import type { Scenario } from '../engine/scenario.ts';
import { createSim } from '../engine/setup.ts';
import type { WorkerReply, WorkerRequest } from '../worker/sim.worker.ts';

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
        return;
      }
      mergeSeries(total, m.part);
      if (m.done) left--;
      if (!left) finish();
      onPart(total, !left);
    };
    if (shares[i]!.length) w.postMessage({ type: 'run', job: id, scenario, seeds: shares[i]! } satisfies WorkerRequest);
  });
  return () => {
    finish();
    for (const w of workers) w.postMessage({ type: 'stop' } satisfies WorkerRequest);
  };
}
