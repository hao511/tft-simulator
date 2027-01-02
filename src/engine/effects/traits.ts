import { findRow, rowAt } from '../../data/curves.ts';
import type { TraitDef } from '../../data/types.ts';
import { cellAt, colOf, distance, distanceToRay, gap, MIDDLE, pointOf, rowOf, toBoard } from '../hex.ts';
import { closest, isStrongest, lowest, maxBy, minBy, missing, ring, strength } from '../kits/lib.ts';
import { rush } from '../kits/other.ts';
import { thresholds } from '../roster.ts';
import { RULES } from '../rules.ts';
import type { Fidelity, ParamDef, PrepareCtx, TraitCtx, TraitScript } from '../script.ts';
import type { Team } from '../sim.ts';
import type { Bonus } from '../stats.ts';
import type { Hit, Unit } from '../unit.ts';

/** Traits that only matter between fights. */
const noncombat: TraitScript = { fidelity: 'noncombat', apply() {} };
/** Traits whose rules live in the champion's own script. */
const inKit: TraitScript = { fidelity: 'full', apply() {} };

const both = (amount: number): Bonus => ({ ad: amount, ap: amount });
const resists = (amount: number): Bonus => ({ armor: amount, mr: amount });

/** Adds an ally that comes with the trait. */
function enlist({ team, sim }: PrepareCtx, id: string, cell: number, star = 1, variant?: string): Unit | null {
  const def = sim.data.units.find((u) => u.id === id);
  return def ? sim.enlist({ team, def, star, cell, ...(variant ? { variant } : {}) }) : null;
}

const bestCell = ({ team, sim }: PrepareCtx, score: (cell: number) => number): number => sim.ownCell(team, score);

const classes: Record<string, TraitScript> = {
  DA_Arcanist19: {
    apply({ allies, holders, row }) {
      for (const u of allies) u.add({ ap: row(holders.includes(u) ? 'ArcanistAP' : 'NonArcanistAP') });
    },
  },

  DA_Bodyguard19: {
    apply({ trait, sim, allies, holders, row }) {
      for (const u of allies) {
        u.buff(trait.id, resists(row(holders.includes(u) ? 'BodyguardDefensees' : 'NonBodyguardDefenses')));
      }
      sim.on('death', (x) => {
        if (holders.includes(x) && !holders.some((u) => u.alive)) for (const u of allies) u.unbuff(trait.id);
      });
    },
  },

  DA_Choreographer19: {
    apply({ trait, sim, team, allies, holders, row }) {
      for (const u of allies) {
        const mul = holders.includes(u) ? row('ChoreographerPercentMult') : 1;
        if (toBoard(team.id, u.startCell).row >= 2) u.add({ amp: row('DamageAmp') * mul });
        else sim.onStart(() => void sim.shield(null, u, row('Shield') * mul, undefined, trait.id));
      }
    },
  },

  // Every game a different group of champions collaborates; the player marks them on the board.
  DA_Collab19: {
    apply({ holders, row }) {
      const need = row('CollabDamageInstancesToTrigger');
      for (const u of holders) {
        let n = 0;
        const count = () => {
          if (++n === need) u.add(both(row('CollabInspiredADAP')));
        };
        u.on('dealt', count);
        u.on('taken', count);
      }
    },
  },

  DA_Encore19: {
    apply({ holders, row }) {
      for (const u of holders) u.vars.encore = row('RecastEffectiveness');
    },
  },

  DA_Frontman19: {
    apply({ trait, allies, holders, row }) {
      for (const u of allies) u.add({ hp: row('AllyMaxHealth') });
      for (const u of holders) {
        u.buff(trait.id, { hpPct: row('TitanPreCast') });
        const off = u.on('castStart', () => {
          off();
          u.buff(trait.id, { hpPct: row('TitanPostCast') });
        });
      }
    },
  },

  DA_Hitmaker19: {
    apply({ holders, row }) {
      for (const u of holders) u.add({ ad: row('BaseAD') });
      const byItems = [...holders].sort((a, b) => b.items.length - a.items.length || strength(b) - strength(a));
      // Whoever holds the emblem is a Big Shot on top of the others.
      const extra = byItems.filter((u) => u.items.includes('DA_Hitmaker19_Emblem'));
      const best = byItems.filter((u) => !extra.includes(u)).slice(0, row('NumHitmakers'));
      for (const u of [...best, ...extra]) u.add({ ad: row('BonusAD') });
    },
  },

  DA_Juggernaut19: {
    apply({ holders, row }) {
      const min = row('MinFrontmanDurability');
      const max = row('MaxFrontmanDurability');
      for (const u of holders) u.addLive((x) => ({ dur: min + (max - min) * missing(x) }));
    },
  },

  DA_Manager19: {
    params: [
      {
        key: 'spotlight',
        label: { en: 'Spotlight hexes', zh: '聚光燈棋格' },
        type: 'cells',
        def: [],
        count: 3,
        hint: {
          en: 'Whoever starts the fight here gets the bonuses: one hex, or three with Stakeholder Management. Left empty: your strongest champions.',
          zh: '開局站在這裡的友軍會獲得加成：平常 1 格，有「相關人員管理」時 3 格。未指定時給最強的英雄。',
        },
      },
    ],
    apply({ sim, team, allies, holders, row, cells, augment }) {
      const meeting =
        augment('DA_Augment19_Manager_StakeholderMeeting') ?? augment('DA_Augment19_Manager_StakeholderMeetingLate');
      const chosen = cells('spotlight');
      const n = meeting ? 3 : 1;
      const best = [...allies].sort((a, b) => strength(b) - strength(a));
      const stars = (chosen.length ? allies.filter((u) => chosen.includes(u.startCell)) : best).slice(0, n);
      if (stars[0]) team.vars.spotlight = stars[0].id;
      for (const u of stars) {
        const own = meeting && holders.includes(u);
        if (own) u.add({ hpPct: meeting('HealthPercent') - 1 });
        const f = own ? meeting('HexPercentIncrease') : 1;
        const shine = () => {
          u.add(both(row('ADAP') * f));
          sim.gainMana(u, row('Mana') * f);
        };
        sim.onStart(() => {
          shine();
          sim.every(row('Interval'), shine, { owner: u });
        });
      }
    },
  },

  DA_Mosher19: {
    apply({ holders, row }) {
      for (const u of holders) {
        u.addLive((x) => {
          const f = 1 + row('IncreaseMaxBasedOnMissingHealth') * missing(x);
          return { as: row('AttackSpeed') * f, vamp: row('Omnivamp') * f };
        });
      }
    },
  },

  DA_Prodigy19: {
    apply({ trait, sim, team, allies, holders, row }) {
      for (const u of allies)
        u.add({ regen: row(holders.includes(u) ? 'ProdigyBonusManaRegen' : 'AllyBonusManaRegen') });
      const share = row('PercentDamageAllyHeal');
      if (!share) return;
      for (const u of holders) {
        u.on('dealt', (h) => {
          const ally = h.kind === 'ability' ? lowest(team.alive.filter((x) => x.targetable)) : null;
          if (ally) sim.heal(u, ally, h.dealt * share, trait.id);
        });
      }
    },
  },

  DA_Renegade19: {
    apply({ holders, row }) {
      for (const u of holders) {
        u.precision++;
        u.add({ crit: row('CritChance'), critDmg: row('CritDamage'), dur: row('Durability') });
      }
    },
  },

  DA_Swiftstriker19: {
    apply({ trait, sim, allies, holders, row }) {
      for (const u of allies) u.add({ as: row('TeamAS') });
      for (const u of holders) {
        const max = row('Stacks');
        sim.every(row('Period'), () => void u.buff(trait.id, { as: row('SwiftieAS'), max }), { owner: u, times: max });
      }
    },
  },

  DA_Trickshot19: {
    apply({ trait, sim, holders, row }) {
      const share = row('RichochetDamage');
      const bounce = (u: Unit, h: Hit, from: Unit, part: number, left: number) => {
        const next = sim.byDistance(from.cell, sim.foesNear(u, from.cell, RULES.ricochetRange)).find((x) => x !== from);
        if (!next) return;
        const time = Math.max(0.05, distance(from.cell, next.cell) / RULES.ricochetSpeed);
        sim.rec?.missile(sim, { ...from.pos }, next, time, 'ricochet', u);
        sim.after(time, () => {
          if (!next.targetable) return;
          sim.damage({ src: u, tgt: next, amount: h.raw * part, type: h.type, by: trait.id, crit: false });
          u.emit('ricochet', h, next, part);
          if (left > 1) bounce(u, h, next, part * share, left - 1);
        });
      };
      for (const u of holders) {
        u.on('dealt', (h) => {
          if (h.by === trait.id || h.lingering || (h.kind !== 'attack' && h.kind !== 'ability')) return;
          bounce(u, h, h.tgt, share, row('NumRichochets'));
        });
      }
    },
  },
};

