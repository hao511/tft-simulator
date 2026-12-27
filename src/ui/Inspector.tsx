import { useState } from 'react';
import { formatNumber } from '../data/text.ts';
import type { GameData } from '../data/types.ts';
import { ITEMS, itemFidelity } from '../engine/effects/items.ts';
import { kitFor } from '../engine/kits/index.ts';
import { SHEET } from '../engine/recorder.ts';
import type { ParamValue } from '../engine/script.ts';
import type { Bonus } from '../engine/stats.ts';
import type { Unit } from '../engine/unit.ts';
import { useLang } from '../i18n/index.ts';
import type { MessageKey } from '../i18n/messages.ts';
import { duplicateUnit, findUnit, freeSpot, MAX_ITEMS, moveUnit, removeItem, removeUnit } from '../state/edit.ts';
import type { Preview } from '../state/preview.ts';
import { useStore } from '../state/store.ts';
import { costClass, FidelityDot, FidelityNote, IconButton, ItemArt, NumberField, UnitArt } from './common.tsx';
import { press } from './drag.ts';
import { percent, STAT_LABELS, STAT_UNITS, type StatField } from './format.ts';
import { GameIcon, Icon } from './icons.tsx';
import { Params, TraitSelect } from './Params.tsx';
import { tip } from './tip.tsx';
import { AbilityText, ItemTip, roleName, TraitNames } from './tips.tsx';

