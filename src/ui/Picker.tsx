import { useMemo, useState } from 'react';
import { plainText } from '../data/text.ts';
import type { AugmentDef, GameData, ItemDef, UnitDef } from '../data/types.ts';
import { augmentFidelity } from '../engine/effects/augments.ts';
import { itemFidelity } from '../engine/effects/items.ts';
import { useLang } from '../i18n/index.ts';
import type { MessageKey } from '../i18n/messages.ts';
import { toggleAugment } from '../state/edit.ts';
import { useStore } from '../state/store.ts';
import {
  AugmentArt,
  costClass,
  FidelityDot,
  ItemArt,
  matches,
  SearchField,
  Segmented,
  Switch,
  UnitArt,
} from './common.tsx';
import { augmentResolver, Describe } from './Describe.tsx';
import { giveItem, placeChampion, press } from './drag.ts';
import { TraitSelect } from './Params.tsx';
import { tip } from './tip.tsx';
import { AugmentTip, ItemTip, UnitTip } from './tips.tsx';

/** Props that open details with a click in addition to dragging with the mouse. */
const draggable = (payload: Parameters<typeof press>[1]) => ({
  onPointerDown: (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') press(e, payload);
  },
});

function SideSwitch() {
  const { t } = useLang();
  const { side, setSide } = useStore();
  return (
    <Segmented
      className="side-switch"
      label={t('addTo')}
      value={side}
      onChange={setSide}
      options={[
        { value: 0, label: t('you') },
        { value: 1, label: t('enemy') },
      ]}
    />
  );
}

/** Stage props: things that stand on the map or are given out, but are never fielded by a player. */
const PROPS = /BaronNashor|GoldenEgg|Chogath|^Meep$|Shyvana|Bongos|Maracas|Panflute|Rainstick|Steeldrum|Ukelele/i;