/** Percent granted by 1 to 10 decibels in a channel of the Illbeats mixer. Measured by the community. */
const DECIBELS = {
  hp: [1.8, 3.6, 5.2, 6.8, 8.4, 10, 11.6, 13.2, 14.6, 16],
  ad: [3.5, 7, 10.2, 13.4, 16.2, 19, 21.5, 24, 26, 28],
  ap: [3.2, 6.4, 9.4, 12.4, 14.9, 17.4, 19.7, 22, 24, 26],
};
const channel = (key: string, en: string, zh: string): ParamDef => ({
  key,
  label: { en, zh },
  type: 'number',
  def: 0,
  min: 0,
  max: 10,
  step: 1,
});

/** Team bonus of every Heartsteel member. */
const HEARTSTEEL: Record<string, (row: TraitCtx['row']) => Bonus> = {
  DA_Sett19: (row) => ({ hp: row('SettHealth') }),
  DA_Kayn19: (row) => ({ ad: row('KaynAD') }),
  DA_Ezreal19: (row) => ({ crit: row('EzrealCritChance') }),
  DA_KSante19: (row) => resists(row('KSanteArmorMR')),
  DA_Alune19: (row) => ({ ap: row('AluneAP') }),
  DA_Yone19: (row) => ({ vamp: row('YoneOmnivamp') }),
  DA_Aphelios19: (row) => ({ as: row('ApheliosAS') }),
  DA_Sona19: (row) => ({ support: row('SonaHealShieldPower') }),
};

const IDOL = 'TFT19_Demonvision_InfernalIdol';
/**
 * The export has no table for these, so they come from https://tftraits.com/traits/rock/. Health of the
 * Infernal Idol by breakpoint as [stage, share of its base health], and its attack damage and ability
 * power for every Rock star level.
 */