/** Star level, items and shortcuts of the selected champion. Always visible while one is selected. */
export function SelectedStrip({ data, preview }: { data: GameData; preview: Preview }) {
  const { t, loc } = useLang();
  const { scenario, selected, edit, select, setTab } = useStore();
  const found = findUnit(scenario, selected);
  if (!found || !selected) return null;
  const { unit, side } = found;
  const def = preview.resolved[side].find((r) => r.setup.uid === selected)?.def;
  if (!def) return null;
  const other = side ? 0 : 1;
  return (
    <section className={`strip team-${side}`} aria-label={loc(def.name)}>
      <span className={`strip-art ${costClass(def.cost)}`}>
        <UnitArt data={data} def={def} />
      </span>
      <div className="strip-main">
        <div className="strip-row">
          <strong>{loc(def.name)}</strong>
          <div className="strip-actions">
            <IconButton
              icon="copy"
              label={t('duplicate')}
              onClick={() => {
                const uid = edit(
                  (s) => duplicateUnit(s, selected, def, data),
                  undefined,
                  (r) => r !== null,
                );
                if (uid) select(uid);
              }}
            />
            <IconButton
              icon="swap"
              label={t('switchSide')}
              onClick={() => {
                edit((s) => {
                  const spot = freeSpot(s, other, def);
                  if (spot) moveUnit(s, selected, spot, data);
                });
                select(selected);
              }}
            />
            <IconButton
              icon="trash"
              label={t('remove')}
              onClick={() => {
                edit((s) => removeUnit(s, selected));
                select(null);
              }}
            />
          </div>
        </div>
        <div className="strip-row">
          <fieldset className="star-picker" aria-label={t('star')}>
            {[1, 2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                className={`stars-${n}`}
                aria-label={`${n}★`}
                aria-pressed={unit.star === n}
                onClick={() =>
                  edit((s) => {
                    findUnit(s, selected)!.unit.star = n;
                  })
                }
              >
                {n}★
              </button>
            ))}
          </fieldset>
          <div className="slots">
            {Array.from({ length: Math.max(MAX_ITEMS, unit.items.length) }, (_, i) => {
              const item = data.items.find((x) => x.id === unit.items[i]);
              const key = `${i}-${item?.id ?? ''}`;
              if (!item) {
                return (
                  <button
                    key={key}
                    type="button"
                    className="slot"
                    aria-label={t('emptySlot')}
                    title={t('emptySlot')}
                    onClick={() => setTab('items')}
                  />
                );
              }
              return (
                <button
                  key={key}
                  type="button"
                  className="slot filled"
                  aria-label={t('removeItem', { name: loc(item.name) })}
                  onClick={() => edit((s) => removeItem(findUnit(s, selected)!.unit, i))}
                  onPointerDown={(e) => press(e, { kind: 'item', id: item.id, from: { uid: selected, index: i } })}
                  {...tip(() => <ItemTip data={data} item={item} stage={scenario.stage} />)}
                >
                  <ItemArt data={data} item={item} />
                  <FidelityDot value={itemFidelity(item)} />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Attributes in the order the game lists them. */
const SHEET_ROWS: { key: MessageKey; icon: string; read: (u: Unit) => string }[] = [
  { key: 'hp', icon: 'hp', read: (u) => `${Math.round(u.hp)} / ${Math.round(u.maxHp)}` },
  { key: 'mana', icon: 'mana', read: (u) => (u.maxMana ? `${Math.round(u.mana)} / ${Math.round(u.maxMana)}` : '–') },
  { key: 'ad', icon: 'ad', read: (u) => formatNumber(u.ad, 1) },
  { key: 'ap', icon: 'ap', read: (u) => formatNumber(u.ap * 100, 0) },
  { key: 'armor', icon: 'armor', read: (u) => formatNumber(u.armor, 0) },
  { key: 'mr', icon: 'mr', read: (u) => formatNumber(u.mr, 0) },
  { key: 'as', icon: 'as', read: (u) => u.as.toFixed(2) },
  { key: 'range', icon: 'range', read: (u) => formatNumber(u.range, 0) },
  { key: 'crit', icon: 'crit', read: (u) => percent(u.critChance) },
  { key: 'critDmg', icon: 'critDmg', read: (u) => percent(u.critMultiplier) },
  { key: 'amp', icon: 'amp', read: (u) => percent(u.s.amp, 1) },
  { key: 'dur', icon: 'dur', read: (u) => percent(1 - u.durabilityKeep, 1) },
  { key: 'vamp', icon: 'vamp', read: (u) => percent(u.s.vamp, 1) },
  { key: 'regen', icon: 'regen', read: (u) => formatNumber(u.s.regen + (u.role?.regen ?? 0), 1) },
];

export function Attributes({ rows }: { rows: { key: MessageKey; icon: string; value: string }[] }) {
  const { t } = useLang();
  return (
    <dl className="attributes">
      {rows.map((r) => (
        <div key={r.key}>
          <dt>
            <GameIcon id={r.icon} />
            {t(r.key)}
          </dt>
          <dd>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The same table, filled from a recorded attribute snapshot. */
export function sheetRows(d: Float32Array, id: number): { key: MessageKey; icon: string; value: string }[] {
  const at = (k: number) => d[id * SHEET.size + k] ?? 0;
  return [
    { key: 'ad', icon: 'ad', value: formatNumber(at(SHEET.ad), 1) },
    { key: 'ap', icon: 'ap', value: formatNumber(at(SHEET.ap), 0) },
    { key: 'armor', icon: 'armor', value: formatNumber(at(SHEET.armor), 0) },
    { key: 'mr', icon: 'mr', value: formatNumber(at(SHEET.mr), 0) },
    { key: 'as', icon: 'as', value: at(SHEET.as).toFixed(2) },
    { key: 'range', icon: 'range', value: formatNumber(at(SHEET.range), 0) },
    { key: 'crit', icon: 'crit', value: percent(at(SHEET.crit)) },
    { key: 'critDmg', icon: 'critDmg', value: percent(at(SHEET.critDmg)) },
    { key: 'amp', icon: 'amp', value: percent(at(SHEET.amp), 1) },
    { key: 'dur', icon: 'dur', value: percent(at(SHEET.dur), 1) },
    { key: 'vamp', icon: 'vamp', value: percent(at(SHEET.vamp), 1) },
    { key: 'regen', icon: 'regen', value: formatNumber(at(SHEET.regen), 1) },
  ];
}

/** Attributes that make sense as a hand-made bonus. */
const BONUSES: StatField[] = [
  'hp',
  'hpPct',
  'ad',
  'ap',
  'as',
  'armor',
  'mr',
  'crit',
  'critDmg',
  'amp',
  'dur',
  'vamp',
  'regen',
];

/** Items that hand out random items into the slots left empty. */
const GLOVES = /ThiefsGloves|HeavenlyPrayer/;

/** Everything about the selected champion that can be changed or is worth knowing. */
export function Details({ data, preview }: { data: GameData; preview: Preview }) {
  const { t, loc, lang } = useLang();
  const { scenario, selected, edit } = useStore();
  const [more, setMore] = useState(false);
  const found = findUnit(scenario, selected);
  const r = found && preview.resolved[found.side].find((x) => x.setup.uid === selected);
  if (!found || !r) return <p className="hint panel-hint">{t('selectHint')}</p>;
  const { unit, side } = found;
  const { def, variant } = r;
  const uid = unit.uid;
  const live = preview.units.get(uid);
  const kit = kitFor(def, variant);
  const setParam = (key: string, value: ParamValue | undefined) =>
    edit((s) => {
      const u = findUnit(s, uid)!.unit;
      u.params ??= {};
      if (value === undefined) delete u.params[key];
      else u.params[key] = value;
      if (!Object.keys(u.params).length) delete u.params;
    }, `param:${uid}:${key}`);
  const setBonus = (key: StatField, value: number | undefined) =>
    edit((s) => {
      const u = findUnit(s, uid)!.unit;
      const bonus: Bonus = { ...u.bonus };
      if (value) bonus[key as keyof Bonus] = STAT_UNITS[key] === 'flat' ? value : value / 100;
      else delete bonus[key as keyof Bonus];
      if (Object.keys(bonus).length) u.bonus = bonus;
      else delete u.bonus;
    }, `bonus:${uid}:${key}`);
  const itemDefs = [...new Set(unit.items)]
    .map((id) => data.items.find((i) => i.id === id))
    .filter((x) => x !== undefined);
  const hasBonus = unit.bonus !== undefined || unit.traits !== undefined;

  return (
    <div className="details">
      <p className="details-head">
        <span className="muted">
          {[def.shop || r.base.shop ? t('cost', { n: def.price ?? def.cost }) : t('notInShop'), roleName(def, lang)]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {def !== r.base && !kitFor(r.base).params?.some((d) => d.key === 'variant') && (
          <span className="muted">{t('asVariant')}</span>
        )}
      </p>
      <TraitNames data={data} ids={r.traits} />

      <Params data={data} side={side} defs={kit.params} values={unit.params} onChange={setParam} />
      {itemDefs.map((item) => {
        const defs = ITEMS[item.id]?.params;
        return defs?.length ? (
          <fieldset key={item.id} className="item-params">
            <legend>{loc(item.name)}</legend>
            <Params
              data={data}
              side={side}
              defs={defs}
              values={unit.params}
              prefix={`${item.id}:`}
              onChange={setParam}
            />
          </fieldset>
        ) : null;
      })}
      {unit.items.some((id) => GLOVES.test(id)) && unit.items.length < MAX_ITEMS && (
        <p className="hint">{t('randomItems')}</p>
      )}

      <div className="start-values">
        <div className="field">
          <span>{t('startHealth')}</span>
          <NumberField
            optional
            label={t('startHealth')}
            value={unit.hpPct === undefined ? undefined : Math.round(unit.hpPct * 1000) / 10}
            placeholder="100"
            suffix="%"
            min={1}
            max={100}
            onChange={(v) =>
              edit((s) => {
                const u = findUnit(s, uid)!.unit;
                if (v === undefined || v >= 100) delete u.hpPct;
                else u.hpPct = v / 100;
              }, `hp:${uid}`)
            }
          />
        </div>
        {live && live.maxMana > 0 && (
          <div className="field">
            <span>{t('startMana')}</span>
            <NumberField
              optional
              label={t('startMana')}
              value={unit.mana}
              placeholder={String(Math.round(live.startMana))}
              suffix={`/ ${Math.round(live.maxMana)}`}
              min={0}
              max={999}
              onChange={(v) =>
                edit((s) => {
                  const u = findUnit(s, uid)!.unit;
                  if (v === undefined) delete u.mana;
                  else u.mana = v;
                }, `mana:${uid}`)
              }
            />
          </div>
        )}
      </div>

      <button type="button" className="disclosure" aria-expanded={more || hasBonus} onClick={() => setMore(!more)}>
        <Icon name="chevron" />
        {t('extraStats')}
      </button>
      {(more || hasBonus) && (
        <div className="bonus">
          <p className="hint">{t('extraStatsHint')}</p>
          <div className="bonus-grid">
            {BONUSES.map((k) => {
              const v = unit.bonus?.[k as keyof Bonus];
              const flat = STAT_UNITS[k] === 'flat';
              return (
                <div className="field" key={k}>
                  <span>
                    <GameIcon id={k} />
                    {t(STAT_LABELS[k])}
                  </span>
                  <NumberField
                    optional
                    label={t(STAT_LABELS[k])}
                    value={v === undefined ? undefined : flat ? v : v * 100}
                    placeholder="0"
                    {...(STAT_UNITS[k] === 'percent' ? { suffix: '%' } : {})}
                    min={-999}
                    max={99999}
                    onChange={(x) => setBonus(k, x)}
                  />
                </div>
              );
            })}
          </div>
          <div className="param">
            <span className="param-label">{t('extraTraits')}</span>
            {unit.traits && unit.traits.length > 0 && (
              <div className="chips">
                {unit.traits.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="chip"
                    aria-pressed
                    onClick={() =>
                      edit((s) => {
                        const u = findUnit(s, uid)!.unit;
                        u.traits = u.traits?.filter((x) => x !== id);
                        if (!u.traits?.length) delete u.traits;
                      })
                    }
                  >
                    {loc(data.traits.find((x) => x.id === id)?.name)}
                    <Icon name="close" />
                  </button>
                ))}
              </div>
            )}
            <TraitSelect
              data={data}
              value=""
              label={t('extraTraits')}
              empty={t('addTrait')}
              exclude={new Set(r.traits)}
              onChange={(id) =>
                id &&
                edit((s) => {
                  const u = findUnit(s, uid)!.unit;
                  u.traits = [...(u.traits ?? []), id];
                })
              }
            />
          </div>
        </div>
      )}

      {live && (
        <>
          <h3>{t('attributes')}</h3>
          <Attributes rows={SHEET_ROWS.map((x) => ({ key: x.key, icon: x.icon, value: x.read(live) }))} />
        </>
      )}
      <AbilityText def={def} unit={live} />
      <FidelityNote value={kit.fidelity ?? 'full'} always />
    </div>
  );
}