export function ChampionPicker({ data }: { data: GameData }) {
  const { t, loc, lang } = useLang();
  const { spot } = useStore();
  const [query, setQuery] = useState('');
  const [cost, setCost] = useState(-1);
  const [trait, setTrait] = useState('');
  const groups = useMemo(() => {
    const traits = new Map(data.traits.map((x) => [x.id, x.name]));
    const list = data.units.filter((u) => {
      if (!u.shop && (PROPS.test(u.id) || !u.role)) return false;
      if (cost >= 0 && (u.shop ? u.cost : 0) !== cost) return false;
      if (trait && !u.traits.includes(trait)) return false;
      return matches(query, u.name, ...u.traits.map((id) => traits.get(id)).filter((x) => x !== undefined));
    });
    const order = new Map<number, UnitDef[]>();
    for (const u of list) {
      const key = u.shop ? u.cost : 0;
      order.set(key, [...(order.get(key) ?? []), u]);
    }
    const collator = new Intl.Collator(lang === 'zh' ? 'zh-Hant' : 'en');
    return [...order.entries()]
      .sort((a, b) => (a[0] || 99) - (b[0] || 99))
      .map(([key, units]) => ({
        key,
        units: units.sort((a, b) => collator.compare(a.name[lang], b.name[lang])),
      }));
  }, [data, query, cost, trait, lang]);

  return (
    <div className="picker">
      <div className="filters">
        <SideSwitch />
        <SearchField value={query} onChange={setQuery} />
        <Segmented
          className="cost-filter"
          label={t('cost', { n: '' })}
          value={cost}
          onChange={(x) => setCost(x === cost ? -1 : x)}
          options={[
            { value: -1, label: t('all') },
            ...[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n), title: t('cost', { n }) })),
            { value: 0, label: t('other') },
          ]}
        />
        <TraitSelect
          data={data}
          value={trait}
          label={t('allTraits')}
          empty={t('allTraits')}
          onChange={(x) => setTrait(x ?? '')}
        />
      </div>
      <div className="picker-list">
        {!groups.length && <p className="hint">{t('nothingFound')}</p>}
        {groups.map((g) => (
          <section key={g.key}>
            <h3 className={costClass(g.key)}>{g.key ? t('cost', { n: g.key }) : t('other')}</h3>
            <div className="unit-grid">
              {g.units.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className={`unit-card ${costClass(u.shop ? u.cost : 0)}`}
                  onClick={() => placeChampion(u.id, spot)}
                  {...tip(() => <UnitTip data={data} def={u} />)}
                  {...draggable({ kind: 'new', id: u.id })}
                >
                  <UnitArt data={data} def={u} lazy />
                  <span>{loc(u.name)}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

const KINDS = ['craftable', 'component', 'emblem', 'radiant', 'artifact', 'support', 'special'] as const;
type Kind = (typeof KINDS)[number];
const kindLabel = (k: Kind): MessageKey => (k === 'support' ? 'supportItem' : k);

export function ItemPicker({ data }: { data: GameData }) {
  const { t, loc } = useLang();
  const { selected, scenario, notify } = useStore();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind | ''>('');
  const groups = useMemo(() => {
    const out: { kind: Kind; items: ItemDef[] }[] = [];
    for (const k of KINDS) {
      if (kind && k !== kind) continue;
      const items = data.items.filter((i) => i.kind === k && matches(query, i.name));
      if (items.length) out.push({ kind: k, items });
    }
    return out;
  }, [data, query, kind]);

  return (
    <div className="picker">
      <div className="filters">
        <SearchField value={query} onChange={setQuery} />
        <select aria-label={t('items')} value={kind} onChange={(e) => setKind(e.target.value as Kind | '')}>
          <option value="">{t('all')}</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t(kindLabel(k))}
            </option>
          ))}
        </select>
      </div>
      {!selected && <p className="hint">{t('pickChampionFirst')}</p>}
      <div className="picker-list">
        {!groups.length && <p className="hint">{t('nothingFound')}</p>}
        {groups.map((g) => (
          <section key={g.kind}>
            <h3>{t(kindLabel(g.kind))}</h3>
            <div className="item-grid">
              {g.items.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  className="item-card"
                  aria-label={loc(i.name)}
                  onClick={() => (selected ? giveItem(selected, i.id) : notify('pickChampionFirst'))}
                  {...tip(() => <ItemTip data={data} item={i} stage={scenario.stage} />)}
                  {...draggable({ kind: 'item', id: i.id })}
                >
                  <ItemArt data={data} item={i} lazy />
                  <FidelityDot value={itemFidelity(i)} />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

const TIERS = ['silver', 'gold', 'prismatic'] as const;
const TIER_LABELS = { silver: 'silver', gold: 'goldTier', prismatic: 'prismaticTier' } as const;

export function AugmentPicker({ data }: { data: GameData }) {
  const { t, loc } = useLang();
  const { side, scenario, edit, notify } = useStore();
  const [query, setQuery] = useState('');
  const [tier, setTier] = useState<AugmentDef['tier'] | ''>('');
  const [combat, setCombat] = useState(true);
  const active = scenario.teams[side].augments;
  const list = useMemo(
    () =>
      data.augments
        .filter((a) => !tier || a.tier === tier)
        .filter((a) => !combat || augmentFidelity(a) !== 'noncombat')
        .filter((a) => matches(query, a.name, { en: plainText(a.desc.en), zh: plainText(a.desc.zh) }))
        .sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier)),
    [data, query, tier, combat],
  );
  const toggle = (id: string) => {
    const r = edit(
      (s) => toggleAugment(s.teams[side], id),
      undefined,
      (x) => x === 'ok',
    );
    if (r === 'full') notify('augmentsFull', undefined, true);
  };
  return (
    <div className="picker">
      <div className="filters">
        <SideSwitch />
        <SearchField value={query} onChange={setQuery} />
        <Segmented
          label={t('augments')}
          value={tier}
          onChange={(x) => setTier(x === tier ? '' : x)}
          options={[{ value: '', label: t('all') }, ...TIERS.map((x) => ({ value: x, label: t(TIER_LABELS[x]) }))]}
        />
        <Switch checked={combat} onChange={setCombat} label={t('combatOnly')} />
      </div>
      <div className="picker-list augment-list">
        {!list.length && <p className="hint">{t('nothingFound')}</p>}
        {list.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`augment-card tier-${a.tier}`}
            aria-pressed={active.includes(a.id)}
            onClick={() => toggle(a.id)}
            {...tip(() => <AugmentTip data={data} augment={a} stage={scenario.stage} />)}
          >
            <AugmentArt data={data} augment={a} lazy />
            <span className="augment-text">
              <strong>
                {loc(a.name)} <FidelityDot value={augmentFidelity(a)} />
              </strong>
              <Describe text={a.desc} resolve={augmentResolver(a, scenario.stage)} />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