const IDOL_HEALTH: [number, number][][] = [
  [
    [1, 0.75],
    [3, 1.35],
    [4, 2.4],
    [5, 3.05],
    [6, 3.75],
  ],
  [
    [1, 1],
    [3, 1.45],
    [4, 2.6],
    [5, 3.85],
    [6, 5.25],
  ],
  [
    [1, 0.8],
    [3, 1.7],
    [4, 3.3],
    [5, 5],
    [6, 6.5],
  ],
  [
    [1, 1.2],
    [3, 3.25],
    [4, 4.75],
    [5, 7.5],
    [6, 8.5],
  ],
];
const IDOL_POWER = 0.1;

/** The fans of the Ionic Spark prismatic: three waves run over the board, 1.5 seconds apart. */
const FANS = { damage: 700, pen: 0.5, every: 1.5, ramp: [0.5, 1, 1.5], cross: 1 };

/** Traits that belong to a single champion. */
export const isUnique = (t: TraitDef): boolean => t.tiers.every((x) => x.style === 6);
/** Bands (origins) as opposed to classes. */
export const isBand = (t: TraitDef): boolean => !isUnique(t) && !(t.id in classes);

/** Traits a team has reached at least one breakpoint of, with the medal they show. */
export function activeTraits(team: Team): { trait: TraitDef; count: number; tier: number; style: number }[] {
  const out: { trait: TraitDef; count: number; tier: number; style: number }[] = [];
  for (const [id, { count, tier }] of team.traits) {
    const trait = team.sim.data.traits.find((t) => t.id === id);
    if (!trait || !tier) continue;
    const { mins } = thresholds(trait);
    const reached = trait.tiers
      .filter((t) => t.min > 0 && t.min <= count && mins.indexOf(t.min) < tier)
      .sort((a, b) => b.min - a.min)[0];
    if (reached) out.push({ trait, count, tier, style: reached.style });
  }
  return out;
}

