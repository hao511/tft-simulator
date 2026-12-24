import { describe, expect, it } from 'vitest';
import { cleanScenario, emptyScenario } from '../src/engine/scenario.ts';
import { champion, gameData, item, placed, scenario, trait } from './helpers.ts';

const data = gameData({
  units: [champion('A'), champion('B')],
  items: [item('Sword')],
  traits: [trait('Band', [2])],
});
const clean = (x: unknown) => cleanScenario(x, data).scenario;

describe('scenario clean-up', () => {
  it('leaves valid boards alone', () => {
    const s = scenario(
      [placed('A', 0, 3, { items: ['Sword'], hpPct: 0.5, mana: 20, bonus: { ad: 0.2, dur: 0.1 }, traits: ['Band'] })],
      [placed('B', 3, 0, { params: { stacks: 5, list: ['a', 'b'] } })],
    );
    s.teams[0].traitBonus = { Band: 1 };
    s.teams[0].params = { Band: { cells: [1, 2], on: true } };
    expect(cleanScenario(s, data)).toEqual({ scenario: s, dropped: [] });
  });

  it('survives any kind of garbage', () => {
    for (const x of [null, undefined, 5, 'x', [], {}, { teams: 3 }, { teams: [null, { units: 'x', augments: {} }] }]) {
      expect(clean(x).teams.map((t) => t.units)).toEqual([[], []]);
    }
    const s = clean({ stage: 'late', round: Number.NaN, teams: [{ level: 99, gold: -5, health: '1' }] });
    expect([s.stage, s.round]).toEqual([4, 2]);
    expect(s.teams[0]).toMatchObject({ level: 11, gold: 0, health: 100 });
  });

  it('reports what does not exist in this patch', () => {
    const s = scenario([placed('A', 0, 0, { items: ['Gone', 'Sword'] }), placed('Old', 0, 1)], []);
    s.teams[0].augments = ['Nope'];
    const { scenario: out, dropped } = cleanScenario(s, data);
    expect(dropped.sort()).toEqual(['Gone', 'Nope', 'Old']);
    expect(out.teams[0].units).toHaveLength(1);
    expect(out.teams[0].units[0]!.items).toEqual(['Sword']);
  });

  it('keeps one champion per hex and unique ids', () => {
    const s = scenario(
      [placed('A', 0, 0, { uid: 'x' }), placed('B', 0, 0), placed('B', 1, 0, { uid: 'x' })],
      // From the other side this is the hex row 0, column 0 of the first team.
      [placed('A', -1, 6)],
    );
    const { teams } = clean(s);
    expect(teams[0].units.map((u) => u.id)).toEqual(['A', 'B']);
    expect(new Set(teams[0].units.map((u) => u.uid)).size).toBe(2);
    expect(teams[1].units).toHaveLength(0);
  });

  it('limits numbers and drops values of the wrong kind', () => {
    const bonus = { ad: 1e300, hp: 'much', dur: 7, nonsense: 5 } as never;
    const params = { a: Number.POSITIVE_INFINITY, b: { deep: 1 }, c: [1, {}], d: 'x'.repeat(999), e: true } as never;
    const s = scenario([placed('A', 0, 0, { star: 9, bonus, params, hpPct: -3, mana: 1e9 })], []);
    s.teams[0].traitBonus = { Band: 500, Unknown: 3 };
    s.teams[0].params = { Band: params, Unknown: params };
    const { teams } = clean(s);
    expect(teams[0].units[0]).toMatchObject({
      star: 4,
      hpPct: 0.01,
      mana: 1000,
      bonus: { ad: 1e6, dur: 1, hp: 0 },
      params: { a: 0, e: true },
    });
    expect(teams[0].units[0]!.bonus).not.toHaveProperty('nonsense');
    expect(teams[0].units[0]!.params).not.toHaveProperty('b');
    expect(teams[0].traitBonus).toEqual({ Band: 20 });
    expect(Object.keys(teams[0].params)).toEqual(['Band']);
  });

  it('is not fooled by special property names', () => {
    const s = JSON.parse(
      '{"teams":[{"units":[{"id":"A","row":0,"col":0,"params":{"__proto__":["x"],"k":1}}],"params":{"__proto__":{"a":1}}}]}',
    );
    const { teams } = clean(s);
    expect(Object.getPrototypeOf(teams[0].units[0]!.params)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(teams[0].params)).toBe(Object.prototype);
  });

  it('starts out empty', () => {
    expect(clean(emptyScenario())).toEqual(emptyScenario());
  });
});
