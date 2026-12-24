import { compactRow, findRow, perStar, rowAt } from './curves.ts';
import { applyRowOverride } from './normalize.ts';
import { type Format, tokenize } from './text.ts';
import type { GameData, Hotfix, ItemDef, ItemStats, Row, TraitTier, UnitDef } from './types.ts';

/**
 * Riot ships small balance changes between patches ("B patches"). The structured export is only
 * refreshed with full patches, while DAK.GG updates its champion pages right away. Comparing the
 * two finds those changes automatically.
 *
 * Both sites print the same tooltip breakdown lines in the same order, so line N on one side
 * describes the same curve row as line N on the other.
 */

// biome-ignore lint/suspicious/noExplicitAny: raw third-party JSON
type Raw = any;

const near = (a: number, b: number, tol = 0.011) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));

/** `Shield: 300 (AP) [300 / 350 / 475]` -> [300, 350, 475]. Percentages are skipped. */
function tooltipTriple(line: string): number[] | null {
  const m = /\[([^\]]+)\]\s*$/.exec(line.trim());
  if (!m || m[1]!.includes('%')) return null;
  const values = m[1]!.split('/').map((x) => Number(x.trim()));
  return values.length === 3 && values.every(Number.isFinite) ? values : null;
}

/** Rows shown in the tooltip breakdown, in display order, with the values we currently have. */
function footerRows(unit: UnitDef): { row: string; values: number[] }[] {
  return unit.ability.footer
    .filter((line) => line.row && unit.ability.rows[line.row] !== undefined)
    .map((line) => ({ row: line.row!, values: perStar(unit.ability.rows[line.row!]) }));
}

/** Applies mid-patch changes and fills gaps in the export. Returns what was changed. */
export function reconcileWithDakgg(data: GameData, dakgg: Raw): { hotfixes: Hotfix[]; notes: string[] } {
  const hotfixes: Hotfix[] = [];
  const notes: string[] = [];
  const pages = new Map<string, Raw>((dakgg?.champions ?? []).map((c: Raw) => [c.ingameKey, c]));

  for (const unit of data.units) {
    const page = pages.get(unit.id);
    if (!page) continue;

    if (!unit.stats.hp[0] && page.health?.[0]) {
      const base = page.health[0] as number;
      unit.stats.hp = [1, 1.8, 3.24, 5.832].map((x) => Math.round(base * x));
      notes.push(`${unit.id}: health was missing in the export, using ${base}`);
    }

    const theirs = ((page.skill?.stats ?? []) as string[]).map(tooltipTriple).filter((x) => x !== null);
    if (!theirs.length) continue;
    const ours = footerRows(unit);
    const unmatchedTheirs = theirs.filter((t) => !ours.some((o) => t.every((v, i) => near(v, o.values[i]!))));
    const unmatchedOurs = ours.filter((o) => !theirs.some((t) => t.every((v, i) => near(v, o.values[i]!))));
    if (!unmatchedTheirs.length) continue;
    if (unmatchedTheirs.length !== unmatchedOurs.length) {
      notes.push(
        `${unit.id}: tooltip mismatch left alone (theirs ${JSON.stringify(unmatchedTheirs)}, ours ${JSON.stringify(unmatchedOurs)})`,
      );
      continue;
    }
    for (const [i, to] of unmatchedTheirs.entries()) {
      const { row, values } = unmatchedOurs[i]!;
      const ratio = to[0]! / values[0]!;
      if (!(ratio > 0.5 && ratio < 2)) {
        notes.push(`${unit.id}.${row}: implausible change ${values[0]} -> ${to[0]} ignored`);
        continue;
      }
      const fix = applyRowOverride(unit, row, to, 'dak.gg');
      if (fix) hotfixes.push(fix);
    }
  }
  data.hotfixes.push(...hotfixes);
  return { hotfixes, notes };
}

