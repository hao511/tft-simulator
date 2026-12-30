import { createHash } from 'node:crypto';
import type { GameData } from '../src/data/types.ts';
import type { Category } from '../src/engine/coverage.ts';

/** Ids with the hashes of the texts that somebody has compared with their script. */
export type Reviewed = Record<string, string[]>;

export interface Rewording {
  category: Category;
  id: string;
  hash: string;
}

/** What a script was written for. Spaces and line breaks say nothing about the effect. */
const texts = (d: GameData): Record<Category, Map<string, string>> => {
  const read = <T extends { id: string }>(list: T[], text: (x: T) => string) =>
    new Map(list.map((x) => [x.id, text(x).replace(/\s+/g, ' ').trim()]));
  return {
    champions: read(d.units, (u) =>
      [u.ability, ...Object.values(u.variants)].map((x) => `${x.desc.en} ${u.traits}`).join(),
    ),
    traits: read(d.traits, (t) => [t, ...t.tiers].map((x) => x.desc.en).join()),
    items: read(d.items, (i) => i.desc.en),
    augments: read(d.augments, (a) => a.desc.en),
  };
};

/** Everything that reads differently than before and was not reviewed, so its script may play the old version. */
export function reworded(data: GameData, before: GameData, reviewed: Reviewed): Rewording[] {
  const old = texts(before);
  return Object.entries(texts(data)).flatMap(([key, now]) => {
    const category = key as Category;
    return [...now].flatMap(([id, text]) => {
      const was = old[category].get(id);
      if (was === undefined || was === text) return [];
      const hash = createHash('sha256').update(text).digest('hex').slice(0, 16);
      return reviewed[id]?.includes(hash) ? [] : [{ category, id, hash }];
    });
  });
}
