import { describe, expect, it } from 'vitest';
import { cleanScenario } from '../src/engine/scenario.ts';
import { exportPlanner, importPlanner } from '../src/state/planner.ts';
import { decodeShare, encodeShare } from '../src/state/share.ts';
import { champion, gameData, loadPatch, placed, scenario } from './helpers.ts';

describe('share links', () => {
  const data = loadPatch();
  const shop = data.units.filter((u) => u.shop);
  const items = data.items.filter((i) => i.kind === 'craftable');

  it('bring back the same boards, patch and seed', async () => {
    const team = (from: number) =>
      shop
        .slice(from, from + 9)
        .map((u, i) => placed(u.id, i % 4, i % 7, { items: items.slice(i, i + 3).map((x) => x.id), hpPct: 0.5 }));
    const s = scenario(team(0), team(20));
    const biased = s.teams[0].units[2]!.uid;
    s.teams[0].params = { DA_Heartsteel19: { biases: [biased] } };
    const code = await encodeShare({ data: '19.2', seed: 12345, scenario: s });
    expect(code).toMatch(/^[\w-]+$/);
    expect(code.length).toBeLessThan(1500);

    const back = (await decodeShare(code))!;
    expect(back).toMatchObject({ data: '19.2', seed: 12345 });
    const { teams } = back.scenario;
    const strip = (list: typeof s.teams) => list.map((t) => t.units.map(({ uid: _, ...u }) => u));
    expect(strip(teams)).toEqual(strip(s.teams));
    // References to champions follow their new, shorter ids.
    expect(teams[0].params.DA_Heartsteel19).toEqual({ biases: [teams[0].units[2]!.uid] });
    expect(cleanScenario(back.scenario, data).scenario.teams[0].units).toHaveLength(9);
  });

  it('that are damaged are ignored', async () => {
    const code = await encodeShare({ scenario: scenario([], []) });
    for (const bad of ['', 'abc', '%%%', code.slice(0, 10), `${code}x`.slice(4)]) {
      expect(await decodeShare(bad)).toBeNull();
    }
  });

  it('cannot unpack to something huge', async () => {
    const s = scenario([], []);
    s.teams[0].params = { x: { y: 'a'.repeat(2_000_000) } };
    expect(await decodeShare(await encodeShare({ scenario: s }))).toBeNull();
  });
});

describe('Team Planner codes', () => {
  const units = ['0a1', '0b2', '3c3'].map((code, i) => champion(`U${i}`, {}, { code }));
  const data = gameData({ units: [...units, champion('Form', {}, { code: '0a1', shop: false })] });

  it('list ten champions and the set', () => {
    const code = exportPlanner([units[0]!, units[2]!, units[0]!], data);
    expect(code).toBe(`020a13c3${'000'.repeat(8)}TFTSet99`);
    expect(importPlanner(code, data)).toEqual({ units: [units[0], units[2]] });
    expect(importPlanner(` ${code.toUpperCase()} `, data)).toEqual({ units: [units[0], units[2]] });
  });

  it('of the older kind have two digits per champion', () => {
    const old = gameData({ units: [champion('U', {}, { code: '0a1' }), champion('V', {}, { code: '01f' })] });
    expect(importPlanner(`011f${'00'.repeat(9)}TFTSet99`, old)).toMatchObject({ units: [{ id: 'V' }] });
  });

  it('from another set or with a typo are refused', () => {
    expect(importPlanner(`020a1${'000'.repeat(9)}TFTSet98`, data)).toEqual({ error: 'wrongSet' });
    expect(importPlanner(`020a1${'000'.repeat(8)}TFTSet99`, data)).toEqual({ error: 'badCode' });
    expect(importPlanner('hello', data)).toEqual({ error: 'badCode' });
    expect(importPlanner(`02${'000'.repeat(10)}TFTSet99`, data)).toEqual({ error: 'badCode' });
  });

  it('work for every champion of the current patch', () => {
    const live = loadPatch();
    const shop = live.units.filter((u) => u.shop && u.code);
    for (let i = 0; i < shop.length; i += 10) {
      const some = shop.slice(i, i + 10);
      expect(importPlanner(exportPlanner(some, live), live)).toEqual({ units: some });
    }
  });
});
