import { formatNumber } from '../data/text.ts';
import type { ItemStats } from '../data/types.ts';
import type { Bonus } from '../engine/stats.ts';
import type { MessageKey } from '../i18n/messages.ts';

/** Attributes a player can read and type in, with how the game writes them. */
export type StatField = keyof ItemStats & keyof (Bonus & { mana: number });

/** `percent` is a fraction shown as a percentage, `hundred` one shown as points (ability power). */
type Unit = 'flat' | 'percent' | 'hundred';
export const STAT_UNITS: Record<StatField, Unit> = {
  hp: 'flat',
  hpPct: 'percent',
  ad: 'percent',
  ap: 'hundred',
  as: 'percent',
  armor: 'flat',
  mr: 'flat',
  crit: 'percent',
  critDmg: 'percent',
  amp: 'percent',
  dur: 'percent',
  vamp: 'percent',
  regen: 'flat',
  mana: 'flat',
};
export const STAT_LABELS: Record<StatField, MessageKey> = {
  hp: 'hp',
  hpPct: 'hpPct',
  ad: 'ad',
  ap: 'ap',
  as: 'as',
  armor: 'armor',
  mr: 'mr',
  crit: 'crit',
  critDmg: 'critDmg',
  amp: 'amp',
  dur: 'dur',
  vamp: 'vamp',
  regen: 'regen',
  mana: 'mana',
};
export const STAT_FIELDS = Object.keys(STAT_UNITS) as StatField[];

export const percent = (x: number, digits = 0): string => `${formatNumber(x * 100, digits)}%`;

export function formatStat(key: StatField, value: number): string {
  const unit = STAT_UNITS[key];
  const text = unit === 'percent' ? percent(value, 1) : formatNumber(unit === 'hundred' ? value * 100 : value, 1);
  return value >= 0 ? `+${text}` : text;
}

/** Whole numbers with thousands separators. */
export const whole = (x: number): string => Math.round(x).toLocaleString('en-US');

/** `12.4` seconds, with one decimal so that numbers do not jump around. */
export const seconds = (t: number): string => t.toFixed(1);
