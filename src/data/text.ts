import type { FooterLine, Loc } from './types.ts';

/**
 * Descriptions in the game data contain markup: references to tunables and formulas, icons and
 * styles. This module turns them into a flat list of tokens that the UI renders, the fallback
 * interpreter reads and the command line prints.
 */
export type Format = 'plain' | 'percent' | 'percentMinusOne' | 'invertedPercent' | 'minusOne';

export interface TextToken {
  t: 'text';
  v: string;
  style: string;
}
export interface ValueToken {
  /** `row` is a tunable, `calc` a formula, `attr` a live attribute such as a stack counter. */
  t: 'row' | 'calc' | 'attr';
  id: string;
  format: Format;
  icons: string[];
  style: string;
  /** Fixed key instead of the current star, tier or stage. */
  column?: number;
  precision?: number;
  parens: boolean;
}
export interface IconToken {
  t: 'icon';
  id: string;
}
export interface BreakToken {
  t: 'break';
}
export type Token = TextToken | ValueToken | IconToken | BreakToken;

const FORMATS: Record<string, Format> = {
  percent: 'percent',
  p: 'percent',
  percentminusone: 'percentMinusOne',
  invertedpercent: 'invertedPercent',
  minus1: 'minusOne',
};

/** Attributes of a tag. Their names are not spelled consistently, so they come back in lower case. */
export const attributes = (s: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([A-Za-z]+)="([^"]*)"/g)) out[m[1]!.toLowerCase()] = m[2]!;
  return out;
};
const icons = (s: string | undefined): string[] =>
  (s ?? '')
    .split(',')
    .map((x) =>
      x
        .trim()
        .replace(/^icon\./i, '')
        .toLowerCase(),
    )
    .filter(Boolean);
const styleName = (s: string): string => s.replace(/^color/, '').toLowerCase();

/** Style of passages that are not shown at all. */
const HIDDEN = 'hide';

const cache = new Map<string, Token[]>();

export function tokenize(source: string): Token[] {
  const known = cache.get(source);
  if (known) return known;
  const out: Token[] = [];
  const styles: string[] = [];
  const hidden = () => styles.includes(HIDDEN);
  const text = (v: string) => {
    if (hidden()) return;
    const parts = v.split(/\r?\n|<br\s*\/?>/i);
    parts.forEach((p, i) => {
      if (i > 0) out.push({ t: 'break' });
      if (p) out.push({ t: 'text', v: p, style: styles[styles.length - 1] ?? '' });
    });
  };
  const re = /<(\/?)([A-Za-z0-9_.]*)([^>]*?)(\/?)>/g;
  let last = 0;
  for (const m of source.matchAll(re)) {
    if (m.index > last) text(source.slice(last, m.index));
    last = m.index + m[0].length;
    const [, close, name, rest, self] = m;
    if (close) {
      styles.pop();
      continue;
    }
    const a = attributes(rest!);
    if (self && hidden()) continue;
    if (name === 'TFTCurveTable' || name === 'TFTAttribute') {
      const ref = a.attributeid ?? '';
      const [group, id] = ref.includes('.') ? (ref.split('.') as [string, string]) : ['', ref];
      out.push({
        t: name === 'TFTCurveTable' ? 'row' : group === 'TFTCalculationAttributes' ? 'calc' : 'attr',
        id: name === 'TFTCurveTable' ? (a.row ?? '') : id,
        format: FORMATS[(a.format ?? '').toLowerCase()] ?? 'plain',
        icons: icons(a.icon),
        style: a.style ? styleName(a.style) : (styles[styles.length - 1] ?? ''),
        parens: (a.parens ?? '').toLowerCase() === 'true',
        ...(a.column ? { column: Number(a.column) } : {}),
        ...(a.precision ? { precision: Number(a.precision) } : {}),
      });
    } else if (name === 'img') {
      for (const id of icons(a.id)) out.push({ t: 'icon', id });
    } else if (name === 'br') {
      out.push({ t: 'break' });
    } else if (!self) {
      // Some passages exist twice, for an active and an inactive upgrade. The latter is the neutral one.
      const conditional = name === 'TFTConditionalStyle';
      styles.push(conditional ? styleName(a.inactivestyle ?? styles[styles.length - 1] ?? '') : styleName(name!));
    }
  }
  if (last < source.length) text(source.slice(last));
  cache.set(source, out);
  return out;
}

export function applyFormat(value: number, format: Format): { value: number; percent: boolean } {
  switch (format) {
    case 'percent':
      return { value: value * 100, percent: true };
    case 'percentMinusOne':
      return { value: (value - 1) * 100, percent: true };
    case 'invertedPercent':
      return { value: (1 - value) * 100, percent: true };
    case 'minusOne':
      return { value: value - 1, percent: false };
    default:
      return { value, percent: false };
  }
}

/** Short readable number: no trailing zeros, at most `digits` decimals. */
export function formatNumber(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '∞';
  const d = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? Math.min(1, digits) : digits;
  return String(Number(v.toFixed(d)));
}

/** Description with placeholders: `{row}`, `[formula]` and `(icon)`. */
export function plainText(source: string): string {
  return tokenize(source)
    .map((x) => {
      switch (x.t) {
        case 'text':
          return x.v;
        case 'row':
          return `{${x.id}}`;
        case 'icon':
          return `(${x.id})`;
        case 'break':
          return '\n';
        default:
          return `[${x.id}]`;
      }
    })
    .join('');
}

/**
 * Some lines below an ability only name a value, such as "Stun Duration". The game lists the value of every line
 * for all star levels, so these get it as well, written like in the description.
 */
export function withValue(line: FooterLine, desc: string): Loc {
  if (!line.row || tokenize(line.en).some((x) => x.t !== 'text' && x.t !== 'icon')) return line;
  const same = tokenize(desc).find((x) => x.t === 'row' && x.id === line.row) as ValueToken | undefined;
  const value = `<TFTCurveTable row="${line.row}"${same?.format === 'percent' ? ' format="percent"' : ''}/>`;
  return { en: `${line.en}: ${value}`, zh: `${line.zh}：${value}` };
}
