import { useMemo, useState } from 'react';
import type { GameData } from '../../data/types.ts';
import { findUnit } from '../../engine/extra.ts';
import type { SeriesResult, UnitAverage } from '../../engine/results.ts';
import { useLang } from '../../i18n/index.ts';
import type { Side } from '../../state/edit.ts';
import { useStore } from '../../state/store.ts';
import { costClass, UnitArt } from '../common.tsx';
import { seconds, whole } from '../format.ts';
import { tip } from '../tip.tsx';
import { Legend, type Part, PartsTip, StackedBar } from './Stats.tsx';

export const SERIES_SIZES = [100, 300, 1000];

/** 95% confidence half-width of a share, in percent points (Wilson interval). */
export function margin(share: number, n: number): number {
  if (!n) return 0;
  const z = 1.96;
  const d = 1 + (z * z) / n;
  return (100 * (z * Math.sqrt((share * (1 - share)) / n + (z * z) / (4 * n * n)))) / d;
}

/** Results of many fights with the same boards. */
export function SeriesPanel({ data }: { data: GameData }) {
  const { t } = useLang();
  const { series, scenario, startSeries, stopSeries, mode } = useStore();
  const [size, setSize] = useState(SERIES_SIZES[0]!);
  const total = series?.total;
  return (
    <div className="series">
      <div className="series-run">
        <select aria-label={t('winRate')} value={size} onChange={(e) => setSize(Number(e.target.value))}>
          {SERIES_SIZES.map((n) => (
            <option key={n} value={n}>
              {t('fightsRun', { n })}
            </option>
          ))}
        </select>
        {series?.running ? (
          <button type="button" className="button" onClick={stopSeries}>
            {t('cancel')}
          </button>
        ) : (
          <button type="button" className="button primary" onClick={() => startSeries(size)}>
            {t('simulate', { n: size })}
          </button>
        )}
      </div>
      {!series && <p className="hint">{t('runSeries')}</p>}
      {series?.running && (
        <progress value={series.total.n} max={series.goal}>
          {series.total.n}/{series.goal}
        </progress>
      )}
      {series && !series.running && series.scenario !== scenario && mode === 'replay' && (
        <p className="hint warn">{t('staleSeries')}</p>
      )}
      {total && total.n > 0 && <SeriesResults data={data} total={total} />}
    </div>
  );
}

function SeriesResults({ data, total }: { data: GameData; total: SeriesResult }) {
  const { t } = useLang();
  const { n } = total;
  const share = total.wins[0] / n;
  const outcome = [
    { key: 'you', label: t('you'), value: total.wins[0] },
    { key: 'draw', label: t('draws', { n: '' }).trim(), value: total.draws },
    { key: 'enemy', label: t('enemy'), value: total.wins[1] },
  ];
  const percentOf = (v: number) => `${Math.round((100 * v) / n)}%`;
  return (
    <>
      <div className="win-rate">
        <strong>{(100 * share).toFixed(n >= 200 ? 1 : 0)}%</strong>
        <span className="muted">
          {t('winRate')} {t('marginOfError', { n: margin(share, n).toFixed(1) })} · {t('fightsRun', { n })}
        </span>
      </div>
      <div
        className="share-bar"
        role="img"
        aria-label={outcome.map((x) => `${x.label} ${x.value} (${percentOf(x.value)})`).join(', ')}
      >
        {outcome
          .filter((x) => x.value > 0)
          .map((x) => (
            <span
              key={x.key}
              className={`share-${x.key}`}
              style={{ flexGrow: x.value }}
              title={`${x.label}: ${x.value} (${percentOf(x.value)})`}
            >
              {x.value / n >= 0.12 ? percentOf(x.value) : ''}
            </span>
          ))}
      </div>
      <ul className="legend">
        {outcome
          .filter((x) => x.value > 0 || x.key !== 'draw')
          .map((x) => (
            <li key={x.key}>
              <i className={`swatch share-${x.key}`} />
              {x.label}
            </li>
          ))}
      </ul>
      <table className="series-facts">
        <thead>
          <tr>
            <th />
            <th scope="col">{t('you')}</th>
            <th scope="col">{t('enemy')}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">{t('avgSurvivors')}</th>
            <td>{(total.survivors[0] / n).toFixed(1)}</td>
            <td>{(total.survivors[1] / n).toFixed(1)}</td>
          </tr>
          <tr>
            <th scope="row">{t('avgLoss')}</th>
            <td>{(total.playerDamage[0] / n).toFixed(1)}</td>
            <td>{(total.playerDamage[1] / n).toFixed(1)}</td>
          </tr>
          <tr>
            <th scope="row">{t('avgTime')}</th>
            <td colSpan={2}>{t('seconds', { n: seconds(total.time / n) })}</td>
          </tr>
        </tbody>
      </table>
      <Fights total={total} />
      <Averages data={data} total={total} />
    </>
  );
}

