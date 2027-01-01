import { describe, expect, it } from 'vitest';
import type { UnitDef } from '../src/data/types.ts';
import { cleanScenario } from '../src/engine/scenario.ts';
import { convertMetaTftRound, type MetaTftRoundDetail } from '../src/state/metatft.ts';
import { champion, gameData, item } from './helpers.ts';

const plain = champion('Plain', { range: 1 });
const star = champion(
  'Star',
  { range: 4 },
  {
    variants: {
      StarSuperstar: {
        name: { en: 'Star Superstar', zh: '超級巨星' },
        desc: { en: '', zh: '' },
        footer: [],
        rows: {},
        calcs: {},
      },
    } as UnitDef['variants'],
  },
);
const data = gameData({
  units: [plain, star],
  items: [item('Sword'), item('Crown'), item('Emblem'), item('Rod')],
});

const detail = (more: Partial<MetaTftRoundDetail> = {}): MetaTftRoundDetail => ({
  match: { id: 'm1', datetime: 0, set: 'TFTSet99', placement: 3, summoner: 'Me', tagline: '0001' },
  round: { code: '5-2', stage: 5, round: 2, name: 'Combat', type: 'PVP' },
  outcome: 'victory',
  opponent: 'Foe',
  own: {
    level: 8,
    health: '61',
    gold: 14,
    pieces: {
      cell_1: {
        name: 'Star',
        level: '2',
        item_1: 'Sword',
        item_2: 'Crown',
        item_3: 'Crown',
        items: ['Sword', 'Crown', 'Crown'],
      },
      cell_23: { name: 'Plain', level: 1, item_1: 'Rod', item_2: 'Rod', item_3: 'UnknownItem' },
    },
  },
  opp: {
    name: 'Foe',
    pieces: { cell_28: { name: 'Plain', level: 3, items: ['Emblem'] } },
  },
  players: [
    { index: 0, summoner: 'Me', pieces: {} },
    { index: 1, summoner: 'Other', pieces: { cell_15: { name: 'Plain', level: 2 } } },
  ],
  ...more,
});

describe('importing a MetaTFT round', () => {
  it('maps cells, stars, items, level, health and gold', () => {
    const { scenario } = convertMetaTftRound(data, detail());
    const [mine, enemy] = scenario.teams;
    expect([scenario.stage, scenario.round]).toEqual([5, 2]);
    // cell_1 is the back row, cell_23 the front row, columns left to right. The opponent's columns
    // are seen from its side, so cell_28 (rightmost) stands at column 0 for the side that owns it.
    // Two copies of one item are kept, and the same slots in `items` are not counted twice.
    expect(mine.units[0]).toMatchObject({ id: 'Star', star: 2, row: 3, col: 0, items: ['Sword', 'Crown', 'Crown'] });
    expect(mine.units[1]).toMatchObject({ id: 'Plain', star: 1, row: 0, col: 1, items: ['Rod', 'Rod'] });
    expect(enemy.units[0]).toMatchObject({ id: 'Plain', star: 3, row: 0, col: 0, items: ['Emblem'] });
    expect([mine.level, mine.health, mine.gold]).toEqual([8, 61, 14]);
    expect([enemy.level, enemy.health, enemy.gold]).toEqual([8, 100, 0]);
    expect(cleanScenario(scenario, data).dropped).toEqual([]);
  });

  it('turns a variant id into the variant setting and skips unknown entries', () => {
    const res = convertMetaTftRound(
      data,
      detail({
        own: {
          level: 7,
          health: '',
          gold: null,
          pieces: {
            cell_12: { name: 'StarSuperstar', level: 3, item_1: 'Missing', item_2: 'Sword' },
            cell_9: { name: 'Nobody', level: 1 },
          },
        },
      }),
    );
    expect(res.scenario.teams[0].units).toEqual([
      { uid: 'y1', id: 'Star', star: 3, row: 2, col: 4, items: ['Sword'], params: { variant: 'StarSuperstar' } },
    ]);
    expect(res.droppedUnits).toEqual(['Nobody']);
    expect(res.droppedItems).toEqual(['Missing']);
    expect([res.scenario.teams[0].level, res.scenario.teams[0].health, res.scenario.teams[0].gold]).toEqual([
      7, 100, 0,
    ]);
  });

  it('can take another player’s board as the opponent', () => {
    const res = convertMetaTftRound(data, detail(), 1);
    expect(res.scenario.teams[1].units[0]).toMatchObject({ id: 'Plain', star: 2, row: 1, col: 6 });
  });
});
