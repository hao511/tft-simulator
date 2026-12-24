import type { GameData, Loc } from '../data/types.ts';
import { augmentFidelity } from './effects/augments.ts';
import { itemFidelity } from './effects/items.ts';
import { traitFidelity } from './effects/traits.ts';
import { kitFor } from './kits/index.ts';
import type { Fidelity } from './script.ts';

export const CATEGORIES = ['champions', 'traits', 'items', 'augments'] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Covered {
  id: string;
  name: Loc;
  fidelity: Fidelity;
}

/** How closely everything in the game is simulated. */
export function coverage(data: GameData): Record<Category, Covered[]> {
  const list = <T extends { id: string; name: Loc }>(all: T[], of: (x: T) => Fidelity): Covered[] =>
    all.map((x) => ({ id: x.id, name: x.name, fidelity: of(x) }));
  return {
    champions: list(
      data.units.filter((u) => u.shop),
      (u) => kitFor(u).fidelity ?? 'full',
    ),
    traits: list(data.traits, (t) => traitFidelity(t.id)),
    items: list(data.items, itemFidelity),
    // Plain stat bonuses are exact without a script of their own.
    augments: list(data.augments, (a) => {
      const f = augmentFidelity(a);
      return f === 'auto' ? 'full' : f;
    }),
  };
}
