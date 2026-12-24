import type { Calcs } from '../data/types.ts';

/** Live numbers a formula can scale with. */
export interface CalcSource {
  star: number;
  /** Value of a stat by its name in the data, or undefined when it is not a stat. */
  scaling(name: string): number | undefined;
  /** Values only the running game knows, by formula name. */
  runtime(calc: string): number;
}

/**
 * Evaluates a formula the way the game does: additive terms first, then multipliers and
 * divisors. An override replaces everything else.
 */
export function evalCalc(calcs: Calcs, name: string, src: CalcSource, depth = 0): number {
  const terms = calcs[name];
  if (!terms || depth > 8) return 0;
  const star = Math.max(0, Math.min(3, src.star - 1));
  let add = 0;
  let mul = 1;
  let div = 1;
  let final = 0;
  let override: number | null = null;
  for (const t of terms) {
    let v: number;
    if (t.runtime) v = src.runtime(name);
    else if (t.by === undefined) v = t.k?.[star] ?? 0;
    else {
      const stat = src.scaling(t.by) ?? evalCalc(calcs, t.by, src, depth + 1);
      v = (stat + (t.pre?.[star] ?? 0)) * (t.k?.[star] ?? 1) + (t.post?.[star] ?? 0);
    }
    if (t.op === 'add') add += v;
    else if (t.op === 'multiply') mul *= v;
    else if (t.op === 'divide') div *= v || 1;
    else if (t.op === 'override') override = v;
    else final += v;
  }
  return override ?? (add * mul) / div + final;
}