const bands: Record<string, TraitScript> = {
  DA_OceanSong19: {
    params: [
      {
        key: 'instruments',
        label: { en: 'Instruments', zh: '樂器位置' },
        type: 'cells',
        def: [],
        count: 2,
        unit: 'TFT19_Ukelele',
        hint: {
          en: 'One instrument at 3 Beach Pop, two at 5. Left empty: placed next to as many Beach Pop champions as possible.',
          zh: '3 海灘流行樂有 1 個樂器，5 以上有 2 個。未指定時自動放在最多海灘流行樂英雄旁邊。',
        },
      },
    ],
    prepare(c) {
      const wanted = c.cells('instruments');
      const n = c.tier >= 2 ? 2 : 1;
      const covered = new Set<Unit>();
      for (let i = 0; i < n; i++) {
        const near = (cell: number) => c.holders.filter((u) => !covered.has(u) && distance(u.cell, cell) === 1);
        const cell = wanted[i] ?? bestCell(c, (x) => near(x).length + toBoard(c.team.id, x).row * 0.01);
        const u = enlist(c, i ? 'TFT19_Bongos' : 'TFT19_Ukelele', cell);
        if (u) for (const x of near(u.cell)) covered.add(x);
      }
    },
    apply({ trait, sim, team, tier, allies, holders, row }) {
      const props = team.units.filter((u) =>
        /^TFT19_(Bongos|Maracas|Panflute|Rainstick|Steeldrum|Ukelele)$/.test(u.def.id),
      );
      const empowered = allies.filter((u) => props.some((p) => distance(p.startCell, u.startCell) === 1));
      for (const u of empowered) if (holders.includes(u)) u.add({ as: row('AttackSpeed') });
      sim.every(row('RegenEveryXSeconds'), () => {
        for (const u of empowered) {
          sim.heal(null, u, u.maxHp * row('HPRegen'), trait.id);
          if (holders.includes(u)) sim.gainMana(u, row('ManaRegen'));
        }
      });
      if (tier < 3) return;
      sim.every(row('OceanBreezeAfterXSeconds'), () => {
        for (const u of holders) {
          sim.heal(null, u, u.maxHp * row('OceanBreezeHealing'), trait.id);
          sim.gainMana(u, row('OceanBreezeMana'));
        }
      });
    },
  },

  DA_DemonVision19: {
    params: [
      {
        key: 'idol',
        label: { en: 'Infernal Idol', zh: '煉獄偶像位置' },
        type: 'cells',
        def: [],
        count: 1,
        unit: IDOL,
      },
    ],
    prepare(c) {
      const [cell] = c.cells('idol');
      const auto = bestCell(c, (x) => -toBoard(c.team.id, x).row * 10 - Math.abs(3 - colOf(x)));
      const u = enlist(c, IDOL, cell ?? auto, Math.min(4, c.tier), 'DA_Demonvision19_InfernalIdol');
      if (!u) return;
      const stars = c.holders.reduce((s, x) => s + x.star, 0);
      const growth = rowAt(IDOL_HEALTH[u.star - 1], c.sim.stage, 'linear');
      u.base.hp = u.def.stats.hp[0]! * (growth + u.row('HPPerTraitTotalStarlevel') * stars);
      u.base.ad = u.row('ADPerTier');
      u.add(both(IDOL_POWER * stars));
      c.sim.onStart(() => u.setStatus('invulnerable', 1, u.row('SpawnInvulnerableTime'), u));
    },
    apply({ trait, sim, team, tier, holders, row }) {
      const idol = team.units.find((u) => u.def.id === IDOL);
      if (!idol || tier < 2) return;
      const rock = holders.filter((u) => u !== idol);
      let sung = 0;
      for (const u of rock) {
        u.on('dealt', (h) => {
          if (!idol.alive) return;
          sim.heal(null, idol, h.dealt * row('HealPercent'), trait.id);
          sung += h.dealt;
        });
      }
      if (tier < 4) return;
      sim.every(
        row('DamageRepeatDuration'),
        () => {
          const amount = sung * row('DamageRepeatPercent');
          sung = 0;
          const targets = closest(idol, row('DamageRepeatNumTargets'));
          for (const x of targets) {
            sim.missile(idol, x, (y) => {
              sim.damage({
                src: idol,
                tgt: y,
                amount: amount / targets.length,
                type: 'magic',
                kind: 'proc',
                by: trait.id,
              });
            });
          }
        },
        { owner: idol },
      );
    },
  },

  DA_EDM19: inKit,

  DA_GlitterBomb19: {
    params: [
      {
        key: 'hype',
        label: { en: 'Hype', zh: '目前熱潮' },
        type: 'number',
        def: 0,
        min: 0,
        max: 9999,
        step: 5,
        hint: { en: 'Kobuko turns Hype into Health.', zh: '柯布柯會把熱潮轉成生命。' },
      },
    ],
    apply({ holders, row }) {
      for (const u of holders) u.add({ hp: row('BaseHealth'), as: row('BaseAttackSpeed') });
    },
  },

  DA_Heartsteel19: {
    fidelity: 'approx',
    params: [
      {
        key: 'biases',
        label: { en: 'Biases', zh: '本命成員' },
        type: 'champions',
        trait: 'DA_Heartsteel19',
        def: [],
        count: 2,
        hint: { en: 'One from 3 Heartsteel, two from 5.', zh: '3 心鋼之聲可選 1 位，5 以上可選 2 位。' },
      },
      {
        key: 'prismatic',
        label: { en: 'Prismatic quest completed', zh: '已完成稜鏡任務' },
        type: 'toggle',
        def: false,
      },
    ],
    apply({ sim, foe, tier, allies, holders, row, picked, augment }) {
      const members = new Set(holders.map((u) => u.baseId));
      const bonuses: Bonus[] = [...members].map((id) => HEARTSTEEL[id]?.(row) ?? { dur: row('EmblemDurability') });
      const give = (u: Unit, f: number) => {
        for (const b of bonuses) u.add(Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v * f])));
      };
      const squad = augment('DA_Augment19_Heartsteel_SmallSquad');
      const small = squad && members.size <= squad('MaxHeartsteelChamps') ? squad('BonusPercentIncrease') : 0;
      for (const u of allies) give(u, 1 + small);
      const solo = augment('DA_Augment19_Heartsteel_BigSolo');
      const emblem = sim.data.items.find((i) => i.id === 'DA_Heartsteel19_Emblem');
      for (const u of picked('biases').slice(0, row('NumBiases'))) {
        u.vars.bias = 1;
        if (solo) give(u, solo('ActiveBonusPercentIncrease'));
        if (emblem && u.items.includes(emblem.id)) give(u, rowAt(findRow(emblem.rows, 'BiasStatPercentage'), 1));
      }
      if (tier < 4) return;
      // The tooltip promises more than this ("StanIncreaseTooltip1"), the live game does not give it.
      for (const u of holders) give(u, row('StanPercentIncrease'));
      if (tier < 5) return;
      for (const u of holders) {
        u.add({
          ...both(row('PrismaticBonusADAP')),
          ...resists(row('PrismaticBonusARMR')),
          as: row('PrismaticBonusAS'),
        });
      }
      // The tour car crosses the enemy side early in the fight.
      sim.after(2, () => {
        const driver = maxBy(
          holders.filter((u) => u.alive),
          strength,
        );
        for (const x of foe.units) {
          if (!x.targetable) continue;
          sim.damage({
            src: driver,
            tgt: x,
            amount: x.maxHp * row('PrismaticCarHitMaxHealthDamage'),
            type: 'magic',
            kind: 'proc',
            by: 'DA_Heartsteel19',
            fixed: true,
          });
        }
      });
    },
  },

  DA_Heavenscale19: {
    apply({ team, holders, row }) {
      const stats = row('HeavenscaleStats') * team.level;
      for (const u of holders) {
        u.add({ ...both(stats / 100), ...resists(stats), hpPct: row('HeavenscaleHPPercent') * team.level });
      }
    },
  },

  DA_Illbeats19: {
    params: [
      channel('hp', 'Health decibels', '生命分貝'),
      channel('ad', 'Attack Damage decibels', '物攻分貝'),
      channel('ap', 'Ability Power decibels', '魔攻分貝'),
      channel('gold', 'Gold decibels', '金錢分貝'),
    ],
    apply({ allies, holders, row, param }) {
      let left = row('Remix');
      const cap = row('MaxRemixPerChannel');
      const wish = { hp: param<number>('hp'), ad: param<number>('ad'), ap: param<number>('ap') };
      // An untouched mixer is filled channel by channel.
      if (!wish.hp && !wish.ad && !wish.ap && !param<number>('gold')) wish.hp = wish.ad = wish.ap = cap;
      const mix: Bonus = {};
      for (const [k, stat] of [
        ['hp', 'hpPct'],
        ['ad', 'ad'],
        ['ap', 'ap'],
      ] as const) {
        const n = Math.max(0, Math.min(cap, left, Math.round(wish[k])));
        left -= n;
        if (n) mix[stat] = (DECIBELS[k][n - 1]! / 100) * row('StatMult');
      }
      for (const u of allies) {
        const f = holders.includes(u) ? 1 : row('SelflessStatMult');
        u.add({ hpPct: (mix.hpPct ?? 0) * f, ad: (mix.ad ?? 0) * f, ap: (mix.ap ?? 0) * f });
      }
    },
  },

  DA_IonicSpark19: {
    fidelity: 'approx',
    params: [
      {
        key: 'prismatic',
        label: { en: 'Prismatic quest completed', zh: '已完成稜鏡任務' },
        type: 'toggle',
        def: false,
      },
    ],
    apply({ trait, sim, team, foe, tier, holders, row }) {
      for (const u of holders) u.add({ hp: row('BonusHealth') });
      const queue = [...holders].sort((a, b) => b.items.length - a.items.length || strength(b) - strength(a));
      let next = 0;
      sim.every(row('LetterFrequency'), () => {
        for (const u of holders) {
          if (!u.alive) continue;
          sim.heal(null, u, u.maxHp * row('LetterHealPercent'), trait.id);
          u.add({ as: row('LetterASGain') });
        }
        if (tier < 2) return;
        // Personal gifts reach one member at a time, best equipped first, and nobody twice.
        while (next < queue.length) {
          const u = queue[next++]!;
          if (!u.alive) continue;
          u.add(u.def.role?.dmg === 'Magic' ? { ap: row('PersonalGiftAP') } : { ad: row('PersonalGiftAD') });
          break;
        }
      });
      if (tier < 4) return;
      const back = team.id === 0 ? 7 : 0;
      sim.every(
        FANS.every,
        (n) => {
          const [from, to] = [pointOf(cellAt(back, 3)), pointOf(cellAt(7 - back, 3))];
          sim.rec?.line(sim, team.id, from, to, 3.5, FANS.cross, 'wind');
          for (const x of foe.alive) {
            // The crowd starts behind its own team and reaches the front row first.
            const way = Math.abs(rowOf(x.cell) - back) / 7;
            sim.after(FANS.cross * way, () => {
              if (!x.targetable) return;
              const amount = FANS.damage * FANS.ramp[n]!;
              sim.damage({ src: null, tgt: x, amount, type: 'magic', kind: 'proc', by: trait.id, pen: FANS.pen });
            });
          }
        },
        { times: FANS.ramp.length },
      );
    },
  },

  DA_Jazz19: {
    apply({ team, tier, allies, holders, row, augment }) {
      const n = activeTraits(team).filter((t) => !isUnique(t.trait)).length;
      const own = (tier >= 3 ? row('JazzChampionBonus') : 0) + (augment('DA_Jazz19_DigOnThis')?.('BonusPercent') ?? 0);
      for (const u of allies) {
        const f = n * (holders.includes(u) ? 1 + own : 1);
        u.add({ hpPct: row('JazzHealthPercent') * f, amp: row('JazzDamageAmp') * f });
      }
    },
  },

  DA_KDA19: {
    count: (holders) => holders.reduce((s, u) => s + u.star, 0),
    prepare({ tier, holders }) {
      if (tier >= 7) for (const u of holders) u.setStar(4);
    },
    apply({ trait, sim, foe, tier, holders, row }) {
      const boost = tier >= 4 ? row('PreviousTraitBoost') : 1;
      const sing = () => {
        const band = holders.filter((u) => u.alive);
        for (const u of band) {
          u.add({ manaCost: row('ManaReduction') * boost });
          if (tier >= 2) sim.shield(null, u, u.maxHp * row('MaxHealthShield') * boost, row('ShieldDuration'), trait.id);
          if (tier >= 3) u.buff(trait.id, { as: row('DecayingAS') * boost, time: row('ASDuration'), decay: true });
        }
        if (tier >= 5) for (const x of foe.alive) sim.cc(null, x, 'stun', row('StunDuration'));
        if (tier >= 6) {
          // The damage panel of the game has a row for the trait itself, also below this breakpoint.
          const time = row('DamageOverSeconds');
          sim.every(
            1,
            () => {
              for (const x of foe.alive) {
                const amount = (x.maxHp * row('PercentMaxHealthDamage')) / time;
                sim.damage({ src: null, tgt: x, amount, type: 'magic', kind: 'dot', by: trait.id });
              }
            },
            { times: time },
          );
        }
      };
      sim.onStart(sing);
      sim.after(row('MidCombatTrigger'), sing);
    },
  },

  DA_Pentakill19: {
    params: [
      {
        key: 'prismatic',
        label: { en: 'Prismatic quest completed', zh: '已完成稜鏡任務' },
        type: 'toggle',
        def: false,
      },
    ],
    apply({ trait, sim, team, foe, tier, holders, row }) {
      for (const u of holders) u.add(both(row('ADAP')));
      const ghoul = sim.data.units.find((u) => u.id === 'DA_19_Pentakill_Ghoul');
      const maiden = sim.data.units.find((u) => u.id === 'DA_19_Pentakill_Maiden');
      const total = row('NumGhouls');
      let raised = 0;
      const lead = maxBy(holders, strength);
      const mark = (x: Unit) => {
        if (x.team !== foe || !x.def.role) return;
        x.onBelow(row('ExecuteThreshold'), () => {
          if (raised < total) sim.execute(lead, x, trait.id);
        });
      };
      for (const x of foe.units) mark(x);
      sim.on('summoned', mark);
      // In broadcasts of patch 19.2b a ghoul leaps out of its victim to the free hex next to an enemy that is the
      // closest to the middle of the board. The Iron Maiden rises where her victim died. Ghouls of the enemy count as
      // victims too, and the mark at the health bar shows that the star level follows the breakpoint.
      const leap = (u: Unit) => {
        const spots = sim.freeCells().filter((c) => foe.alive.some((x) => distance(x.cell, c) === 1));
        const spot = minBy(spots, (c) => gap(pointOf(c), MIDDLE));
        if (spot !== null) sim.dash(u, spot, { speed: gap(u.pos, pointOf(spot)) / 0.5, done: () => rush(u) });
      };
      sim.on('death', (x) => {
        if (x.team !== foe || !x.def.role || raised >= total) return;
        const def = tier >= 3 && raised === 0 ? maiden : ghoul;
        raised++;
        sim.after(0, () => {
          const u = def && sim.summon({ team, def, star: tier, cell: x.cell });
          if (u && def === ghoul) leap(u);
          else if (u) u.busyUntil = sim.t + 0.7;
        });
      });
      if (tier < 4) return;
      // Mosh pit: enemies near Pentakill champions and their ghouls are trampled, the band feeds on it.
      sim.every(1, () => {
        const pit = team.alive.filter((u) => u.traits.has(trait.id) || u.def === ghoul || u.def === maiden);
        for (const x of foe.alive) {
          const by = pit.find((u) => distance(u.cell, x.cell) <= 1);
          if (!by) continue;
          const amount = x.maxHp * row('PrismaticMaxHealthDamagePerSecond');
          sim.damage({ src: by, tgt: x, amount, type: 'magic', kind: 'dot', by: trait.id });
        }
        for (const u of holders) sim.heal(null, u, u.maxHp * row('PrismaticMaxHealthHealPerSecond'), trait.id);
      });
    },
  },

  DA_RnB19: {
    apply({ trait, sim, allies, tier, holders, row }) {
      for (const u of allies) {
        u.on('take', (h) => {
          if (h.kind === 'ability' && !h.aura) h.keep *= 1 - row('AbilityDamageBlocked');
        });
      }
      const mel = holders.find((u) => u.baseId === 'DA_Mel19' && isStrongest(u));
      const rell = holders.find((u) => u.baseId === 'DA_Rell19' && isStrongest(u));
      if (tier < 2 || !mel || !rell) return;
      mel.on('take', (h) => {
        h.redirect = { to: rell, share: row('DamageRedirection') };
      });
      mel.on('dealt', (h) => void sim.heal(null, rell, h.dealt * row('MelGunblade'), trait.id));
    },
  },

  DA_TrueDamage19: {
    params: [
      {
        key: 'side',
        label: { en: 'Record side', zh: '唱片面' },
        type: 'select',
        def: 'A',
        options: [
          { value: 'A', label: { en: 'A-Side (win)', zh: 'A 面（獲勝）' } },
          { value: 'B', label: { en: 'B-Side (lose)', zh: 'B 面（落敗）' } },
        ],
      },
      {
        key: 'prismatic',
        label: { en: 'Prismatic quest completed', zh: '已完成稜鏡任務' },
        type: 'toggle',
        def: false,
      },
    ],
    apply({ trait, sim, tier, holders, row, param }) {
      if (tier < 3 && param<string>('side') === 'B') return;
      const share = tier >= 3 ? 0.99 : row('SideB_BonusTDPercent');
      for (const u of holders) {
        u.on('dealt', (h) => {
          if (h.by === trait.id || !h.tgt.alive) return;
          sim.damage({
            src: u,
            tgt: h.tgt,
            amount: h.dealt * share,
            type: 'true',
            kind: 'proc',
            by: trait.id,
            fixed: true,
          });
        });
      }
    },
  },

  DA_Virtuosos19: {
    apply({ trait, sim, team, foe, tier, holders, row }) {
      const tick = row('DATickCheckRate');
      let seconds = 0;
      const amp = () => row('VirtuosoDA') + Math.floor(seconds / row('SecondsPerDA') + 1e-6) * row('DAFromCaptivating');
      for (const u of holders) u.addLive(() => ({ amp: amp() }));
      sim.every(tick, () => {
        seconds += foe.alive.filter((x) => x.has('captivate')).length * tick;
      });
      sim.on('deal', (x, h) => {
        if (x.team === foe && x.has('captivate')) h.mul *= 1 - row('CaptivateDamageReduction');
      });
      if (tier < 2) return;
      sim.on('death', (x) => {
        if (x.team !== foe || !x.has('captivate')) return;
        const ally = lowest(holders.filter((u) => u.alive && u.team === team));
        if (ally) sim.heal(null, ally, ally.maxHp * row('VirtuosoHeal'), trait.id);
      });
    },
  },
};