const ICONS: Record<string, string> = {
  scalehealth: 'Health',
  scalead: 'AD',
  scaleap: 'AP',
  scaleas: 'AS',
  scalearmor: 'Armor',
  scalemr: 'MR',
  scalecrit: 'CritChance',
  scaleda: 'DamageAmp',
  scalesv: 'Omnivamp',
  scaledr: 'Dura',
  mana: 'Mana',
  star: 'Star',
};
/** Translates DAK.GG's icon placeholders to the markup used everywhere else. */
const markup = (s: string): string =>
  s.replace(/%i:(\w+)%/g, (_, name: string) => {
    const icon = ICONS[name.toLowerCase()];
    return icon ? `<img id="Icon.${icon}"/>` : '';
  });
const STYLES: Record<string, number> = { bronze: 1, silver: 3, gold: 4, chromatic: 5, prismatic: 5, unique: 6 };

/**
 * Some traits are exported with a placeholder instead of their breakpoints (they are switched on
 * by game code). DAK.GG lists the real ones.
 */
export function repairTraits(data: GameData, pages: { en: Raw; zh: Raw }): string[] {
  const notes: string[] = [];
  const zh = new Map<string, Raw>((pages.zh?.traits ?? []).map((t: Raw) => [t.ingameKey, t]));
  const en = new Map<string, Raw>((pages.en?.traits ?? []).map((t: Raw) => [t.ingameKey, t]));
  for (const trait of data.traits) {
    if (trait.tiers.some((t) => t.min > 0)) continue;
    const page = en.get(trait.id);
    const styles = (page?.styles ?? []) as Raw[];
    if (!styles.some((s) => s.min > 0)) continue;
    trait.tiers = styles.map((s: Raw): TraitTier => {
      const text = (p: Raw) => (p?.stats?.[s.min] ? `(${s.min}) ${markup(p.stats[s.min])}` : `(${s.min})`);
      return { min: s.min, style: STYLES[s.style] ?? 1, desc: { en: text(page), zh: text(zh.get(trait.id) ?? page) } };
    });
    trait.unique = false;
    notes.push(`${trait.id}: breakpoints taken from DAK.GG (${trait.tiers.map((t) => t.min).join('/')})`);
  }
  return notes;
}

const squash = (s: string): string => s.replace(/<br\s*\/?>|%i:\w+%|\s+/gi, ' ');
/** Regular expression for literal text that does not care about white space. */
const literal = (s: string): string =>
  squash(s)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/ +/g, '\\s*');

/** Icons in DAK.GG's list of item attributes. */
const ITEM_STATS: Record<string, keyof ItemStats> = {
  scaleHealth: 'hp',
  scaleAD: 'ad',
  scaleAP: 'ap',
  scaleAS: 'as',
  scaleArmor: 'armor',
  scaleMR: 'mr',
  scaleCrit: 'crit',
  scaleDA: 'amp',
  scaleSV: 'vamp',
  scaleDR: 'dur',
  TFTManaRegen: 'regen',
};

/** Undoes the formatting of a printed number. */
function parsePrinted(text: string, format: Format): number | null {
  const n = Number(text.replace(/[%,x]/g, ''));
  if (!text || !Number.isFinite(n)) return null;
  switch (format) {
    case 'percent':
      return n / 100;
    case 'percentMinusOne':
      return 1 + n / 100;
    case 'invertedPercent':
      return 1 - n / 100;
    case 'minusOne':
      return n + 1;
    default:
      return n;
  }
}

/**
 * Lines our description template up with the finished text of another site and reads the numbers
 * out of it. Returns nothing when the wording differs.
 */
