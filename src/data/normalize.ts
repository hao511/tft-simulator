import { compactRow, findRow, perStar } from './curves.ts';
import { attributes } from './text.ts';
import type {
  AbilityDef,
  AugmentDef,
  Calcs,
  CalcTerm,
  GameData,
  Hotfix,
  ItemDef,
  ItemKind,
  ItemStats,
  Loc,
  ResourceKind,
  RoleClass,
  RoleDamage,
  Rows,
  TraitDef,
  UnitDef,
  UnitStats,
  UnitVariant,
} from './types.ts';
import { DATA_SCHEMA } from './types.ts';

/**
 * Turns the raw exports into `GameData`. This module is pure and dependency free because it
 * runs in two places: in the scheduled update script (Node) and in the browser, where the app
 * can pick up a new patch before the hosted snapshots have been refreshed.
 *
 * The raw documents are third-party JSON, so they are treated as loosely typed on purpose.
 */
// biome-ignore lint/suspicious/noExplicitAny: raw third-party JSON
type Raw = any;

const PREFIX = 'TFTCalculationAttributes.';
const HP_STAR = [1, 1.8, 3.24, 5.832];

export interface RawSources {
  /** MetaTFT lookup export, English. */
  en: Raw;
  /** MetaTFT lookup export, Traditional Chinese. */
  zh: Raw;
  ddragonVersion: string;
  /** Data Dragon documents (zh_TW). Optional: only used to find image file names. */
  ddragon?: { champions?: Raw; traits?: Raw; items?: Raw; augments?: Raw };
  channel?: 'live' | 'pbe';
}

const byApi = (list: Raw[] | undefined): Map<string, Raw> =>
  new Map((list ?? []).map((x: Raw) => [x.apiName as string, x]));

const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').trim() : '');

function loc(en: unknown, zh: unknown): Loc {
  const e = clean(en);
  const z = clean(zh);
  return { en: e || z, zh: z || e };
}

function rows(table: Raw): Rows {
  const out: Rows = {};
  for (const [name, pts] of Object.entries(table ?? {})) {
    if (Array.isArray(pts) && pts.length) out[name] = compactRow(pts as [number, number][]);
  }
  return out;
}

function calcs(raw: Raw): Calcs {
  const out: Calcs = {};
  for (const [key, calc] of Object.entries(raw ?? {}) as [string, Raw][]) {
    const terms: CalcTerm[] = [];
    for (const t of calc.terms ?? []) {
      if (t.missingRow) continue;
      const term: CalcTerm = { op: t.op };
      if (t.type === 'scaled') {
        term.by = String(t.scaling).replace(PREFIX, '');
        term.k = t.coefficient ?? [1, 1, 1, 1];
      } else if (t.type === 'runtime') {
        term.runtime = true;
      } else {
        term.k = t.values;
      }
      if (t.row) term.row = t.row;
      if (t.preAdd) term.pre = t.preAdd;
      if (t.postAdd) term.post = t.postAdd;
      terms.push(term);
    }
    restoreSign(terms);
    if (terms.length) out[key.replace(PREFIX, '')] = terms;
  }
  return out;
}

/**
 * The export leaves out the sign of flat terms that come from a row. Mostly it does not matter, since the texts say
 * whether to show the share or the rest. In a share that ability power brings closer to 100%, x AP / (1 + x AP - x),
 * it does: with a plus, Vayne would have 22% instead of the 40% in her tooltip.
 */
function restoreSign(terms: CalcTerm[]): void {
  if (!terms.some((t) => t.op === 'add' && !t.row && !t.by && t.k?.every((k) => k === 1))) return;
  for (const t of terms) {
    if (t.op !== 'add' || !t.row || t.by || !t.k) continue;
    if (terms.some((x) => x.op === 'add' && x.by && x.row === t.row)) t.k = t.k.map((k) => -Math.abs(k));
  }
}

function ability(en: Raw, zh: Raw, table: Raw, calcSrc: Raw): AbilityDef {
  const footEn: Raw[] = en?.footer ?? [];
  const footZh: Raw[] = zh?.footer ?? [];
  return {
    name: loc(en?.name, zh?.name),
    desc: loc(en?.desc, zh?.desc),
    footer: footEn
      .map((f, i) => ({ f, z: footZh[i] }))
      .filter((x) => x.f.show !== false)
      .map((x) => ({ ...loc(x.f.desc, x.z?.desc), ...(x.f.row ? { row: x.f.row } : {}) })),
    rows: rows(table),
    calcs: calcs(calcSrc),
  };
}