const strongest = (holders: Unit[]): Unit | undefined => holders.find(isStrongest) ?? holders[0];

const solo: Record<string, TraitScript> = {
  DA_Akali_TrueDamage19_UniqueTrait: noncombat,
  DA_MissFortune19_UniqueTrait: noncombat,
  DA_Seraphine19_IndieTrait: noncombat,
  DA_Seraphine19_RisingStarTrait: noncombat,
  DA_Seraphine19_SuperstarTrait: noncombat,
  DA_Teemo19_UniqueTrait: noncombat,
  DA_MysticInstrument19: noncombat,
  DA_Nidalee19_UniqueTrait: inKit,
  DA_Sona19_UniqueTrait: inKit,

  DA_Alistar19_UniqueTrait: {
    apply({ sim, holders, row }) {
      const u = strongest(holders);
      if (!u) return;
      sim.onStart(() => {
        if (u.bonusHp > row('Country_HealthThreshold')) u.add({ dur: row('Country_Durability') });
      });
    },
  },

  DA_Amumu19_UniqueTrait: {
    apply({ allies, holders, row }) {
      for (const u of holders) {
        const alone = !allies.some((x) => x !== u && distance(x.startCell, u.startCell) <= 1);
        if (alone) u.add(resists(u.hasRow('BonusArmorMR') ? u.row('BonusArmorMR') : row('BonusArmorMR')));
      }
    },
  },

  DA_BaronNashor19_UniqueTrait: {
    apply({ foe, holders }) {
      for (const u of holders) {
        // Before the damage of the first cast, which already uses the stolen attributes.
        const off = u.on('castStart', () => {
          off();
          const share = u.row('UniqueTrait_StatSteal');
          const list = foe.alive;
          for (const x of list) x.add({ ad: -share, ap: -share, as: -share, crit: -share });
          const sum = share * list.length;
          u.add({ ad: sum, ap: sum, as: sum, crit: sum });
          ring(u, u.cell, 6, 0.8);
        });
      }
    },
  },

  DA_DrMundo19_UniqueTrait: {
    params: [
      {
        key: 'contracts',
        label: { en: 'Contracted champions', zh: '簽約藝人' },
        type: 'champions',
        def: [],
        count: 4,
        hint: { en: 'Left empty: your strongest champion.', zh: '未指定時為最強的英雄。' },
      },
      {
        key: 'kills',
        label: { en: 'Kills by contracted champions so far', zh: '簽約藝人累計擊殺' },
        type: 'number',
        def: 0,
        min: 0,
        max: 999,
        step: 1,
      },
    ],
    apply({ allies, holders, row, param, picked }) {
      const mundo = strongest(holders);
      if (!mundo) return;
      mundo.add({ hp: param<number>('kills') * row('PermanentHealth') });
      const others = allies.filter((u) => u.setupId && u !== mundo);
      const chosen = param<string[]>('contracts');
      const signed = chosen.length ? picked('contracts', allies) : picked('contracts', others).slice(0, 1);
      for (const u of signed) {
        u.add({ amp: row('HeadlinerDA') });
        u.on('kill', () => mundo.add({ hp: row('PermanentHealth') }));
      }
    },
  },

  DA_Garen19_UniqueTrait: {
    apply({ trait, sim, holders, row }) {
      for (const u of holders) {
        let received = 0;
        u.on('healed', (amount) => {
          received += amount;
        });
        u.on('shielded', (amount) => {
          received += amount;
        });
        u.onBelow(row('UniqueTrait_HealthThreshold'), () => {
          const amount = received * row('UniqueTrait_PercentHealShieldRepeat');
          sim.shield(null, u, amount, row('UniqueTrait_ShieldDuration'), trait.id);
        });
      }
    },
  },

  DA_Gwen19_UniqueTrait: {
    apply({ sim, allies, holders, row }) {
      const gwen = strongest(holders);
      if (!gwen) return;
      const time = row('UniqueTraitSeconds');
      const range = row('UniqueTraitHexRange');
      sim.onStart(() => gwen.setStatus('shroud', 1, time, gwen));
      for (const u of allies) {
        u.addLive(() => {
          const inside = gwen.alive && sim.t < time && distance(gwen.cell, u.cell) <= range;
          return inside ? { dur: row('UniqueTraitDR') } : {};
        });
      }
    },
  },

  DA_Janna19_UniqueTrait: {
    apply({ sim, team, holders }) {
      const janna = strongest(holders);
      if (!janna) return;
      // It sets out a moment after the start and leaves at the far edge, as seen in recordings.
      sim.after(0.2, () => {
        const from = { ...janna.pos };
        const up = team.id === 0 ? -1 : 1;
        const dir = { x: 0, y: up };
        const speed = 5.5;
        const reach = Math.abs((up < 0 ? 0 : pointOf(cellAt(7, 0)).y) - from.y) + 0.5;
        sim.rec?.line(sim, team.id, from, { x: from.x, y: from.y + up * reach }, 0.6, reach / speed, 'wind');
        const hit = new Set<Unit>();
        sim.every(
          0.1,
          (n) => {
            const covered = Math.min(reach, speed * 0.1 * (n + 1));
            for (const x of team.foe.alive) {
              if (hit.has(x) || !x.targetable || distanceToRay(x.pos, from, dir, covered) > 0.65) continue;
              hit.add(x);
              sim.cc(janna, x, 'airborne', janna.row('UniqueKnockupDuration'));
            }
          },
          { first: 0.1, times: Math.ceil(reach / speed / 0.1) },
        );
      });
    },
  },

  DA_Malzahar19_UniqueTrait: {
    params: [
      {
        key: 'instruments',
        label: { en: 'Mystical Instruments owned', zh: '擁有的神祕樂器' },
        type: 'number',
        def: 0,
        // All five are needed to unlock him.
        defWith: { DA_BaronNashor19: 5 },
        min: 0,
        max: 5,
        step: 1,
      },
    ],
    apply({ allies, holders, row, param }) {
      const ap = param<number>('instruments') * row('UniqueTrait_APPerInstrument');
      for (const u of allies)
        u.add({ ap: holders.includes(u) ? ap * (1 + row('UniqueTrait_MalzaharBonusAPPercent')) : ap });
    },
  },

  DA_Nunu19_UniqueTrait: {
    apply({ trait, sim, allies, holders, row }) {
      sim.every(row('PercentHealthTickRate'), () => {
        for (const u of allies) sim.heal(null, u, u.maxHp * row('PercentHealthPerSecond'), trait.id);
      });
      let casts = 0;
      for (const u of holders) {
        u.on('cast', () => {
          if (++casts !== row('CastRequirement')) return;
          for (const x of sim.allies(u)) x.add({ as: row('PercentAttackSpeed') });
          ring(u, u.cell, 5, 0.8);
        });
      }
    },
  },

  DA_Rakan19_UniqueTrait: {
    params: [
      {
        key: 'clones',
        label: { en: 'Clone positions', zh: '分身位置' },
        type: 'cells',
        def: [],
        count: 9,
        unit: 'DA_Rakan19',
      },
    ],
    prepare(c) {
      const rakan = strongest(c.holders.filter((u) => u.baseId === 'DA_Rakan19'));
      if (!rakan) return;
      const { sim, team, row } = c;
      const wanted = c.cells('clones');
      const n = rakan.star >= 3 ? 9 : row('NumClones');
      for (let i = 0; i < n; i++) {
        const auto = bestCell(c, (x) => -distance(x, rakan.cell) - (rowOf(x) === rowOf(rakan.cell) ? 0 : 0.5));
        const clone = sim.enlist({ team, def: rakan.def, star: rakan.star, cell: wanted[i] ?? auto, owner: rakan });
        if (!clone) return;
        clone.setupId = `${rakan.setupId}+${i + 1}`;
        clone.vars.clone = 1;
        clone.traits = new Set(rakan.traits);
        clone.params = { ...rakan.params };
        const copied = ['craftable', 'radiant', 'emblem'];
        clone.items = rakan.items.filter((id) => copied.includes(sim.data.items.find((x) => x.id === id)?.kind ?? ''));
        clone.hpScale = row('CloneHealthMulitiplier');
        clone.on('deal', (h) => {
          h.mul *= row('CloneDamageMultiplier');
        });
      }
    },
    apply() {},
  },

  DA_Rell19_UniqueTrait: {
    apply({ trait, sim, holders, row }) {
      for (const u of holders) {
        u.onBelow(row('Trait_PercentHealthTransform'), () => {
          u.vars.mounted = 1;
          u.add({ manaCostFlat: row('Trait_MaxManaReduction') });
          const tick = 0.25;
          const n = Math.round(row('Trait_ReviveTime') / tick);
          const share = (u.maxHp - u.hp) / n;
          sim.every(tick, () => void sim.heal(u, u, share, trait.id), { owner: u, times: n });
        });
        let hits = 0;
        u.on('attack', (e) => {
          if (!u.vars.mounted || ++hits % 3 !== 0) return;
          const share = row(`Trait_LineDamagePercentArmorMR_Level${Math.min(3, u.star)}`);
          const amount = (u.armor + u.mr) * share;
          const targets = sim.foesInLine(u, u.pos, e.tgt.pos, 3);
          for (const x of targets) sim.damage({ src: u, tgt: x, amount, type: 'magic', kind: 'proc', by: trait.id });
        });
      }
    },
  },

  DA_TwistedFate19_UniqueTrait: {
    apply({ allies, sim, holders, row }) {
      for (const u of holders) {
        const partner = sim.byDistance(
          u.cell,
          allies.filter((x) => x !== u && !holders.includes(x)),
        )[0];
        if (!partner) continue;
        // The English text says "they". In two fights of patch 19.2b both of them glow, and he attacks 15% faster.
        for (const x of [u, partner]) {
          x.add({ as: row('TraitAttackSpeed') });
          x.on('dealt', (h) => {
            sim.burn(x, h.tgt, row('BurnPercent') / 100, row('WoundPercent') / 100, row('Duration'));
          });
        }
      }
    },
  },

  DA_Zeri19_UniqueTrait: {
    apply({ holders, row }) {
      const zeri = strongest(holders);
      if (!zeri) return;
      const share = row('UniqueTraitADSteal');
      const bitten = new Set<Unit>();
      zeri.on('dealt', (h) => {
        if (bitten.has(h.tgt)) return;
        bitten.add(h.tgt);
        h.tgt.add({ ad: -share });
        zeri.add({ ad: share });
      });
    },
  },
};

export const TRAITS: Record<string, TraitScript> = { ...classes, ...bands, ...solo };

/** How faithful a trait is, for the UI. */
export const traitFidelity = (id: string): Fidelity => {
  const s = TRAITS[id];
  return s ? (s.fidelity ?? 'full') : 'missing';
};
