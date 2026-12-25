import { useState } from 'react';
import type { GameData } from '../data/types.ts';
import { type Found, PLAN, type Placement, type Share, triesOf } from '../engine/finder.ts';
import { boardCell, pointOf } from '../engine/hex.ts';
import { margin } from '../engine/results.ts';
import type { TeamSetup } from '../engine/scenario.ts';
import { useLang } from '../i18n/index.ts';
import { type Side, sameButPositions } from '../state/edit.ts';
import { useStore } from '../state/store.ts';
import { HalfGrid } from './board/BoardFrame.tsx';
import { Portrait, placeAt } from './board/Token.tsx';
import { Segmented } from './common.tsx';
import { BOARD } from './drag.ts';
import { Dialog } from './overlays.tsx';

const percent = ({ wins, n }: Share): number => Math.round((100 * wins) / n);
/** Both win rates in one number, for comparing placements. */
const overall = ({ same, moved }: Found): number => (percent(same) + percent(moved)) / 2;
/** Smaller differences, in points, are within what the simulator can get wrong. */
const CLEAR = 20;

/** Looks for a better placement of one side and lists what it found. */
export function PositionsDialog({ data }: { data: GameData }) {
  const { t } = useLang();
  const { scenario, finder, startFinder, applyPlacement, stop, setDialog } = useStore();
  const [side, setSide] = useState<Side>(finder?.side ?? 0);
  // What was found before the boards changed says nothing about them now.
  const search = finder?.side === side && sameButPositions(finder.scenario, scenario, side) ? finder : null;
  const running = search?.running ?? false;
  const result = search?.result;
  const team = scenario.teams[side];
  const close = () => {
    if (finder?.running) stop();
    setDialog(null);
  };
  const card = (title: string, found: Found) => (
    <Suggestion
      key={title}
      data={data}
      title={title}
      found={found}
      team={team}
      side={side}
      onUse={() => {
        applyPlacement(found.placement);
        setDialog(null);
      }}
    />
  );
  return (
    <Dialog title={t('findPositions')} onClose={close}>
      <p>{t('findWhat', { n: triesOf() })}</p>
      <div className="positions-run">
        <Segmented
          label={`${t('you')} / ${t('enemy')}`}
          value={side}
          onChange={setSide}
          options={([0, 1] as const).map((x) => ({ value: x, label: x ? t('enemy') : t('you'), disabled: running }))}
        />
        {running && <progress value={search?.progress} max={1} aria-label={t('findRunning')} />}
        <button
          type="button"
          className={`button ${running || result ? '' : 'primary'}`}
          onClick={running ? stop : () => startFinder(side)}
        >
          {running ? t('cancel') : result ? t('findAgain') : t('findStart')}
        </button>
      </div>
      {result && (
        <>
          {!result.found.some((x) => overall(x) - overall(result.before) >= CLEAR) && (
            <p className="hint warn">{t('findNothing')}</p>
          )}
          <ul className="placements">
            {card(t('placementBefore'), result.before)}
            {result.found.map((x, i) => card(t('placementFound', { n: i + 1 }), x))}
          </ul>
          <p className="hint">{t('findLimits', { n: PLAN.final, m: Math.round(margin(0.5, PLAN.final)) })}</p>
        </>
      )}
    </Dialog>
  );
}

function Suggestion(props: {
  data: GameData;
  title: string;
  found: Found;
  team: TeamSetup;
  side: Side;
  onUse: () => void;
}) {
  const { t } = useLang();
  const { title, found, team } = props;
  const used = team.units.every((u, i) => u.row === found.placement[i]?.row && u.col === found.placement[i].col);
  return (
    <li className="placement">
      <header>
        <h3>{title}</h3>
        {used ? (
          <span className="muted">{t('placementNow')}</span>
        ) : (
          <button type="button" className="button" onClick={props.onUse}>
            {t('placementUse')}
          </button>
        )}
      </header>
      <HalfBoard data={props.data} team={team} side={props.side} placement={found.placement} />
      <dl>
        <div>
          <dt>{t('otherStays')}</dt>
          <dd>{percent(found.same)}%</dd>
        </div>
        <div>
          <dt>{t('otherMoves')}</dt>
          <dd>{percent(found.moved)}%</dd>
        </div>
      </dl>
    </li>
  );
}

/** Small picture of a team on its half, seen like on the large board. */
function HalfBoard(props: { data: GameData; team: TeamSetup; side: Side; placement: Placement }) {
  const { data, team, side } = props;
  const top = side ? 0 : BOARD.height - BOARD.half;
  return (
    <div className="board half" aria-hidden="true">
      <HalfGrid side={side} />
      {team.units.map((u, i) => {
        const def = data.units.find((x) => x.id === u.id);
        const at = props.placement[i];
        if (!def || !at || at.row < 0) return null;
        const p = pointOf(boardCell(side, at.row, at.col));
        return (
          <span key={u.uid} className="token" style={placeAt(p.x, p.y - top)}>
            <Portrait data={data} def={def} star={u.star} items={u.items} />
          </span>
        );
      })}
    </div>
  );
}
