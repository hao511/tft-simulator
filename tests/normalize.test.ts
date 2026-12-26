import { describe, expect, it } from 'vitest';
import {
  applyOverrides,
  carryOver,
  readValues,
  reconcileTexts,
  reconcileWithDakgg,
  repairTraits,
} from '../src/data/hotfix.ts';
import { contentHash, fetchLive, type GetJson, sanityCheck } from '../src/data/live.ts';
import { applyRowOverride, normalize, parseRelease, parseStatLine } from '../src/data/normalize.ts';
import { detectSet } from '../src/data/sources.ts';
import { augment, champion, gameData, item, trait } from './helpers.ts';

/** Shortened version of what the source delivers. */
const raw = (zh = false) => ({
  _metadata: { set: 'TFTSet19', release: 'rls-19.2.0.6144448.Set19.Shipping', generated: '2026-12-15' },
  roleData: {
    DA_Role_AttackTank: { desc: 'Mana from taking damage. Attacks grant 5 Mana. Is more likely to be targeted.' },
    DA_Role_AttackFighter: { desc: 'Gain 5-30% Attack Speed based on the stage. Attacks grant 10 Mana.' },
    DA_Role_AttackAssassin: {
      desc: 'Take 15% less damage from all enemies except your target. Attacks grant 10 Mana.',
    },
    DA_Role_AttackCaster: { desc: 'Attacks grant 7 Mana. Gain 2 Mana Regen.' },
  },
  units: [
    {
      apiName: 'DA_Hero19',
      name: zh ? '英雄' : 'Hero',
      shopTier: 3,
      shopUnit: true,
      role: 'DA_Role_MagicCaster',
      code: '1a2',
      traitApiNames: ['DA_Band19'],
      stats: { hp: 700, damage: 40, attackSpeed: 0.8, armor: 25, magicResist: 30, range: 4, mana: 60, initialMana: 10 },
      curveTable: {
        Damage: [
          [1, 200],
          [2, 300],
          [3, 450],
          [4, 900],
        ],
        Duration: [
          [1, 2],
          [4, 2],
        ],
      },
      attributeCalcs: {
        'TFTCalculationAttributes.MagicDamageCalc1': {
          terms: [
            {
              op: 'add',
              type: 'scaled',
              scaling: 'TFTCalculationAttributes.AbilityPower',
              coefficient: [200, 300, 450, 900],
              row: 'Damage',
            },
            { op: 'add', type: 'flat', values: [1, 1, 1, 1], missingRow: true },
          ],
        },
      },
      ability: {
        name: zh ? '技能' : 'Spell',
        desc: 'Deal <TFTCurveTable row="Damage"/> damage.',
        footer: [{ desc: 'Damage: 200/300/450', row: 'Damage', show: true }],
      },
      extraAbilities: { DA_Hero19_Alt: { name: 'Alt', desc: 'Alt', stats: { hp: 900, range: 1 }, curveTable: {} } },
    },
    { apiName: 'DA_Prop19', name: '' },
  ],
  traits: [
    {
      apiName: 'DA_Band19',
      name: zh ? '樂團' : 'Band',
      desc: '',
      effects: [
        { minUnits: 2, style: 1, desc: '(2) a' },
        { minUnits: 4, style: 4, desc: '(4) b' },
      ],
      curveTable: {},
    },
  ],
  items: [
    {
      apiName: 'DA_Sword',
      name: 'Sword',
      tags: ['Item.Equippable.Item.Component'],
      statLine: '<TFTCurveTable row="AD" Format="Percent" icon="Icon.AD"/>',
      curveTable: { AD: [[1, 0.1]] },
    },
    { apiName: 'DA_Blade', name: 'Blade', composition: ['DA_Sword', 'DA_Sword'], desc: 'Unique - only 1 per champion' },
    { apiName: 'DA_Emblem', name: 'Emblem', tags: ['Item.Equippable.Emblem'], associatedTraits: ['DA_Band19'] },
  ],
  augments: [
    { apiName: 'DA_Aug', name: 'Aug', rarity: 'Silver', tags: ['Augment.Combat'], curveTable: { X: [[1, 3]] } },
    { apiName: 'DA_Aug', name: 'Aug again', rarity: 'Gold' },
  ],
});
const normalized = () => normalize({ en: raw(), zh: raw(true), ddragonVersion: '16.24.1' });