function parseRole(role: string | null, tags: string[]): UnitDef['role'] {
  const m = /^DA_Role_(Attack|Magic|Hybrid)(Tank|Fighter|Assassin|Marksman|Caster|Specialist)(?:_(\w+))?$/.exec(
    role ?? '',
  );
  if (!m) {
    const t = /(Attack|Magic|Hybrid)?\W*(Tank|Fighter|Assassin|Marksman|Caster|Specialist)/.exec(tags.join(' '));
    return t ? { cls: t[2] as RoleClass, dmg: (t[1] as RoleDamage) ?? 'Hybrid', resource: 'Mana' } : null;
  }
  const resource: ResourceKind =
    m[3] === 'Manaless' ? 'None' : m[3] === 'Ammo' || m[3] === 'Rage' || m[3] === 'Time' ? m[3] : 'Mana';
  return { cls: m[2] as RoleClass, dmg: m[1] as RoleDamage, resource };
}

const ROLE_CLASSES: RoleClass[] = ['Tank', 'Fighter', 'Assassin', 'Marksman', 'Caster', 'Specialist'];

function roles(src: RawSources): GameData['roles'] {
  const out = {} as GameData['roles'];
  for (const cls of ROLE_CLASSES) {
    const key = `DA_Role_Attack${cls}`;
    const en = clean(src.en.roleData?.[key]?.desc);
    const num = (re: RegExp) => Number(re.exec(en)?.[1] ?? 0);
    const stage = /Gain (\d+)-(\d+)% Attack Speed/i.exec(en);
    out[cls] = {
      desc: loc(en, src.zh.roleData?.[key]?.desc),
      attackMana: num(/Attacks grant (\d+) Mana/i) || (cls === 'Specialist' ? 10 : 0),
      regen: num(/Gain (\d+) Mana Regen/i),
      offTargetDr: num(/Take (\d+)% less damage from all enemies except/i) / 100,
      asByStage: stage ? [Number(stage[1]) / 100, Number(stage[2]) / 100] : [0, 0],
      damageMana: /Mana from taking damage/i.test(en),
      taunting: /more likely to be targeted/i.test(en),
    };
  }
  return out;
}

function unitStats(s: Raw, table: Raw): UnitStats {
  const base = Number(s?.damage ?? 0);
  // Missing star levels are blended from their neighbours, which matches the in-game 1.5x per star.
  const ad = table?.AutoAttackDamage
    ? perStar(table.AutoAttackDamage, 'linear')
    : [1, 1.5, 2.25, 3].map((x) => base * x);
  const hp = Number(s?.hp ?? 0);
  return {
    hp: HP_STAR.map((x) => Math.round(hp * x)),
    ad,
    as: Number(s?.attackSpeed ?? 0),
    armor: Number(s?.armor ?? 0),
    mr: Number(s?.magicResist ?? 0),
    range: Number(s?.range ?? 1),
    mana: Number(s?.mana ?? 0),
    manaStart: Number(s?.initialMana ?? 0),
    crit: Number(s?.critChance ?? 0.25),
    critDmg: Number(s?.critMultiplier ?? 1.4),
  };
}

function variantStats(s: Raw): Partial<UnitStats> | undefined {
  if (!s) return undefined;
  const out: Partial<UnitStats> = {};
  if (s.hp) out.hp = HP_STAR.map((x) => Math.round(s.hp * x));
  if (s.damageByStar?.length === 4) out.ad = s.damageByStar;
  else if (s.damage) out.ad = [1, 1.5, 2.25, 3].map((x) => s.damage * x);
  if (s.attackSpeed) out.as = s.attackSpeed;
  if (s.armor) out.armor = s.armor;
  if (s.magicResist) out.mr = s.magicResist;
  if (s.range) out.range = s.range;
  if (s.mana) out.mana = s.mana;
  if (s.initialMana !== undefined && s.initialMana !== null) out.manaStart = s.initialMana;
  return Object.keys(out).length ? out : undefined;
}

