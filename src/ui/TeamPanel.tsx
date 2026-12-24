import { useState } from 'react';
import type { GameData } from '../data/types.ts';
import { augmentFidelity, augmentScript } from '../engine/effects/augments.ts';
import { TRAITS, traitFidelity } from '../engine/effects/traits.ts';
import { type TraitCount, thresholds } from '../engine/roster.ts';
import type { ParamValue } from '../engine/script.ts';
import { useLang } from '../i18n/index.ts';
import { MAX_LEVEL, type Side, toggleAugment } from '../state/edit.ts';
import type { Preview } from '../state/preview.ts';
import { useStore } from '../state/store.ts';
import { AugmentArt, FidelityDot, NumberField, Switch, TraitArt } from './common.tsx';
import { Icon } from './icons.tsx';
import { Params, TraitSelect } from './Params.tsx';
import { tip } from './tip.tsx';
import { AugmentTip, TraitTip, traitStyle } from './tips.tsx';

/** Everything about one side that is not on the board: level, health, augments and traits. */
export function TeamPanel({ data, side, preview }: { data: GameData; side: Side; preview: Preview }) {
  const { t } = useLang();
  const { scenario, edit, side: active, setSide, setTab, mode } = useStore();
  const team = scenario.teams[side];
  const over = team.units.length > team.level;
  const set = (key: 'level' | 'health' | 'gold') => (v: number | undefined) => {
    if (v === undefined) return;
    edit((s) => {
      s.teams[side][key] = v;
    }, `${key}${side}`);
  };
  return (
    <section
      className={`team-panel team-${side} ${active === side && mode === 'edit' ? 'active' : ''}`}
      aria-label={side ? t('enemy') : t('you')}
    >
      <header>
        <button type="button" className="team-name" onClick={() => setSide(side)} aria-pressed={active === side}>
          {side ? t('enemy') : t('you')}
        </button>
        <span className={`count ${over ? 'over' : ''}`}>{t('onBoard', { n: team.units.length, max: team.level })}</span>
      </header>
      <div className="team-numbers">
        <div className="field">
          <span>{t('level')}</span>
          <NumberField steppers label={t('level')} value={team.level} min={1} max={MAX_LEVEL} onChange={set('level')} />
        </div>
        <div className="field">
          <span>{t('health')}</span>
          <NumberField label={t('health')} value={team.health} min={1} max={200} onChange={set('health')} />
        </div>
        <div className="field">
          <span>{t('gold')}</span>
          <NumberField label={t('gold')} value={team.gold} min={0} max={999} onChange={set('gold')} />
        </div>
      </div>
      <Augments
        data={data}
        side={side}
        onAdd={() => {
          setSide(side);
          setTab('augments');
        }}
      />
      <Traits data={data} side={side} counts={preview.traits[side]} />
    </section>
  );
}

/** Stores an answer to a question of a trait or augment. */
function useTeamParam(side: Side) {
  const edit = useStore((s) => s.edit);
  return (id: string, key: string, value: ParamValue | undefined) =>
    edit((s) => {
      const { params } = s.teams[side];
      params[id] ??= {};
      if (value === undefined) delete params[id][key];
      else params[id][key] = value;
      if (!Object.keys(params[id]).length) delete params[id];
    }, `param:${side}:${id}:${key}`);
}

function Augments({ data, side, onAdd }: { data: GameData; side: Side; onAdd: () => void }) {
  const { t, loc } = useLang();
  const { scenario, edit } = useStore();
  const setParam = useTeamParam(side);
  const team = scenario.teams[side];
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="augments">
      {team.augments.map((id) => {
        const augment = data.augments.find((a) => a.id === id);
        if (!augment) return null;
        const params = augmentScript(augment)?.params;
        return (
          <div key={id} className="augment-row">
            <div className={`row tier-${augment.tier}`}>
              <button
                type="button"
                className="row-main"
                aria-expanded={params ? open === id : undefined}
                onClick={() => setOpen(open === id ? null : id)}
                {...tip(() => <AugmentTip data={data} augment={augment} stage={scenario.stage} />)}
              >
                <AugmentArt data={data} augment={augment} />
                <span className="name">{loc(augment.name)}</span>
                <FidelityDot value={augmentFidelity(augment)} />
                {params && <Icon name="gear" />}
              </button>
              <button
                type="button"
                className="row-remove"
                aria-label={t('removeItem', { name: loc(augment.name) })}
                onClick={() => edit((s) => void toggleAugment(s.teams[side], id))}
              >
                <Icon name="close" />
              </button>
            </div>
            {params && open === id && (
              <Params
                data={data}
                side={side}
                defs={params}
                values={team.params[id]}
                onChange={(k, v) => setParam(id, k, v)}
              />
            )}
          </div>
        );
      })}
      <button type="button" className="add-row" onClick={onAdd}>
        <Icon name="plus" />
        {t('addAugment')}
      </button>
    </div>
  );
}

