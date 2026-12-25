import type { GameData } from '../data/types.ts';
import { COLS } from '../engine/hex.ts';
import { type ParamDef, type ParamValue, paramsFor } from '../engine/script.ts';
import { useLang } from '../i18n/index.ts';
import type { Side } from '../state/edit.ts';
import { useStore } from '../state/store.ts';
import { NumberField, Switch, UnitArt } from './common.tsx';

/** Questions a champion, item, trait or augment asks the player. */
export function Params(props: {
  data: GameData;
  side: Side;
  defs: readonly ParamDef[] | undefined;
  /** Stored answers. */
  values: Record<string, ParamValue> | undefined;
  /** Put before every key, used for items. */
  prefix?: string;
  onChange: (key: string, value: ParamValue | undefined) => void;
}) {
  const { prefix = '' } = props;
  const team = useStore((s) => s.scenario.teams[props.side]);
  const defs = paramsFor(
    props.defs,
    team.units.map((u) => u.id),
  );
  if (!defs?.length) return null;
  return (
    <div className="params">
      {defs.map((d) => (
        <Param
          key={d.key}
          {...props}
          def={d}
          value={props.values?.[prefix + d.key]}
          set={(v) => props.onChange(prefix + d.key, v)}
        />
      ))}
    </div>
  );
}

interface FieldProps {
  data: GameData;
  side: Side;
  def: ParamDef;
  value: ParamValue | undefined;
  set: (v: ParamValue | undefined) => void;
}

function Param(props: FieldProps) {
  const { def } = props;
  const { loc } = useLang();
  const label = loc(def.label);
  const value = props.value ?? def.def;
  const hint = def.hint && <p className="hint">{loc(def.hint)}</p>;
  if (def.type === 'toggle') {
    return (
      <div className="param">
        <Switch checked={value === true} onChange={props.set} label={label} />
        {hint}
      </div>
    );
  }
  return (
    <div className="param">
      <span className="param-label">{label}</span>
      {def.type === 'number' && (
        <NumberField
          steppers
          label={label}
          value={Number(value)}
          min={def.min ?? 0}
          max={def.max ?? 9999}
          step={def.step ?? 1}
          onChange={(v) => props.set(v)}
        />
      )}
      {def.type === 'select' && (
        <select aria-label={label} value={String(value)} onChange={(e) => props.set(e.target.value || undefined)}>
          {def.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {loc(o.label)}
            </option>
          ))}
        </select>
      )}
      {def.type === 'trait' && (
        <TraitSelect data={props.data} value={String(value)} onChange={props.set} label={label} />
      )}
      {def.type === 'champions' && <Champions {...props} />}
      {def.type === 'cells' && <Cells {...props} />}
      {hint}
    </div>
  );
}

export function TraitSelect(props: {
  data: GameData;
  value: string;
  label: string;
  onChange: (id: string | undefined) => void;
  /** Text of the empty choice. */
  empty?: string;
  exclude?: ReadonlySet<string>;
}) {
  const { t, loc, lang } = useLang();
  const list = props.data.traits
    .filter((x) => !x.unique && !props.exclude?.has(x.id))
    .sort((a, b) => loc(a.name).localeCompare(loc(b.name), lang === 'zh' ? 'zh-Hant' : 'en'));
  return (
    <select aria-label={props.label} value={props.value} onChange={(e) => props.onChange(e.target.value || undefined)}>
      <option value="">{props.empty ?? t('leaveEmpty')}</option>
      {list.map((x) => (
        <option key={x.id} value={x.id}>
          {loc(x.name)}
        </option>
      ))}
    </select>
  );
}

/** Champions of the own team, as toggles. */
function Champions({ data, side, def, value, set }: FieldProps) {
  const { t, loc } = useLang();
  const team = useStore((s) => s.scenario.teams[side]);
  const chosen = Array.isArray(value) ? (value as string[]).filter((x) => team.units.some((u) => u.uid === x)) : [];
  const max = def.count ?? team.units.length;
  const list = team.units
    .map((u) => ({ u, unit: data.units.find((x) => x.id === u.id)! }))
    .filter(({ u, unit }) => {
      if (def.cost && unit.cost !== def.cost) return false;
      if (!def.trait) return true;
      const emblems = u.items.map((id) => data.items.find((i) => i.id === id)?.trait);
      return unit.traits.includes(def.trait) || emblems.includes(def.trait) || u.traits?.includes(def.trait);
    });
  if (!list.length) return <p className="hint">{t('noCandidates')}</p>;
  const toggle = (uid: string) => {
    if (chosen.includes(uid)) return set(chosen.length > 1 ? chosen.filter((x) => x !== uid) : undefined);
    // Picking one too many replaces the oldest pick.
    set([...chosen, uid].slice(-max));
  };
  return (
    <div className="chips">
      {list.map(({ u, unit }) => (
        <button
          key={u.uid}
          type="button"
          className="chip chip-unit"
          aria-pressed={chosen.includes(u.uid)}
          onClick={() => toggle(u.uid)}
        >
          <UnitArt data={data} def={unit} />
          {loc(unit.name)}
        </button>
      ))}
    </div>
  );
}

/** Hexes of one half, front row first. */
const HALF = Array.from({ length: 4 * COLS }, (_, cell) => ({ cell, row: Math.floor(cell / COLS), col: cell % COLS }));

/** Picks hexes on the own half. The front row is at the top for both sides. */
function Cells({ data, side, def, value, set }: FieldProps) {
  const { t, loc } = useLang();
  const team = useStore((s) => s.scenario.teams[side]);
  const chosen = Array.isArray(value) ? (value as number[]) : [];
  const max = def.count ?? 1;
  const toggle = (cell: number) => {
    if (chosen.includes(cell)) {
      const rest = chosen.filter((x) => x !== cell);
      set(rest.length ? rest : undefined);
    } else set([...chosen, cell].slice(-max));
  };
  return (
    <>
      <fieldset className="cells" aria-label={loc(def.label)}>
        {HALF.map(({ cell, row, col }) => {
          const unit = team.units.find((u) => u.row === row && u.col === col);
          const name = unit ? loc(data.units.find((x) => x.id === unit.id)?.name) : '';
          return (
            <button
              key={cell}
              type="button"
              className={unit ? 'taken' : ''}
              style={{ gridRow: row + 1, gridColumn: `${col * 2 + 1 + (row & 1)} / span 2` }}
              aria-pressed={chosen.includes(cell)}
              aria-label={`${row + 1}-${col + 1} ${name}`}
              onClick={() => toggle(cell)}
            >
              {name.slice(0, /[\u4e00-\u9fff]/.test(name) ? 2 : 3)}
            </button>
          );
        })}
      </fieldset>
      <span className="muted">{chosen.length ? t('chosen', { n: chosen.length, max }) : t('leaveEmpty')}</span>
    </>
  );
}