function units(src: RawSources): UnitDef[] {
  const zh = byApi(src.zh.units);
  const images = src.ddragon?.champions?.data ?? {};
  return (src.en.units as Raw[])
    .filter((u) => u.stats && u.name)
    .map((u): UnitDef => {
      const z = zh.get(u.apiName);
      const variants: Record<string, UnitVariant> = {};
      const extra = Object.entries(u.extraAbilities ?? {}) as [string, Raw][];
      for (const [key, v] of extra) {
        const vz = z?.extraAbilities?.[key];
        const stats = variantStats(v.stats);
        variants[key] = {
          ...ability(v, vz, v.curveTable, v.attributeCalcs),
          ...(stats ? { stats } : {}),
          ...(v.traitApiNames?.length ? { traits: v.traitApiNames } : {}),
        };
      }
      return {
        id: u.apiName,
        name: loc(u.name, z?.name),
        cost: Number(u.shopTier ?? u.cost ?? 0),
        ...(u.shopTier && u.cost > u.shopTier ? { price: Number(u.cost) } : {}),
        traits: u.traitApiNames ?? [],
        role: parseRole(u.role, u.roleTags ?? []),
        stats: unitStats(u.stats, u.curveTable),
        ability: ability(u.ability, z?.ability, u.curveTable, u.attributeCalcs),
        variants,
        shop: Boolean(u.shopUnit),
        unlock: Boolean(u.unlock),
        ...(u.code ? { code: u.code } : {}),
        ...(images[u.apiName] ? { img: images[u.apiName].image.icon ?? images[u.apiName].image.full } : {}),
      };
    });
}

function traits(src: RawSources): TraitDef[] {
  const zh = byApi(src.zh.traits);
  const images = src.ddragon?.traits?.data ?? {};
  return (src.en.traits as Raw[]).map((t): TraitDef => {
    const z = zh.get(t.apiName);
    return {
      id: t.apiName,
      name: loc(t.name, z?.name),
      desc: loc(t.desc, z?.desc),
      unique: t.type === 'unique' || (t.effects ?? []).every((e: Raw) => e.style === 6),
      tiers: (t.effects ?? []).map((e: Raw, i: number) => ({
        min: e.minUnits,
        style: e.style,
        desc: loc(e.desc, z?.effects?.[i]?.desc),
      })),
      rows: rows(t.curveTable),
      calcs: calcs(t.attributeCalcs),
      units: (t.units ?? []).map((u: Raw) => (typeof u === 'string' ? u : u.unit)),
      ...(images[t.apiName] ? { img: images[t.apiName].image.full } : {}),
    };
  });
}

/** Maps the icon next to a number to the stat it stands for. */
const ICON_STAT: Record<string, keyof ItemStats> = {
  health: 'hp',
  ap: 'ap',
  ad: 'ad',
  as: 'as',
  mr: 'mr',
  armor: 'armor',
  manaregen: 'regen',
  mana: 'mana',
  critchance: 'crit',
  critdmg: 'critDmg',
  omnivamp: 'vamp',
  damageamp: 'amp',
  dura: 'dur',
};

/** Reads the stats an item grants from its stat line, so new items work without any code. */
export function parseStatLine(line: string, table: Rows): ItemStats {
  const out: ItemStats = {};
  for (const m of line.matchAll(/<(?:TFTCurveTable|TFTAttribute) ([^>]*?)\/>/g)) {
    const attr = attributes(m[1]!);
    // Stats calculated in game name the number they start from.
    const name = attr.row ?? attr.fallbackrow ?? '';
    const row = findRow(table, name);
    const icon = (attr.icon ?? '').toLowerCase().replace('icon.', '');
    let stat = ICON_STAT[icon];
    if (!stat || row === undefined) continue;
    let v = typeof row === 'number' ? row : row[0]![1];
    const format = (attr.format ?? '').toLowerCase();
    if (format === 'percentminusone') v -= 1;
    else if (format === 'invertedpercent') v = 1 - v;
    if (stat === 'hp' && format) stat = 'hpPct';
    if (stat === 'mana' && /regen/i.test(name)) stat = 'regen';
    if (!v) continue;
    out[stat] = Math.round(((out[stat] ?? 0) + v) * 1e4) / 1e4;
  }
  return out;
}

function itemKind(tags: string[], from: string[]): ItemKind {
  const has = (s: string) => tags.some((t) => t.includes(s));
  if (has('Consumable') || has('Reusable')) return 'consumable';
  if (has('Item.Component') || tags.includes('Component')) return 'component';
  if (has('Radiant')) return 'radiant';
  if (has('Artifact')) return 'artifact';
  if (has('Emblem')) return 'emblem';
  if (has('Support')) return 'support';
  return from.length ? 'craftable' : 'special';
}

