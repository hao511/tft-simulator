import { SOURCES } from '../data/sources.ts';
import type { AugmentDef, GameData, ItemDef, TraitDef, UnitDef } from '../data/types.ts';

/** Official artwork is loaded from Riot's Data Dragon and never bundled with the app. */
const url = (data: GameData, group: string, file: string | undefined): string | undefined =>
  file ? SOURCES.ddragonImage(data.ddragon, group, file) : undefined;

export interface Picture {
  src: string | undefined;
  /** A white emblem on a transparent background rather than a full picture. */
  glyph?: boolean;
}

/** `DA_Pentakill19` and `DA_19_Pentakill_Ghoul` both contain `pentakill`. */
const key = (id: string): string => id.replace(/^(DA|TFT)?_?\d*_?|\d+/g, '').toLowerCase();

/**
 * Transformed champions have no picture of their own and use the one from the shop. Things summoned
 * by a trait show the emblem of that trait.
 */
export function unitImage(data: GameData, def: UnitDef): Picture {
  const own = def.img ?? data.units.find((u) => u.img && u.name.en === def.name.en)?.img;
  if (own) return { src: url(data, 'tft-champion', own) };
  const id = def.id.toLowerCase();
  const trait = data.traits.find((t) => key(t.id).length > 3 && id.includes(key(t.id)));
  return trait ? { src: traitImage(data, trait), glyph: true } : { src: undefined };
}
export function itemImage(data: GameData, def: ItemDef): Picture {
  if (def.img) return { src: url(data, 'tft-item', def.img) };
  const trait = data.traits.find((t) => t.id === def.trait);
  return trait ? { src: traitImage(data, trait), glyph: true } : { src: undefined };
}
export const traitImage = (data: GameData, def: TraitDef): string | undefined => url(data, 'tft-trait', def.img);
export const augmentImage = (data: GameData, def: AugmentDef): string | undefined => url(data, 'tft-augment', def.img);