/** Squares beyond this number would be too small to hit. */
const GRID = 300;

function Fights({ total }: { total: SeriesResult }) {
  const { t } = useLang();
  const { watch, watched } = useStore();
  const list = useMemo(() => [...total.fights].sort((a, b) => a.seed - b.seed).slice(0, GRID), [total]);
  return (
    <section>
      <h3>{t('watch')}</h3>
      <p className="hint">{t('watchHint')}</p>
      <div className="fight-grid">
        {list.map((f) => {
          const result = f.winner < 0 ? 'draw' : f.winner ? 'enemy' : 'you';
          const text = `${f.winner < 0 ? t('draw') : f.winner ? t('enemyWins') : t('youWin')} · ${t('survivors', {
            n: f.survivors[f.winner === 1 ? 1 : 0],
          })} · ${t('seconds', { n: seconds(f.time) })}`;
          return (
            <button
              key={f.seed}
              type="button"
              className={`share-${result}`}
              aria-label={text}
              aria-pressed={watched?.seed === f.seed}
              onClick={() => watch(f.seed)}
              {...tip(() => (
                <div className="tip-body tip-small">
                  <strong>{text}</strong>
                  <span className="muted">
                    {t('seed')} {f.seed}
                  </span>
                </div>
              ))}
            >
              {/* The mark repeats what the color says. */}
              {f.winner < 0 ? '–' : f.winner ? '×' : '✓'}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Averages({ data, total }: { data: GameData; total: SeriesResult }) {
  const { t, loc } = useLang();
  const { n } = total;
  const partsOf = (u: UnitAverage): Part[] => [
    { key: 'physical', label: 'physical', value: u.physical / n },
    { key: 'magic', label: 'magic', value: u.magic / n },
    { key: 'true', label: 'trueDamage', value: u.true / n },
  ];
  const sum = (u: UnitAverage) => (u.physical + u.magic + u.true) / n;
  const units = Object.values(total.units);
  const max = Math.max(1, ...units.map(sum));
  return (
    <section>
      <h3>{t('averages')}</h3>
      {units[0] && <Legend list={partsOf(units[0])} />}
      {([0, 1] as Side[]).map((side) => (
        <div key={side} className={`side-stats team-${side}`}>
          <h4>{side ? t('enemy') : t('you')}</h4>
          {units
            .filter((u) => u.team === side && (u.setupId || sum(u) >= 1))
            .sort((a, b) => sum(b) - sum(a))
            .map((u) => {
              const def = findUnit(data, u.def);
              if (!def) return null;
              const list = partsOf(u);
              return (
                <div key={u.setupId || u.def} className="meter-row">
                  <span className="meter-static" {...tip(() => <PartsTip title={loc(def.name)} list={list} />)}>
                    <span className={`meter-art ${costClass(def.cost)}`}>
                      <UnitArt data={data} def={def} />
                    </span>
                    <span className="meter-name">
                      {loc(def.name)}
                      {u.setupId && (
                        <small className="muted">{t('survived', { n: Math.round((100 * u.survived) / n) })}</small>
                      )}
                    </span>
                    <span className="meter-value">{whole(sum(u))}</span>
                    <StackedBar list={list} max={max} />
                  </span>
                </div>
              );
            })}
        </div>
      ))}
    </section>
  );
}