describe('normalizing the export', () => {
  it('reads champions', () => {
    const data = normalized();
    expect(data).toMatchObject({ set: 19, setKey: 'TFTSet19', patch: '19.2', build: '6144448', channel: 'live' });
    expect(data.units).toHaveLength(1);
    const u = data.units[0]!;
    expect(u).toMatchObject({
      id: 'DA_Hero19',
      name: { en: 'Hero', zh: '英雄' },
      cost: 3,
      role: { cls: 'Caster', dmg: 'Magic', resource: 'Mana' },
      code: '1a2',
      shop: true,
    });
    expect(u.stats).toMatchObject({ hp: [700, 1260, 2268, 4082], ad: [40, 60, 90, 120], manaStart: 10, mana: 60 });
    expect(u.ability.rows.Duration).toBe(2);
    expect(u.ability.calcs.MagicDamageCalc1).toEqual([
      { op: 'add', by: 'AbilityPower', k: [200, 300, 450, 900], row: 'Damage' },
    ]);
    expect(u.variants.DA_Hero19_Alt?.stats).toMatchObject({ range: 1, hp: [900, 1620, 2916, 5249] });
  });

  it('keeps the price of champions that cost more than their tier', () => {
    const hero = (cost: number) => {
      const en = raw();
      Object.assign(en.units[0]!, { cost, shopTier: 5 });
      return normalize({ en, zh: en, ddragonVersion: '16.24.1' }).units[0]!;
    };
    expect(hero(7)).toMatchObject({ cost: 5, price: 7 });
    expect(hero(5).price).toBeUndefined();
  });

  it('restores the sign that the export leaves out of a share', () => {
    const share = (row: string, value: number) => ({ op: 'add', type: 'flat', values: Array(4).fill(value), row });
    const withPower = {
      op: 'add',
      type: 'scaled',
      scaling: 'TFTCalculationAttributes.AbilityPower',
      coefficient: Array(4).fill(0.4),
      row: 'Tumble',
    };
    const one = { op: 'add', type: 'flat', values: [1, 1, 1, 1] };
    const en = raw();
    Object.assign(en.units[0]!, {
      curveTable: { Tumble: [[1, 0.4]] },
      attributeCalcs: {
        'TFTCalculationAttributes.GenericCalc2': { terms: [one, withPower, share('Tumble', 0.4)] },
        'TFTCalculationAttributes.GenericCalc3': { terms: [one, share('Tumble', 0.4)] },
      },
    });
    const unit = normalize({ en, zh: en, ddragonVersion: '16.24.1' }).units[0]!;
    const flat = (name: string) => unit.ability.calcs[name]!.at(-1)!.k![0];
    expect(flat('GenericCalc2')).toBe(-0.4);
    expect(flat('GenericCalc3')).toBe(0.4);
    applyRowOverride(unit, 'Tumble', [0.5], 'patch notes');
    expect(flat('GenericCalc2')).toBe(-0.5);
  });

  it('reads role rules from their descriptions', () => {
    const { roles } = normalized();
    expect(roles.Tank).toMatchObject({ attackMana: 5, damageMana: true, taunting: true });
    expect(roles.Fighter.asByStage).toEqual([0.05, 0.3]);
    expect(roles.Assassin.offTargetDr).toBeCloseTo(0.15);
    expect(roles.Caster).toMatchObject({ attackMana: 7, regen: 2 });
  });

  it('reads traits, items and augments', () => {
    const { traits, items, augments } = normalized();
    expect(traits[0]!.tiers.map((t) => [t.min, t.style])).toEqual([
      [2, 1],
      [4, 4],
    ]);
    expect(items.map((i) => [i.kind, i.unique, i.trait])).toEqual([
      ['component', false, undefined],
      ['craftable', true, undefined],
      ['emblem', false, 'DA_Band19'],
    ]);
    expect(items[0]!.stats).toEqual({ ad: 0.1 });
    expect(augments.map((a) => [a.name.en, a.tier, a.rows])).toEqual([['Aug', 'silver', { X: 3 }]]);
  });

  it('understands release names and set numbers', () => {
    expect(parseRelease('rls-19.2.0.6144448.Set19.Shipping.pbe')).toEqual({ patch: '19.2', build: '6144448' });
    expect(parseRelease('something else')).toEqual({ patch: 'unknown', build: '0' });
    expect(detectSet(['DA_19_Ahri', 'DA_Jax19', 'TFT18_Old', 'Nobody'])).toBe(19);
  });

  it('reads item attributes from the stat line', () => {
    const line =
      '<TFTCurveTable row="HP" icon="Icon.Health"/> <TFTCurveTable row="HPP" Format="PercentMinusOne" icon="Icon.Health"/> <TFTCurveTable row="Dur" Format="InvertedPercent" icon="Icon.Dura"/> <TFTCurveTable row="Gone" icon="Icon.AP"/>';
    expect(parseStatLine(line, { HP: 150, HPP: 1.1, Dur: 0.9 })).toEqual({ hp: 150, hpPct: 0.1, dur: 0.1 });
  });
});

