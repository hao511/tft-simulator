import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fight } from '../src/engine/results.ts';
import { cleanScenario } from '../src/engine/scenario.ts';
import { decodeShare } from '../src/state/share.ts';
import { loadPatch, manifest } from './helpers.ts';

/** The rebuilt fights in the documentation: their links have to work and their table has to be true. */
const text = readFileSync(new URL('../docs/MECHANICS.md', import.meta.url), 'utf8');
const rows = [
  ...text.matchAll(/^\| \[(\d-\d)\]\[(r\d-\d)\] +\| (won|lost) +\| +(\d+)% \| +([\d.]+) s \| +([\d.]+) s \|$/gm),
];
const code = (link: string) =>
  text.match(new RegExp(`^\\[${link}\\]: https://hao511\\.github\\.io/tft-simulator/#s=([\\w-]+)$`, 'm'))![1]!;
const FIGHTS = 60;

const PATCH = '19.2b';

describe.skipIf(!manifest.versions.some((v) => v.id === PATCH))('fights of the broadcast', () => {
  it('are all listed', () => expect(rows).toHaveLength(8));

  it.each(rows.map(([, round, link, , wins, , time]) => ({ round, link: link!, wins: +wins!, time: +time! })))(
    'end as the documentation says in round $round',
    async ({ link, wins, time }) => {
      const shared = (await decodeShare(code(link)))!;
      const data = loadPatch(PATCH);
      const { scenario } = cleanScenario(shared.scenario, data);
      expect(scenario).toEqual(shared.scenario);
      const results = Array.from({ length: FIGHTS }, (_, i) => fight(data, scenario, 1 + i));
      const share = (100 * results.filter((r) => r.winner === 0).length) / FIGHTS;
      // Four times the standard error, so that it does not fail by chance.
      expect(Math.abs(share - wins)).toBeLessThan((4 * 50) / Math.sqrt(FIGHTS));
      const middle = results.map((r) => r.time).sort((a, b) => a - b)[FIGHTS / 2]!;
      expect(Math.abs(middle - time)).toBeLessThan(2);
    },
  );
});
