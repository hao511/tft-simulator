import { findRow, rowAt } from '../../data/curves.ts';
import { applyFormat, tokenize, type ValueToken } from '../../data/text.ts';
import type { AugmentDef } from '../../data/types.ts';
import { colOf, distance, gap, pointOf, rowOf, toBoard } from '../hex.ts';
import { KITS } from '../kits/index.ts';
import { beam, isStrongest, lowest, maxBy, minBy, ring, stacksParam } from '../kits/lib.ts';
import { WALK_SPEED } from '../rules.ts';
import type { AugmentCtx, AugmentScript, Fidelity, ParamDef, PrepareCtx } from '../script.ts';
import type { Bonus } from '../stats.ts';
import type { Unit } from '../unit.ts';
import { activeTraits, isBand, isUnique } from './traits.ts';

const both = (amount: number): Bonus => ({ ad: amount, ap: amount });
const resists = (amount: number): Bonus => ({ armor: amount, mr: amount });
const give = (list: readonly Unit[], b: Bonus): void => {
  for (const u of list) u.add(b);
};

/** Augments whose effect is part of the trait they belong to. */
const inTrait: AugmentScript = { apply() {} };
/** Augments that hand out champions, items or gold and leave the fight itself alone. */
const noncombat: AugmentScript = { fidelity: 'noncombat', apply() {} };

const boardRow = (u: Unit): number => toBoard(u.team.id, u.startCell).row;
const frontRow = (allies: Unit[]): Unit[] => allies.filter((u) => boardRow(u) === 0);
const neighbors = (u: Unit, allies: Unit[]): Unit[] =>
  allies.filter((x) => x !== u && distance(x.startCell, u.startCell) === 1);
/** Copies of a craftable item a champion holds, radiant versions included. */
const held = (u: Unit, id: string): number => u.items.filter((x) => x.replace(/_?Radiant$/, '') === id).length;
const isEmblem = (u: Unit, id: string): boolean => u.sim.data.items.find((i) => i.id === id)?.kind === 'emblem';

/** Adds the unit an augment comes with, unless the player already put it on the board. */
function bring({ team, sim, cells }: PrepareCtx, id: string, items: string[] = []): Unit | null {
  const known = team.units.find((u) => u.def.id === id);
  if (known) return known;
  const def = sim.data.units.find((u) => u.id === id);
  const auto = sim.ownCell(team, (c) => -toBoard(team.id, c).row * 10 - Math.abs(3 - colOf(c)));
  // Training Dummies are one star strong until stage 3, two in stages 4 and 5, and three after that.
  const star = sim.stage < 4 ? 1 : sim.stage < 6 ? 2 : 3;
  const u = def ? sim.enlist({ team, def, star, cell: cells('unit')[0] ?? auto }) : null;
  if (u) u.items.push(...items);
  return u;
}
const DUMMY = 'DA_TrainingDummy';
const position = (unit: string, en: string, zh: string): ParamDef => ({
  key: 'unit',
  label: { en, zh },
  type: 'cells',
  def: [],
  count: 1,
  unit,
  hint: { en: 'Not needed when it already stands on the board.', zh: '如果已經放在棋盤上就不用設定。' },
});
const dummyPosition = position(DUMMY, 'Training Dummy', '訓練假人位置');

/** Same effect for allies holding a certain craftable item, once per copy. */
const forHolders =
  (id: string, fn: (u: Unit, copies: number, c: AugmentCtx) => void) =>
  (c: AugmentCtx): void => {
    for (const u of c.allies) {
      const n = held(u, id);
      if (n) fn(u, n, c);
    }
  };

/** Component items that grant a bonus to whoever carries them. */
const overflow =
  (component: string, bonus: (row: AugmentCtx['row']) => Bonus) =>
  ({ allies, row }: AugmentCtx): void => {
    for (const u of allies) for (const id of u.items) if (id === component) u.add(bonus(row));
  };

/** Dashes to the closest hex that `t` can be attacked from. */
function dashInRange(u: Unit, t: Unit): void {
  if (distance(u.cell, t.cell) <= u.range) return;
  const spots = u.sim.freeCells().filter((c) => distance(c, t.cell) <= u.range);
  const cell = minBy(spots, (c) => gap(u.pos, pointOf(c)));
  if (cell !== null) u.sim.dash(u, cell);
}

const celestial = (level: string): AugmentScript => ({
  apply({ augment, sim, allies, row }) {
    const cap = row(`ShieldMax${level}`);
    for (const u of allies) {
      u.add({ vamp: row(`Omnivamp${level}`) });
      u.on('healed', (_amount, excess) => sim.bank(u, excess, cap, augment.id));
    }
  },
});

const ascension: AugmentScript = {
  apply({ sim, team, row }) {
    sim.after(row('ActivationDelay'), () => {
      give(team.alive, { amp: row('DamageAmp') });
      for (const u of team.alive) ring(u, u.cell, 0.6, 0.6);
    });
  },
};

const bronze: AugmentScript = {
  apply({ team, allies, row }) {
    const n = activeTraits(team).filter((t) => t.style === 1).length;
    give(allies, { amp: n * row('DamageAmp'), armor: n * row('Armor', 0), mr: n * row('MR', 0) });
  },
};

const electrocharge = (level: string): AugmentScript => ({
  fidelity: 'approx',
  apply({ augment, sim, allies, row, staged }) {
    const amount = staged(`Damage${level}`);
    for (const u of allies) {
      let n = 0;
      let ready = 0;
      u.on('attacked', () => {
        if (++n < row('ProcAttackCount') || sim.t < ready) return;
        n = 0;
        ready = sim.t + row('Cooldown');
        ring(u, u.cell, 2, 0.3, 'spark');
        for (const x of sim.foesNear(u, u.cell, 2)) {
          sim.damage({ src: u, tgt: x, amount, type: 'magic', kind: 'proc', by: augment.id });
        }
      });
    }
  },
});

