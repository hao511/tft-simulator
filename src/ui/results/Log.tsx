import { useMemo, useState } from 'react';
import type { GameData } from '../../data/types.ts';
import type { ReplayEvent } from '../../engine/recorder.ts';
import { useLang } from '../../i18n/index.ts';
import { STATUS_NAMES } from '../../i18n/messages.ts';
import { usePlayer } from '../../state/player.ts';
import type { Watched } from '../../state/runner.ts';
import { useStore } from '../../state/store.ts';
import { useDefs } from '../board/ReplayBoard.tsx';
import { Segmented, Switch } from '../common.tsx';
import { seconds, whole } from '../format.ts';
import { sourceName } from './tally.ts';

/** Effects that decide fights. The rest would drown them out. */
const KEY_STATUS = new Set([
  'stun',
  'airborne',
  'captivate',
  'taunt',
  'invulnerable',
  'untargetable',
  'root',
  'disarm',
]);
/** More lines than anyone scrolls through; older ones are reached by moving the timeline. */
const LINES = 250;

const isKey = (e: ReplayEvent): boolean =>
  e.k === 'cast' ||
  e.k === 'death' ||
  (e.k === 'spawn' && e.t > 0) ||
  (e.k === 'status' && KEY_STATUS.has(e.key ?? '') && e.t > 0);

/** What happened, newest first. Clicking a line jumps there. */
export function Log({ data, watched }: { data: GameData; watched: Watched }) {
  const { t, loc, lang } = useLang();
  const { focus } = useStore();
  const [all, setAll] = useState(false);
  const [mine, setMine] = useState(false);
  const now = usePlayer((s) => (s.t >= s.end ? s.t : Math.floor(s.t * 10) / 10));
  const seek = usePlayer((s) => s.seek);
  const defs = useDefs(data, watched);
  const { events, units } = watched.replay;
  const shown = useMemo(() => {
    const list = events
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => (all ? e.v > 0 || e.k !== 'hit' : isKey(e)))
      .filter(({ e }) => !mine || focus === null || e.s === focus || e.d === focus);
    let end = list.length;
    while (end > 0 && list[end - 1]!.e.t > now + 1e-6) end--;
    return list.slice(Math.max(0, end - LINES), end).reverse();
  }, [events, now, all, mine, focus]);

  const who = (id: number) => {
    const def = defs.get(id);
    return def ? <b className={`who team-${units[id]!.team}`}>{loc(def.name)}</b> : <b className="who">–</b>;
  };
  const line = (e: ReplayEvent) => {
    const by = e.by ? sourceName(e.by, data, defs.get(e.s), t, loc) : '';
    const fill = (key: Parameters<typeof t>[0], values: Record<string, React.ReactNode>) =>
      t(key)
        .split(/(\{\w+\})/)
        .map((x, i) => {
          const m = /^\{(\w+)\}$/.exec(x);
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of a sentence never move
          return <span key={i}>{m ? values[m[1]!] : x}</span>;
        });
    switch (e.k) {
      case 'cast':
        return fill('evCast', { s: who(e.s), a: loc(defs.get(e.s)?.ability.name) });
      case 'death':
        return e.s >= 0 ? fill('evDeath', { s: who(e.s), d: who(e.d) }) : fill('evDeathAlone', { d: who(e.d) });
      case 'spawn':
        return fill('evSpawn', { d: who(e.d) });
      case 'hit':
        return (
          <>
            {fill('evHit', {
              s: who(e.s),
              d: who(e.d),
              v: <span className={`num num-${e.type}`}>{whole(e.v)}</span>,
            })}
            <small className="muted">
              {by}
              {e.crit ? ` · ${t('evCrit')}` : ''}
            </small>
          </>
        );
      case 'heal':
        return (
          <>
            {fill('evHeal', { d: who(e.d), v: <span className="num num-heal">{whole(e.v)}</span> })}
            <small className="muted">{by}</small>
          </>
        );
      case 'shield':
        return (
          <>
            {fill('evShield', { d: who(e.d), v: <span className="num">{whole(e.v)}</span> })}
            <small className="muted">{by}</small>
          </>
        );
      case 'status':
        return fill('evStatus', {
          d: who(e.d),
          k: STATUS_NAMES[e.key ?? '']?.[lang] ?? e.key,
          v: e.v > 60 ? '∞' : seconds(e.v),
        });
      default:
        return by;
    }
  };

  return (
    <div className="log">
      <div className="filters">
        <Segmented
          label={t('log')}
          value={all ? 1 : 0}
          onChange={(v) => setAll(v === 1)}
          options={[
            { value: 0, label: t('keyEvents') },
            { value: 1, label: t('allEvents') },
          ]}
        />
        {focus !== null && <Switch checked={mine} onChange={setMine} label={t('selectedOnly')} />}
      </div>
      {!shown.length && <p className="hint">{t('noEvents')}</p>}
      <ol className="log-lines">
        {shown.map(({ e, i }) => (
          <li key={i}>
            <button type="button" className={`ev-${e.k}`} onClick={() => seek(e.t)}>
              <time>{seconds(e.t)}</time>
              <span>{line(e)}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
