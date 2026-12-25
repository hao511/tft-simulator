import type { GameData } from '../data/types.ts';
import { type Outcome, type Trial, tryOut } from '../engine/finder.ts';
import { addFight, emptySeries, fight, type SeriesResult } from '../engine/results.ts';
import type { Scenario } from '../engine/scenario.ts';

/**
 * Runs fights in the background. A `run` reports every few of them until it is done, a `try` is a
 * small task with one answer.
 */
export type WorkerRequest =
  | { type: 'data'; data: GameData }
  | { type: 'run'; job: number; scenario: Scenario; seeds: number[] }
  | { type: 'try'; job: number; scenario: Scenario; side: 0 | 1; first: number; trials: Trial[] }
  | { type: 'stop' };
export type WorkerReply =
  | { type: 'part'; job: number; part: SeriesResult; done: boolean }
  | { type: 'tried'; job: number; first: number; outcomes: Outcome[] }
  | { type: 'error'; job: number; message: string };

const CHUNK = 5;

let data: GameData | null = null;
let current = 0;

const reply = (x: WorkerReply) => self.postMessage(x);
const fail = (job: number, err: unknown) =>
  reply({ type: 'error', job, message: err instanceof Error ? err.message : String(err) });

self.onmessage = ({ data: m }: MessageEvent<WorkerRequest>) => {
  if (m.type === 'data') data = m.data;
  else if (m.type === 'stop') current = 0;
  else if (m.type === 'try') attempt(m);
  else run(m.job, m.scenario, m.seeds);
};

function attempt({ job, scenario, side, first, trials }: Extract<WorkerRequest, { type: 'try' }>): void {
  if (!data) return;
  try {
    const outcomes: Outcome[] = [];
    for (const x of trials) outcomes.push(tryOut(data, scenario, side, x));
    reply({ type: 'tried', job, first, outcomes });
  } catch (err) {
    fail(job, err);
  }
}

function run(job: number, scenario: Scenario, seeds: number[]): void {
  current = job;
  let i = 0;
  const step = () => {
    if (current !== job || !data) return;
    try {
      const part = emptySeries();
      for (const end = Math.min(seeds.length, i + CHUNK); i < end; i++)
        addFight(part, fight(data, scenario, seeds[i]!));
      const done = i >= seeds.length;
      reply({ type: 'part', job, part, done });
      if (!done) setTimeout(step);
    } catch (err) {
      fail(job, err);
    }
  };
  step();
}