export function readValues(template: string, printed: string): { row: string; value: number }[] {
  const slots: { row: string | null; format: Format }[] = [];
  let pattern = '';
  for (const x of tokenize(template)) {
    if (x.t === 'text') pattern += literal(x.v);
    else if (x.t === 'icon' || x.t === 'break') pattern += '\\s*';
    else {
      pattern += '\\s*(\\?|[-+]?[\\d.,]*\\d%?|)\\s*';
      slots.push({ row: x.t === 'row' ? x.id : null, format: x.format });
    }
  }
  const m = slots.length ? new RegExp(`^${pattern}$`, 'i').exec(squash(printed)) : null;
  if (!m) return [];
  return slots.flatMap(({ row, format }, i) => {
    const value = row === null ? null : parsePrinted(m[i + 1]!, format);
    return row === null || value === null ? [] : [{ row, value }];
  });
}

/**
 * Does for augments, items and traits what `reconcileWithDakgg` does for champions, using the
 * numbers in the descriptions: tunables missing from the export are filled in, changed ones become
 * hotfixes.
 */
export function reconcileTexts(
  data: GameData,
  pages: { augments?: Raw; items?: Raw; traits?: Raw },
  /** For previews of the next patch, where a different number is a real change. */
  onlyGaps = false,
): { hotfixes: Hotfix[]; notes: string[] } {
  const hotfixes: Hotfix[] = [];
  const notes: string[] = [];

  const settle = (id: string, rows: Record<string, Row>, row: string, points: [number, number][], linear: boolean) => {
    const known = findRow(rows, row);
    const to = points.map((p) => p[1]);
    if (known === undefined) {
      rows[row] = compactRow(points);
      notes.push(`${id}.${row}: missing in the export, using ${to}`);
      return;
    }
    if (onlyGaps) return;
    const from = points.map((p) => rowAt(known, p[0], linear ? 'linear' : 'step'));
    // Printed numbers are rounded, so only clear differences count.
    if (from.every((v, i) => Math.abs(v - to[i]!) <= Math.max(0.0051, Math.abs(v) * 0.03))) return;
    if (from.some((v, i) => !(to[i]! / v > 0.4 && to[i]! / v < 2.5))) {
      notes.push(`${id}.${row}: implausible change ${from} -> ${to} ignored`);
      return;
    }
    const key = Object.keys(rows).find((k) => rows[k] === known)!;
    rows[key] = compactRow(points);
    hotfixes.push({ id, row: key, from, to, source: 'dak.gg' });
  };

  const settleStats = (item: ItemDef, printed: string) => {
    for (const m of printed.matchAll(/%i:(\w+)%\s*\+?(-?[\d.]+)(%?)/g)) {
      const stat = ITEM_STATS[m[1]!];
      if (!stat) continue;
      const to = Number(m[2]) / (m[3] ? 100 : 1);
      const from = item.stats[stat] ?? 0;
      if (Math.abs(from - to) <= 0.0051) continue;
      item.stats[stat] = to;
      hotfixes.push({ id: item.id, row: `stats.${stat}`, from: [from], to: [to], source: 'dak.gg' });
    }
  };

  for (const [kind, list] of [
    ['augments', data.augments],
    ['items', data.items],
  ] as const) {
    const byId = new Map<string, Raw>();
    const byName = new Map<string, Raw>();
    for (const p of (pages[kind]?.[kind] ?? []) as Raw[]) {
      byId.set(p.ingameKey, p);
      if (kind === 'augments') byName.set(p.name, p);
    }
    for (const x of list) {
      const page = byId.get(x.id) ?? byName.get(x.name.en);
      if (!page?.desc) continue;
      const seen = new Set<string>();
      for (const { row, value } of readValues(x.desc.en, page.desc)) {
        const known = findRow(x.rows, row);
        // Values that depend on the stage or a star level are printed for one of them only.
        if (seen.has(row) || Array.isArray(known)) continue;
        seen.add(row);
        settle(x.id, x.rows, row, [[1, value]], false);
      }
      if (kind === 'items' && !onlyGaps) settleStats(x as ItemDef, page.fromDesc ?? '');
    }
  }

  const traits = new Map<string, Raw>(((pages.traits?.traits ?? []) as Raw[]).map((t) => [t.ingameKey, t]));
  for (const trait of data.traits) {
    const page = traits.get(trait.id);
    if (!page) continue;
    for (const { row, value } of readValues(trait.desc.en, page.desc ?? '')) {
      if (!Array.isArray(findRow(trait.rows, row))) settle(trait.id, trait.rows, row, [[1, value]], true);
    }
    // One value per breakpoint; only complete series are comparable.
    const series = new Map<string, [number, number][]>();
    const mins = [...new Set(trait.tiers.map((t) => t.min))];
    for (const [i, min] of mins.entries()) {
      const tier = trait.tiers.find((t) => t.min === min)!;
      const template = (tier.desc?.en ?? '').replace(/^\s*\(?\d+\)\s*/, '');
      for (const { row, value } of readValues(template, page.stats?.[min] ?? '')) {
        series.set(row, [...(series.get(row) ?? []), [i + 1, value]]);
      }
    }
    for (const [row, points] of series) {
      if (points.length === mins.length) settle(trait.id, trait.rows, row, points, true);
    }
  }
  data.hotfixes.push(...hotfixes);
  return { hotfixes, notes };
}

