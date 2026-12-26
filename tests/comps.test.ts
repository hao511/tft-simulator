import { describe, expect, it } from 'vitest';
import { readData } from '../scripts/snapshots.ts';
import { type CompFile, type CompUnit, pickComps } from '../src/data/comps.ts';
import { boardCell } from '../src/engine/hex.ts';
import { fight } from '../src/engine/results.ts';
import { emptyScenario, emptyTeam } from '../src/engine/scenario.ts';
import { arrange, compsFor, teamLeads, teamTraits } from '../src/state/comps.ts';
import { setTeam } from '../src/state/edit.ts';
import { exampleScenario, randomTeam } from '../src/ui/example.ts';
import { champion, gameData, item, loadPatch, manifest, trait } from './helpers.ts';

const IDS = ['Tank', 'Bow', 'Kaisa', 'Mage', 'Fist'];
const form = (...traits: string[]) => ({ ...champion('').ability, traits });
const data = gameData({
  units: [
    champion(
      'Tank',
      { range: 1 },
      { role: { cls: 'Tank', dmg: 'Magic', resource: 'Mana' }, traits: ['Wall'], cost: 4 },
    ),
    champion('Bow', { range: 4 }, { traits: ['Band'], cost: 3 }),
    champion('Kaisa', { range: 4 }, { traits: ['Band'], cost: 2 }),
    champion('Mage', { range: 4 }, { cost: 5 }),
    champion('Fist', { range: 1 }, { role: { cls: 'Fighter', dmg: 'Attack', resource: 'Mana' } }),
    champion('Singer', { range: 4 }, { traits: ['Fresh'], variants: { Known: form('Rising'), Famous: form('Star') } }),
    champion('Guest', { range: 4 }, { traits: ['Solo'], variants: { Joined: form('Solo', 'Band') } }),
  ],
  traits: [
    trait('Band', [2]),
    trait('Wall', [2]),
    ...['Fresh', 'Rising', 'Star', 'Solo'].map((id) => trait(id, [1], { unique: true })),
  ],
  items: ['Sword', 'Rod', 'Cloak', 'Belt'].map((id) => item(id)).concat(item('Emblem', { kind: 'emblem' })),
});

type Item = { unitId: string; itemId: string; count: number };
type Pair = { unitId: string; items: string[]; count: number };
/** A group the way the statistics describe it. */
const group = (
  place: number,
  o: {
    count?: number;
    units?: string[];
    spat?: string;
    items?: Item[];
    pairs?: Pair[];
    full?: string[];
    traits?: [string, number][];
  } = {},
) => {
  const { count = 1000, units = IDS, items = [], pairs = [], full = [], traits = [] } = o;
  return {
    full: {
      count,
      place,
      comps: [
        { units, spatItems: ['Emblem'], count: 900 },
        { units, spatItems: o.spat ? [o.spat] : [], count: 300 },
        { units: ['Tank'], spatItems: [], count: 100 },
      ],
      units: units.flatMap((id) => [
        [id, 1, 100],
        [id, 3, 700, place],
        [id, 2, 200],
      ]),
      traits: traits.map(([id, n]) => [id, 1, n, place]),
      unitItemCounts: Object.fromEntries(full.map((id, i) => [`${id}-3`, [500 - i, place]])),
      unitItems: items,
      unitItemPairs: pairs,
    },
    children: [],
  };
};
const six = [4.6, 4.1, 4.5, 4.2, 4.4, 4.3].map((p) => group(p));
const pick = (groups: unknown[], count = 50_000) => pickComps({ groups, count, place: 4.5 }, data);

