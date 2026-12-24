import { SOURCES } from '../data/sources.ts';
import type { AugmentDef, GameData, ItemDef, TraitDef, UnitDef } from '../data/types.ts';

/** Official artwork is loaded from Riot's Data Dragon and never bundled with the app. */
const url = (data: GameData, group: string, file: string | undefined): string | undefined =>
  file ? SOURCES.ddragonImage(data.ddragon, group, file) : undefined;

/** Transformed champions have no picture of their own and use the one from the shop. */
export function unitImage(data: GameData, def: UnitDef): string | undefined {
  const own = def.img ?? data.units.find((u) => u.img && u.name.en === def.name.en)?.img;
  return url(data, 'tft-champion', own);
}
export const itemImage = (data: GameData, def: ItemDef): string | undefined => url(data, 'tft-item', def.img);
export const traitImage = (data: GameData, def: TraitDef): string | undefined => url(data, 'tft-trait', def.img);
export const augmentImage = (data: GameData, def: AugmentDef): string | undefined => url(data, 'tft-augment', def.img);
