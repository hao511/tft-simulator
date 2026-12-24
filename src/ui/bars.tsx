import { useMemo, useState } from 'react';
import { RULES } from '../engine/rules.ts';
import { useLang } from '../i18n/index.ts';
import { mirrorTeam, type Side } from '../state/edit.ts';
import { SPEEDS, usePlayer } from '../state/player.ts';
import type { Watched } from '../state/runner.ts';
import { useStore } from '../state/store.ts';
import { IconButton, NumberField, Segmented } from './common.tsx';
import { randomTeam } from './example.ts';
import { seconds } from './format.ts';
import { Icon } from './icons.tsx';

/** Stage, seed and the buttons that start a fight. */
export function EditBar() {
  const { t } = useLang();
  const { data, scenario, edit, seed, setSeed, fight, startSeries, side } = useStore();
  const ready = scenario.teams.every((x) => x.units.length);
  const busy = scenario.teams.some((x) => x.units.length || x.augments.length);
  return (
    <div className="control-bar">
      <div className="control-group">
        <label className="field">
          <span>{t('stage')}</span>
          <span className="stage-fields">
            <select
              aria-label={t('stage')}
              value={scenario.stage}
              onChange={(e) =>
                edit((s) => {
                  s.stage = Number(e.target.value);
                })
              }
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            –
            <select
              aria-label={`${t('stage')} 2`}
              value={scenario.round}
              onChange={(e) =>
                edit((s) => {
                  s.round = Number(e.target.value);
                })
              }
            >
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </span>
        </label>
        <div className="field" title={t('seedHint')}>
          <span>{t('seed')}</span>
          <NumberField
            optional
            label={t('seed')}
            value={seed ?? undefined}
            placeholder={t('random')}
            min={0}
            max={2_147_483_647}
            onChange={(v) => setSeed(v === undefined ? null : Math.round(v))}
          />
        </div>
      </div>
      <div className="control-group tools">
        <IconButton
          icon="refresh"
          label={`${side ? t('enemy') : t('you')} · ${t('randomBoard')}`}
          onClick={() => data && edit((s) => randomTeam(data, s, side))}
        />
        <IconButton
          icon="swap"
          label={t('swapSides')}
          disabled={!busy}
          onClick={() =>
            edit((s) => {
              s.teams.reverse();
            })
          }
        />
        <IconButton
          icon="copy"
          label={t('mirror')}
          disabled={!scenario.teams[0].units.length}
          onClick={() => edit(mirrorTeam)}
        />
        <ClearButton side={side} />
      </div>
      <div className="control-group actions">
        <button type="button" className="button" disabled={!ready} onClick={() => startSeries(100)}>
          {t('simulate', { n: 100 })}
        </button>
        <button type="button" className="button primary big" disabled={!ready} onClick={() => fight()}>
          <Icon name="play" />
          {t('fight')}
        </button>
      </div>
    </div>
  );
}

function ClearButton({ side }: { side: Side }) {
  const { t } = useLang();
  const { scenario, edit, select } = useStore();
  const team = scenario.teams[side];
  return (
    <IconButton
      icon="trash"
      label={`${t('clearSide')} · ${side ? t('enemy') : t('you')}`}
      disabled={!team.units.length && !team.augments.length}
      onClick={() => {
        edit((s) => {
          const x = s.teams[side];
          x.units = [];
          x.augments = [];
          x.params = {};
          x.traitBonus = {};
        });
        select(null);
      }}
    />
  );
}

/** Playback controls and the result of the fight. */
export function ReplayBar({ watched }: { watched: Watched }) {
  const { t } = useLang();
  const { setMode, editMoment, fight } = useStore();
  const { t: now, end, playing, speed, toggle, seek, setSpeed, pause } = usePlayer();
  const { result } = watched;
  const step = 1 / RULES.tickRate;
  const jump = (d: number) => {
    pause();
    seek(now + d);
  };
  const over = now >= end;
  const winner = result.winner < 0 ? t('draw') : result.winner ? t('enemyWins') : t('youWin');
  const loser = result.winner === 0 ? 1 : 0;
  return (
    <div className="control-bar replay-bar">
      <Timeline watched={watched} />
      <div className="control-group">
        <IconButton icon="restart" label={t('restart')} onClick={() => seek(0)} />
        <IconButton icon="stepBack" label={t('stepBack')} onClick={() => jump(-step * 3)} />
        <IconButton
          icon={playing ? 'pause' : 'play'}
          className="play-button"
          label={playing ? t('pause') : t('play')}
          onClick={toggle}
        />
        <IconButton icon="stepForward" label={t('stepForward')} onClick={() => jump(step * 3)} />
        <output className="clock" aria-live="off">
          {seconds(now)}
          <span className="muted"> / {t('seconds', { n: seconds(end) })}</span>
        </output>
        <Segmented
          className="speed"
          label={t('speed')}
          value={speed}
          onChange={setSpeed}
          options={SPEEDS.map((x) => ({ value: x, label: `${x}×` }))}
        />
      </div>
      <p
        className={`verdict ${over ? 'show' : ''} ${result.winner < 0 ? 'draw' : `team-${result.winner}`}`}
        aria-live="polite"
      >
        {over && (
          <>
            <strong>{winner}</strong>
            <span>
              {result.winner >= 0
                ? `${t('survivors', { n: result.survivors[result.winner as Side] })} · ${
                    loser ? t('enemy') : t('you')
                  } ${t('playerDamage', { n: result.playerDamage[loser] })}`
                : t('playerDamage', { n: result.playerDamage[0] })}
            </span>
          </>
        )}
      </p>
      <div className="control-group actions">
        <span className="seed-note muted" title={t('seedHint')}>
          {t('seed')} {watched.seed}
        </span>
        <button type="button" className="button" title={t('loadMomentHint')} onClick={editMoment}>
          <Icon name="edit" />
          {t('loadMoment')}
        </button>
        <button type="button" className="button" onClick={() => setMode('edit')}>
          {t('backToEditor')}
        </button>
        <button type="button" className="button primary" onClick={() => fight()}>
          {t('fightAgain')}
        </button>
      </div>
    </div>
  );
}

/** Scrubber with a mark for every fallen champion. */
function Timeline({ watched }: { watched: Watched }) {
  const { t } = useLang();
  const { t: now, end, seek, playing, toggle } = usePlayer();
  const [resume, setResume] = useState(false);
  const { events, units } = watched.replay;
  const deaths = useMemo(
    () => events.filter((e) => e.k === 'death').map((e, i) => ({ key: i, t: e.t, team: units[e.d]!.team })),
    [events, units],
  );
  const at = (x: number) => `${end ? (100 * x) / end : 0}%`;
  return (
    <div className="timeline">
      <div className="timeline-track" aria-hidden="true">
        <i className="played" style={{ width: at(now) }} />
        {end > RULES.overtimeAt && (
          <i className="overtime" style={{ left: at(RULES.overtimeAt) }} title={t('overtime')} />
        )}
        {deaths.map((d) => (
          <i key={d.key} className={`death team-${d.team}`} style={{ left: at(d.t) }} />
        ))}
      </div>
      <input
        type="range"
        aria-label={t('timeline')}
        min={0}
        max={end || 1}
        step={0.01}
        value={now}
        onPointerDown={() => {
          setResume(playing);
          if (playing) toggle();
        }}
        onPointerUp={() => {
          if (resume && usePlayer.getState().t < end) toggle();
          setResume(false);
        }}
        onChange={(e) => seek(Number(e.target.value))}
      />
    </div>
  );
}
