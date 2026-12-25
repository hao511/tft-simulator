import type { KeyboardEvent } from 'react';
import type { GameData } from '../../data/types.ts';
import { boardCell, pointOf } from '../../engine/hex.ts';
import { useLang } from '../../i18n/index.ts';
import { compsFor } from '../../state/comps.ts';
import { removeUnit } from '../../state/edit.ts';
import type { Preview } from '../../state/preview.ts';
import { useStore } from '../../state/store.ts';
import { cellOf, nudge, press, spotOf, useDrag } from '../drag.ts';
import { exampleScenario } from '../example.ts';
import { tip } from '../tip.tsx';
import { UnitTip } from '../tips.tsx';
import { BoardFrame } from './BoardFrame.tsx';
import { Bars, Portrait, placeAt } from './Token.tsx';

/** The board while it is being set up. */
export function EditBoard({ data, preview }: { data: GameData; preview: Preview }) {
  const { t, loc } = useLang();
  const { comps, scenario, selected, spot, select, setSpot, setTab, edit, replaceScenario } = useStore();
  const over = useDrag((s) => s.over);
  const dragged = useDrag((s) => (s.payload?.kind === 'unit' ? s.payload.uid : null));
  const empty = scenario.teams.every((x) => !x.units.length);

  const onKey = (e: KeyboardEvent, uid: string) => {
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (step) {
      e.preventDefault();
      nudge(uid, step[0]!, step[1]!);
    }
  };

  return (
    <BoardFrame
      over={over}
      spot={spot ? cellOf(spot) : null}
      onCell={(cell) => {
        const next = spotOf(cell);
        if (spot && cellOf(spot) === cell) return setSpot(null);
        setSpot(next);
        if (useStore.getState().tab === 'details') setTab('champions');
      }}
    >
      {spot && <span className="spot-mark" style={placeAt(...xy(cellOf(spot)))} aria-hidden="true" />}
      {preview.extras.map((u) => (
        <div
          key={`extra-${u.id}`}
          className={`token ghost team-${u.team.id}`}
          style={placeAt(...xy(u.startCell))}
          {...tip(() => (
            <>
              <p className="tip-lead">{t('autoAdded')}</p>
              <UnitTip data={data} def={u.def} unit={u} />
            </>
          ))}
        >
          <Portrait data={data} def={u.def} star={u.star} items={u.items} />
        </div>
      ))}
      {([1, 0] as const).flatMap((side) =>
        preview.resolved[side].map((r) => {
          const { uid, row, col, star, items, hpPct, mana } = r.setup;
          const live = preview.units.get(uid);
          const custom = hpPct !== undefined || mana !== undefined;
          return (
            <button
              key={uid}
              type="button"
              className={`token team-${side} ${uid === selected ? 'selected' : ''} ${uid === dragged ? 'moving' : ''}`}
              style={placeAt(...xy(boardCell(side, row, col)))}
              aria-label={`${side ? t('enemy') : t('you')}: ${loc(r.def.name)} ${star}★`}
              aria-pressed={uid === selected}
              {...tip(() => <UnitTip data={data} def={r.def} unit={live} variant={r.variant} />)}
              onPointerDown={(e) => press(e, { kind: 'unit', uid })}
              onClick={() => select(uid === selected ? null : uid)}
              onContextMenu={(e) => {
                e.preventDefault();
                edit((s) => removeUnit(s, uid));
                if (uid === selected) select(null);
              }}
              onKeyDown={(e) => onKey(e, uid)}
            >
              <Portrait data={data} def={r.def} star={star} items={items} />
              {custom && live && (
                <Bars
                  hp={live.hp / live.maxHp}
                  shield={0}
                  mana={live.maxMana ? Math.min(1, live.mana / live.maxMana) : null}
                  ticks={live.maxHp / 300}
                />
              )}
            </button>
          );
        }),
      )}
      {empty && (
        <div className="board-hint">
          <p>{t('emptyBoard')}</p>
          <button
            type="button"
            className="button"
            onClick={() => replaceScenario(exampleScenario(data, compsFor(comps, data), scenario))}
          >
            {t('tryExample')}
          </button>
        </div>
      )}
    </BoardFrame>
  );
}

const xy = (cell: number): [number, number] => {
  const p = pointOf(cell);
  return [p.x, p.y];
};
