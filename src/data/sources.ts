/** Where the data comes from. Every endpoint is public and needs no key. */
export const SOURCES = {
  metatft: (set: number, channel: 'latest' | 'pbe', lang: 'en_us' | 'zh_tw') =>
    `https://data.metatft.com/lookups/TFTSet${set}_${channel}_${lang}.json`,
  ddragonVersions: 'https://ddragon.leagueoflegends.com/api/versions.json',
  ddragon: (version: string, file: string) =>
    `https://ddragon.leagueoflegends.com/cdn/${version}/data/zh_TW/${file}.json`,
  ddragonImage: (version: string, group: string, file: string) =>
    `https://ddragon.leagueoflegends.com/cdn/${version}/img/${group}/${encodeURIComponent(file)}`,
  dakgg: (set: number, kind: 'champions' | 'traits' | 'items' | 'augments', lang: 'en' | 'zh-tw' = 'zh-tw') =>
    `https://tft.dakgg.io/api/v1/data/${kind}?hl=${lang}&season=set${set}`,
  /** Boards of the last days in ranked games from Diamond up, grouped by similarity. */
  comps: 'https://api.tft.tools/team-compositions/1/latest',
};

/** The set most champion ids of a Data Dragon release belong to. */
export function detectSet(championIds: string[]): number {
  const votes = new Map<number, number>();
  for (const id of championIds) {
    const m = /(\d{2,})/.exec(id);
    if (m) votes.set(Number(m[1]), (votes.get(Number(m[1])) ?? 0) + 1);
  }
  let best = 0;
  let top = 0;
  for (const [set, n] of votes) if (n > top) [best, top] = [set, n];
  return best;
}