const fighterFlight: AugmentScript = {
  apply({ allies, row }) {
    for (const u of allies) {
      const cls = u.def.role?.cls;
      if (cls !== 'Fighter' && cls !== 'Assassin') continue;
      u.addLive((x) => {
        const f = x.hpFrac < row('EmpowerHealthThreshold') ? 1 + row('EmpoweredAmp') : 1;
        return { as: row('AttackSpeed') * f, speed: (row('MovementSpeed') / WALK_SPEED) * f };
      });
    }
  },
};

const glassCannon = (suffix: string): AugmentScript => ({
  apply({ allies, row }) {
    for (const u of allies) {
      if (boardRow(u) !== 3) continue;
      u.params.hpPct = u.param('hpPct', 1) * row(`StartingHP${suffix}`);
      u.add({ amp: row(`DamageAmp${suffix}`) });
    }
  },
});

const groupHug = (tier: string): AugmentScript => ({
  apply({ allies, row }) {
    for (const u of allies) {
      const n = neighbors(u, allies).length;
      u.add({ armor: n * row(`Armor_${tier}`), mr: n * row(`MR_${tier}`) });
    }
  },
});

const healingOrbs = (tier: string): AugmentScript => ({
  apply({ augment, sim, team, foe, row }) {
    sim.on('death', (x) => {
      if (x.team !== foe) return;
      const near = sim.near(x.cell, row('HexRange'), team.alive);
      const ally = lowest(near) ?? sim.byDistance(x.cell, team.alive)[0];
      if (!ally) return;
      beam(ally, x.pos, ally.pos, 0.1, 0.3, 'heal');
      sim.heal(null, ally, row(`HealthFromHealingOrb${tier}`), augment.id);
    });
  },
});

const investment: AugmentScript = {
  params: [stacksParam('Interest earned so far', '累計獲得的利息')],
  apply({ allies, row, param }) {
    give(allies, { hp: param<number>('stacks') * row('MaxHealthPerInterest') });
  },
};

const makeshift = (tier: string): AugmentScript => ({
  apply({ allies, row }) {
    const plain = allies.filter((u) => !u.items.length);
    give(plain, { armor: row(`Armor_${tier}`), mr: row(`MR_${tier}`) });
  },
});

const strangeDuet: AugmentScript = {
  apply({ allies, row }) {
    for (const u of allies) {
      const [partner, more] = neighbors(u, allies);
      if (!partner || more || neighbors(partner, allies).length !== 1) continue;
      u.add({ dur: 1 - row('IncomingDamage'), amp: row('DamageAmp') });
    }
  },
};

const theDrop: AugmentScript = {
  apply({ augment, sim, team, foe, row }) {
    sim.after(row('Delay'), () => {
      const lead = maxBy(team.alive, (u) => u.star);
      for (const u of team.alive) sim.heal(null, u, u.maxHp * row('HealPercent'), augment.id);
      for (const x of foe.alive) {
        const amount = x.maxHp * row('DamagePercent');
        sim.damage({ src: lead, tgt: x, amount, type: 'true', kind: 'proc', by: augment.id, fixed: true });
      }
    });
  },
};

const tonsOfStats: AugmentScript = {
  apply({ allies, row }) {
    give(allies, { hp: row('Health'), ...both(row('ADAP')), ...resists(row('Resists')), as: row('AttackSpeed') - 1 });
    for (const u of allies) u.startMana += row('Mana');
  },
};

const verticality: AugmentScript = {
  apply({ allies, row }) {
    for (const u of allies) {
      const n = allies.filter((x) => x !== u && [...x.traits].some((t) => u.traits.has(t))).length;
      u.add({ ...both(n * row('ADAP')), ...resists(n * row('Resists')) });
    }
  },
};

