import { readFileSync } from 'node:fs';
import type { GameData, Manifest, ManifestEntry } from '../src/data/types.ts';

/** Reads the game data that ships with the app. */
const root = new URL('../public/data/', import.meta.url);
export const readData = <T>(file: string): T => JSON.parse(readFileSync(new URL(file, root), 'utf8')) as T;

export const readManifest = (): Manifest => readData('manifest.json');

/** Snapshot by id (`19.2b`), content hash or channel (`pbe`). Defaults to the live patch. */
export function loadSnapshot(id?: string): { entry: ManifestEntry; data: GameData } {
  const { versions, latest } = readManifest();
  const wanted = id ?? latest;
  const entry = versions.find((v) => v.id === wanted || v.hash === wanted) ?? versions.find((v) => v.channel === id);
  if (!entry) throw new Error(`Unknown patch "${id}". Available: ${versions.map((v) => v.id).join(', ')}`);
  return { entry, data: readData(entry.file) };
}
