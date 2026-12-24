/**
 * Collects basic attack timing: when the hit or projectile is released and how fast the
 * projectile flies. Neither is part of the exported set data, but both belong to a champion's
 * animation and barely change between sets. The raw character files on CommunityDragon have them,
 * so this looks up the latest appearance of every champion in the current set.
 *
 *   node scripts/update-timings.ts
 *
 * Only needed when a new set starts. The result is `src/data/timings.json`.
 */
import { readFile, writeFile } from 'node:fs/promises';
import type { GameData, Manifest } from '../src/data/types.ts';
import { championKey } from '../src/engine/timing.ts';

const BASE = 'https://raw.communitydragon.org';
/** Last patch of Set 10, whose champions are gone from the latest files. */
const ARCHIVE = { patch: '14.4', prefix: 'tft10_' };
const FPS = 30;
const PAUSE = 150;

type Json = Record<string, unknown>;

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return (await res.json()) as T;
}
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('public/data/manifest.json', root), 'utf8')) as Manifest;
const latest = manifest.versions.find((v) => v.id === manifest.latest)!;
const data = JSON.parse(await readFile(new URL(`public/data/${latest.file}`, root), 'utf8')) as GameData;

const listing = await get<{ name: string }[]>(`${BASE}/json/latest/game/characters/`);
const files = new Map<string, { file: string; set: number }[]>();
for (const { name } of listing) {
  const m = name.match(/^(?:(?:tft(\d+)|da)_)?(?:(\d+)_)?([a-z]+?)(\d+)?(?:_[a-z]+)?\.cdtb\.bin\.json$/);
  if (!m) continue;
  const set = Number(m[1] ?? m[2] ?? m[4] ?? 0);
  const list = files.get(m[3]!) ?? [];
  list.push({ file: name, set });
  files.set(m[3]!, list);
}
for (const list of files.values()) list.sort((a, b) => b.set - a.set);

interface Timing {
  windup: number;
  speed: number;
}

function read(file: Json): Timing | null {
  const attacks: Json[] = [];
  for (const v of Object.values(file) as Json[]) {
    if (v?.__type !== 'SpellObject') continue;
    const name = String(v.mScriptName ?? v.ObjectName ?? '');
    if (/BasicAttack\d?$/i.test(name) && v.mSpell) attacks.push(v.mSpell as Json);
  }
  const frames = attacks.map((s) => Number(s.castFrame ?? 0)).filter((f) => f > 0 && f < 24);
  if (!frames.length) return null;
  const speeds = attacks.map((s) => {
    const move = ((s.mMissileSpec as Json)?.movementComponent ?? {}) as Json;
    return Number(move.mSpeed ?? s.missileSpeed ?? 0);
  });
  const windup = frames.reduce((a, b) => a + b, 0) / frames.length / FPS;
  // Melee attacks carry placeholder speeds.
  const speed = Math.max(0, ...speeds);
  return { windup: Math.round(windup * 1000) / 1000, speed: speed >= 700 && speed < 7000 ? speed : 0 };
}

const out: Record<string, [windup: number, speed: number]> = {};
const missing: string[] = [];
for (const key of [...new Set(data.units.filter((u) => u.role).map((u) => championKey(u.id)))].sort()) {
  let t: Timing | null = null;
  for (const { file } of files.get(key) ?? []) {
    t = read(await get<Json>(`${BASE}/latest/game/characters/${file}`));
    await sleep(PAUSE);
    if (t) break;
  }
  if (!t) {
    const url = `${BASE}/${ARCHIVE.patch}/game/characters/${ARCHIVE.prefix}${key}.cdtb.bin.json`;
    t = await get<Json>(url).then(read, () => null);
    await sleep(PAUSE);
  }
  if (t) out[key] = [t.windup, t.speed];
  else missing.push(key);
}

const { version } = await get<{ version: string }>(`${BASE}/latest/content-metadata.json`);
const lines = Object.entries(out).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
await writeFile(
  new URL('src/data/timings.json', root),
  `{\n  "source": "CommunityDragon ${version.split('+')[0]}",\n  "attack": {\n${lines.join(',\n')}\n  }\n}\n`,
);
console.log(`${lines.length} champions, no data for: ${missing.join(', ') || 'none'}`);