describe('picking comps from the statistics', () => {
  it('starts with the best placement and leaves out what hardly anybody plays', () => {
    const comps = pick([...six, group(3.2, { count: 249 }), group(3.9, { count: 250 })]);
    expect(comps.map((c) => c.place)).toEqual([3.9, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6]);
  });

  it('takes the most common board without emblems, with the usual star levels', () => {
    const [first, second] = pick([...six, group(3.1, { spat: 'Emblem' })]);
    expect(first!.units).toEqual([{ id: 'Tank', star: 3, items: [] }]);
    expect(second!.units.map((u) => `${u.id}${u.star}`)).toEqual(['Tank3', 'Bow3', 'Kaisa3', 'Mage3', 'Fist3']);
  });

  it('gives the usual items to the three champions that have full builds most often', () => {
    const items = (unitId: string) => [
      { unitId, itemId: 'Emblem', count: 99 },
      { unitId, itemId: 'Cloak', count: 90 },
      { unitId, itemId: 'Belt', count: 50 },
      { unitId, itemId: 'Rod', count: 40 },
    ];
    // Belt is less common than Cloak, but it is what goes with the most common pair.
    const pairs = (unitId: string) => [
      { unitId, items: ['Sword', 'Emblem'], count: 70 },
      { unitId, items: ['Sword', 'Rod'], count: 60 },
      { unitId, items: ['Belt', 'Sword'], count: 30 },
      { unitId, items: ['Rod', 'Belt'], count: 20 },
    ];
    const [best] = pick([
      ...six,
      group(3, {
        full: ['Mage', 'Bow', 'Tank', 'Fist'],
        items: [...items('Bow'), ...items('Mage')],
        pairs: pairs('Bow'),
      }),
    ]);
    const held = Object.fromEntries(best!.units.map((u) => [u.id, u.items]));
    expect(held).toEqual({
      Tank: [],
      Fist: [],
      Kaisa: [],
      Bow: ['Sword', 'Rod', 'Belt'],
      Mage: ['Cloak', 'Belt', 'Rod'],
    });
  });

  it('tells from its trait what a champion has become', () => {
    const forms = (...traits: [string, number][]) =>
      pick([...six, group(3, { units: ['Singer', 'Guest', 'Bow'], traits })])[0]!.units.map((u) => u.form);
    expect(forms(['Fresh', 5], ['Rising', 30], ['Star', 60], ['Solo', 95], ['Band', 99])).toEqual([
      'Famous',
      undefined,
      undefined,
    ]);
    expect(forms(['Fresh', 50], ['Rising', 30])[0]).toBeUndefined();
    expect(forms(['Rising', 1])[0]).toBe('Known');
    expect(forms()[0]).toBeUndefined();
  });

  it('knows champions whose ids are written differently and skips boards with unknown ones', () => {
    const comps = pick([...six, group(3, { units: ['KaiSa', 'Bow'] }), group(2, { units: ['Newcomer', 'Bow'] })]);
    expect(comps.map((c) => c.units.map((u) => u.id).join())).toEqual(
      expect.arrayContaining(['Kaisa,Bow', 'Tank', IDS.join()]),
    );
  });

  it('refuses to guess while there is little to go by', () => {
    expect(() => pick(six, 5000)).toThrow(/5000 boards/);
    expect(() => pick(six.slice(1))).toThrow(/5 usable comps/);
    expect(() => pickComps({ error: 'moved' }, data)).toThrow();
  });
});