/** One number of a champion, trait, item or augment. */
interface Slot {
  /** Values for the first `n` star levels or breakpoints. */
  read: (n: number) => number[];
  /** Returns null when nothing changes. */
  write: (to: number[], source: string) => Hotfix | null;
}

function findSlot(data: GameData, id: string, name: string): Slot | null {
  const item = data.items.find((x) => x.id === id);
  const stat = /^stats\.(\w+)$/.exec(name)?.[1] as keyof ItemStats | undefined;
  if (stat) {
    if (!item) return null;
    const read = () => [item.stats[stat] ?? 0];
    return {
      read,
      write(to, source) {
        const from = read();
        item.stats[stat] = to[0]!;
        return from[0] === to[0] ? null : { id, row: name, from, to, source };
      },
    };
  }
  const unit = data.units.find((x) => x.id === id);
  const trait = data.traits.find((x) => x.id === id);
  const rows = (unit?.ability ?? trait ?? item ?? data.augments.find((x) => x.id === id))?.rows ?? {};
  const row = Object.keys(rows).find((k) => k.trim().toLowerCase() === name.trim().toLowerCase());
  if (row === undefined) return null;
  const read = (n: number) => Array.from({ length: n }, (_, i) => rowAt(rows[row], i + 1, trait ? 'linear' : 'step'));
  return {
    read,
    write(to, source) {
      if (unit) return applyRowOverride(unit, row, to, source);
      const from = read(to.length);
      rows[row] = compactRow(to.map((v, i) => [i + 1, v]));
      return from.every((v, i) => v === to[i]) ? null : { id, row, from, to, source };
    },
  };
}

/**
 * Applies the corrections of the live patch to the preview of the next one. The preview comes from
 * the same export, so it has the same mistakes. Numbers that are different already are left alone.
 */
export function carryOver(next: GameData, hotfixes: Hotfix[]): Hotfix[] {
  const carried = hotfixes.filter((h) => {
    const slot = findSlot(next, h.id, h.row);
    if (!slot?.read(h.from.length).every((v, i) => near(v, h.from[i]!))) return false;
    slot.write(h.to, h.source);
    return true;
  });
  next.hotfixes.push(...carried);
  return carried;
}

/**
 * Hand-maintained corrections, keyed by patch. They stop applying when the patch is over. `row` is
 * a tunable of a champion, trait, item or augment, or `stats.<name>` of an item. `to` lists the
 * values per star level or breakpoint; numbers that never change have a single one.
 */
export interface OverrideFile {
  [patch: string]: { id: string; row: string; to: number[]; source: string }[];
}

export function applyOverrides(data: GameData, file: OverrideFile): Hotfix[] {
  const applied = (file[data.patch] ?? [])
    .map((o) => findSlot(data, o.id, o.row)?.write(o.to, o.source))
    .filter((x) => x != null);
  data.hotfixes.push(...applied);
  return applied;
}
