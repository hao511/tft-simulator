import type { Scenario, TeamSetup } from '../engine/scenario.ts';

/** Small wrapper around `localStorage`, which can be missing or full. */
const PREFIX = 'tft-simulator:';

export function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

export function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export interface Save {
  id: string;
  name: string;
  savedAt: string;
  /** Patch the boards were made on. */
  patch: string;
  scenario: Scenario;
}

export const readSaves = (): Save[] => {
  const list = read<Save[]>('saves');
  return Array.isArray(list) ? list.filter((x) => x?.id && x.scenario) : [];
};
export const writeSaves = (list: Save[]): boolean => write('saves', list);

/** One team the player wants at hand. */
export interface SavedComp {
  id: string;
  name: string;
  team: TeamSetup;
}

export const readComps = (): SavedComp[] => {
  const list = read<SavedComp[]>('comps');
  return Array.isArray(list) ? list.filter((x) => x?.id && Array.isArray(x.team?.units)) : [];
};
export const writeComps = (list: SavedComp[]): boolean => write('comps', list);