describe('putting comps on the board', () => {
  const unit = (id: string, items: string[] = []): CompUnit => ({ id, star: 2, items });

  it('places champions by what they do', () => {
    const units = [
      unit('Bow'),
      unit('Mage', ['Rod']),
      unit('Fist', ['Sword']),
      unit('Fist'),
      unit('Tank'),
      unit('Tank'),
    ];
    const at = arrange(units, data).map((u) => [u.id, u.items.length, u.row, u.col]);
    expect(at).toEqual([
      ['Tank', 0, 0, 3],
      ['Tank', 0, 0, 2],
      ['Fist', 0, 0, 4],
      ['Fist', 1, 1, 3],
      ['Mage', 1, 3, 6],
      ['Bow', 0, 3, 0],
    ]);
  });

  it('brings along what a champion has become', () => {
    const [singer, bow] = arrange([{ ...unit('Singer'), form: 'Famous' }, unit('Bow')], data);
    expect(singer!.params).toEqual({ variant: 'Famous' });
    expect(bow).not.toHaveProperty('params');
    expect(teamTraits({ ...emptyTeam(), units: [singer!] }, data).map((c) => c.trait.id)).toEqual(['Star']);
  });

  it('finds a hex of its own for everybody', () => {
    const all = arrange(
      Array.from({ length: 28 }, (_, i) => unit(IDS[i % 5]!)),
      data,
    );
    expect(new Set(all.map((u) => boardCell(0, u.row, u.col))).size).toBe(28);
    expect(new Set(all.map((u) => u.uid)).size).toBe(28);
  });

  it('is named after the strongest trait and those who deal the damage', () => {
    const team = { ...emptyTeam(), units: arrange([unit('Tank', ['Belt', 'Belt']), unit('Bow'), unit('Kaisa')], data) };
    expect(teamLeads(team, data)).toMatchObject({ trait: { id: 'Band' }, carries: [{ id: 'Bow' }] });
    for (const u of team.units) if (u.id === 'Kaisa') u.items = ['Sword', 'Sword', 'Sword'];
    expect(teamLeads(team, data).carries.map((u) => u.id)).toEqual(['Kaisa']);
    expect(teamLeads(emptyTeam(), data)).toEqual({ trait: undefined, carries: [] });
  });

  it('offers only comps that exist in the loaded set', () => {
    const file: CompFile = {
      updated: '2026-12-25',
      comps: [['Bow'], ['Gone'], ['Tank']].map(([id]) => ({ place: 4, units: [unit(id!, ['Sword'])] })),
      matches: [
        [0, 1],
        [0, 2],
      ],
    };
    file.comps.push({ place: 5, units: [{ ...unit('Singer'), form: 'Retired' }] });
    const { comps, matches } = compsFor(file, data);
    expect(comps.map((c) => c.units[0]!.id)).toEqual(['Bow', 'Tank']);
    expect(matches).toEqual([[file.comps[0], file.comps[2]]]);
    expect(compsFor(null, data)).toEqual({ comps: [], matches: [] });
  });
});

describe('the comps that ship with the app', () => {
  const file = readData<CompFile>('comps.json');

  it('are complete', () => {
    expect(file.updated).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(file.comps.length).toBeGreaterThanOrEqual(6);
    for (const { place, units } of file.comps) {
      expect(place).toBeGreaterThan(1);
      expect(place).toBeLessThan(8);
      expect(units.length).toBeGreaterThan(0);
      for (const u of units) {
        expect([1, 2, 3, 4]).toContain(u.star);
        expect(u.items.length).toBeLessThanOrEqual(3);
      }
    }
    for (const pair of file.matches) {
      expect(new Set(pair).size).toBe(2);
      for (const i of pair) expect(file.comps[i]).toBeDefined();
    }
  });

  // Comps may lag behind a new set for some hours, so this also covers boards that are made up.
  it.each(manifest.versions.map((v) => v.id))('make examples and random boards for %s', (id) => {
    const patch = loadPatch(id);
    for (const list of [compsFor(file, patch), compsFor(null, patch)]) {
      const s = exampleScenario(patch, list, emptyScenario());
      expect(s.teams.map((t) => t.units.length > 0)).toEqual([true, true]);
      expect(fight(patch, s, 1).time).toBeGreaterThan(0);
      const before = s.teams[1];
      randomTeam(patch, list, s, 0);
      const ids = (units: { id: string }[]) => units.map((u) => u.id).sort();
      if (list.comps.length > 1) {
        const again = structuredClone(s);
        randomTeam(patch, list, again, 0);
        expect(ids(again.teams[0].units)).not.toEqual(ids(s.teams[0].units));
      }
      expect(s.teams[1]).toBe(before);
    }
  });

  it('can be put on both sides at once', () => {
    const patch = loadPatch();
    const [comp] = compsFor(file, patch).comps;
    if (!comp) return;
    const s = emptyScenario();
    for (const side of [0, 1] as const) setTeam(s, side, { units: arrange(comp.units, patch) }, patch);
    expect(new Set(s.teams.flatMap((t) => t.units.map((u) => u.uid))).size).toBe(2 * comp.units.length);
  });
});