const general: Record<string, AugmentScript> = {
  DA_18_FOURcing: {
    params: [
      {
        key: 'champion',
        label: { en: '4-cost champion', zh: '4 費英雄' },
        type: 'champions',
        cost: 4,
        count: 1,
        def: [],
        hint: { en: 'Left empty: your strongest 4-cost.', zh: '未指定時為最強的 4 費英雄。' },
      },
    ],
    apply({ allies, row, picked }) {
      const [u] = picked(
        'champion',
        allies.filter((x) => x.def.cost === 4 && !x.summon),
      );
      if (u) give(allies, { hp: u.items.length * row('Health') });
    },
  },

  DA_19_RareCollection: {
    apply({ sim, allies, row }) {
      const rare = new Set(sim.data.units.filter((d) => d.unlock).map((d) => d.id));
      const n = new Set(allies.filter((u) => !u.summon && rare.has(u.baseId)).map((u) => u.baseId)).size;
      give(allies, { hp: n * row('Health'), as: n * row('AttackSpeed') });
    },
  },

  DA_ArcaneViktory: {
    apply({ sim, foe, row }) {
      for (const at of [row('InitialStunDelayInSeconds'), row('RepeatStunDelayInSeconds')]) {
        sim.after(at, () => {
          for (const x of foe.alive) sim.cc(null, x, 'stun', row('StunDuration'));
        });
      }
    },
  },

  DA_ArmedAndGenerous: {
    apply: forHolders('DA_HextechGunblade', (u, _n, { augment, sim, row }) => {
      const gunblade = sim.data.items.find((i) => i.id === u.items.find((x) => /HextechGunblade/.test(x)));
      const share = rowAt(findRow(gunblade?.rows ?? {}, 'DamageToHealRatio'), 1) * row('EffectivenessMultiplier');
      u.on('dealt', (h) => {
        const hurt = sim.allies(u).filter((x) => x !== u && x.targetable && x.def.role);
        const second = hurt.sort((a, b) => a.hpFrac - b.hpFrac)[1];
        if (second) sim.heal(u, second, h.dealt * share, augment.id);
      });
    }),
  },

  DA_ArmorStand: {
    params: [dummyPosition],
    prepare(c) {
      bring(c, DUMMY, ['DA_ThiefsGloves']);
    },
    apply() {},
  },

  DA_Ascension: ascension,
  DA_PartialAscension: ascension,

  DA_BaronsLair: {
    apply({ sim, team, row }) {
      sim.every(row('IntervalSeconds'), () => give(team.alive, both(row('Stats'))), { first: row('StartSeconds') });
    },
  },

  DA_BattleOfTheBands: {
    apply({ team, allies, row }) {
      const bands = activeTraits(team).filter((t) => isBand(t.trait)).length;
      if (bands >= row('RequiredOrigins')) give(allies, both(row('AttackDamageAndAbilityPower')));
    },
  },

  DA_BeltOverflow: {
    apply: overflow('DA_Component_GiantsBelt', (row) => ({ hp: row('BonusHealthPerBelt') })),
  },
  DA_SwordOverflow: {
    apply: overflow('DA_Component_BFSword', (row) => ({ as: row('AttackSpeedPerSword') })),
  },
  DA_WandOverflow: {
    apply: overflow('DA_Component_NeedlesslyLargeRod', (row) => ({ as: row('AttackSpeedPerRod') })),
  },

  DA_BodyguardTraining: {
    apply({ team, allies, row }) {
      const level = team.level * row('PlayerLevelBonus');
      give(allies, { armor: row('ArmorBonus') + level, mr: row('MRBonus') + level });
    },
  },

  DA_BoxingLessons: {
    apply({ allies, row }) {
      give(allies, { hp: frontRow(allies).length * row('HealthIncreasePerFrontLiner') });
    },
  },

  DA_BronzeForLifeI: bronze,
  DA_BronzeForLifeII: bronze,

  DA_CelestialBlessingI: celestial('I'),
  DA_CelestialBlessingII: celestial('II'),
  DA_CelestialBlessingIII: celestial('III'),

  DA_ChallengersGrace: {
    apply({ augment, sim, allies, row }) {
      for (const u of allies) {
        const rush = () => void u.buff(augment.id, { as: row('AttackSpeedMultiplier') - 1, time: row('BuffDuration') });
        sim.onStart(rush);
        u.on('takedown', () => {
          rush();
          const next = sim.pickTarget(u);
          if (!next || u.disabled || u.has('root')) return;
          u.target = next;
          dashInRange(u, next);
        });
      }
    },
  },

  DA_ClockworkAccelerator: {
    apply({ sim, team, row }) {
      sim.every(row('FrequencySeconds'), () => give(team.alive, { as: row('AttackSpeed') - 1 }));
    },
  },

  DA_ComebackStory: {
    apply({ team, allies, row }) {
      const lost = Math.max(0, 100 - team.health);
      give(allies, { hp: lost * row('HPPerMissingHP'), as: lost * row('ASMultiplyPerMissingHP') });
    },
  },

  DA_CookingPot: {
    params: [
      {
        key: 'champion',
        label: { en: 'Fed champion', zh: '被餵食的英雄' },
        type: 'champions',
        count: 1,
        def: [],
        hint: { en: 'Left empty: your strongest champion.', zh: '未指定時為最強的英雄。' },
      },
      stacksParam('Servings so far', '累計餵食次數'),
    ],
    apply({ allies, row, param, picked }) {
      const [u] = picked(
        'champion',
        allies.filter((x) => !x.summon),
      );
      u?.add({ hp: param<number>('stacks') * row('HealthIncrease') });
    },
  },

  DA_Corrosion: {
    apply({ sim, foe, row }) {
      sim.every(row('Time'), () => {
        const front = foe.alive.filter((x) => toBoard(foe.id, x.cell).row >= 0 && toBoard(foe.id, x.cell).row < 2);
        give(front, resists(-row('ResistLoss')));
      });
    },
  },

  DA_CritQuintessence: {
    apply({ allies, row }) {
      give(allies, { crit: row('Chance') });
    },
  },

  DA_CryMeARiver: {
    apply({ sim, team, allies, row }) {
      give(allies, { regen: row('RegenBonus') });
      sim.after(row('UpgradeDelay'), () => {
        give(team.alive, { regen: row('UpgradedRegenBonus') - row('RegenBonus') });
      });
    },
  },

  // Doubles the health lost on defeat, see `results.ts`.
  DA_CursedCrown: noncombat,

  DA_CyberneticImplants_Gold: {
    apply({ allies, row }) {
      give(
        allies.filter((u) => u.items.length),
        { hp: row('HPFromGold'), ad: row('ADFromGold') },
      );
    },
  },
  DA_CyberneticUplink_Gold: {
    apply({ allies, row }) {
      give(
        allies.filter((u) => u.items.length),
        { hp: row('HPFromGold'), regen: row('ManaRegenFromGold') },
      );
    },
  },

  DA_DangerousDuet: strangeDuet,
  DA_DangerousDuetII: strangeDuet,
  DA_DangerousDuetIII: strangeDuet,

  DA_DeadlierBlades: {
    params: [stacksParam('Takedowns by Deathblade holders so far', '死亡之刃持有者累計參與擊殺')],
    apply(c) {
      const { allies, row, param } = c;
      const grow = (n: number) => {
        for (const u of allies) u.add({ ad: held(u, 'DA_Deathblade') * n * row('AttackDamagePercent') });
      };
      grow(param<number>('stacks'));
      forHolders('DA_Deathblade', (u) => void u.on('takedown', () => grow(1)))(c);
    },
  },
  DA_DeadlierCaps: {
    params: [stacksParam("Takedowns by Rabadon's holders so far", '滅世之帽持有者累計參與擊殺')],
    apply(c) {
      const { allies, row, param } = c;
      const grow = (n: number) => {
        for (const u of allies) u.add({ ap: held(u, 'DA_RabadonsDeathcap') * n * row('AbilityPowerPercent') });
      };
      grow(param<number>('stacks'));
      forHolders('DA_RabadonsDeathcap', (u, n) => {
        u.add({ regen: n * row('ManaGen') });
        u.on('takedown', () => grow(1));
      })(c);
    },
  },

  DA_DoubleTrouble: {
    apply({ allies, row }) {
      const own = allies.filter((u) => !u.summon);
      for (const u of own) {
        if (own.filter((x) => x.baseId === u.baseId).length !== 2) continue;
        u.add({ ...both(row('DamageStatAdd')), ...resists(row('DefenseStatAdd')) });
      }
    },
  },

  DA_Dummify: {
    fidelity: 'approx',
    params: [
      dummyPosition,
      {
        key: 'lost',
        label: { en: 'Combined health of the champions lost', zh: '失去的英雄生命總和' },
        type: 'number',
        def: 0,
        min: 0,
        max: 99999,
        step: 50,
        hint: { en: '0: a typical value.', zh: '填 0 則採用常見的數值。' },
      },
      {
        key: 'taken',
        label: { en: 'Chosen in stage', zh: '選擇時的階段' },
        type: 'number',
        def: 3,
        min: 2,
        max: 4,
      },
      {
        key: 'hp',
        label: { en: "Dummy's health, if known", zh: '假人目前的生命值（已知的話）' },
        type: 'number',
        def: 0,
        min: 0,
        max: 99999,
        step: 50,
        hint: { en: '0: worked out from the values above.', zh: '填 0 則由上面的數值計算。' },
      },
    ],
    prepare(c) {
      const u = bring(c, DUMMY);
      if (!u) return;
      const taken = Math.min(c.param<number>('taken'), c.sim.stage);
      // The typical value is the mean of three dummies in 19.2b broadcasts, had they been chosen in stage 3.
      const lost = (c.param<number>('lost') || 10600) * c.row('CombinedHealthPercentage');
      const start = taken > 2 || c.param<number>('lost') ? lost : c.row('StartingHealth');
      u.base.hp = c.param<number>('hp') || start + c.row('HealthGainPerStage') * (c.sim.stage - taken);
      u.add({});
    },
    apply() {},
  },

  DA_EarlyLearnings: {
    params: [stacksParam('Player combats since', '選擇後經過的玩家對戰')],
    apply({ allies, row, param }) {
      const n = row('InitialStacks') + param<number>('stacks') * row('StacksPerCombat');
      for (const u of allies) u.add(both(n * row('Buff') * (u.def.cost === 1 ? row('1CostMultiplier') : 1)));
    },
  },

  DA_ElectrochargeI: electrocharge('I'),
  DA_ElectrochargeII: electrocharge('II'),

  DA_FighterFlight: fighterFlight,
  DA_FighterFlightII: fighterFlight,

  DA_FindYourCenter: {
    apply({ allies, row }) {
      const u = allies.find((x) => boardRow(x) === 0 && colOf(x.startCell) === 3);
      u?.add({ amp: row('DamageAmpPercent'), hpPct: row('MaxHealthMultiplier') - 1 });
    },
  },

  DA_Flexible: {
    apply({ allies, row }) {
      const n = allies.reduce((s, u) => s + u.items.filter((id) => isEmblem(u, id)).length, 0);
      give(allies, { hp: n * row('Health') });
    },
  },

  DA_FocusedFire: {
    apply({ sim, team, allies, row }) {
      give(allies, { ad: row('AD') });
      sim.every(row('Timer'), () => give(team.alive, { ad: row('StackAD') }));
    },
  },

  DA_GiantAndMighty: {
    apply({ allies, row }) {
      give(allies, { hp: row('FlatHealth'), hpPct: row('HealthMultiplier') - 1 });
    },
  },

  DA_GildedSteel: {
    apply({ allies, row }) {
      if (!allies.some((u) => u.def.cost >= 5)) return;
      give(
        allies.filter((u) => u.def.cost >= 1 && u.def.cost < 5),
        { dur: row('Durability') },
      );
    },
  },

  DA_GlassCannon_Silver: glassCannon(''),
  DA_GlassCannon_Gold: glassCannon('_Gold'),

  DA_GroupHugI: groupHug('Silver'),
  DA_GroupHugII: groupHug('Gold'),

  DA_HealingOrbsI: healingOrbs('Silver'),
  DA_HealingOrbsII: healingOrbs('Gold'),

  DA_HeartOfSteel: {
    params: [stacksParam('Health gained so far', '累計獲得的生命', 9999, 0, 18)],
    apply(c) {
      const { sim, row, param } = c;
      forHolders('DA_SteadfastHeart', (u, n) => {
        u.add({ hp: param<number>('stacks') });
        sim.every(row('SurvivePeriodInSeconds'), () => u.add({ hp: n * row('MaxHealthGain') }), { owner: u });
      })(c);
    },
  },

  DA_HoldTheLine: {
    apply({ allies, row }) {
      const n = frontRow(allies).length;
      give(
        allies.filter((u) => boardRow(u) >= 2),
        { ad: n * row('AttackDamagePcntPerFrontLiner'), ap: n * row('AbilityPowerPcntPerFrontLiner') },
      );
    },
  },

  DA_InfinityProtection: {
    apply({ augment, sim, allies, row }) {
      for (const u of allies.filter((x) => x.items.includes('DA_Artifact_InfinityForce'))) {
        sim.onStart(() => {
          for (const x of allies) {
            if (rowOf(x.startCell) === rowOf(u.startCell)) {
              sim.shield(u, x, x.maxHp * row('HealthPercent'), undefined, augment.id);
            }
          }
        });
      }
    },
  },

  DA_InvestmentStrategy: investment,
  DA_InvestmentStrategyI: investment,

  DA_ItsMeBaby: {
    apply({ allies, row }) {
      const u = allies.find((x) => boardRow(x) === 3 && toBoard(x.team.id, x.startCell).col === 6);
      u?.add({ amp: row('DamageAmpPercent'), as: row('AttackSpeed') - 1 });
    },
  },

  DA_JeweledLotus_I: {
    apply({ allies, row }) {
      for (const u of allies) u.precision++;
      give(allies, { crit: row('CritChance_I') / 100 });
    },
  },
  DA_JeweledLotus_II: {
    apply({ allies, row }) {
      for (const u of allies) u.precision++;
      give(allies, { crit: row('CritChance_II') / 100, critDmg: row('CritDamage_II') / 100 });
    },
  },

  DA_KnowYourEnemy: {
    apply({ team, foe, allies, row }) {
      const theirs = new Set(activeTraits(foe).map((t) => t.trait.id));
      const shared = activeTraits(team).some((t) => theirs.has(t.trait.id));
      give(allies, { amp: row(shared ? 'SharedTraitDamageAmp' : 'DefaultDamageAmp') });
    },
  },

  DA_LateGameScaling: {
    apply({ allies, row }) {
      const f = row('ChampBuff') - 1;
      give(
        allies.filter((u) => u.def.cost === row('ChampShopTier')),
        { hpPct: f, as: f },
      );
    },
  },

  DA_LegionOfThrees: {
    apply({ allies, row }) {
      give(
        allies.filter((u) => u.def.cost === 3 || u.items.some((id) => isEmblem(u, id))),
        { hp: row('HealthMaxAdd'), as: row('AttackSpeedPercent') - 1 },
      );
    },
  },

  DA_MadScience: {
    params: [
      {
        key: 'huge',
        label: { en: 'Huge allies', zh: '變巨大的友軍' },
        type: 'champions',
        def: [],
        hint: { en: 'Everyone else is tiny. Left empty: random.', zh: '其餘友軍為迷你。未指定時隨機決定。' },
      },
    ],
    apply({ sim, allies, row, param }) {
      const chosen = param<string[]>('huge');
      for (const u of allies) {
        const huge = chosen.length ? chosen.includes(u.setupId) : sim.rng.chance(0.5);
        u.add(
          huge
            ? { hpPct: row('HugeMaxHP') - 1, ...both(row('HugeADAP')) }
            : { dur: 1 - row('TinyDurability'), as: row('TinyAS') - 1 },
        );
      }
    },
  },

  DA_MakeshiftArmorI: makeshift('Silver'),
  DA_MakeshiftArmorII: makeshift('Gold'),

  DA_NoScoutNoPivot: {
    params: [stacksParam('Player combats since', '選擇後經過的玩家對戰')],
    apply({ allies, row, param }) {
      const n = param<number>('stacks');
      const own = allies.filter((u) => !u.summon);
      give(own, {
        hpPct: n * row('PostCombatHealthBoost'),
        ad: n * row('PostCombatAdBoost'),
        ap: n * row('PostCombatApBoost'),
      });
    },
  },

  // Sacrificial Dummy.
  DA_Omelas: {
    params: [dummyPosition],
    prepare(c) {
      const dummy = bring(c, DUMMY);
      if (!dummy) return;
      dummy.add({ dur: 1 - c.row('IncomingDamageMultiplier') });
      for (const u of c.team.units) {
        if (u === dummy || u.def.id === DUMMY || !u.def.role) continue;
        u.on('take', (h) => {
          if (dummy.alive) h.redirect = { to: dummy, share: 1 };
        });
      }
    },
    apply() {},
  },

  DA_Pinata: {
    params: [dummyPosition],
    prepare(c) {
      const belts = new Array<string>(Math.min(3, c.row('NumBelts'))).fill('DA_Component_GiantsBelt');
      bring(c, DUMMY, belts);
    },
    apply() {},
  },

  DA_PlotArmor: {
    apply({ allies, row }) {
      give(allies, resists(row('ArmorInstant')));
      const more = row('ThresholdArmorBoostCombined') - row('ArmorInstant');
      for (const u of allies) u.onBelow(row('HealthDropThreshold'), () => u.add(resists(more)));
    },
  },

  DA_PromisedProtection: {
    apply: forHolders('DA_ProtectorsVow', (u, n, { row }) => {
      u.add({ manaMul: n * row('IncomingManaIncreasePercentage'), hp: n * row('FlatHP') });
    }),
  },

  DA_Retribution: {
    apply: forHolders('DA_HandOfJustice', (u, _n, { row }) => {
      u.precision++;
      u.add({ crit: row('CriticalStrikeChance') });
    }),
  },

  DA_SeraphimsStaff: {
    apply: forHolders('DA_ArchangelsStaff', (u, n, { row }) => {
      u.addLive((x) => (x.ap >= row('APThreshold') ? { regen: n * row('ManaPerSecond') } : {}), 3);
    }),
  },

  DA_SoloLeveling: {
    apply({ allies, row }) {
      const own = allies.filter((u) => !u.summon);
      if (own.length !== 1) return;
      own[0]!.add({
        hp: row('HealthBonus'),
        ad: row('ADBonus') / 100,
        ap: row('APBonus') / 100,
        as: row('ASBonus') - 1,
        crit: row('Critbonus'),
        amp: row('DamageAmpBonus'),
        vamp: row('OmniVampBonus') / 100,
        dur: 1 - row('DurabilityBonus'),
      });
    },
  },

  DA_SoloPlate: {
    apply: forHolders('DA_GargoyleStoneplate', (u, _n, { allies, row }) => {
      const alone = !allies.some((x) => x !== u && rowOf(x.startCell) === rowOf(u.startCell));
      if (alone) u.add({ hpPct: row('MaxHealthPercent') - 1 });
    }),
  },

  DA_SoulAwakening: {
    apply({ augment, sim, team, allies, row }) {
      const n = row('MaxStacksNum');
      let done = false;
      sim.every(
        row('IntervalLengthSeconds'),
        (i) => {
          give(team.alive, { ad: row('CombatStartAdBoost'), ap: row('CombatStartApBoost') });
          if (i === n - 1) done = true;
        },
        { first: 0, times: n },
      );
      for (const u of allies) {
        u.on('dealt', (h) => {
          if (!done || h.by === augment.id || !h.tgt.alive) return;
          const amount = h.dealt * row('TrueDamage');
          sim.damage({ src: u, tgt: h.tgt, amount, type: 'true', kind: 'proc', by: augment.id, fixed: true });
        });
      }
    },
  },

  DA_SpiritOfRedemption: {
    apply: forHolders('DA_SpiritVisage', (u, _n, { augment, sim, row }) => {
      sim.every(
        row('TimeIntervalSeconds'),
        () => {
          ring(u, u.cell, row('HexRange'), 0.5, 'heal');
          for (const x of sim.near(u.cell, row('HexRange'), sim.allies(u))) {
            sim.heal(u, x, (x.maxHp - x.hp) * row('PercentMissingHealth'), augment.id);
          }
        },
        { owner: u },
      );
    }),
  },

  DA_StandUnited: {
    apply({ team, allies, row }) {
      const n = activeTraits(team).filter((t) => !isUnique(t.trait)).length;
      give(allies, { ad: n * row('AttackDamagePercentagePerTrait'), ap: n * row('AbilityPowerPerTrait') });
    },
  },

  DA_SubmitToThePit: {
    apply({ sim, team, row }) {
      sim.every(
        row('IntervalSeconds'),
        () => {
          for (const u of team.alive) {
            const r = rowOf(u.cell);
            if (r >= 2 && r <= 5) u.add(both(row('AttackDamageAndAbilityPowerPerSecond')));
          }
        },
        { first: row('StartSeconds') },
      );
    },
  },

  DA_SweetTreats: {
    apply({ allies, row }) {
      const n = allies.reduce((s, u) => s + u.items.length, 0);
      give(allies, { hp: n * row('BonusHealth') });
    },
  },

  DA_ThatsThatEspresso: {
    apply({ sim, team, allies, row }) {
      give(allies, { as: row('InitialAttackSpeed') - 1 });
      sim.after(row('Delay'), () => give(team.alive, { as: row('FinalAttackSpeed') - row('InitialAttackSpeed') }));
    },
  },

  DA_TheDrop: theDrop,
  DA_TheDropGold: theDrop,

  DA_TheGoldenDragon: {
    apply({ allies, row }) {
      give(
        allies.filter((u) => u.items.includes('DA_Artifact_MogulsMail')),
        { hp: row('BonusHealth'), dur: row('BonusDurability') },
      );
    },
  },

  DA_TheTower: {
    fidelity: 'approx',
    params: [position('DA_TheTower_TrainingDummy', 'The Tower', '高塔位置')],
    prepare(c) {
      const tower = bring(c, 'DA_TheTower_TrainingDummy');
      if (!tower) return;
      // The health bars in 19.2b broadcasts show 450 to 480 in stage 2 and about 1700 in stage 5. The other
      // two are those of patch 17.3, the last time they were published, when stage 2 had 450 as well.
      const byStage = [450, 450, 700, 1250, 1700];
      tower.base.hp = byStage[Math.min(byStage.length, c.sim.stage) - 1]!;
      tower.add({});
    },
    apply() {},
  },

  DA_TonsOfStatsI: tonsOfStats,
  DA_TonsOfStatsII: tonsOfStats,

  DA_TwinGuardians: {
    apply({ allies, row }) {
      const front = frontRow(allies);
      if (front.length !== row('NumMultiples')) return;
      give(front, { hp: row('BonusHealth'), armor: row('ArmorInstant'), mr: row('MagicResistInstant') });
    },
  },

  DA_URF: {
    apply({ sim, allies, row }) {
      const base = /_(Spatula|FryingPan)$/;
      const golden = new Set(
        sim.data.items.filter((i) => base.test(i.id) || i.from.some((f) => base.test(f))).map((i) => i.id),
      );
      for (const u of allies) {
        const n = u.items.filter((id) => golden.has(id)).length;
        u.add({ as: n * row('AS'), regen: n * row('ManaRegen') });
      }
    },
  },

  DA_VerticalityI: verticality,
  DA_VerticalityII: verticality,
  DA_VerticalityIII: verticality,

  DA_WeStickTogether: {
    params: [
      {
        key: 'trait',
        label: { en: 'Trait', zh: '羈絆' },
        type: 'trait',
        def: '',
        hint: { en: 'Left empty: the trait of an emblem you use.', zh: '未指定時為你使用中的徽章羈絆。' },
      },
    ],
    apply({ sim, allies, row, param }) {
      const emblems = allies.flatMap((u) => u.items).map((id) => sim.data.items.find((i) => i.id === id)?.trait);
      const trait = param<string>('trait') || emblems.find((t) => t);
      if (trait)
        give(
          allies.filter((u) => u.traits.has(trait)),
          { as: row('Attackspeed') - 1 },
        );
    },
  },
};

