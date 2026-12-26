import { describe, expect, it } from 'vitest';
import { boardCell } from '../src/engine/hex.ts';
import { FRAME, type Replay } from '../src/engine/recorder.ts';
import { fight, summarize, totalDamage } from '../src/engine/results.ts';
import { countTraits, resolveTeam } from '../src/engine/roster.ts';
import { cleanScenario, type Scenario } from '../src/engine/scenario.ts';
import { createSim } from '../src/engine/setup.ts';
import { frameAt, scenarioAt } from '../src/state/moment.ts';
import { dealt, tallyUntil } from '../src/ui/results/tally.ts';
import { loadPatch, placed, scenario } from './helpers.ts';

const data = loadPatch();

/** Both sides get the same mixed board, so the fight is long enough to look at. */
function board(): Scenario {
  const pick = (cls: string, n: number) =>
    data.units.filter((u) => u.shop && u.role?.cls === cls && u.cost <= 3).slice(0, n);
  const team = () => [
    ...pick('Tank', 3).map((u, i) => placed(u.id, 0, 1 + i * 2)),
    ...pick('Marksman', 2).map((u, i) => placed(u.id, 3, i * 2)),
    ...pick('Caster', 2).map((u, i) => placed(u.id, 3, 1 + i * 4)),
  ];
  return scenario(team(), team());
}
function record(s: Scenario, seed = 4): { replay: Replay; end: number; result: ReturnType<typeof summarize> } {
  const sim = createSim(data, s, { seed, record: true });
  sim.run();
  return { replay: sim.rec!.replay, end: sim.t, result: summarize(sim, seed) };
}

describe('replays', () => {
  const s = board();
  const { replay, end, result } = record(s);

  it('cover the whole fight in order', () => {
    expect(replay.frames[0]!.t).toBe(0);
    expect(replay.frames.at(-1)!.t).toBeCloseTo(end);
    for (const list of [replay.frames, replay.sheets, replay.events]) {
      for (let i = 1; i < list.length; i++) expect(list[i]!.t).toBeGreaterThanOrEqual(list[i - 1]!.t);
    }
    expect(replay.units.filter((u) => !u.summon)).toHaveLength(s.teams[0].units.length + s.teams[1].units.length);
  });

  it('start with everyone at full health where they were placed', () => {
    const { d } = replay.frames[0]!;
    for (const side of [0, 1] as const) {
      for (const u of s.teams[side].units) {
        const r = replay.units.find((x) => x.setupId === u.uid)!;
        expect(r.team).toBe(side);
        const o = r.id * FRAME.size;
        expect(d[o + FRAME.hp]).toBeCloseTo(d[o + FRAME.maxHp]!, 1);
        expect(boardCell(side, u.row, u.col) % 7).toBe(Math.floor(d[o + FRAME.x]!));
      }
    }
  });

  it('agree with the final statistics', () => {
    for (const u of result.units) {
      const hits = replay.events.filter((e) => e.k === 'hit' && e.s === u.id);
      expect(hits.reduce((sum, e) => sum + e.v, 0)).toBeCloseTo(totalDamage(u.tally), 0);
      const casts = replay.events.filter((e) => e.k === 'cast' && e.s === u.id);
      expect(casts).toHaveLength(u.tally.casts);
    }
    const last = replay.frames.at(-1)!.d;
    for (const u of result.units) expect(last[u.id * FRAME.size + FRAME.hp]! > 0).toBe(u.alive);
  });

  it('give damage without a champion a row of its own', () => {
    const drop = board();
    drop.teams[1].augments = ['DA_TheDrop'];
    const fought = record(drop);
    expect(tallyUntil(fought.replay, 11.9).some((r) => !r.unit)).toBe(false);
    const rows = tallyUntil(fought.replay, fought.end);
    const [row, ...more] = rows.filter((r) => !r.unit);
    expect(row).toMatchObject({ team: 1, def: 'DA_TheDrop', physical: 0, magic: 0, taken: 0 });
    expect(row!.true).toBeCloseTo(fought.result.effects[0]!.true);
    expect(more).toEqual([]);
    // Nothing gets lost: what one side takes is what the other side has dealt.
    for (const side of [0, 1]) {
      const sum = (team: number, n: (r: (typeof rows)[number]) => number) =>
        rows.filter((r) => r.team === team).reduce((x, r) => x + n(r), 0);
      expect(sum(side, dealt)).toBeCloseTo(
        sum(1 - side, (r) => r.taken),
        0,
      );
    }
  });

  it('find the frame that belongs to a time', () => {
    expect(frameAt(replay.frames, -1)).toBe(0);
    expect(frameAt(replay.frames, 1e9)).toBe(replay.frames.length - 1);
    const i = frameAt(replay.frames, 3);
    expect(replay.frames[i]!.t).toBeLessThanOrEqual(3 + 1e-6);
    expect(replay.frames[i + 1]!.t).toBeGreaterThan(3);
  });
});

describe('continuing from a moment', () => {
  const s = board();
  const { replay, end } = record(s);

  it('gives back the starting position at time zero', () => {
    const at = scenarioAt(s, replay, 0, data);
    for (const side of [0, 1] as const) {
      expect(at.teams[side].units.map((u) => [u.uid, u.row, u.col, u.hpPct])).toEqual(
        s.teams[side].units.map((u) => [u.uid, u.row, u.col, 1]),
      );
    }
  });

  it('keeps the traits the fight started with', () => {
    const tiers = (x: Scenario) =>
      x.teams.map((team) =>
        Object.fromEntries(countTraits(team, resolveTeam(team, data), data).map((c) => [c.trait.id, c.count])),
      );
    const at = scenarioAt(s, replay, end * 0.9, data);
    expect(at.teams.flatMap((team) => team.units).length).toBeLessThan(14);
    expect(tiers(at)).toEqual(tiers(s));
  });

  it('leaves out the fallen and keeps everyone on a hex of their own', () => {
    for (let t = 0; t <= end; t += end / 12) {
      const at = scenarioAt(s, replay, t, data);
      const { d } = replay.frames[frameAt(replay.frames, t)]!;
      const alive = replay.units.filter((u) => !u.summon && d[u.id * FRAME.size + FRAME.hp]! > 0);
      const units = at.teams.flatMap((team) => team.units);
      expect(units).toHaveLength(alive.length);
      const cells = at.teams.flatMap((team, i) => team.units.map((u) => boardCell(i as 0 | 1, u.row, u.col)));
      expect(new Set(cells).size).toBe(cells.length);
      // The result is a valid scenario and can be fought right away.
      expect(cleanScenario(at, data).scenario).toEqual(at);
      expect(fight(data, at, 1).time).toBeGreaterThanOrEqual(0);
    }
  });
});
