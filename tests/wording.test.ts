import { expect, test } from 'vitest';
import { reworded } from '../scripts/wording.ts';
import type { GameData } from '../src/data/types.ts';
import { loadPatch } from './helpers.ts';

const before = loadPatch();
const item = before.items[0]!;
const withText = (en: string): GameData => ({
  ...before,
  items: before.items.map((x) => (x === item ? { ...x, desc: { ...x.desc, en } } : x)),
});

test('lists an effect with a new text until that text was reviewed', () => {
  const [found, ...rest] = reworded(withText('Gain 10 Health.'), before, {});
  expect(found).toMatchObject({ category: 'items', id: item.id });
  expect(rest).toEqual([]);

  const reviewed = { [item.id]: [found!.hash] };
  expect(reworded(withText('Gain 10 Health.'), before, reviewed)).toEqual([]);
  expect(reworded(withText('Gain 20 Health.'), before, reviewed)).toHaveLength(1);
});

test('ignores spaces and line breaks', () => {
  expect(reworded(withText(` ${item.desc.en.replaceAll(' ', ' \n ')}`), before, {})).toEqual([]);
});