const GIFT = 'DA_IonicSpark19';
const ROCK = 'DA_DemonVision19';
const KDA = 'DA_KDA19';
const withTrait = (list: Unit[], trait: string): Unit[] => list.filter((u) => u.traits.has(trait));

/** Augments that belong to a trait or champion of this set. */
const setSpecific: Record<string, AugmentScript> = {
  DA_19_HundredPercentChanceOfSlay: {
    apply({ augment, sim, allies, row }) {
      const find = (id: string) => allies.find((u) => u.baseId === id && isStrongest(u));
      const kaisa = find('DA_Kaisa19');
      const evelynn = find('DA_Evelynn19');
      kaisa?.on('attack', () => {
        kaisa.add({ crit: row('CritPerAttack') });
        evelynn?.add({ crit: row('CritPerAttack') });
      });
      evelynn?.on('dealt', (h) => {
        if (evelynn.critChance < 1 - 1e-6 || !h.tgt.alive || h.tgt.hpFrac >= row('ExecuteThreshold')) return;
        sim.execute(evelynn, h.tgt, augment.id);
      });
    },
  },

  DA_Augment19_Heartsteel_BigSolo: inTrait,
  DA_Augment19_Heartsteel_SmallSquad: inTrait,
  DA_Augment19_Manager_StakeholderMeeting: inTrait,
  DA_Augment19_Manager_StakeholderMeetingLate: inTrait,
  DA_Jazz19_DigOnThis: inTrait,

  // Immortalized in Theater. How much health a statue has is not public.
  DA_Classical19_CombatAugment: {
    fidelity: 'approx',
    params: [
      {
        key: 'hp',
        label: { en: 'Statue health (% of the champion)', zh: '雕像生命（英雄生命的%）' },
        type: 'number',
        def: 30,
        min: 1,
        max: 200,
        step: 5,
      },
    ],
    apply({ sim, team, row, param }) {
      let left = row('NumAlliesToStatue');
      sim.on('death', (x) => {
        if (x.team !== team || !x.def.role || x.vars.statue || left <= 0) return;
        left--;
        sim.after(0, () => {
          const statue = sim.summon({ team, def: x.def, star: x.star, cell: x.cell, owner: x, counts: false, kit: {} });
          if (!statue) return;
          statue.passive = true;
          statue.vars.statue = 1;
          statue.base.mana = 0;
          statue.traits.clear();
          statue.hpScale = (x.maxHp / statue.maxHp) * (param<number>('hp') / 100);
          statue.add({ armor: x.armor - statue.armor, mr: x.mr - statue.mr });
          statue.hp = statue.maxHp;
          statue.on('death', () => {
            ring(statue, statue.cell, 1, 0.5);
            for (const y of sim.foesNear(statue, statue.cell, 1)) {
              sim.debuff(null, y, 'captivate', 1, row('CaptivateDuration'));
            }
          });
        });
      });
    },
  },

  DA_DemonVision19_Deathbringer: {
    params: [stacksParam('Takedowns by Rock and the Idol so far', '搖滾英雄與偶像累計參與擊殺')],
    apply({ allies, team, row, param }) {
      const idol = team.units.find((u) => u.def.id === 'TFT19_Demonvision_InfernalIdol');
      if (!idol) return;
      let n = param<number>('stacks');
      const stack = () => {
        idol.add({ hp: row('HealthPerStack'), ...both(row('AttackDamagePerStack') / 100) });
      };
      for (let i = 0; i < Math.floor(n / row('TakedownsPerStack')); i++) stack();
      for (const u of new Set([idol, ...withTrait(allies, ROCK)])) {
        u.on('takedown', () => {
          if (++n % row('TakedownsPerStack') === 0 && idol.alive) stack();
        });
      }
    },
  },

  DA_DemonVision19_RockAllNite: {
    apply({ sim, allies, team, row }) {
      const rock = withTrait(allies, ROCK).filter((u) => !u.summon);
      give(rock, { ad: row('ArrivalAttackDamage') / 100, ap: row('ArrivalAbilityPower') / 100 });
      const idol = team.units.find((u) => u.def.id === 'TFT19_Demonvision_InfernalIdol');
      if (idol)
        sim.every(row('RampIntervalSeconds'), () => give(rock, both(row('RampPercent') / 100)), { owner: idol });
    },
  },

  DA_IonicSpark19_ForeverBurningBrighter: {
    params: [stacksParam('Gifts given by fans so far', '粉絲累計送出的禮物', 9999, 0, 10)],
    apply({ allies, row, param }) {
      const steps = Math.floor(param<number>('stacks') / row('GiftsPerStep'));
      give(withTrait(allies, GIFT), both((row('BaseBonusPercent') + steps * row('BonusPercentPerStep')) / 100));
    },
  },

  DA_IonicSpark19_LightUpTheSky: {
    apply({ augment, sim, team, foe, allies, row }) {
      const n = new Set(withTrait(allies, GIFT).map((u) => u.baseId)).size;
      sim.every(row('IntervalSeconds'), () => {
        const lead = maxBy(withTrait(team.alive, GIFT), (u) => u.star);
        const targets = foe.alive.sort((a, b) => b.hp - a.hp).slice(0, row('TargetCount'));
        for (const x of targets) {
          const amount = x.maxHp * (row('DamagePercentBase') + n * row('DamagePercentPerChampion'));
          ring(x, x.cell, 0.7, 0.4, 'spark');
          sim.damage({ src: lead, tgt: x, amount, type: 'magic', kind: 'proc', by: augment.id });
        }
      });
    },
  },

  DA_IonicSpark19_OurHeartsAligned: {
    apply({ augment, sim, allies, row }) {
      const fans = withTrait(allies, GIFT);
      let spent = 0;
      for (const u of fans) {
        u.on('mana', (amount) => {
          spent += amount;
          if (spent < row('ManaPerShield')) return;
          spent -= row('ManaPerShield');
          for (const x of fans) {
            sim.shield(null, x, x.maxHp * row('ShieldPercentMaxHealth'), row('Duration'), augment.id);
          }
        });
      }
    },
  },

  DA_KDA19_RunningWild: {
    params: [
      {
        key: 'random',
        label: { en: 'Hand out random items', zh: '隨機發放裝備' },
        type: 'toggle',
        def: true,
        hint: {
          en: 'Turn this off after putting the items they really got on the champions.',
          zh: '若已把實際拿到的裝備直接放到英雄身上，請關閉。',
        },
      },
    ],
    prepare({ sim, team, row, param }) {
      const band = withTrait(team.units, KDA).filter((u) => !u.summon && u.items.length < row('ItemThreshold'));
      const best = band.sort((a, b) => b.star - a.star || b.items.length - a.items.length || b.def.cost - a.def.cost);
      for (const u of best.slice(0, row('NumChampions'))) {
        u.add({ hp: row('BonusHealth') });
        const item = param<boolean>('random') ? sim.recommend(u, 'craftable') : undefined;
        if (item) u.items.push(item.id);
      }
    },
    apply() {},
  },

  DA_Pentakill19_GatheringStorm: {
    params: [stacksParam('Executions by the trait so far', '羈絆累計處決次數')],
    apply({ sim, foe, allies, row, param }) {
      const band = withTrait(allies, 'DA_Pentakill19');
      give(band, { hp: param<number>('stacks') * row('HealthPerSummon') });
      sim.on('death', (x, h) => {
        if (x.team !== foe || h?.by !== 'DA_Pentakill19') return;
        give(
          band.filter((u) => u.alive),
          { hp: row('HealthPerSummon') },
        );
      });
    },
  },

  DA_TrueDamage19_PainIntoPassion: {
    params: [stacksParam('Bling collected', '已收集的閃光', 9999, 0, 30)],
    apply({ team, allies, row, param }) {
      const tier = team.tier('DA_TrueDamage19');
      const side = team.params.DA_TrueDamage19?.side ?? 'A';
      if (!tier || (side === 'B' && tier < 3)) return;
      const n = Math.floor(param<number>('stacks') / row('BlingPerStep'));
      give(withTrait(allies, 'DA_TrueDamage19'), {
        as: (n * row('AttackSpeedPerStep')) / 100,
        hp: n * row('HealthPerStep'),
      });
    },
  },
};

