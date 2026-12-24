import { useMemo, useState } from 'react';
import type { GameData, UnitDef } from '../../data/types.ts';
import { useLang } from '../../i18n/index.ts';
import type { MessageKey } from '../../i18n/messages.ts';
import type { Side } from '../../state/edit.ts';
import { usePlayer } from '../../state/player.ts';
import type { Watched } from '../../state/runner.ts';
import { useStore } from '../../state/store.ts';
import { useDefs } from '../board/ReplayBoard.tsx';
import { costClass, Segmented, UnitArt } from '../common.tsx';
import { whole } from '../format.ts';
import { tip } from '../tip.tsx';
import { dealt, type Row, sourceName, tallyUntil } from './tally.ts';

type Metric = 'dealt' | 'taken' | 'support';

/** Colored parts of a bar, in drawing order. */
export interface Part {
  key: string;
  label: MessageKey;
  value: number;
}
const parts: Record<Metric, (r: Row) => Part[]> = {
  dealt: (r) => [
    { key: 'physical', label: 'physical', value: r.physical },
    { key: 'magic', label: 'magic', value: r.magic },
    { key: 'true', label: 'trueDamage', value: r.true },
  ],
  taken: (r) => [{ key: 'taken', label: 'taken', value: r.taken }],
  support: (r) => [
    { key: 'healing', label: 'healing', value: r.healing },
    { key: 'shielding', label: 'shielding', value: r.shielding },
  ],
};
const total = (list: Part[]): number => list.reduce((s, p) => s + p.value, 0);

export function StackedBar({ list, max }: { list: Part[]; max: number }) {
  return (
    <span className="stack" style={{ width: `${max ? (100 * total(list)) / max : 0}%` }}>
      {list
        .filter((p) => p.value > 0)
        .map((p) => (
          <i key={p.key} className={`part-${p.key}`} style={{ flexGrow: p.value }} />
        ))}
    </span>
  );
}

export function PartsTip({ title, list }: { title: string; list: Part[] }) {
  const { t } = useLang();
  return (
    <div className="tip-body tip-small">
      <strong>{title}</strong>
      <dl className="tip-parts">
        {list.map((p) => (
          <div key={p.key}>
            <dt>
              <i className={`swatch part-${p.key}`} />
              {t(p.label)}
            </dt>
            <dd>{whole(p.value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function Legend({ list }: { list: Part[] }) {
  const { t } = useLang();
  if (list.length < 2) return null;
  return (
    <ul className="legend">
      {list.map((p) => (
        <li key={p.key}>
          <i className={`swatch part-${p.key}`} />
          {t(p.label)}
        </li>
      ))}
    </ul>
  );
}

/** Damage meters of both sides up to the current moment. */
export function Stats({ data, watched }: { data: GameData; watched: Watched }) {
  const { t } = useLang();
  const [metric, setMetric] = useState<Metric>('dealt');
  // Ten updates a second are plenty for reading numbers.
  const now = usePlayer((s) => (s.t >= s.end ? s.t : Math.floor(s.t * 10) / 10));
  const defs = useDefs(data, watched);
  const rows = useMemo(() => tallyUntil(watched.replay, now), [watched, now]);
  const value = (r: Row) => total(parts[metric](r));
  const max = Math.max(1, ...rows.map(value));
  return (
    <div className="stats">
      <div className="filters">
        <Segmented
          label={t('stats')}
          value={metric}
          onChange={setMetric}
          options={(['dealt', 'taken', 'support'] as const).map((m) => ({ value: m, label: t(m) }))}
        />
      </div>
      <Legend list={rows[0] ? parts[metric](rows[0]) : []} />
      <div className="stats-list">
        {([0, 1] as const).map((side) => (
          <SideStats
            key={side}
            data={data}
            side={side}
            defs={defs}
            metric={metric}
            max={max}
            rows={rows.filter((r) => r.unit.team === side).sort((a, b) => value(b) - value(a))}
          />
        ))}
      </div>
    </div>
  );
}

function SideStats(props: {
  data: GameData;
  side: Side;
  rows: Row[];
  defs: Map<number, UnitDef>;
  metric: Metric;
  max: number;
}) {
  const { data, side, rows, defs, metric, max } = props;
  const { t, loc } = useLang();
  const { focus, setFocus } = useStore();
  const sum = rows.reduce((s, r) => s + total(parts[metric](r)), 0);
  return (
    <section className={`side-stats team-${side}`}>
      <h3>
        <span>{side ? t('enemy') : t('you')}</span>
        <span className="muted">{whole(sum)}</span>
      </h3>
      {rows.map((r) => {
        const def = defs.get(r.unit.id);
        if (!def) return null;
        const list = parts[metric](r);
        const name = loc(def.name);
        const open = focus === r.unit.id;
        return (
          <div key={r.unit.id} className="meter-row">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setFocus(open ? null : r.unit.id)}
              {...(list.length > 1 ? tip(() => <PartsTip title={name} list={list} />) : {})}
            >
              <span className={`meter-art ${costClass(def.cost)}`}>
                <UnitArt data={data} def={def} />
              </span>
              <span className="meter-name">
                {name}
                {r.count > 1 && ` ×${r.count}`}
                {r.unit.summon && <small className="muted">{t('summon')}</small>}
              </span>
              <span className="meter-value">{whole(total(list))}</span>
              <StackedBar list={list} max={max} />
            </button>
            {open && metric === 'dealt' && <Sources data={data} row={r} def={def} />}
          </div>
        );
      })}
    </section>
  );
}

/** Which attacks, abilities, items and traits a champion's damage came from. */
export function Sources({ data, row, def }: { data: GameData; row: Row; def: UnitDef }) {
  const { t, loc } = useLang();
  const list = [...row.by.entries()].filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1]);
  const sum = dealt(row);
  if (!list.length) return <p className="hint">{t('noDamage')}</p>;
  return (
    <table className="sources">
      <tbody>
        {list.map(([by, v]) => (
          <tr key={by}>
            <th scope="row">{sourceName(by, data, def, t, loc)}</th>
            <td>{whole(v)}</td>
            <td className="muted">{Math.round((100 * v) / sum)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
