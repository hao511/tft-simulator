import { plainText, withValue } from '../data/text.ts';
import type { AugmentDef, GameData, ItemDef, Loc, UnitDef } from '../data/types.ts';
import { augmentFidelity } from '../engine/effects/augments.ts';
import { itemFidelity } from '../engine/effects/items.ts';
import { traitFidelity } from '../engine/effects/traits.ts';
import { kitFor } from '../engine/kits/index.ts';
import { type TraitCount, thresholds } from '../engine/roster.ts';
import type { Unit } from '../engine/unit.ts';
import { type Lang, useLang } from '../i18n/index.ts';
import type { MessageKey } from '../i18n/messages.ts';
import { AugmentArt, costClass, FidelityNote, ItemArt, TraitArt, UnitArt } from './common.tsx';
import { abilityResolver, augmentResolver, Describe, itemResolver, traitResolver, unitResolver } from './Describe.tsx';
import { formatStat, STAT_FIELDS, STAT_LABELS } from './format.ts';
import { GameIcon } from './icons.tsx';

const hasText = (x: Loc): boolean => plainText(x.en).trim().length > 0;

/** Role names as the game writes them, for example "Magic Caster". */
const ROLES: Record<string, Loc> = {
  Tank: { en: 'Tank', zh: '坦克' },
  Fighter: { en: 'Fighter', zh: '鬥士' },
  Assassin: { en: 'Assassin', zh: '刺客' },
  Marksman: { en: 'Marksman', zh: '射手' },
  Caster: { en: 'Caster', zh: '法師' },
  Specialist: { en: 'Specialist', zh: '專家' },
  Attack: { en: 'Attack', zh: '物攻' },
  Magic: { en: 'Magic', zh: '魔攻' },
  Hybrid: { en: 'Hybrid', zh: '混傷' },
};
export const roleName = (def: UnitDef, lang: Lang): string =>
  def.role ? [def.role.dmg, def.role.cls].map((x) => ROLES[x]![lang]).join(lang === 'en' ? ' ' : '') : '';

export function TraitNames({ data, ids }: { data: GameData; ids: readonly string[] }) {
  const { loc } = useLang();
  return (
    <ul className="trait-names">
      {ids.map((id) => {
        const trait = data.traits.find((x) => x.id === id);
        return trait ? (
          <li key={id}>
            <TraitArt data={data} trait={trait} />
            {loc(trait.name)}
          </li>
        ) : null;
      })}
    </ul>
  );
}