function Traits({ data, side, counts }: { data: GameData; side: Side; counts: TraitCount[] }) {
  const { t } = useLang();
  const edit = useStore((s) => s.edit);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const present = new Set(counts.map((c) => c.trait.id));
  return (
    <div className="traits">
      {!counts.length && <p className="hint">{t('noTraits')}</p>}
      {counts.map((c) => (
        <TraitRow
          key={c.trait.id}
          data={data}
          side={side}
          count={c}
          open={open === c.trait.id}
          onToggle={() => setOpen(open === c.trait.id ? null : c.trait.id)}
        />
      ))}
      {adding ? (
        <div className="param">
          <TraitSelect
            data={data}
            value=""
            empty={t('addTrait')}
            label={t('addTrait')}
            exclude={present}
            onChange={(id) => {
              if (id) {
                edit((s) => {
                  s.teams[side].traitBonus[id] = 1;
                });
                setOpen(id);
              }
              setAdding(false);
            }}
          />
          <p className="hint">{t('addTraitHint')}</p>
        </div>
      ) : (
        <button type="button" className="add-row" onClick={() => setAdding(true)}>
          <Icon name="plus" />
          {t('addTrait')}
        </button>
      )}
    </div>
  );
}

function TraitRow(props: { data: GameData; side: Side; count: TraitCount; open: boolean; onToggle: () => void }) {
  const { data, side, count, open } = props;
  const { t, loc } = useLang();
  const { scenario, edit } = useStore();
  const setParam = useTeamParam(side);
  const { trait, tier } = count;
  const team = scenario.teams[side];
  const { mins, prismatic } = thresholds(trait);
  const style = traitStyle(count);
  const script = TRAITS[trait.id];
  // Traits with a prismatic quest ask about it themselves.
  const asksPrismatic = prismatic && !script?.params?.some((p) => p.key === 'prismatic');
  const top = mins[mins.length - 1] ?? 0;
  return (
    <div className={`trait-row ${tier ? '' : 'inactive'}`}>
      <button
        type="button"
        className="row row-main"
        aria-expanded={open}
        onClick={props.onToggle}
        {...tip(() => <TraitTip data={data} count={count} />)}
      >
        <TraitArt data={data} trait={trait} style={style} />
        <span className="trait-count">{count.count}</span>
        <span className="name">
          {loc(trait.name)}
          {!trait.unique && mins.length > 0 && (
            <span className="breaks">
              {mins.map((m, i) => (
                <span key={m} className={i + 1 === Math.min(tier, mins.length) ? 'on' : ''}>
                  {m}
                </span>
              ))}
            </span>
          )}
        </span>
        <FidelityDot value={tier ? traitFidelity(trait.id) : 'full'} />
        {tier > 0 && script?.params && <Icon name="gear" />}
      </button>
      {open && (
        <div className="trait-settings">
          {!trait.unique && (
            <div className="param">
              <span className="param-label">{t('traitCount')}</span>
              <NumberField
                steppers
                label={t('traitCount')}
                value={team.traitBonus[trait.id] ?? 0}
                min={0}
                max={12}
                onChange={(v) =>
                  edit((s) => {
                    if (v) s.teams[side].traitBonus[trait.id] = v;
                    else delete s.teams[side].traitBonus[trait.id];
                  }, `bonus:${side}:${trait.id}`)
                }
              />
            </div>
          )}
          {asksPrismatic && count.count >= top && (
            <Switch
              checked={team.params[trait.id]?.prismatic === true}
              onChange={(v) => setParam(trait.id, 'prismatic', v || undefined)}
              label={t('prismatic')}
            />
          )}
          <Params
            data={data}
            side={side}
            defs={script?.params}
            values={team.params[trait.id]}
            onChange={(k, v) => setParam(trait.id, k, v)}
          />
        </div>
      )}
    </div>
  );
}
