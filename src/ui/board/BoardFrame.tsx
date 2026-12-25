import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { CELLS, pointOf, rowOf } from '../../engine/hex.ts';
import { BOARD, boardPoint, setBoardElement } from '../drag.ts';

/** Corners of a pointy-top hexagon that is `w` wide. */
export function hexPoints(cx: number, cy: number, w: number): string {
  const r = w / Math.sqrt(3);
  return [0, 1, 2, 3, 4, 5]
    .map((i) => {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      return `${(cx + r * Math.cos(a)).toFixed(3)},${(cy + r * Math.sin(a)).toFixed(3)}`;
    })
    .join(' ');
}

const HEXES = Array.from({ length: CELLS }, (_, c) => {
  const p = boardPoint(pointOf(c));
  return { cell: c, side: rowOf(c) >= 4 ? 0 : 1, points: hexPoints(p.x, p.y, 0.95) };
});

/** The hexes of one side. Its front row is where it is on the whole board. */
export function HalfGrid({ side }: { side: 0 | 1 }) {
  const top = side ? 0 : BOARD.height - BOARD.half;
  return (
    <svg viewBox={`0 ${top.toFixed(4)} ${BOARD.width} ${BOARD.half.toFixed(4)}`} aria-hidden="true">
      {HEXES.filter((h) => h.side === side).map((h) => (
        <polygon key={h.cell} points={h.points} className={`hex side-${side}`} />
      ))}
    </svg>
  );
}

/** The empty arena. Everything on it is positioned in hex widths through the `--u` CSS variable. */
export function BoardFrame(props: {
  children: ReactNode;
  over?: number | null;
  spot?: number | null;
  onCell?: (cell: number) => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    setBoardElement(ref.current);
    return () => setBoardElement(null);
  }, []);
  const { onCell } = props;
  return (
    <div className={`board ${props.className ?? ''}`} ref={ref}>
      <svg viewBox={`0 0 ${BOARD.width} ${BOARD.height.toFixed(4)}`} aria-hidden="true">
        {HEXES.map((h) => (
          <polygon
            key={h.cell}
            points={h.points}
            className={`hex side-${h.side} ${h.cell === props.over ? 'over' : ''} ${h.cell === props.spot ? 'spot' : ''}`}
            {...(onCell ? { onClick: () => onCell(h.cell) } : {})}
          />
        ))}
      </svg>
      {props.children}
    </div>
  );
}
