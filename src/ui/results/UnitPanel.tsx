import { useMemo } from 'react';
import type { GameData } from '../../data/types.ts';
import { FLAG_KEYS } from '../../engine/recorder.ts';
import { useLang } from '../../i18n/index.ts';
import { STATUS_NAMES } from '../../i18n/messages.ts';
import { frameAt } from '../../state/moment.ts';
import { usePlayer } from '../../state/player.ts';
import type { Watched } from '../../state/runner.ts';
import { useStore } from '../../state/store.ts';
import { lookAt, useDefs } from '../board/ReplayBoard.tsx';
import { costClass, ItemArt, Stars, UnitArt } from '../common.tsx';
import { whole } from '../format.ts';
import { Attributes, sheetRows } from '../Inspector.tsx';
import { tip } from '../tip.tsx';
import { AbilityText, ItemTip, roleName, TraitNames } from '../tips.tsx';
import { Sources } from './Stats.tsx';
import { tallyUntil } from './tally.ts';

/** One champion at the current moment of the replay. */
export function UnitPanel({ data, watched }: { data: GameData; watched: Watched }) {
  const { t, loc, lang } = useLang();
  const { focus } = useStore();
  const now = usePlayer((s) => Math.floor(s.t * 10) / 10);
  const defs = useDefs(data, watched);
  const { replay, scenario } = watched;
  const rows = useMemo(() => tallyUntil(replay, now), [replay, now]);
  const unit = focus === null ? undefined : replay.units[focus];
  const def = unit && defs.get(unit.id);
  const look = unit && lookAt(replay, unit.id, now);
  if (!unit || !def || !look) return <p className="hint panel-hint">{t('focusHint')}</p>;
  const sheet = replay.sheets[frameAt(replay.sheets, now)];
  const row = rows.find((r) => r.unit === unit);
  const active = FLAG_KEYS.filter((_, i) => look.flags & (1 << i));
  return (
    <div className="details">
      <header className={`strip team-${unit.team}`}>
        <span className={`strip-art ${costClass(def.cost)}`}>
          <UnitArt data={data} def={def} />
        </span>
        <div className="strip-main">
          <strong>
            {loc(def.name)} <Stars n={unit.star} />
          </strong>
          <span className="muted">{roleName(def, lang)}</span>
        </div>
        <div className="slots">
          {unit.items.map((id, i) => {
            const item = data.items.find((x) => x.id === id);
            return item ? (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: the same item can be held twice
                key={i}
                className="slot filled"
                {...tip(() => <ItemTip data={data} item={item} stage={scenario.stage} />)}
              >
                <ItemArt data={data} item={item} />
              </span>
            ) : null;
          })}
        </div>
      </header>
      <TraitNames data={data} ids={unit.traits} />
      {look.hp > 0 ? (
        <dl className="gauges">
          <div className="gauge gauge-hp">
            <dt>{t('hp')}</dt>
            <dd>
              {whole(look.hp)} / {whole(look.maxHp)}
              {look.shield >= 1 && <span className="muted"> +{whole(look.shield)}</span>}
            </dd>
            <i style={{ width: `${(100 * look.hp) / look.maxHp}%` }} />
          </div>
          {look.maxMana > 0 && (
            <div className="gauge gauge-mana">
              <dt>{t('mana')}</dt>
              <dd>
                {whole(look.mana)} / {whole(look.maxMana)}
              </dd>
              <i style={{ width: `${Math.min(100, (100 * look.mana) / look.maxMana)}%` }} />
            </div>
          )}
        </dl>
      ) : (
        <p className="fallen">{t('fallen')}</p>
      )}
      {active.length > 0 && look.hp > 0 && (
        <ul className="chips" aria-label={t('statuses')}>
          {active.map((k) => (
            <li key={k} className={`chip status-${k}`}>
              {STATUS_NAMES[k]![lang]}
            </li>
          ))}
        </ul>
      )}
      {sheet && (
        <>
          <h3>{t('attributesNow')}</h3>
          <Attributes rows={sheetRows(sheet.d, unit.id)} />
        </>
      )}
      <h3>{t('sources')}</h3>
      {row ? <Sources data={data} row={row} def={def} /> : <p className="hint">{t('noDamage')}</p>}
      <AbilityText def={def} />
    </div>
  );
}