export const AUGMENTS: Record<string, AugmentScript> = { ...general, ...setSpecific };

// ---- fallback ------------------------------------------------------------------------------

/** Attributes by the way descriptions spell them. */
const WORDS: [RegExp, (v: number, percent: boolean) => Bonus][] = [
  [/^(max )?health\b/i, (v, p) => (p ? { hpPct: v } : { hp: v })],
  [/^(bonus )?attack damage\b/i, (v, p) => ({ ad: p ? v : v / 100 })],
  [/^(bonus )?ability power\b/i, (v, p) => ({ ap: p ? v : v / 100 })],
  [/^attack speed\b/i, (v) => ({ as: v })],
  [/^armor and magic resist\b/i, (v) => resists(v)],
  [/^armor\b/i, (v) => ({ armor: v })],
  [/^magic resist\b/i, (v) => ({ mr: v })],
  [/^mana regen\b/i, (v) => ({ regen: v })],
  [/^damage amp\b/i, (v) => ({ amp: v })],
  [/^durability\b/i, (v) => ({ dur: v })],
  [/^omnivamp\b/i, (v) => ({ vamp: v })],
  [/^critical strike chance\b/i, (v) => ({ crit: v })],
  [/^critical strike damage\b/i, (v) => ({ critDmg: v })],
];
const CONDITIONAL = /\b(if|when|whenever|every|after|for each|per|while|until|below|above|start|first|based)\b/i;

