import type { AbilityDef, GameData, RoleClass, RoleDamage, UnitDef } from '../../data/types.ts';
import type { Kit } from '../script.ts';
import { autoKit } from './auto.ts';
import { cost1 } from './cost1.ts';
import { cost2 } from './cost2.ts';
import { cost3 } from './cost3.ts';
import { cost4 } from './cost4.ts';
import { cost5 } from './cost5.ts';
import { other } from './other.ts';

/** Champion scripts by champion or variant id. */
export const KITS: Record<string, Kit> = { ...cost1, ...cost2, ...cost3, ...cost4, ...cost5, ...other };

const generated = new WeakMap<AbilityDef, Kit>();

/** Script of a champion, or one derived from its description when nobody wrote it yet. */
export function kitFor(def: UnitDef, variant?: string): Kit {
  const known = (variant && KITS[variant]) || KITS[def.id];
  if (known) return known;
  const ability = (variant && def.variants[variant]) || def.ability;
  let kit = generated.get(ability);
  if (!kit) {
    kit = autoKit(ability);
    generated.set(ability, kit);
  }
  return kit;
}

/** Which champion an augment turns into something else, and into what. */
export function heroVariant(
  augment: string,
  data: GameData,
): { unit: string; variant?: string; def?: UnitDef; role: UnitDef['role'] } | null {
  const id = /^(.+)_HeroAugment$/.exec(augment)?.[1];
  const unit = id && data.units.find((u) => u.id === id);
  if (!unit) return null;
  const text = data.augments.find((a) => a.id === augment)?.desc.en ?? '';
  const m = /becomes an? (?:ranged )?(Attack|Magic|Hybrid) (Tank|Fighter|Assassin|Marksman|Caster|Specialist)/.exec(
    text,
  );
  const role = m ? { dmg: m[1] as RoleDamage, cls: m[2] as RoleClass, resource: 'Mana' as const } : unit.role;
  const variant = Object.keys(unit.variants).find((k) => k.startsWith(`${id}_HeroAugment`));
  if (variant) return { unit: unit.id, variant, role };
  // Some of them are complete champions of their own.
  const bare = id.replace(/^DA_/, '').replace(/(\d+)$/, '');
  const def = data.units.find((u) => u !== unit && !u.shop && u.id.endsWith(`_${bare}`));
  return def ? { unit: unit.id, def, role } : null;
}
