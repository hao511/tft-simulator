/**
 * Pulls the current patch from the public data sources and stores it as a snapshot under
 * public/data. Safe to run at any time: nothing is written unless the game data changed.
 *
 *   npm run data:update            check the live game and the PBE preview
 *   npm run data:update -- --dry   report what would change without writing
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyOverrides,
  type OverrideFile,
  reconcileTexts,
  reconcileWithDakgg,
  repairTraits,
} from '../src/data/hotfix.ts';
import { normalize } from '../src/data/normalize.ts';
import { detectSet, SOURCES } from '../src/data/sources.ts';
import type { GameData, Hotfix, Manifest } from '../src/data/types.ts';
import { DATA_SCHEMA } from '../src/data/types.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const dry = process.argv.includes('--dry');

async function getJson(url: string, optional = false) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (res.status === 404 || res.status === 403) {
        if (optional) return null;
        throw new Error(`${res.status} for ${url}`);
      }
      if (!res.ok) throw new Error(`${res.status} for ${url}`);
      return { body: await res.json(), modified: res.headers.get('last-modified') ?? '' };
    } catch (err) {
      if (attempt >= 4) {
        if (optional) return null;
        throw err;
      }
      await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
    }
  }
}

function readManifest(): Manifest {
  try {
    return JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  } catch {
    return { schema: DATA_SCHEMA, latest: '', versions: [] };
  }
}

/** Hash of the gameplay content only, so a re-export of identical data is not a new version. */
function contentHash(data: GameData): string {
  const { exportedAt: _e, ddragon: _d, build: _b, ...content } = data;
  return createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 16);
}

function sanityCheck(data: GameData): void {
  const shop = data.units.filter((u) => u.shop);
  const problems = [
    shop.length < 50 && `only ${shop.length} shop champions`,
    data.traits.length < 20 && `only ${data.traits.length} traits`,
    data.items.length < 80 && `only ${data.items.length} items`,
    shop.some((u) => !u.stats.hp[0]) &&
      `champions without health: ${shop.filter((u) => !u.stats.hp[0]).map((u) => u.id)}`,
    data.patch === 'unknown' && 'unknown patch',
  ].filter(Boolean);
  if (problems.length) throw new Error(`Refusing to publish suspicious data: ${problems.join('; ')}`);
}

const manifest = readManifest();
if (manifest.schema !== DATA_SCHEMA) manifest.versions = [];
manifest.schema = DATA_SCHEMA;

function publish(data: GameData, modified: string): boolean {
  sanityCheck(data);
  const hash = contentHash(data);
  const siblings = manifest.versions.filter(
    (v) => v.set === data.set && v.patch === data.patch && v.channel === data.channel,
  );
  if (siblings.some((v) => v.hash === hash)) return false;

  const pbe = data.channel === 'pbe';
  if (pbe) manifest.versions = manifest.versions.filter((v) => v.channel !== 'pbe');
  const letter = pbe || !siblings.length ? '' : String.fromCharCode(97 + siblings.length);
  const id = pbe ? `${data.patch}-pbe` : `${data.patch}${letter}`;
  const file = `set${data.set}/${pbe ? 'pbe' : id}.json`;
  manifest.versions.unshift({
    id,
    file,
    set: data.set,
    patch: data.patch,
    build: data.build,
    channel: data.channel,
    exportedAt: data.exportedAt,
    addedAt: new Date().toISOString(),
    hotfixes: data.hotfixes.length,
    hash,
    upstreamModified: modified,
  });
  if (!pbe) manifest.latest = id;
  console.log(`+ ${id} (${file}), ${data.hotfixes.length} hotfixes`);
  if (!dry) {
    mkdirSync(join(root, `set${data.set}`), { recursive: true });
    writeFileSync(join(root, file), JSON.stringify(data));
  }
  return true;
}

const versions = (await getJson(SOURCES.ddragonVersions))!.body as string[];
const ddragonVersion = versions[0]!;
const [champions, traits, items, augments] = await Promise.all(
  ['tft-champion', 'tft-trait', 'tft-item', 'tft-augments'].map(
    async (f) => (await getJson(SOURCES.ddragon(ddragonVersion, f), true))?.body,
  ),
);
const set = detectSet(Object.keys(champions?.data ?? {}));
if (!set) throw new Error('Could not tell which set is live');
console.log(`Data Dragon ${ddragonVersion}, set ${set}`);

async function load(channel: 'latest' | 'pbe', forSet = set) {
  const [en, zh] = await Promise.all([
    getJson(SOURCES.metatft(forSet, channel, 'en_us'), true),
    getJson(SOURCES.metatft(forSet, channel, 'zh_tw'), true),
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
}

const live = await load('latest');
if (!live) throw new Error(`No live export for set ${set}`);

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
for (const n of repairTraits(live.data, { en: traitsEn, zh: traitsZh })) console.log(`  note: ${n}`);
const texts = { augments: augmentsEn, items: itemsEn, traits: traitsEn };
const report = ({ hotfixes, notes }: { hotfixes: Hotfix[]; notes: string[] }) => {
  for (const n of notes) console.log(`  note: ${n}`);
  for (const h of hotfixes) console.log(`  hotfix: ${h.id}.${h.row} ${h.from.slice(0, 3)} -> ${h.to.slice(0, 3)}`);
};
report(reconcileTexts(live.data, texts));
const gapsOnly = structuredClone(live.data);
if (dakgg) report(reconcileWithDakgg(live.data, dakgg));
const overrides = JSON.parse(readFileSync(join(root, 'overrides.json'), 'utf8')) as OverrideFile;
for (const h of applyOverrides(live.data, overrides)) console.log(`  override: ${h.id}.${h.row} -> ${h.to}`);

// The first time a patch is seen together with hotfixes, also keep the state before them, so
// games from both halves of the patch can be reproduced.
for (const u of gapsOnly.units) {
  if (!u.stats.hp[0]) u.stats.hp = live.data.units.find((x) => x.id === u.id)!.stats.hp;
}
let changed = false;
const known = manifest.versions.some((v) => v.patch === live.data.patch && v.set === set && v.channel === 'live');
if (!known && live.data.hotfixes.length > gapsOnly.hotfixes.length)
  changed = publish(gapsOnly, live.modified) || changed;
changed = publish(live.data, live.modified) || changed;

const pbe = await load('pbe');
if (pbe && Number(pbe.data.patch.split('.')[1]) > Number(live.data.patch.split('.')[1])) {
  repairTraits(pbe.data, { en: traitsEn, zh: traitsZh });
  reconcileTexts(pbe.data, texts, true);
  for (const u of pbe.data.units) {
    if (!u.stats.hp[0]) u.stats.hp = live.data.units.find((x) => x.id === u.id)?.stats.hp ?? u.stats.hp;
  }
  changed = publish(pbe.data, pbe.modified) || changed;
} else if (manifest.versions.some((v) => v.channel === 'pbe')) {
  manifest.versions = manifest.versions.filter((v) => v.channel !== 'pbe');
  changed = true;
}

if (changed && !dry) writeFileSync(join(root, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(changed ? `Latest is ${manifest.latest}` : 'Already up to date');
