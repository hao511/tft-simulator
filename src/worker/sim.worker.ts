import type { GameData } from '../data/types.ts';
import { addFight, emptySeries, fight, type SeriesResult } from '../engine/results.ts';
import type { Scenario } from '../engine/scenario.ts';

/** Runs many fights in the background and reports every few of them. */
export type WorkerRequest =
  | { type: 'data'; data: GameData }
  | { type: 'run'; job: number; scenario: Scenario; seeds: number[] }
  | { type: 'stop' };
export type WorkerReply =
  { type: 'part'; job: number; part: SeriesResult; done: boolean } | { type: 'error'; job: number; message: string };

const CHUNK = 5;

let data: GameData | null = null;
let current = 0;

const reply = (x: WorkerReply) => self.postMessage(x);

self.onmessage = ({ data: m }: MessageEvent<WorkerRequest>) => {
  if (m.type === 'data') data = m.data;
  else if (m.type === 'stop') current = 0;
  else run(m.job, m.scenario, m.seeds);
};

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
      reply({ type: 'error', job, message: err instanceof Error ? err.message : String(err) });
    }
  };
  step();
}
