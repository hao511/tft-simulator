import {
  applyOverrides,
  carryOver,
  type OverrideFile,
  reconcileTexts,
  reconcileWithDakgg,
  repairTraits,
} from './hotfix.ts';
import { normalize } from './normalize.ts';
import { detectSet, SOURCES } from './sources.ts';
import type { GameData, Hotfix } from './types.ts';

/**
 * Builds `GameData` straight from the public sources. The update script and the browser share
 * this, so an open tab can pick up a new patch before the repository does.
 */

// biome-ignore lint/suspicious/noExplicitAny: raw third-party JSON
type Raw = any;

export interface Fetched {
  body: Raw;
  /** `Last-Modified` of the response. */
  modified: string;
}
/** Resolves to null when an optional resource is missing. */
export type GetJson = (url: string, optional?: boolean) => Promise<Fetched | null>;

export interface LiveResult {
  set: number;
  data: GameData;
  /** The same patch without mid-patch balance changes. */
  launch: GameData;
  modified: string;
  pbe: { data: GameData; modified: string } | null;
  log: string[];
}

export interface LiveOptions {
  overrides?: OverrideFile;
  /** Also load the preview of the next patch. */
  pbe?: boolean;
}

export async function fetchLive(getJson: GetJson, o: LiveOptions = {}): Promise<LiveResult> {
  const log: string[] = [];
  const versions = (await getJson(SOURCES.ddragonVersions))!.body as string[];
  const ddragonVersion = versions[0]!;
  const [champions, traits, items, augments] = await Promise.all(
    ['tft-champion', 'tft-trait', 'tft-item', 'tft-augments'].map(
      async (f) => (await getJson(SOURCES.ddragon(ddragonVersion, f), true))?.body,
    ),
  );
  const set = detectSet(Object.keys(champions?.data ?? {}));
  if (!set) throw new Error('Could not tell which set is live');
  log.push(`Data Dragon ${ddragonVersion}, set ${set}`);

  const load = async (channel: 'latest' | 'pbe') => {
    const [en, zh] = await Promise.all([
      getJson(SOURCES.metatft(set, channel, 'en_us'), true),
      getJson(SOURCES.metatft(set, channel, 'zh_tw'), true),
    ]);
    if (!en || !zh) return null;
    const data = normalize({
      en: en.body,
      zh: zh.body,
      ddragonVersion,
      ddragon: { champions, traits, items, augments },
      channel: channel === 'pbe' ? 'pbe' : 'live',
    });
    return { data, modified: en.modified };
  };

  const live = await load('latest');
  if (!live) throw new Error(`No live export for set ${set}`);
  const { data } = live;

  const [dakgg, traitsEn, traitsZh, itemsEn, augmentsEn] = await Promise.all(
    (
      [
        ['champions', 'zh-tw'],
        ['traits', 'en'],
        ['traits', 'zh-tw'],
        ['items', 'en'],
        ['augments', 'en'],
      ] as const
    ).map(async ([kind, lang]) => (await getJson(SOURCES.dakgg(set, kind, lang), true))?.body),
  );
  for (const n of repairTraits(data, { en: traitsEn, zh: traitsZh })) log.push(`  note: ${n}`);
  const texts = { augments: augmentsEn, items: itemsEn, traits: traitsEn };
  const report = ({ hotfixes, notes }: { hotfixes: Hotfix[]; notes: string[] }) => {
    for (const n of notes) log.push(`  note: ${n}`);
    for (const h of hotfixes) log.push(`  hotfix: ${h.id}.${h.row} ${h.from.slice(0, 3)} -> ${h.to.slice(0, 3)}`);
  };
  report(reconcileTexts(data, texts));
  const launch = structuredClone(data);
  if (dakgg) report(reconcileWithDakgg(data, dakgg));
  for (const h of applyOverrides(data, o.overrides ?? {})) log.push(`  override: ${h.id}.${h.row} -> ${h.to}`);
  const fillHealth = (target: GameData) => {
    for (const u of target.units) {
      if (!u.stats.hp[0]) u.stats.hp = data.units.find((x) => x.id === u.id)?.stats.hp ?? u.stats.hp;
    }
  };
  fillHealth(launch);

  const minor = (x: GameData) => Number(x.patch.split('.')[1]);
  let pbe = o.pbe ? await load('pbe') : null;
  if (pbe && minor(pbe.data) > minor(data)) {
    repairTraits(pbe.data, { en: traitsEn, zh: traitsZh });
    reconcileTexts(pbe.data, texts, true);
    carryOver(pbe.data, data.hotfixes);
    fillHealth(pbe.data);
  } else pbe = null;

  return { set, data, launch, modified: live.modified, pbe, log };
}

/** Problems that make a snapshot unfit for publishing, such as a half-finished export. */
export function sanityCheck(data: GameData): string[] {
  const shop = data.units.filter((u) => u.shop);
  const dead = shop.filter((u) => !u.stats.hp[0]).map((u) => u.id);
  return [
    shop.length < 50 && `only ${shop.length} shop champions`,
    data.traits.length < 20 && `only ${data.traits.length} traits`,
    data.items.length < 80 && `only ${data.items.length} items`,
    dead.length > 0 && `champions without health: ${dead}`,
    data.patch === 'unknown' && 'unknown patch',
  ].filter((x) => typeof x === 'string');
}

/** Hash of the gameplay content only, so a re-export of identical data is not a new version. */
export async function contentHash(data: GameData): Promise<string> {
  const { exportedAt: _e, ddragon: _d, build: _b, ...content } = data;
  const bytes = new TextEncoder().encode(JSON.stringify(content));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest.subarray(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
