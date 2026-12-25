/**
 * Pulls the current patch from the public data sources and stores it as a snapshot under
 * public/data, together with the strong comps of the day. Safe to run at any time: nothing is
 * written unless the game data changed or a new day has begun.
 *
 *   npm run data:update            check the live game and the PBE preview
 *   npm run data:update -- --dry   report what would change without writing
 *   npm run data:update -- --no-comps   leave the strong comps alone, for corrections by hand
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CompFile } from '../src/data/comps.ts';
import type { OverrideFile } from '../src/data/hotfix.ts';
import { contentHash, type Fetched, fetchLive, sanityCheck } from '../src/data/live.ts';
import type { GameData, Manifest } from '../src/data/types.ts';
import { DATA_SCHEMA } from '../src/data/types.ts';
import { fetchComps } from './comps.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const dry = process.argv.includes('--dry');
const withComps = !process.argv.includes('--no-comps');

async function getJson(url: string, optional = false): Promise<Fetched | null> {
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

function read<T>(file: string, otherwise: T): T {
  try {
    return JSON.parse(readFileSync(join(root, file), 'utf8'));
  } catch {
    return otherwise;
  }
}

/** One comp per line, so that a commit shows which of them changed. */
function printComps({ comps, ...rest }: CompFile): string {
  const lines = comps.map((c) => `  ${JSON.stringify(c)}`).join(',\n');
  return `${JSON.stringify(rest).slice(0, -1)},"comps":[\n${lines}\n]}\n`;
}

const manifest = read<Manifest>('manifest.json', { schema: DATA_SCHEMA, latest: '', versions: [] });
if (manifest.schema !== DATA_SCHEMA) manifest.versions = [];
manifest.schema = DATA_SCHEMA;

/** What the sources say about a patch, without the corrections by hand. */
const published = (d: GameData): string =>
  JSON.stringify([d.build, d.exportedAt, d.hotfixes.filter((h) => h.source === 'dak.gg')]);

async function publish(data: GameData, modified: string): Promise<boolean> {
  const problems = sanityCheck(data);
  if (problems.length) throw new Error(`Refusing to publish suspicious data: ${problems.join('; ')}`);
  const hash = await contentHash(data);
  const siblings = manifest.versions.filter(
    (v) => v.set === data.set && v.patch === data.patch && v.channel === data.channel,
  );
  if (siblings.some((v) => v.hash === hash)) return false;

  const pbe = data.channel === 'pbe';
  if (pbe) manifest.versions = manifest.versions.filter((v) => v.channel !== 'pbe');
  // The game did not change when only corrections by hand differ. They replace the snapshot.
  const newest = pbe ? undefined : siblings[0];
  const corrected = newest !== undefined && published(data) === published(read(newest.file, data));
  if (corrected) manifest.versions = manifest.versions.filter((v) => v !== newest);
  const count = siblings.length - (corrected ? 1 : 0);
  const letter = pbe || !count ? '' : String.fromCharCode(97 + count);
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
  console.log(`${corrected ? '~' : '+'} ${id} (${file}), ${data.hotfixes.length} hotfixes`);
  if (!dry) {
    mkdirSync(join(root, `set${data.set}`), { recursive: true });
    writeFileSync(join(root, file), JSON.stringify(data));
  }
  return true;
}

const overrides = JSON.parse(readFileSync(join(root, 'overrides.json'), 'utf8')) as OverrideFile;
const live = await fetchLive(getJson, { overrides, pbe: true });
for (const line of live.log) console.log(line);

// The first time a patch is seen together with hotfixes, also keep the state before them, so
// games from both halves of the patch can be reproduced.
let changed = false;
const known = manifest.versions.some((v) => v.patch === live.data.patch && v.set === live.set && v.channel === 'live');
if (!known && live.data.hotfixes.length > live.launch.hotfixes.length)
  changed = (await publish(live.launch, live.modified)) || changed;
changed = (await publish(live.data, live.modified)) || changed;

if (live.pbe) changed = (await publish(live.pbe.data, live.pbe.modified)) || changed;
else if (manifest.versions.some((v) => v.channel === 'pbe')) {
  manifest.versions = manifest.versions.filter((v) => v.channel !== 'pbe');
  changed = true;
}

if (changed && !dry) writeFileSync(join(root, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(changed ? `Latest is ${manifest.latest}` : 'Already up to date');

// Comps change with the meta and not only with the patch. The app gets by with those of yesterday,
// so a source that is down is no reason to hold back new game data.
const { updated } = read<Partial<CompFile>>('comps.json', {});
if (withComps && (dry || changed || updated !== new Date().toISOString().slice(0, 10))) {
  try {
    const comps = await fetchComps(getJson, live.data);
    if (!dry) writeFileSync(join(root, 'comps.json'), printComps(comps));
    console.log(`Strong comps of ${comps.updated}: ${comps.comps.length}, ${comps.matches.length} close matches`);
  } catch (err) {
    console.log(`Keeping the strong comps of ${updated ?? 'nowhere'}: ${err instanceof Error ? err.message : err}`);
  }
}
