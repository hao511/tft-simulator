import type { CompFile } from '../data/comps.ts';
import type { OverrideFile } from '../data/hotfix.ts';
import { reconcileWithDakgg } from '../data/hotfix.ts';
import { contentHash, type Fetched, fetchLive, sanityCheck } from '../data/live.ts';
import { SOURCES } from '../data/sources.ts';
import { DATA_SCHEMA, type GameData, type Manifest, type ManifestEntry } from '../data/types.ts';

/**
 * Loads game data. Snapshots of every patch ship with the app; on top of that an open tab asks the
 * public sources whether something newer is out and builds it on the spot.
 */
const BASE = `${import.meta.env.BASE_URL}data/`;
const CACHE = 'tft-simulator-data';
/** Entry id of data that was built in this browser. */
export const LIVE_ID = 'live';

async function getJson(url: string, optional = false): Promise<Fetched | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    return { body: await res.json(), modified: res.headers.get('last-modified') ?? '' };
  } catch (err) {
    if (optional) return null;
    throw err;
  }
}

export async function loadManifest(): Promise<Manifest> {
  const { body } = (await getJson(`${BASE}manifest.json`))!;
  return body as Manifest;
}

/** The strong comps of the day. Everything else works without them. */
export async function loadComps(): Promise<CompFile | null> {
  return ((await getJson(`${BASE}comps.json`, true))?.body as CompFile | undefined) ?? null;
}

export async function loadVersion(entry: ManifestEntry): Promise<GameData> {
  if (entry.id === LIVE_ID) {
    const known = await readCached();
    if (known) return known.data;
    throw new Error('The live data is no longer cached');
  }
  const { body } = (await getJson(`${BASE}${entry.file}`))!;
  return body as GameData;
}

interface Cached {
  entry: ManifestEntry;
  data: GameData;
}

async function readCached(): Promise<Cached | null> {
  try {
    const hit = await (await caches.open(CACHE)).match('live');
    const x = hit ? ((await hit.json()) as Cached) : null;
    return x?.data.schema === DATA_SCHEMA ? x : null;
  } catch {
    return null;
  }
}
async function writeCached(x: Cached): Promise<void> {
  try {
    await (await caches.open(CACHE)).put('live', new Response(JSON.stringify(x)));
  } catch {
    // Private windows may not offer a cache. The data then only lives as long as the tab.
  }
}

const time = (s: string): number => Date.parse(s) || 0;

/** Newer data built in this browser on an earlier visit, unless the bundled one has caught up. */
export async function cachedLive(manifest: Manifest): Promise<Cached | null> {
  const x = await readCached();
  if (!x) return null;
  const latest = manifest.versions.find((v) => v.id === manifest.latest);
  if (manifest.versions.some((v) => v.hash === x.entry.hash)) return null;
  return !latest || time(x.entry.addedAt) > time(latest.addedAt) ? x : null;
}

/**
 * Compares the newest data we have with the public sources. Returns something only when the live
 * game differs. The first check costs two small requests, everything else follows on demand.
 */
export async function checkLive(manifest: Manifest, current: GameData, entry: ManifestEntry): Promise<Cached | null> {
  const [versions, head, dakgg] = await Promise.all([
    getJson(SOURCES.ddragonVersions),
    fetch(SOURCES.metatft(current.set, 'latest', 'en_us'), { method: 'HEAD' }),
    getJson(SOURCES.dakgg(current.set, 'champions'), true),
  ]);
  const newer =
    (versions!.body as string[])[0]!.split('.')[1] !== current.ddragon.split('.')[1] ||
    time(head.headers.get('last-modified') ?? '') > time(entry.upstreamModified);
  let data: GameData;
  let modified = entry.upstreamModified;
  if (newer) {
    const overrides = (await getJson(`${BASE}overrides.json`, true))?.body as OverrideFile | undefined;
    const live = await fetchLive(getJson, overrides ? { overrides } : {});
    data = live.data;
    modified = live.modified;
  } else {
    if (!dakgg) return null;
    data = structuredClone(current);
    if (!reconcileWithDakgg(data, dakgg.body).hotfixes.length) return null;
  }
  if (sanityCheck(data).length) return null;
  const hash = await contentHash(data);
  if (manifest.versions.some((v) => v.hash === hash)) return null;
  const found: Cached = {
    data,
    entry: {
      id: LIVE_ID,
      file: '',
      set: data.set,
      patch: data.patch,
      build: data.build,
      channel: 'live',
      exportedAt: data.exportedAt,
      addedAt: new Date().toISOString(),
      hotfixes: data.hotfixes.length,
      hash,
      upstreamModified: modified,
    },
  };
  await writeCached(found);
  return found;
}
