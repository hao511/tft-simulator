import type { CSSProperties, ReactNode } from 'react';
import { memo } from 'react';
import type { GameData, UnitDef } from '../../data/types.ts';
import { costClass, ItemArt, Stars, UnitArt } from '../common.tsx';
import { boardPoint } from '../drag.ts';

/** Place of an element whose center is at `x`, `y` (hex widths, engine coordinates). */
export const placeAt = (x: number, y: number): CSSProperties => {
  const p = boardPoint({ x, y });
  return { transform: `translate(calc(var(--u) * ${p.x.toFixed(3)}), calc(var(--u) * ${p.y.toFixed(3)}))` };
};

/** Portrait, star level and items: the part of a champion that rarely changes. */
export const Portrait = memo(function Portrait(props: {
  data: GameData;
  def: UnitDef;
  star: number;
  items: readonly string[];
}) {
  const { data, def } = props;
  return (
    <>
      <span className={`token-hex ${costClass(def.cost)}`}>
        <span className="token-art">
          <UnitArt data={data} def={def} />
        </span>
      </span>
      <Stars n={props.star} />
      {props.items.length > 0 && (
        <span className="token-items">
          {props.items.map((id, i) => {
            const item = data.items.find((x) => x.id === id);
            // biome-ignore lint/suspicious/noArrayIndexKey: the same item can be held twice
            return item ? <ItemArt key={i} data={data} item={item} /> : null;
          })}
        </span>
      )}
    </>
  );
});

/** Health with shield, and mana. Values are shares of the bar. */
export function Bars(props: { hp: number; shield: number; mana: number | null; ticks: number; children?: ReactNode }) {
  const total = Math.max(1, props.hp + props.shield);
  return (
    <span className="bars">
      <span className="bar-hp" style={{ '--ticks': props.ticks } as CSSProperties}>
        <i className="fill" style={{ width: `${(100 * props.hp) / total}%` }} />
        <i className="fill-shield" style={{ width: `${(100 * props.shield) / total}%` }} />
      </span>
      {props.mana !== null && (
        <span className="bar-mana">
          <i className="fill" style={{ width: `${100 * props.mana}%` }} />
        </span>
      )}
    </span>
  );
}