function items(src: RawSources): ItemDef[] {
  const zh = byApi(src.zh.items);
  const images = src.ddragon?.items?.data ?? {};
  return (src.en.items as Raw[])
    .filter((i) => i.name)
    .map((i): ItemDef => {
      const z = zh.get(i.apiName);
      const tags: string[] = [...new Set<string>([...(i.tags ?? []), ...(i.itemTags ?? [])])].map((t) =>
        t.replace('Item.Equippable.', ''),
      );
      const table = rows(i.curveTable);
      const from: string[] = i.composition ?? [];
      const kind = itemKind(tags, from);
      const trait = kind === 'emblem' ? (i.associatedTraits ?? i.incompatibleTraits ?? [])[0] : undefined;
      return {
        id: i.apiName,
        name: loc(i.name, z?.name),
        desc: loc(i.desc, z?.desc),
        kind,
        from,
        ...(trait ? { trait } : {}),
        unique: Boolean(i.unique) || /Unique - only 1/i.test(i.desc ?? ''),
        tags,
        stats: parseStatLine(i.statLine ?? '', table),
        rows: table,
        calcs: calcs(i.attributeCalcs),
        ...(images[i.apiName] ? { img: images[i.apiName].image.full } : {}),
      };
    });
}

const TIER: Record<string, AugmentDef['tier']> = { Silver: 'silver', Gold: 'gold', Prismatic: 'prismatic' };

function augments(src: RawSources): AugmentDef[] {
  const zh = byApi(src.zh.augments);
  const images = src.ddragon?.augments?.data ?? {};
  const seen = new Set<string>();
  const out: AugmentDef[] = [];
  for (const a of src.en.augments as Raw[]) {
    if (!a.name || seen.has(a.apiName)) continue;
    seen.add(a.apiName);
    const z = zh.get(a.apiName);
    const tags: string[] = (a.tags ?? []).map((t: string) => t.replace('Augment.', ''));
    out.push({
      id: a.apiName,
      name: loc(a.name, z?.name),
      desc: loc(a.desc, z?.desc),
      tier: TIER[a.rarity] ?? 'gold',
      tags,
      traits: a.associatedTraits ?? [],
      rows: rows(a.curveTable),
      listed: !tags.includes('ExcludeFromCatalog'),
      ...(images[a.apiName] ? { img: images[a.apiName].image.full } : {}),
    });
  }
  return out;
}

/** `rls-19.2.0.6144448.Set19.Shipping.pbe` -> patch 19.2, build 6144448. */
export function parseRelease(release: string): { patch: string; build: string } {
  const m = /rls-(\d+\.\d+)\.\d+\.(\d+)/.exec(release ?? '');
  return { patch: m?.[1] ?? 'unknown', build: m?.[2] ?? '0' };
}

export function normalize(src: RawSources): GameData {
  const meta = src.en._metadata ?? {};
  const set = Number(/(\d+)/.exec(meta.set ?? src.en.set ?? '')?.[1] ?? 0);
  return {
    schema: DATA_SCHEMA,
    set,
    setKey: `TFTSet${set}`,
    ...parseRelease(meta.release),
    channel: src.channel ?? 'live',
    exportedAt: meta.generated ?? '',
    ddragon: src.ddragonVersion,
    hotfixes: [],
    roles: roles(src),
    units: units(src),
    traits: traits(src),
    items: items(src),
    augments: augments(src),
  };
}

/** Writes new per-star values into a unit's rows and into every formula fed by that row. */
export function applyRowOverride(unit: UnitDef, row: string, to: number[], source: string): Hotfix | null {
  const before = perStar(unit.ability.rows[row]);
  // A single number does not depend on the star level. Patch notes list two for expensive champions.
  const values = to.length === 1 ? before.map(() => to[0]!) : [...to];
  if (values.length < 3) values.push(...before.slice(values.length, 3));
  // Sources only list stars 1-3. Ability damage of 4-star champions is 1.7 times that of 3-star ones,
  // other numbers are set by hand and stay as they are.
  if (values.length < 4) {
    const ratio = before[3]! / before[2]!;
    values[3] = Math.abs(ratio - 1.7) < 0.02 ? Math.round(ratio * values[2]!) : before[3]!;
  }
  if (values.every((v, i) => Math.abs(v - before[i]!) < 1e-6)) return null;
  unit.ability.rows[row] = compactRow(values.map((v, i) => [i + 1, v]));
  for (const terms of Object.values(unit.ability.calcs)) {
    for (const t of terms) if (t.row === row) t.k = values;
    restoreSign(terms);
  }
  return { id: unit.id, row, from: before, to: values, source };
}
