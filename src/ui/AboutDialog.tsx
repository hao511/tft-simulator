import { useMemo } from 'react';
import type { GameData } from '../data/types.ts';
import { augmentFidelity } from '../engine/effects/augments.ts';
import { itemFidelity } from '../engine/effects/items.ts';
import { traitFidelity } from '../engine/effects/traits.ts';
import { kitFor } from '../engine/kits/index.ts';
import type { Fidelity } from '../engine/script.ts';
import { ACCURACY, CREDITS, DISCLAIMER, HOW_TO, REPOSITORY, SHORTCUTS } from '../i18n/about.ts';
import { useLang } from '../i18n/index.ts';
import type { MessageKey } from '../i18n/messages.ts';
import { useStore } from '../state/store.ts';
import { Dialog } from './overlays.tsx';

const COLUMNS: { label: MessageKey; values: Fidelity[] }[] = [
  { label: 'coverageFull', values: ['full', 'auto'] },
  { label: 'coverageApprox', values: ['approx'] },
  { label: 'coverageNone', values: ['noncombat'] },
  { label: 'coverageMissing', values: ['missing'] },
];

export function AboutDialog({ data }: { data: GameData }) {
  const { t, loc } = useLang();
  const setDialog = useStore((s) => s.setDialog);
  const rows = useMemo(() => {
    const list: [MessageKey, Fidelity[]][] = [
      ['champions', data.units.filter((u) => u.shop).map((u) => kitFor(u, undefined).fidelity ?? 'full')],
      ['traits', data.traits.map((x) => traitFidelity(x.id))],
      ['items', data.items.map((x) => itemFidelity(x))],
      ['augments', data.augments.map((x) => augmentFidelity(x))],
    ];
    return list.map(([label, all]) => ({
      label,
      counts: COLUMNS.map((c) => all.filter((x) => c.values.includes(x)).length),
    }));
  }, [data]);
  const columns = COLUMNS.map((c, i) => ({ ...c, i })).filter((c) => rows.some((r) => r.counts[c.i]));
  return (
    <Dialog title={t('title')} onClose={() => setDialog(null)}>
      <ol className="how-to">
        {HOW_TO.map((x) => (
          <li key={x.en}>{loc(x)}</li>
        ))}
      </ol>

      <h3>{t('coverage')}</h3>
      {ACCURACY.map((x) => (
        <p key={x.en}>{loc(x)}</p>
      ))}
      <table className="coverage">
        <thead>
          <tr>
            <th />
            {columns.map((c) => (
              <th key={c.label} scope="col">
                {t(c.label)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{t(r.label)}</th>
              {columns.map((c) => (
                <td key={c.label}>{r.counts[c.i] || '–'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <h3>{t('shortcuts')}</h3>
      <dl className="shortcuts">
        {SHORTCUTS.map((s) => (
          <div key={s.text.en}>
            <dt>
              {s.keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </dt>
            <dd>{loc(s.text)}</dd>
          </div>
        ))}
      </dl>

      <h3>{t('dataSources')}</h3>
      <ul className="credits">
        {CREDITS.map((c) => (
          <li key={c.url}>
            <a href={c.url} target="_blank" rel="noreferrer">
              {c.name}
            </a>{' '}
            <span className="muted">{loc(c.text)}</span>
          </li>
        ))}
        <li>
          <a href={REPOSITORY} target="_blank" rel="noreferrer">
            GitHub
          </a>{' '}
          <span className="muted">{t('sourceCode')}</span>
        </li>
      </ul>
      <p className="legal muted">{loc(DISCLAIMER)}</p>
    </Dialog>
  );
}
