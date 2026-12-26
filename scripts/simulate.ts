/**
 * Simulates boards from the command line.
 *
 *   npm run sim -- board.json                      a file exported from the app
 *   npm run sim -- "https://…/#s=…" -n 1000        a share link
 *   npm run sim -- - --json < board.json           standard input, machine readable output
 *
 *   -n, --fights N     how many fights to simulate (100)
 *   -s, --seed N       seed of the first fight; the others count up from it (1, or the one of the link)
 *   -p, --patch ID     patch to use, for example 19.2 or pbe (the one the board was made on)
 *   -l, --lang en|zh   language of the names (en)
 *       --json         print the raw numbers
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { GameData, ManifestEntry } from '../src/data/types.ts';
import { addFight, emptySeries, fight, margin, type SeriesResult, type UnitAverage } from '../src/engine/results.ts';
import { cleanScenario } from '../src/engine/scenario.ts';
import { decodeShare } from '../src/state/share.ts';
import { loadSnapshot } from './snapshots.ts';

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    fights: { type: 'string', short: 'n', default: '100' },
    seed: { type: 'string', short: 's' },
    patch: { type: 'string', short: 'p' },
    lang: { type: 'string', short: 'l', default: 'en' },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});
const source = positionals[0];
if (opt.help || !source) {
  const [, usage] = /^\/\*\*\n([\s\S]*?)\n \*\//.exec(readFileSync(new URL(import.meta.url), 'utf8'))!;
  console.log(usage!.replace(/^ \* ?/gm, ''));
  process.exit(source || opt.help ? 0 : 1);
}

/** What a file, a link or the clipboard text of either contains. */
async function readBoard(from: string): Promise<{ scenario: unknown; patch?: string; data?: string; seed?: number }> {
  const link = /#s=([\w-]+)/.exec(from);
  if (link) return (await decodeShare(link[1]!)) ?? fail('This link is damaged.');
  const text = readFileSync(from === '-' ? 0 : from, 'utf8');
  const inside = /#s=([\w-]+)/.exec(text);
  if (inside) return readBoard(inside[0]);
  const x = JSON.parse(text);
  return x?.scenario ? x : { scenario: x };
}

function snapshotFor(board: { patch?: string; data?: string }): { entry: ManifestEntry; data: GameData } {
  for (const id of opt.patch ? [opt.patch] : [board.data, board.patch]) {
    if (!id) continue;
    try {
      return loadSnapshot(id);
    } catch (err) {
      // Not every patch a board was made on is still around.
      if (opt.patch) fail((err as Error).message);
    }
  }
  const latest = loadSnapshot();
  if (board.patch || board.data) console.error(`The patch of this board is not available, using ${latest.entry.id}.`);
  return latest;
}

const whole = (value: string, name: string, min: number, max: number): number => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fail(`--${name} has to be between ${min} and ${max}.`);
};
const count = whole(opt.fights, 'fights', 1, 1_000_000);
const lang = opt.lang === 'zh' ? 'zh' : 'en';

const board = await readBoard(source).catch((err) => fail(`Cannot read ${source}: ${err.message}`));
const { entry, data } = snapshotFor(board);
const { scenario, dropped } = cleanScenario(board.scenario, data);
if (dropped.length) console.error(`Not part of patch ${entry.id}, left out: ${dropped.join(', ')}`);
if (scenario.teams.some((t) => !t.units.length)) fail('Both sides need at least one champion.');

const first = opt.seed !== undefined ? whole(opt.seed, 'seed', 0, 2 ** 31 - 1) : (board.seed ?? 1);
const total = emptySeries();
for (let i = 0; i < count; i++) addFight(total, fight(data, scenario, first + i));

if (opt.json) console.log(JSON.stringify({ patch: entry.id, data: entry.hash, seed: first, ...total }, null, 1));
else print(total);

function print(s: SeriesResult): void {
  const { n } = s;
  const share = (x: number) => `${((100 * x) / n).toFixed(1)}%`;
  const pair = (x: [number, number]) => `${(x[0] / n).toFixed(1)} / ${(x[1] / n).toFixed(1)}`;
  console.log(`Patch ${entry.id}, stage ${scenario.stage}-${scenario.round}, ${n} fights from seed ${first}\n`);
  console.log(
    `You win    ${share(s.wins[0])} (±${margin(s.wins[0] / n, n).toFixed(1)}), ${s.wins[0]} of ${n}\n` +
      `Enemy wins ${share(s.wins[1])}, ${s.wins[1]} of ${n}${s.draws ? `, ${s.draws} draws` : ''}\n` +
      `Survivors  ${pair(s.survivors)}\n` +
      `Health lost by the players ${pair(s.playerDamage)}\n` +
      `Length     ${(s.time / n).toFixed(1)} s\n`,
  );
  const name = (u: UnitAverage) => {
    // Traits and augments have a row of their own when they deal damage by themselves.
    const all = [data.units, data.traits, data.augments].flat();
    return `${all.find((x) => x.id === u.def)?.name[lang] ?? u.def} ${'★'.repeat(u.star)}`.trim();
  };
  const columns: [string, (u: UnitAverage) => string][] = [
    ['damage', (u) => ((u.physical + u.magic + u.true) / n).toFixed(0)],
    ['physical', (u) => (u.physical / n).toFixed(0)],
    ['magic', (u) => (u.magic / n).toFixed(0)],
    ['true', (u) => (u.true / n).toFixed(0)],
    ['taken', (u) => (u.taken / n).toFixed(0)],
    ['healing', (u) => (u.healing / n).toFixed(0)],
    ['shielding', (u) => (u.shielding / n).toFixed(0)],
    ['kills', (u) => (u.kills / n).toFixed(1)],
    ['casts', (u) => (u.casts / n).toFixed(1)],
    ['survives', (u) => share(u.survived)],
  ];
  for (const team of [0, 1] as const) {
    const units = Object.values(s.units)
      .filter((u) => u.team === team)
      .sort((a, b) => b.physical + b.magic + b.true - (a.physical + a.magic + a.true));
    const rows = [
      [team ? 'Enemy' : 'You', ...columns.map(([label]) => label)],
      ...units.map((u) => [name(u), ...columns.map(([, value]) => value(u))]),
    ];
    // Chinese characters take two columns in a terminal.
    const size = (x: string) => [...x].reduce((w, c) => w + (/[\u2e80-\uffdc]/.test(c) ? 2 : 1), 0);
    const width = rows[0]!.map((_, i) => Math.max(...rows.map((r) => size(r[i]!))));
    for (const r of rows) {
      console.log(
        r
          .map((x, i) => {
            const pad = ' '.repeat(width[i]! - size(x));
            return i ? pad + x : x + pad;
          })
          .join('  '),
      );
    }
    console.log();
  }
}