describe('mid-patch changes', () => {
  const page = (values: string) => ({
    champions: [{ ingameKey: 'DA_Hero19', health: [700], skill: { stats: [`Damage: ? [${values}]`] } }],
  });

  it('are found by comparing tooltips and also change the formulas', () => {
    const data = normalized();
    const { hotfixes } = reconcileWithDakgg(data, page('220 / 330 / 500'));
    expect(hotfixes).toEqual([
      { id: 'DA_Hero19', row: 'Damage', from: [200, 300, 450, 900], to: [220, 330, 500, 900], source: 'dak.gg' },
    ]);
    expect(data.units[0]!.ability.calcs.MagicDamageCalc1![0]!.k).toEqual([220, 330, 500, 900]);
    expect(data.hotfixes).toHaveLength(1);
  });

  it('scale the fourth star only where it follows the 1.7 rule', () => {
    const unit = normalized().units[0]!;
    applyRowOverride(unit, 'Damage', [200, 300, 480, 816], 'test');
    expect(applyRowOverride(unit, 'Damage', [190, 285, 450], 'test')?.to).toEqual([190, 285, 450, 765]);
  });

  it('are carried over to the preview of the next patch unless it has its own number', () => {
    const live = gameData({ items: [item('A', { stats: { hp: 100 }, rows: { Heal: 0.25, Amp: 0.1 } })] });
    live.hotfixes = [
      { id: 'A', row: 'stats.hp', from: [100], to: [150], source: 'x' },
      { id: 'A', row: 'Heal', from: [0.25], to: [0.2], source: 'x' },
      { id: 'A', row: 'Amp', from: [0.1], to: [0.2], source: 'x' },
      { id: 'Gone', row: 'Amp', from: [0.1], to: [0.2], source: 'x' },
    ];
    const next = gameData({ items: [item('A', { stats: { hp: 100 }, rows: { Heal: 0.25, Amp: 0.4 } })] });
    expect(carryOver(next, live.hotfixes)).toHaveLength(2);
    expect(next.items[0]).toMatchObject({ stats: { hp: 150 }, rows: { Heal: 0.2, Amp: 0.4 } });
    expect(next.hotfixes).toHaveLength(2);
  });

  it('of champions are carried over including their formulas', () => {
    const next = normalized();
    const fix = { id: 'DA_Hero19', row: 'Damage', from: [200, 300, 450, 900], to: [220, 330, 500, 900], source: 'x' };
    expect(carryOver(next, [fix])).toHaveLength(1);
    expect(next.units[0]!.ability.calcs.MagicDamageCalc1![0]!.k).toEqual([220, 330, 500, 900]);
  });

  it('are not invented when both sides agree or the change is implausible', () => {
    expect(reconcileWithDakgg(normalized(), page('200 / 300 / 450')).hotfixes).toEqual([]);
    const { hotfixes, notes } = reconcileWithDakgg(normalized(), page('2 / 3 / 4'));
    expect(hotfixes).toEqual([]);
    expect(notes).toHaveLength(1);
  });

  it('can be written down by hand for one patch', () => {
    const data = normalized();
    const fix = { id: 'DA_Hero19', row: 'Damage', to: [210, 310, 460], source: 'patch notes' };
    expect(applyOverrides(data, { '19.1': [fix] })).toEqual([]);
    expect(applyOverrides(data, { '19.2': [fix] })).toHaveLength(1);
    expect(applyRowOverride(data.units[0]!, 'Damage', [210, 310, 460], 'again')).toBeNull();
  });

  it('written by hand may leave out star levels', () => {
    const unit = normalized().units[0]!;
    applyRowOverride(unit, 'Damage', [210, 310], 'patch notes');
    expect(unit.ability.calcs.MagicDamageCalc1![0]!.k?.slice(0, 3)).toEqual([210, 310, 450]);
    applyRowOverride(unit, 'Damage', [99], 'patch notes');
    expect(unit.ability.rows.Damage).toBe(99);
    expect(unit.ability.calcs.MagicDamageCalc1![0]!.k).toEqual([99, 99, 99, 99]);
  });

  it('written by hand also reach items', () => {
    const data = gameData({ items: [item('A', { stats: { hp: 100 }, rows: { Heal: 0.25 } })] });
    const source = 'patch notes';
    const fixes = [
      { id: 'A', row: 'stats.hp', to: [150], source },
      { id: 'A', row: 'heal', to: [0.2], source },
      { id: 'A', row: 'Unknown', to: [1], source },
    ];
    expect(applyOverrides(data, { [data.patch]: fixes }).map((h) => [h.row, h.from, h.to])).toEqual([
      ['stats.hp', [100], [150]],
      ['Heal', [0.25], [0.2]],
    ]);
    expect(data.items[0]).toMatchObject({ stats: { hp: 150 }, rows: { Heal: 0.2 } });
  });
});

