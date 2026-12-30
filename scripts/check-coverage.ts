/**
 * Reports how closely a patch is simulated and which scripts no longer match its data. Worth a look
 * after every data update: new champions have no script yet, and tunables get renamed.
 *
 *   npm run data:check                    the live patch and the PBE preview
 *   npm run data:check -- 19.2            a certain patch
 *   npm run data:check -- --strict        exit with an error when something needs attention
 *   npm run data:check -- --markdown      format the report for GitHub
 *   npm run data:check -- --reviewed DA_Karthus19,DA_Locke19
 *                                         stop listing these as reworded until their text changes again,
 *                                         or `all` of them
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { ManifestEntry } from '../src/data/types.ts';
import { CATEGORIES, type Category, type Covered, coverage } from '../src/engine/coverage.ts';
import type { Fidelity } from '../src/engine/script.ts';
import { createSim } from '../src/engine/setup.ts';
import { augmentFights, championFights, itemFights, settingFights, traitFights } from './content.ts';
import { loadSnapshot, readManifest } from './snapshots.ts';
import { type Reviewed, reworded } from './wording.ts';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    strict: { type: 'boolean', default: false },
    markdown: { type: 'boolean', default: false },
    reviewed: { type: 'string' },
  },
});

const LABELS: Record<Fidelity, string> = {
  full: 'full',
  approx: 'partly estimated',
  auto: 'read from description',
  noncombat: 'no combat effect',
  missing: 'missing',
};
const LEVELS = Object.keys(LABELS) as Fidelity[];

const list = (title: string, lines: string[]): void => {
  if (!lines.length) return;
  console.log(opt.markdown ? `\n### ${title}\n` : `\n${title}`);
  for (const x of lines) console.log(`- ${x}`);
};

function table(rows: string[][]): void {
  const width = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  for (const [i, r] of rows.entries()) {
    const cells = r.map((x, k) => (k ? x.padStart(width[k]!) : x.padEnd(width[k]!)));
    console.log(opt.markdown ? `| ${cells.join(' | ')} |` : cells.join('  '));
    if (!i && opt.markdown) console.log(`|${width.map((w, k) => `${'-'.repeat(w + 1)}${k ? ':' : '-'}`).join('|')}|`);
  }
}

const { versions, latest } = readManifest();

/** The patch before another one. The PBE is compared with the live game. */
const patchBefore = (entry: ManifestEntry): string | undefined => {
  const live = versions.filter((v) => v.channel === 'live');
  return entry.channel === 'pbe' ? latest : live[live.findIndex((v) => v.id === entry.id) + 1]?.id;
};

const REVIEWED = new URL('reviewed.json', import.meta.url);
const reviewed: Reviewed = JSON.parse(readFileSync(REVIEWED, 'utf8'));

/** Remembers the current text of effects whose script was found to fit. */
function review(ids: string[], patches: string[]): void {
  const found = patches.flatMap((id) => {
    const { entry, data } = loadSnapshot(id);
    const before = patchBefore(entry);
    return before ? reworded(data, loadSnapshot(before).data, reviewed) : [];
  });
  const all = ids.includes('all');
  const unknown = ids.filter((id) => id !== 'all' && !found.some((x) => x.id === id));
  if (unknown.length) throw new Error(`Not listed as reworded: ${unknown.join(', ')}`);
  for (const { id, hash } of found) {
    if (all || ids.includes(id)) reviewed[id] = [...new Set([...(reviewed[id] ?? []), hash])];
  }
  const sorted = Object.entries(reviewed).sort(([a], [b]) => (a < b ? -1 : 1));
  const lines = sorted.map(([id, hashes]) => `  ${JSON.stringify(id)}: [${hashes.map((h) => `"${h}"`).join(', ')}]`);
  writeFileSync(REVIEWED, lines.length ? `{\n${lines.join(',\n')}\n}\n` : '{}\n');
}

/** Prints the report of a patch and returns how many things need attention. */
function report(id: string): number {
  const { entry, data } = loadSnapshot(id);
  const before = patchBefore(entry);
  const all = coverage(data);
  const pick = (c: Category, f: Fidelity): Covered[] => all[c].filter((x) => x.fidelity === f);
  const names = (...levels: Fidelity[]): string[] =>
    CATEGORIES.flatMap((c) => {
      const found = levels.flatMap((f) => pick(c, f));
      return found.length ? [`${c}: ${found.map((x) => `${x.name.en} (${x.id})`).join(', ')}`] : [];
    });

  /** Tunables and formulas that scripts ask for although the data does not have them. */
  const unknown = new Set<string>();
  const crashed: string[] = [];
  for (const fights of [championFights, itemFights, traitFights, augmentFights, settingFights]) {
    for (const { label, scenario } of fights(data)) {
      try {
        createSim(data, scenario, { seed: 1, diagnose: unknown }).run();
      } catch (err) {
        crashed.push(`${label}: ${err instanceof Error ? err.message : err}`);
      }
    }
  }

  console.log(opt.markdown ? `## Patch ${entry.id}\n` : `Patch ${entry.id}\n`);
  table([
    ['', ...LEVELS.map((f) => LABELS[f])],
    ...CATEGORIES.map((c) => [c, ...LEVELS.map((f) => String(pick(c, f).length || '–'))]),
  ]);
  const without = names('auto', 'missing');
  const changed = before ? reworded(data, loadSnapshot(before).data, reviewed) : [];
  list('Without a script', without);
  const lines = CATEGORIES.flatMap((c) => {
    const ids = changed.filter((x) => x.category === c).map((x) => x.id);
    return ids.length ? [`${c}: ${ids.join(', ')}`] : [];
  });
  list(`Worded differently than in ${before}`, lines);
  if (lines.length) console.log('\nWhere the script fits the new text: `npm run data:check -- --reviewed <ids>`');
  list('Scripts that ask for values the data does not have', [...unknown].sort());
  list('Fights that crash', crashed);
  list('Partly estimated', names('approx'));
  const problems = without.length + lines.length + unknown.size + crashed.length;
  console.log(problems ? '' : '\nEverything has a script and every script matches the data.\n');
  return problems;
}

const preview = versions.find((v) => v.channel === 'pbe');
const patches = positionals.length ? positionals : [latest, ...(preview ? [preview.id] : [])];
if (opt.reviewed) review(opt.reviewed.split(','), patches);
const problems = patches.map(report).reduce((a, b) => a + b, 0);
if (opt.strict && problems) process.exitCode = 1;
