import { describe, expect, it } from 'vitest';
import { countTraits, resolveTeam, thresholds, withVariant } from '../src/engine/roster.ts';
import { emptyTeam } from '../src/engine/scenario.ts';
import { type ParamDef, paramsFor, readParam } from '../src/engine/script.ts';
import { champion, gameData, item, placed, trait } from './helpers.ts';

const band = trait('Band', [2, 4], {
  tiers: [
    { min: 2, style: 1, desc: { en: '', zh: '' } },
    { min: 4, style: 4, desc: { en: '', zh: '' } },
    { min: 4, style: 5, desc: { en: '', zh: '' } },
  ],
});
const data = gameData({
  units: [
    champion('A', {}, { traits: ['Band'] }),
    champion('B', {}, { traits: ['Band'] }),
    champion('C', {}, { traits: ['Solo'] }),
    champion(
      'D',
      { armor: 20 },
      {
        variants: {
          D2: {
            name: { en: 'Other', zh: 'Other' },
            desc: { en: '', zh: '' },
            footer: [],
            rows: {},
            calcs: {},
            stats: { armor: 50 },
            traits: ['Band'],
          },
        },
      },
    ),
  ],
  traits: [band, trait('Solo', [1])],
  items: [item('Emblem', { kind: 'emblem', trait: 'Band' })],
});
const count = (units: ReturnType<typeof placed>[], more = {}) => {
  const team = { ...emptyTeam(), units, ...more };
  return countTraits(team, resolveTeam(team, data), data).map((t) => [t.trait.id, t.count, t.tier, t.next]);
};

describe('traits of a board', () => {
  it('count different champions, not copies', () => {
    expect(count([placed('A', 0, 0), placed('A', 0, 1), placed('B', 0, 2)])).toEqual([['Band', 2, 1, 4]]);
    expect(count([placed('A', 0, 0), placed('A', 0, 1)])).toEqual([['Band', 1, 0, 2]]);
  });

  it('include emblems, extra traits, variants and bonuses', () => {
    const units = [
      placed('A', 0, 0),
      placed('C', 0, 1, { items: ['Emblem'] }),
      placed('D', 0, 2, { params: { variant: 'D2' } }),
    ];
    expect(count(units)).toContainEqual(['Band', 3, 1, 4]);
    expect(count(units, { traitBonus: { Band: 1 } })).toContainEqual(['Band', 4, 2, null]);
    expect(count([placed('A', 0, 0), placed('C', 0, 1, { traits: ['Band'] })])).toContainEqual(['Band', 2, 1, 4]);
  });

  it('do not give an emblem to a champion that already has the trait', () => {
    expect(count([placed('A', 0, 0, { items: ['Emblem'] })])).toEqual([['Band', 1, 0, 2]]);
  });

  it('reach the prismatic form only once it is unlocked', () => {
    const units = [placed('A', 0, 0), placed('B', 0, 1)];
    const team = { traitBonus: { Band: 2 } };
    expect(thresholds(band)).toEqual({ mins: [2, 4], prismatic: true });
    expect(count(units, team)).toEqual([['Band', 4, 2, null]]);
    expect(count(units, { ...team, params: { Band: { prismatic: true } } })).toEqual([['Band', 4, 3, null]]);
  });
});

describe('variants', () => {
  it('replace what they define and keep the rest', () => {
    const d = data.units[3]!;
    const v = withVariant(d, 'D2');
    expect(v.stats.armor).toBe(50);
    expect(v.stats.hp).toEqual(d.stats.hp);
    expect(v.ability.name.en).toBe('Other');
    expect(withVariant(d, 'D2')).toBe(v);
    expect(withVariant(d, 'unknown')).toBe(d);
  });
});

describe('settings', () => {
  const label = { en: '', zh: '' };
  const career: ParamDef = {
    key: 'variant',
    label,
    type: 'select',
    def: '',
    options: [
      { value: '', label },
      { value: 'Known', label, stars: 1 },
      { value: 'Famous', label, stars: 4 },
    ],
  };
  const board = (...units: [id: string, star: number][]) => units.map(([id, star]) => ({ id, star }));
  const choice = (units: { id: string; star: number }[], value?: string) =>
    readParam(value, paramsFor([career], units)![0]);

  it('go as far as the champions with three stars take them', () => {
    expect(choice(board(['A', 2], ['B', 1]))).toBe('');
    expect(choice(board(['A', 3], ['B', 2]))).toBe('Known');
    expect(choice(board(['A', 3], ['A', 3], ['A', 3], ['A', 3]))).toBe('Known');
    expect(choice(board(['A', 3], ['B', 3], ['C', 4], ['D', 3]))).toBe('Famous');
  });

  it('keep a later choice, because champions with three stars can sit on the bench', () => {
    expect(choice(board(['A', 2]), 'Famous')).toBe('Famous');
    expect(choice(board(['A', 3]), 'Famous')).toBe('Famous');
    expect(choice(board(['A', 3]), '')).toBe('Known');
    expect(paramsFor([career], board(['A', 3]))![0]!.options!.map((o) => o.value)).toEqual(['Known', 'Famous']);
  });

  it('fall back to the default when a value is out of place', () => {
    expect(choice(board(['A', 1]), 'unknown')).toBe('');
    const size: ParamDef = { key: 'size', label, type: 'number', def: 3, min: 1, max: 5 };
    expect([readParam(9, size), readParam('9', size), readParam(undefined, size)]).toEqual([5, 3, 3]);
  });
});
