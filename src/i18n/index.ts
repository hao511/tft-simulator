import type { Loc } from '../data/types.ts';
import { useStore } from '../state/store.ts';
import { MESSAGES, type MessageKey } from './messages.ts';

export type Lang = 'zh' | 'en';
export type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export function translate(lang: Lang, key: MessageKey, values?: Record<string, string | number>): string {
  const text = MESSAGES[key][lang];
  return values ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m)) : text;
}

/** Picks the current language, falling back to the other one when a translation is missing. */
export const pick = (lang: Lang, text: Loc | undefined): string =>
  text ? text[lang] || text[lang === 'zh' ? 'en' : 'zh'] : '';

export function useLang(): { lang: Lang; t: Translate; loc: (text: Loc | undefined) => string } {
  const lang = useStore((s) => s.lang);
  return {
    lang,
    t: (key, values) => translate(lang, key, values),
    loc: (text) => pick(lang, text),
  };
}
