import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Loc } from '../src/data/types.ts';
import { AUGMENTS } from '../src/engine/effects/augments.ts';
import { ITEMS } from '../src/engine/effects/items.ts';
import { TRAITS } from '../src/engine/effects/traits.ts';
import { KITS } from '../src/engine/kits/index.ts';
import { ACCURACY, CREDITS, DISCLAIMER, HOW_TO, SHORTCUTS } from '../src/i18n/about.ts';
import { MESSAGES, STATUS_NAMES } from '../src/i18n/messages.ts';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const CHINESE = /[\u4e00-\u9fff]/;

describe('interface texts', () => {
  it('exist in both languages with the same placeholders', () => {
    for (const [key, text] of Object.entries(MESSAGES)) {
      expect(text.en, key).toBeTruthy();
      expect(text.zh, key).toBeTruthy();
      expect(placeholders(text.zh), key).toEqual(placeholders(text.en));
    }
  });

  it('are all in use', () => {
    const src = new URL('../src/', import.meta.url);
    const code = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('messages.ts'))
      .map((f) => readFileSync(new URL(f.replaceAll('\\', '/'), src), 'utf8'))
      .join('\n');
    expect(Object.keys(MESSAGES).filter((k) => !new RegExp(`['"\`]${k}['"\`]`).test(code))).toEqual([]);
  });

  it('do not mix languages in longer passages', () => {
    const texts: Loc[] = [
      ...Object.values(STATUS_NAMES),
      ...HOW_TO,
      ...ACCURACY,
      DISCLAIMER,
      ...SHORTCUTS.map((x) => x.text),
      ...CREDITS.map((x) => x.text),
    ];
    for (const kits of [KITS, ITEMS, TRAITS, AUGMENTS]) {
      for (const x of Object.values(kits)) {
        for (const p of x.params ?? []) {
          texts.push(p.label, ...(p.hint ? [p.hint] : []));
        }
      }
    }
    for (const t of texts) {
      expect(t.en).toBeTruthy();
      expect(CHINESE.test(t.en), t.en).toBe(false);
      expect(CHINESE.test(t.zh), t.zh).toBe(true);
    }
  });
});