/** Name, picture and ability of a champion. With `unit`, the numbers are the ones it fights with. */
export function UnitTip({ data, def, unit, variant }: UnitTipProps) {
  const { loc, t, lang } = useLang();
  const s = def.stats;
  const star = (list: number[]) => list.slice(0, 3).join('/');
  return (
    <div className="tip-body">
      <header className={`tip-head ${costClass(def.cost)}`}>
        <UnitArt data={data} def={def} />
        <div>
          <strong>{loc(def.name)}</strong>
          <span className="muted">
            {[def.shop ? t('cost', { n: def.price ?? def.cost }) : t('notInShop'), roleName(def, lang)]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <TraitNames data={data} ids={unit ? [...unit.traits] : def.traits} />
        </div>
      </header>
      {!unit && (
        <dl className="tip-stats">
          <Fact icon="hp" label="hp" value={star(s.hp)} />
          <Fact icon="ad" label="ad" value={star(s.ad)} />
          <Fact icon="as" label="as" value={String(s.as)} />
          <Fact icon="armor" label="armor" value={String(s.armor)} />
          <Fact icon="mr" label="mr" value={String(s.mr)} />
          <Fact icon="range" label="range" value={String(s.range)} />
          {s.mana > 0 && <Fact icon="mana" label="mana" value={`${s.manaStart}/${s.mana}`} />}
        </dl>
      )}
      <AbilityText def={def} unit={unit} />
      <FidelityNote value={kitFor(def, variant).fidelity ?? 'full'} />
    </div>
  );
}
interface UnitTipProps {
  data: GameData;
  def: UnitDef;
  unit?: Unit | undefined;
  variant?: string | undefined;
}

function Fact({ icon, label, value }: { icon: string; label: MessageKey; value: string }) {
  const { t } = useLang();
  return (
    <div>
      <dt>
        <GameIcon id={icon} />
        <span className="sr">{t(label)}</span>
      </dt>
      <dd>{value}</dd>
    </div>
  );
}

export function AbilityText({ def, unit }: { def: UnitDef; unit?: Unit | undefined }) {
  const { loc } = useLang();
  if (!hasText(def.ability.desc)) return null;
  const resolve = unit ? unitResolver(unit) : abilityResolver(def);
  return (
    <section className="ability">
      <h4>{loc(def.ability.name)}</h4>
      <Describe text={def.ability.desc} resolve={resolve} />
      {def.ability.footer.length > 0 && (
        <div className="ability-footer">
          {def.ability.footer.map((line) => (
            <Describe key={line.en} text={withValue(line, def.ability.desc.en)} resolve={abilityResolver(def)} />
          ))}
        </div>
      )}
    </section>
  );
}

export function ItemStatsLine({ item }: { item: ItemDef }) {
  const { t } = useLang();
  const list = STAT_FIELDS.filter((k) => item.stats[k]);
  if (!list.length) return null;
  return (
    <ul className="stat-line">
      {list.map((k) => (
        <li key={k} title={t(STAT_LABELS[k])}>
          <GameIcon id={k} />
          {formatStat(k, item.stats[k]!)}
        </li>
      ))}
    </ul>
  );
}

export function ItemTip({ data, item, stage }: { data: GameData; item: ItemDef; stage: number }) {
  const { loc } = useLang();
  const parts = item.from.map((id) => data.items.find((x) => x.id === id)).filter((x) => x !== undefined);
  return (
    <div className="tip-body">
      <header className="tip-head">
        <ItemArt data={data} item={item} />
        <div>
          <strong>{loc(item.name)}</strong>
          <ItemStatsLine item={item} />
        </div>
      </header>
      <Describe text={item.desc} resolve={itemResolver(item, stage)} />
      {parts.length > 0 && (
        <p className="recipe muted">
          {parts.map((p, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: both parts can be the same item
            <span key={i}>
              <ItemArt data={data} item={p} />
              {loc(p.name)}
            </span>
          ))}
        </p>
      )}
      <FidelityNote value={itemFidelity(item)} />
    </div>
  );
}

export function AugmentTip({ data, augment, stage }: { data: GameData; augment: AugmentDef; stage: number }) {
  const { loc } = useLang();
  return (
    <div className="tip-body">
      <header className={`tip-head tier-${augment.tier}`}>
        <AugmentArt data={data} augment={augment} />
        <div>
          <strong>{loc(augment.name)}</strong>
        </div>
      </header>
      <Describe text={augment.desc} resolve={augmentResolver(augment, stage)} />
      <FidelityNote value={augmentFidelity(augment)} />
    </div>
  );
}

/** Highest style reached by a trait, 0 when it is inactive. */
export function traitStyle(c: TraitCount): number {
  if (!c.tier) return 0;
  const { mins } = thresholds(c.trait);
  // A last breakpoint whose quest is not done counts as not reached, whatever the number.
  const reached = c.trait.tiers.filter((x) => x.min <= c.count && mins.indexOf(x.min) < c.tier);
  const prismatic = c.tier > mins.length;
  const list = reached.filter(
    (x) => prismatic || x.style !== 5 || !reached.some((y) => y.min === x.min && y.style < 5),
  );
  return list.sort((a, b) => b.min - a.min)[0]?.style ?? c.trait.tiers[0]?.style ?? 1;
}

export function TraitTip({ data, count }: { data: GameData; count: TraitCount }) {
  const { loc } = useLang();
  const { trait, tier } = count;
  const mins = [...new Set(trait.tiers.map((x) => x.min))];
  const members = data.units.filter((u) => u.shop && u.traits.includes(trait.id)).sort((a, b) => a.cost - b.cost);
  return (
    <div className="tip-body">
      <header className="tip-head">
        <TraitArt data={data} trait={trait} style={traitStyle(count)} />
        <div>
          <strong>{loc(trait.name)}</strong>
        </div>
      </header>
      <Describe text={trait.desc} resolve={traitResolver(trait, tier)} />
      <ul className="trait-tiers">
        {trait.tiers
          .filter((x) => hasText(x.desc))
          .map((x, i) => {
            const level = mins.filter((m) => m > 0 && m <= x.min).length;
            const on = tier > 0 && count.count >= x.min && (mins.length < 2 || level === Math.min(tier, mins.length));
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: some traits have two entries per breakpoint
              <li key={i} className={on ? 'on' : ''}>
                <Describe text={x.desc} resolve={traitResolver(trait, i + 1)} />
              </li>
            );
          })}
      </ul>
      {members.length > 0 && (
        <div className="members">
          {members.map((u) => (
            <span key={u.id} className={costClass(u.cost)} title={loc(u.name)}>
              <UnitArt data={data} def={u} />
            </span>
          ))}
        </div>
      )}
      <FidelityNote value={traitFidelity(trait.id)} />
    </div>
  );
}