/**
 * Bonuses an unknown augment grants outright: "Your team gains 20% Attack Damage and 10 Armor."
 * Sentences with any kind of condition are left alone.
 */
export function plainBonuses(a: AugmentDef): Bonus[] {
  const out: Bonus[] = [];
  const values: ValueToken[] = [];
  const text = tokenize(a.desc.en)
    .map((x) => {
      if (x.t === 'text') return x.v;
      if (x.t === 'break') return '\n';
      if (x.t !== 'row') return '';
      values.push(x);
      return `\u0001${values.length - 1}\u0002`;
    })
    .join('');
  for (const sentence of text.split(/(?<=[.!])\s+|\n/)) {
    if (!/^(your (team|champions)|allies|your allies) gains?\b/i.test(sentence) || CONDITIONAL.test(sentence)) continue;
    const parts = sentence.split('\u0001').slice(1);
    let open: { v: number; percent: boolean }[] = [];
    for (const part of parts) {
      const [index, rest = ''] = part.split('\u0002');
      const token = values[Number(index)]!;
      const shown = applyFormat(rowAt(findRow(a.rows, token.id), 1), token.format);
      const percent = shown.percent || rest.startsWith('%');
      open.push({ v: percent ? shown.value / 100 : shown.value, percent });
      const words = rest.replace(/^%?\s*(of\s+)?/, '');
      const known = WORDS.find(([re]) => re.test(words));
      if (!known) continue;
      for (const x of open) {
        out.push(known[1](x.v, x.percent));
        const second = /^[a-z ]+? (?:and|&) (.+)$/i.exec(words)?.[1];
        const other = second && !/^armor/i.test(words) ? WORDS.find(([re]) => re.test(second)) : undefined;
        if (other) out.push(other[1](x.v, x.percent));
      }
      open = [];
    }
  }
  return out;
}

