import { Fragment, type ReactNode } from 'react';
import { findRow, rowAt } from '../data/curves.ts';
import { applyFormat, formatNumber, tokenize, type ValueToken } from '../data/text.ts';
import type { AbilityDef, AugmentDef, ItemDef, Loc, Row, Rows, TraitDef, UnitDef } from '../data/types.ts';
import { type CalcSource, evalCalc } from '../engine/calc.ts';
import type { Unit } from '../engine/unit.ts';
import { useLang } from '../i18n/index.ts';
import { GameIcon, hasIcon } from './icons.tsx';

/** Finds the value of a placeholder. One entry, or one per star level when it depends on it. */
export type Resolve = (token: ValueToken) => number[] | null;

function show(values: number[], token: ValueToken): string {
  const parts = values.map((v) => {
    const x = applyFormat(v, token.format);
    return { ...x, text: formatNumber(x.value, token.precision ?? (Math.abs(x.value) < 10 ? 2 : 0)) };
  });
  const same = parts.every((p) => p.text === parts[0]!.text);
  const text = (same ? parts.slice(0, 1) : parts).map((p) => p.text).join('/');
  const full = parts[0]?.percent ? `${text}%` : text;
  return token.parens ? `(${full})` : full;
}

/** Rich text from the game's descriptions, with values filled in. */
export function Describe({ text, resolve, className }: { text: Loc; resolve: Resolve; className?: string }) {
  const { loc } = useLang();
  const out: ReactNode[] = [];
  let breaks = 0;
  tokenize(loc(text)).forEach((x, i) => {
    const key = i;
    if (x.t === 'break') {
      // At most one empty line in a row, none at the top.
      if (out.length && breaks < 2) out.push(<br key={key} />);
      breaks++;
      return;
    }
    if (x.t === 'text' && !x.v.trim() && breaks) return;
    breaks = 0;
    if (x.t === 'text') {
      out.push(
        x.style ? (
          <span key={key} className={`tx-${x.style}`}>
            {x.v}
          </span>
        ) : (
          <Fragment key={key}>{x.v}</Fragment>
        ),
      );
    } else if (x.t === 'icon') {
      out.push(<GameIcon key={key} id={x.id} />);
    } else {
      const values = resolve(x);
      out.push(
        <b key={key} className={`val tx-${x.style || 'stat'}`} title={values ? undefined : x.id}>
          {values ? show(values, x) : '–'}
          {x.icons.filter(hasIcon).map((id) => (
            <GameIcon key={id} id={id} />
          ))}
        </b>,
      );
    }
  });
  return <div className={`describe ${className ?? ''}`}>{out}</div>;
}

// ---- where values come from ------------------------------------------------------------------

const STARS = [1, 2, 3];

/** A champion without items or traits at a given star level. */
const plain = (def: UnitDef, star: number): CalcSource => ({
  star,
  scaling(name) {
    switch (name) {
      case 'AbilityPower':
      case 'AttackDamage':
        return 1;
      case 'HealthMax':
      case 'Health':
        return def.stats.hp[star - 1]!;
      case 'Armor':
        return def.stats.armor;
      case 'MagicResist':
        return def.stats.mr;
      case 'AttackSpeed':
        return def.stats.as;
      case 'Stack':
      case 'Stack2':
      case 'Gold':
      case 'Level':
      case 'ManaPerAttack':
        return 0;
      default:
        return undefined;
    }
  },
  runtime: () => 0,
});

/** Values for all star levels, as shown in lists. */
export function abilityResolver(def: UnitDef, ability: AbilityDef = def.ability): Resolve {
  return (x) => {
    if (x.t === 'row') {
      const row = findRow(ability.rows, x.id);
      if (row === undefined) return null;
      return x.column ? [rowAt(row, x.column)] : STARS.map((s) => rowAt(row, s));
    }
    if (x.t === 'calc' && ability.calcs[x.id]) return STARS.map((s) => evalCalc(ability.calcs, x.id, plain(def, s)));
    return null;
  };
}

/** Values of a champion on the board, with everything that currently affects it. */
export function unitResolver(u: Unit): Resolve {
  const { rows, calcs } = u.ability;
  return (x) => {
    if (x.t === 'row') {
      const row = findRow(rows, x.id);
      return row === undefined ? null : [rowAt(row, x.column ?? u.star)];
    }
    if (x.t === 'calc') return calcs[x.id] ? [evalCalc(calcs, x.id, u)] : null;
    return x.id === 'Stack' ? [u.stack] : x.id === 'Stack2' ? [u.stack2] : null;
  };
}

const fromRows =
  (rows: Rows, read: (row: Row, x: ValueToken) => number): Resolve =>
  (x) => {
    const row = x.t === 'row' ? findRow(rows, x.id) : undefined;
    return row === undefined ? null : [read(row, x)];
  };

export const itemResolver = (item: ItemDef, stage: number): Resolve =>
  fromRows(item.rows, (row, x) => rowAt(row, x.column ?? stage));
export const augmentResolver = (a: AugmentDef, stage: number): Resolve =>
  fromRows(a.rows, (row, x) => rowAt(row, x.column ?? stage));
export const traitResolver = (t: TraitDef, tier: number): Resolve =>
  fromRows(t.rows, (row, x) => rowAt(row, x.column ?? Math.max(1, tier), 'linear'));