describe('cross-checking printed texts', () => {
  const template =
    'Gain <TFTCurveTable row="AD" Format="Percent"/> Attack Damage and <TFTCurveTable row="HP"/> Health.';

  it('reads numbers back out of a finished sentence', () => {
    expect(readValues(template, 'Gain 25% Attack Damage and 1,200 Health.')).toEqual([
      { row: 'AD', value: 0.25 },
      { row: 'HP', value: 1200 },
    ]);
    expect(readValues(template, 'Gain something else.')).toEqual([]);
  });

  it('fills gaps and corrects changed values', () => {
    const data = gameData({
      items: [item('DA_X', { desc: { en: template, zh: '' }, rows: { AD: 0.2 } })],
      augments: [augment('DA_Y', { desc: { en: template, zh: '' }, rows: { AD: 0.25, HP: 100 } })],
    });
    const { hotfixes, notes } = reconcileTexts(data, {
      items: { items: [{ ingameKey: 'DA_X', desc: 'Gain 25% Attack Damage and 150 Health.' }] },
      augments: { augments: [{ ingameKey: 'DA_Y', desc: 'Gain 25% Attack Damage and 100 Health.' }] },
    });
    expect(data.items[0]!.rows).toEqual({ AD: 0.25, HP: 150 });
    expect(hotfixes.map((h) => `${h.id}.${h.row}`)).toEqual(['DA_X.AD']);
    expect(notes).toHaveLength(1);
  });

  it('restores missing trait breakpoints', () => {
    const data = gameData({ traits: [trait('DA_Z', [0])] });
    const pages = {
      traits: [
        {
          ingameKey: 'DA_Z',
          stats: { 2: 'a', 5: 'b' },
          styles: [
            { min: 2, style: 'bronze' },
            { min: 5, style: 'gold' },
          ],
        },
      ],
    };
    expect(repairTraits(data, { en: pages, zh: pages })).toHaveLength(1);
    expect(data.traits[0]!.tiers.map((t) => [t.min, t.style])).toEqual([
      [2, 1],
      [5, 4],
    ]);
  });
});

describe('live update', () => {
  const server =
    (missing: RegExp | null = null): GetJson =>
    async (url, optional) => {
      const reply = (body: unknown) => ({ body, modified: 'Tue, 15 Dec 2026 00:00:00 GMT' });
      if (missing?.test(url)) {
        if (optional) return null;
        throw new Error(`404 ${url}`);
      }
      if (url.endsWith('versions.json')) return reply(['16.24.1', '16.23.1']);
      if (url.includes('tft-champion')) return reply({ data: { DA_Hero19: { image: { full: 'hero.png' } } } });
      if (url.includes('ddragon')) return reply({ data: {} });
      if (url.includes('metatft') && url.includes('_pbe_')) return null;
      if (url.includes('metatft')) return reply(raw(url.includes('zh_tw')));
      return reply({});
    };

  it('puts the sources together', async () => {
    const r = await fetchLive(server(), { pbe: true });
    expect(r.set).toBe(19);
    expect(r.data.patch).toBe('19.2');
    expect(r.data.units[0]!.img).toBe('hero.png');
    expect(r.pbe).toBeNull();
    expect(r.modified).toContain('2026');
  });

  it('works without the optional cross-check, but not without the data itself', async () => {
    await expect(fetchLive(server(/dakgg/))).resolves.toBeTruthy();
    await expect(fetchLive(server(/metatft/))).rejects.toThrow(/No live export/);
    await expect(fetchLive(server(/tft-champion/))).rejects.toThrow(/which set/);
  });

  it('refuses half-finished exports', () => {
    expect(sanityCheck(normalized()).join()).toMatch(/only 1 shop champions/);
    const units = Array.from({ length: 60 }, (_, i) => champion(`C${i}`, i ? {} : { hp: 0 }));
    expect(sanityCheck(gameData({ units })).join()).toMatch(/without health: C0/);
  });

  it('ignores re-exports without changes', async () => {
    const a = normalized();
    const b = { ...normalized(), exportedAt: 'later', build: '7', ddragon: '17.1.1' };
    expect(await contentHash(b)).toBe(await contentHash(a));
    b.units[0]!.stats.armor++;
    expect(await contentHash(b)).not.toBe(await contentHash(a));
  });
});