const generated = new WeakMap<AugmentDef, AugmentScript | null>();

/** Script of an augment, or one derived from its description. */
export function augmentScript(a: AugmentDef): AugmentScript | null {
  const known = AUGMENTS[a.id];
  if (known) return known;
  let script = generated.get(a);
  if (script === undefined) {
    const bonuses = plainBonuses(a);
    script = bonuses.length
      ? {
          fidelity: 'auto',
          apply({ allies }) {
            for (const b of bonuses) give(allies, b);
          },
        }
      : null;
    generated.set(a, script);
  }
  return script;
}

/** Descriptions that change the fight itself, as opposed to the shop or the bench. */
const COMBAT =
  /\b(team|allies|ally|champions?|holders?|enem(?:y|ies)|dumm(?:y|ies))\b[^.]*\b(gains?|grants?|deals?|takes?|heals?|shields?|loses?|stuns?|becomes?|dash(?:es)?)\b[^.]*\b(health|attack damage|ability power|attack speed|armor|magic resist|mana|damage|durability|omnivamp|critical|shield|range)\b/i;
/** Rewards that are paid out before or after the fight, and quests that lead to them. */
const REWARD =
  /\b(player health|tactician health|after (?:each |every )?(?:player )?combat|win|lose|gold|xp|reroll|orbs?|quest)\b|^(?:after your champions|have) /i;

/** How faithful an augment is, for the UI. */
export function augmentFidelity(a: AugmentDef): Fidelity {
  const hero = /^(.+)_HeroAugment$/.exec(a.id)?.[1];
  if (hero) {
    const kit = KITS[Object.keys(KITS).find((id) => id.startsWith(a.id)) ?? heroUnit(hero)];
    return kit ? (kit.fidelity ?? 'full') : 'missing';
  }
  const s = augmentScript(a);
  if (s) return s.fidelity ?? 'full';
  const text = tokenize(a.desc.en)
    .map((x) => (x.t === 'text' ? x.v : x.t === 'break' ? '. ' : '#'))
    .join('');
  const suspicious = text.split(/(?<=[.!])\s+/).some((s) => COMBAT.test(s) && !REWARD.test(s));
  return suspicious ? 'missing' : 'noncombat';
}
/** Hero augments can swap in a separate champion entry, such as `TFT19_Elise`. */
const heroUnit = (id: string): string => id.replace(/^DA_(\w+?)(\d+)$/, 'TFT$2_$1');
