import type { ItemDef } from '../../data/types.ts';
import { findUnit, VOIDSPAWN } from '../extra.ts';
import { colOf, distance, rowOf, toBoard } from '../hex.ts';
import { beam, lowest, maxBy, missing, ring, stacksParam } from '../kits/lib.ts';
import { WALK_SPEED } from '../rules.ts';
import type { Fidelity, ItemCtx, ItemScript } from '../script.ts';
import type { Hit, Unit } from '../unit.ts';

/** Item scripts only cover special effects. Plain attributes are read from the data. */

const statsOnly: ItemScript = { apply() {} };
/** Attacks and abilities, as opposed to other items, traits and burns. */
const direct = (h: Hit): boolean => h.kind === 'attack' || h.kind === 'ability';
const isTank = (u: Unit): boolean => u.def.role?.cls === 'Tank';

const proc = ({ u, sim, item }: ItemCtx, tgt: Unit, amount: number, type: 'magic' | 'physical' | 'true' = 'magic') =>
  sim.damage({ src: u, tgt, amount, type, kind: 'proc', by: item.id });

/** Repeats while the holder lives, starting with the fight. */
const aura = ({ u, sim }: ItemCtx, fn: () => void) => sim.onStart(() => sim.every(0.25, fn, { owner: u, first: 0 }));

/** Allies in the same row up to `reach` hexes away, including the holder. */
const rowMates = (u: Unit, reach: number): Unit[] =>
  u.team.units.filter(
    (x) =>
      x.def.role &&
      rowOf(x.startCell) === rowOf(u.startCell) &&
      Math.abs(colOf(x.startCell) - colOf(u.startCell)) <= reach,
  );
const alone = (u: Unit): boolean =>
  !u.team.units.some((x) => x !== u && x.def.role && distance(x.startCell, u.startCell) <= 1);

/** Craftable items. Radiant versions share the script and differ in their numbers. */
const craftables: Record<string, ItemScript> = {
  DA_AdaptiveHelm: {
    apply({ u, row }) {
      u.add({ manaMul: row('ManaMultiplierFromAllSources') });
      const cls = u.def.role?.cls;
      if (cls === 'Tank' || cls === 'Fighter') {
        u.add({ armor: row('ArmorForTanksAndFighters'), mr: row('MRForTanksAndFighters') });
      } else u.add({ ad: row('ADForOthers'), ap: row('APForOthers') });
    },
  },

  DA_ArchangelsStaff: {
    apply({ u, sim, row }) {
      sim.every(row('Period'), () => u.add({ ap: row('APStack') / 100 }), { owner: u });
    },
  },

  DA_Bloodthirster: {
    apply({ u, sim, item, row }) {
      u.onBelow(row('ThresholdMaxHealthRatio'), () => {
        sim.shield(u, u, u.maxHp * row('ShieldMaxHealthRatio'), row('Duration'), item.id);
        u.add({ vamp: row('AdditionalOmnivamp') });
      });
    },
  },

  DA_BlueBuff: {
    apply({ u, sim, row }) {
      sim.onStart(() => sim.gainMana(u, row('StartingMana')));
    },
  },

  DA_BrambleVest: {
    apply(c) {
      const { u, sim, row } = c;
      u.add({ hpPct: row('MaxHealthMultiplier') - 1 });
      u.on('take', (h) => {
        if (h.kind === 'attack') h.keep *= row('AADamageReduction');
      });
      let ready = 0;
      u.on('attacked', () => {
        if (sim.t < ready) return;
        ready = sim.t + row('Cooldown');
        ring(u, u.cell, 1, 0.3, 'physical');
        for (const x of sim.foesNear(u, u.cell, row('HexRange'))) proc(c, x, row('MagicDamageWhenHit'));
      });
    },
  },

  DA_Crownguard: {
    apply({ u, sim, item, row }) {
      u.add({ received: row('HealingShieldingMultiplier') });
      sim.onStart(() => {
        sim.shield(u, u, (u.maxHp * row('MaxHealthShieldPercent')) / 100, row('ShieldDuration'), item.id);
      });
    },
  },

  DA_Deathblade: {
    apply({ u, row }) {
      u.add({ adMul: row('ADMultiplier') - 1 });
    },
  },

  DA_DragonsClaw: {
    apply({ u, sim, item, row }) {
      u.add({ hpPct: row('MaxHealthMultiplier') - 1 });
      sim.every(2, () => void sim.heal(u, u, u.maxHp * row('PercentHealthHeal'), item.id), { owner: u });
    },
  },

  DA_EdgeOfNight: {
    apply({ u, sim, item, row }) {
      u.onBelow(row('HPPercentageToProcAt'), () => {
        sim.cleanse(u);
        sim.vanish(u, row('UntargetableDuration', 1));
        sim.heal(u, u, (u.maxHp - u.hp) * row('MissingHPHeal', 1), item.id);
      });
    },
  },

  DA_Evenshroud: {
    apply(c) {
      const { u, sim, item, row } = c;
      aura(c, () => {
        for (const x of sim.foesNear(u, u.cell, row('HexRange'))) {
          sim.debuff(u, x, 'sunder', row('SunderPercent') / 100, 0.5);
        }
      });
      sim.onStart(() => {
        u.buff(item.id, {
          armor: row('ArmorOnBattleStart'),
          mr: row('MagicResistOnBattleStart'),
          time: row('OnBattleStartEffectDuration'),
        });
      });
    },
  },

  DA_GargoyleStoneplate: {
    apply({ u, row }) {
      u.addLive((x) => {
        const n = x.team.foe.units.filter((y) => y.alive && y.target === x).length;
        return { armor: n * row('ArmorPerTargetingEnemy'), mr: n * row('MRPerTargetingEnemy') };
      });
    },
  },

  DA_GiantSlayer: {
    apply({ u, row }) {
      u.on('deal', (h) => {
        if (isTank(h.tgt)) h.amp += row('AmpRatioAgainstTanks');
      });
    },
  },

  DA_GuinsoosRageblade: {
    apply({ u, sim, row }) {
      sim.every(1, () => u.add({ as: row('ASCounter') / 100 }), { owner: u });
    },
  },

  DA_HandOfJustice: {
    apply({ u, row }) {
      u.addLive((x) => {
        const high = x.hpFrac > row('HealthThreshold');
        const f = high ? 2 : 1;
        return { ad: row('ADBase') * f, ap: row('APBase') * f, vamp: row('OmnivampBase') * (high ? 1 : 2) };
      });
    },
  },

  DA_HextechGunblade: {
    apply({ u, sim, item, row }) {
      u.on('dealt', (h) => {
        const ally = lowest(sim.allies(u).filter((x) => x !== u && x.targetable && x.def.role));
        if (ally) sim.heal(u, ally, h.dealt * row('DamageToHealRatio'), item.id);
      });
    },
  },

  DA_InfinityEdge: {
    apply({ u }) {
      u.precision++;
    },
  },
  DA_JeweledGauntlet: {
    apply({ u }) {
      u.precision++;
    },
  },

  DA_IonicSpark: {
    apply(c) {
      const { u, sim, row } = c;
      aura(c, () => {
        for (const x of sim.foesNear(u, u.cell, row('HexRange'))) sim.debuff(u, x, 'shred', row('ShredPercent'), 0.5);
      });
      sim.on('mana', (x, spent) => {
        if (!u.alive || x.team === u.team || !x.targetable || distance(u.cell, x.cell) > row('HexRange')) return;
        beam(u, u.pos, x.pos, 0.1, 0.25, 'spark');
        proc(c, x, spent * row('EnemyCastManaAsDamagePercent'));
      });
    },
  },

  DA_KrakensFury: {
    apply({ u, row }) {
      let n = 0;
      u.on('attack', () => {
        if (n >= row('MaxStacks')) return;
        u.add({ ad: row('ADCounter') / 100 });
        if (++n === row('MaxStacks')) u.add({ as: row('Bonus_AS') });
      });
    },
  },

  DA_LastWhisper: {
    apply({ u, sim, row }) {
      u.on('dealt', (h) => {
        if (direct(h)) sim.debuff(u, h.tgt, 'sunder', row('SunderPercent') / 100, row('SunderDuration'));
      });
    },
  },

  DA_Morellonomicon: {
    apply({ u, sim, row }) {
      u.on('dealt', (h) => {
        if (!direct(h)) return;
        sim.burn(u, h.tgt, row('BurnPercent') / 100, row('WoundPercent') / 100, row('BurnAndWoundDuration'));
      });
    },
  },

  DA_NashorsTooth: {
    apply({ u, sim, row }) {
      u.on('attack', () => sim.gainMana(u, row('ManaPerAttack')));
      const extra = row('ManaPerAttack_BonusOnCrit', row('ManaPerAttack_BonusCritical', 0));
      u.on('hit', (e, h) => {
        if (h.crit && e.main) sim.gainMana(u, extra);
      });
    },
  },

  DA_ProtectorsVow: {
    apply({ u, sim, item, row }) {
      sim.onStart(() => sim.gainMana(u, row('StartingMana')));
      u.onBelow(row('Proc%HealthThreshold'), () => {
        sim.gainMana(u, row('ProcGainMana'));
        sim.shield(u, u, u.maxHp * row('ProcShield%MaxHealth'), undefined, item.id);
      });
    },
  },

  DA_Quicksilver: {
    apply({ u, sim, row }) {
      sim.onStart(() => u.setStatus('unstoppable', 1, row('EffectDuration'), u));
      sim.every(row('StackFrequency'), () => u.add({ as: row('StacksToAtkSpd') - 1 }), { owner: u });
    },
  },

  DA_RabadonsDeathcap: {
    apply({ u, row }) {
      u.add({ apMul: row('APMultiplier') - 1 });
    },
  },

  DA_RedBuff: {
    apply({ u, sim, row }) {
      u.on('dealt', (h) => {
        if (direct(h)) sim.burn(u, h.tgt, row('Burn') / 100, row('Wound') / 100, row('Duration'));
      });
    },
  },

  DA_SpearOfShojin: {
    apply({ u, sim, row }) {
      u.on('attack', () => sim.gainMana(u, row('ManaPerAttack')));
    },
  },

  DA_SpiritVisage: {
    apply({ u, sim, item, row }) {
      const share = row('MissingHealthRegen') / 100;
      sim.every(row('RegenTickRate'), () => void sim.heal(u, u, (u.maxHp - u.hp) * share, item.id), { owner: u });
    },
  },

  DA_SteadfastHeart: {
    apply({ u, row }) {
      const low = row('LowHealthIncDmgMod') / 100;
      const high = row('HighHealthIncomingDmgMod', row('HighHealthIncDmgMod', 0)) / 100;
      u.addLive((x) => ({ dur: x.hpFrac > row('MaxHealthThreshold') ? high : low }));
    },
  },

  DA_SteraksGage: {
    apply({ u, sim, item, row }) {
      u.onBelow(row('MaxHealthProcThreshold'), () => {
        sim.shield(u, u, u.maxHp * row('ShieldMaxHealthRatio'), row('Duration'), item.id, true);
      });
    },
  },

  DA_StrikersFlail: {
    apply({ u, item, row }) {
      u.on('dealt', (h) => {
        if (h.crit) u.buff(item.id, { amp: row('DABuff'), time: row('BuffDuration'), max: row('MaxStacks') });
      });
    },
  },

  DA_SunfireCape: {
    apply({ u, sim, row }) {
      u.add({ hpPct: row('MaxHealthMultiplier') - 1 });
      sim.every(
        row('BurnWoundFrequency'),
        () => {
          const near = sim.byDistance(u.cell, sim.foesNear(u, u.cell, row('BurnWoundRange')));
          const x = near.find((y) => !y.has('burn')) ?? near[0];
          if (!x) return;
          beam(u, u.pos, x.pos, 0.1, 0.25, 'fire');
          sim.burn(u, x, row('BurnPercent') / 100, row('WoundPercent') / 100, row('BurnWoundDuration'));
        },
        { owner: u },
      );
    },
  },

  // The random items themselves are handed out before the fight, see `setup.ts`.
  DA_ThiefsGloves: statsOnly,

  DA_TitansResolve: {
    apply({ u, row }) {
      let n = 0;
      const max = row('MaxStacks');
      const grow = () => {
        if (n >= max) return;
        u.add({ ad: row('ADAPPerStack'), ap: row('ADAPPerStack') });
        if (++n < max) return;
        u.add({ hpPct: row('MaxHPFullStacks') - 1 });
        u.setStatus('unstoppable', 1, 999, u);
      };
      u.on('attack', grow);
      u.on('taken', grow);
    },
  },

  DA_VoidStaff: {
    apply({ u, sim, row }) {
      u.on('dealt', (h) => {
        if (direct(h)) sim.debuff(u, h.tgt, 'shred', row('ShredPercent') / 100, row('ShredDuration'));
      });
    },
  },

  DA_WarmogsArmor: {
    apply({ u, row }) {
      u.add({ hpPct: row('HealthMaxMultiplier') - 1 });
    },
  },

  DA_TacticiansCape: statsOnly,
  DA_TacticiansCrown: statsOnly,
  DA_TacticiansShield: statsOnly,
};

const supports: Record<string, ItemScript> = {
  DA_ChaliceOfPower: {
    apply({ u, row }) {
      for (const x of rowMates(u, row('AllyHexes'))) x.add({ ap: row('AllyAP'), regen: row('AllyMana') });
    },
  },
  DA_RanduinsOmen: {
    apply({ u, row }) {
      for (const x of u.team.units) {
        if (!x.def.role || distance(x.startCell, u.startCell) > row('AllyHexes')) continue;
        x.add({ armor: row('AllyResists'), mr: row('AllyResists') });
      }
    },
  },
  DA_ZekesHerald: {
    apply({ u, row }) {
      for (const x of rowMates(u, row('AllyHexes'))) x.add({ as: row('AllyAS') - 1 });
    },
  },
  DA_ZZRotPortal: {
    fidelity: 'approx',
    params: [
      {
        key: 'cell',
        label: { en: 'Voidspawn', zh: '虛空蟲位置' },
        type: 'cells',
        def: [],
        count: 1,
        unit: 'SIM_Voidspawn',
      },
    ],
    prepare({ u, cells }) {
      spawnVoid(u, cells('cell')[0]);
    },
    apply() {},
  },
};

/** Puts a Voidspawn on the board, next to its owner unless the player chose a hex. */
export function spawnVoid(owner: Unit, cell?: number): Unit | null {
  const { sim, team } = owner;
  const def = findUnit(sim.data, 'SIM_Voidspawn')!;
  const at = cell ?? sim.ownCell(team, (c) => -distance(c, owner.cell) - toBoard(team.id, c).row * 0.1);
  const i = Math.max(0, Math.min(VOIDSPAWN.hp.length, sim.stage) - 1);
  const v = sim.enlist({ team, def, star: VOIDSPAWN.star[i]!, cell: at, owner });
  if (!v) return null;
  v.base.hp = VOIDSPAWN.hp[i]!;
  v.base.ad = VOIDSPAWN.ad[i]!;
  v.add({});
  return v;
}

const artifacts: Record<string, ItemScript> = {
  DA_Artifact_AegisOfDawn: {
    fidelity: 'approx',
    apply({ u, sim, item, row }) {
      const paired = u.items.includes('DA_Artifact_AegisOfDusk');
      sim.every(
        row(paired ? 'DuskBonusFrequency' : 'AOEFrequency'),
        () => {
          for (const x of sim.foesNear(u, u.cell, 1)) {
            const n = Math.min(row('ArmorSteal'), Math.max(0, x.armor));
            x.add({ armor: -n });
            u.add({ armor: n });
          }
          sim.heal(u, u, u.armor * row('StageScalingMultiplier') * sim.stage, item.id);
        },
        { owner: u },
      );
    },
  },

  DA_Artifact_AegisOfDusk: {
    fidelity: 'approx',
    apply(c) {
      const { u, sim, row } = c;
      const paired = u.items.includes('DA_Artifact_AegisOfDawn');
      const share = row('MRDamagePercent') * (1 + row('StageScalingModifier') * (sim.stage - 1));
      sim.every(
        row(paired ? 'DawnFrequency' : 'Frequency'),
        () => {
          for (const x of sim.foesNear(u, u.cell, 1)) {
            const n = Math.min(row('MRSteal'), Math.max(0, x.mr));
            x.add({ mr: -n });
            u.add({ mr: n });
            proc(c, x, u.mr * share);
          }
        },
        { owner: u },
      );
    },
  },

  DA_Artifact_BlightingJewel: {
    apply({ u, sim, row }) {
      u.on('dealt', (h) => {
        if (h.type !== 'magic' || !h.tgt.alive) return;
        if (h.tgt.mr > 0) h.tgt.add({ mr: -Math.min(row('MagicResistShred'), h.tgt.mr) });
        else sim.gainMana(u, row('ManaGain'));
      });
    },
  },

  DA_Artifact_CappaJuice: {
    params: [stacksParam('Hats', '帽子數量')],
    apply({ u, row, param }) {
      const hat = (n: number) => u.add({ ad: row('ADPerStack') * n, ap: row('APPerStack') * n });
      hat(param<number>('stacks'));
      u.on('takedown', () => hat(1));
    },
  },

  DA_Artifact_Dawncore: {
    apply({ u, row }) {
      u.add({ manaCostFlat: row('FlatMaxManaReduction') });
      const step = row('ReductionOnSpellcastPercent') / 100;
      u.on('cast', () => {
        if (u.maxMana > row('MinimumMana')) u.add({ manaCost: step });
      });
    },
  },

  DA_Artifact_DeathsDefiance: {
    apply({ u, sim, row }) {
      const share = row('DamageToDefer');
      u.on('take', (h) => {
        h.mul *= 1 - share;
      });
      u.on('taken', (h) => {
        const n = row('DamageOverTimeDuration') * 4;
        const tick = (h.dealt * share) / (1 - share) / n;
        sim.every(0.25, () => sim.drain(u, tick), { owner: u, times: n });
      });
    },
  },

  DA_Artifact_EternalPact: {
    apply({ u, sim, item, row }) {
      sim.onStart(() => {
        const ally = maxBy(
          sim.allies(u).filter((x) => x !== u && !x.summon && x.def.role),
          (x) => x.maxHp,
        );
        if (!ally) return;
        ally.on('cast', () => sim.gainMana(u, row('ManaOnAbilityUse')));
        ally.on('death', () => u.add({ regen: row('ManaRegenOnDeath'), ap: row('APOnDeath') }));
        sim.every(
          row('Frequency'),
          () => void sim.shield(u, ally, u.ap * 100 * row('ShieldPercentOfAP'), undefined, item.id),
          { owner: u },
        );
      });
    },
  },

  DA_Artifact_Fishbones: {
    apply({ u, sim, row }) {
      u.add({ range: row('BaseRangeIncrease') });
      u.on('attack', (e) => {
        if (!e.main) return;
        const list = sim.foesNear(u, u.cell, u.range).filter((x) => !x.has('shroud'));
        e.tgt = sim.rng.pick(list) ?? e.tgt;
      });
    },
  },

  DA_Artifact_ForbiddenIdol: {
    apply({ u, row }) {
      u.on('shielded', (amount) => {
        const s = u.shields[u.shields.length - 1];
        if (!s) return;
        const moved = amount * row('ShieldConversionPercent');
        s.amount -= moved;
        s.decay *= 1 - row('ShieldConversionPercent');
        u.add({ hp: moved });
      });
    },
  },

  DA_Artifact_GamblersBlade: {
    apply({ u, row }) {
      u.add({ as: Math.min(u.team.gold, row('MaxCoinScaling')) * row('ScalingAttackSpeed') });
    },
  },

  DA_Artifact_GoldCollector: {
    apply({ u, sim, item, row }) {
      u.on('dealt', (h) => {
        if (direct(h) && h.tgt.alive && h.tgt.hpFrac < row('ExecuteThreshold')) sim.execute(u, h.tgt, item.id);
      });
    },
  },

  DA_Artifact_HellfireHatchet: {
    apply(c) {
      const { u, row } = c;
      u.on('hit', (e) => void proc(c, e.tgt, u.maxHp * row('PercentHPDamage') * e.eff, 'physical'));
      const perPoint = row('AttackSpeedPerMissingHealthPercent') / row('MissingHealthInterval');
      u.addLive((x) => ({ as: missing(x) * perPoint }));
    },
  },

  DA_Artifact_HorizonFocus: {
    apply(c) {
      const { u, sim, row } = c;
      sim.on('cc', (x, key, _time, from) => {
        if (from !== u || (key !== 'stun' && key !== 'airborne')) return;
        proc(c, x, x.maxHp * row('HealthPercentDamage'));
      });
    },
  },

  DA_Artifact_Hullcrusher: {
    apply({ u, row }) {
      if (alone(u)) u.add({ hp: row('HealthBonus'), ad: row('ADBonus'), ap: row('APBonus') });
    },
  },

  DA_Artifact_InfinityForce: statsOnly,

  DA_Artifact_LichBane: {
    apply(c) {
      const { u, staged } = c;
      let charged = false;
      u.on('cast', () => {
        charged = true;
      });
      u.on('hit', (e) => {
        if (!charged || !e.main) return;
        charged = false;
        proc(c, e.tgt, staged('ProcDamage'));
      });
    },
  },

  DA_Artifact_LightshieldCrest: {
    apply({ u, sim, item, row }) {
      const protect = (x: Unit) =>
        sim.shield(u, x, (u.armor + u.mr) * row('PercentHealthShield'), row('AllyShieldDuration'), item.id);
      sim.every(
        row('ShieldFrequency'),
        () => {
          const ally = lowest(sim.allies(u).filter((x) => x.def.role));
          if (ally) protect(ally);
        },
        { owner: u },
      );
      u.on('death', () => {
        for (const x of sim.allies(u)) protect(x);
      });
    },
  },

  DA_Artifact_LudensTempest: {
    apply(c) {
      const { u, sim, item, row } = c;
      u.on('dealt', (h) => {
        if (!h.killed || h.by === item.id) return;
        const amount = h.over * row('OverkillDamageRatio') + row('BonusFlatDamage');
        for (const x of sim.byDistance(h.tgt.cell, sim.foes(u)).slice(0, row('NumProjectiles'))) {
          sim.missile(u, x, (y) => void proc(c, y, amount), { from: { ...h.tgt.pos }, echo: false });
        }
      });
    },
  },

  DA_Artifact_Manazane: {
    apply({ u, sim, row }) {
      const off = u.on('cast', () => {
        off();
        const tick = row('ManaGainPeriod');
        const n = Math.round(row('CastManaGainDuration') / tick);
        sim.every(tick, () => sim.gainMana(u, row('CastManaGain') / n), { owner: u, times: n });
      });
    },
  },

  DA_Artifact_Mittens: {
    apply({ u, row }) {
      for (const k of ['slow', 'burn', 'wound'] as const) u.immune.add(k);
      u.add({ speed: row('MovementSpeedIncrease') / WALK_SPEED });
    },
  },

  DA_Artifact_MogulsMail: {
    apply({ u, row }) {
      let n = 0;
      u.on('taken', () => {
        if (n++ >= row('MaxStacks')) return;
        u.add({ armor: row('ArmorPerStack'), mr: row('MRPerStack'), hp: row('HealthPerStack') });
      });
    },
  },

  DA_Artifact_NavoriFlickerblade: {
    apply({ u, row }) {
      let n = 0;
      u.on('attack', () => {
        u.add({ as: row('StackingAttackSpeed') - 1 });
        if (++n % row('AttacksPerADAPBuff') === 0) {
          u.add({ ad: row('StackingAttackDamage'), ap: row('StackingAbilityPower') });
        }
      });
    },
  },

  DA_Artifact_RapidFireCannon: {
    apply({ u, row }) {
      u.add({ range: row('BaseRangeIncrease') });
      u.on('kill', () => u.add({ range: row('RangeIncreaseOnKill') }));
    },
  },

  DA_Artifact_SeekersArmguard: {
    apply({ u, row }) {
      u.on('takedown', () => {
        u.add({ armor: row('TakedownArmor'), mr: row('TakedownMagicResist'), ap: row('TakedownAbilityPower') });
      });
    },
  },

  DA_Artifact_SilvermereDawn: {
    apply({ u, sim, row }) {
      u.immune.add('stun');
      u.base.as = row('AttackSpeedCap');
      u.fixedAttackSpeed = true;
      u.on('hit', (e) => {
        if (e.main) sim.cc(u, e.tgt, 'stun', row('StunDuration'));
      });
    },
  },

  DA_Artifact_SnipersFocus: {
    apply({ u, row }) {
      u.on('deal', (h) => {
        if (distance(u.cell, h.tgt.cell) >= row('HexesForBuff')) h.amp += row('DamageAmpIfFar');
      });
    },
  },

  DA_Artifact_StatikkShiv: {
    apply(c) {
      const { u, sim, row } = c;
      let n = 0;
      u.on('hit', (e) => {
        if (!e.main || ++n % 3 !== 0) return;
        const amount = row('BaseDamage') + u.ap * 100 * row('APScalar');
        let from = u.pos;
        for (const x of sim.byDistance(e.tgt.cell, sim.foes(u)).slice(0, row('NumTargets'))) {
          beam(u, from, x.pos, 0.08, 0.25, 'spark');
          from = x.pos;
          proc(c, x, amount);
        }
      });
    },
  },

  DA_Item_Artifact_TalismanOfAscension: {
    apply({ u, sim, row }) {
      sim.after(row('DelayBeforeBuff'), () => {
        if (!u.alive) return;
        u.add({ hpPct: row('HealthMultiplierBuff'), regen: row('ManaGen'), amp: row('DamageAmpBuff') });
        ring(u, u.cell, 1, 0.8);
      });
    },
  },

  DA_Artifact_TheIndomitable: {
    fidelity: 'approx',
    apply({ u, sim, row }) {
      u.add({ hpPct: row('HealthMaxPercent') - 1, speed: row('MovementSlow') - 1 });
      sim.onStart(() => u.setStatus('unstoppable', 1, 999, u));
      sim.every(
        0.5,
        () => {
          const t = u.target;
          if (!t?.targetable || u.disabled || distance(u.cell, t.cell) <= 1) return;
          const cell = sim.freeCell(u.cell, t.pos);
          if (cell >= 0 && distance(cell, u.cell) === 1) sim.displace(t, cell);
        },
        { owner: u },
      );
    },
  },

  DA_Artifact_TitanicHydra: {
    apply(c) {
      const { u, sim, row } = c;
      u.on('hit', (e) => {
        const amount = (u.maxHp * row('PercentHealthBonusDamage') + u.ad * row('PercentADBonusDamage')) * e.eff;
        for (const x of sim.foesNear(u, e.tgt.cell, 1)) proc(c, x, amount, 'physical');
      });
    },
  },

  DA_Artifact_VoidGauntlet: {
    apply(c) {
      const { u, sim, row } = c;
      u.on('death', () => {
        const seconds = Math.min(row('MaxTime'), Math.floor(sim.t / row('HealthStoreInterval')));
        const stored = u.maxHp * (row('HealthStoreInitial') + seconds * row('HealthStoreTickAmount'));
        const near = sim.foesNear(u, u.cell, 4);
        ring(u, u.cell, 4, 0.6);
        for (const x of near) proc(c, x, stored / near.length);
      });
    },
  },

  DA_Artifact_WitsEnd: {
    apply(c) {
      const { u, sim, item, row, staged } = c;
      u.on('hit', (e) => void proc(c, e.tgt, staged('OnHitDamage') * e.eff));
      u.on('dealt', (h) => {
        if (h.type === 'magic') sim.heal(u, u, (h.dealt * row('MagicVampPercent')) / 100, item.id);
      });
    },
  },

  DA_Artifact_ZhonyasParadox: {
    apply({ u, sim, row }) {
      u.onBelow(row('HealthRatioThreshold'), () => {
        const time = row('InvulnerableDuration');
        sim.vanish(u, time);
        u.setStatus('invulnerable', 1, time, u);
        u.setStatus('unstoppable', 1, time, u);
      });
    },
  },
};

const emblems: Record<string, ItemScript> = {
  DA_Arcanist19_Emblem: {
    apply({ u, sim, row }) {
      u.on('kill', () => sim.gainMana(u, row('ManaOnKill')));
    },
  },
  DA_Bodyguard19_Emblem: {
    apply({ u, row }) {
      const share = row('ResistConversionRatio') / 100;
      u.addLive((x) => ({ ad: x.armor * share, ap: x.mr * share }), 1);
    },
  },
  DA_Choreographer19_Emblem: {
    apply({ u, row }) {
      if (toBoard(u.team.id, u.startCell).row < 2) u.add({ received: row('IncomingHealShieldBonus') });
      else u.add({ as: row('BackAttackSpeedMultiplier') - 1, speed: row('BackMovementSpeedBonus') / WALK_SPEED });
    },
  },
  DA_Frontman19_Emblem: {
    apply(c) {
      const { u, sim, row } = c;
      let ready = row('EmpoweredAttackCadence');
      u.on('hit', (e) => {
        if (sim.t < ready || !e.main) return;
        ready = sim.t + row('EmpoweredAttackCadence');
        proc(c, e.tgt, u.maxHp * row('PercentHealthDamage'));
      });
    },
  },
  // The extra effects of these two are part of their traits.
  DA_Heartsteel19_Emblem: statsOnly,
  DA_Hitmaker19_Emblem: statsOnly,
  DA_Juggernaut19_Emblem: {
    apply({ u, sim, row }) {
      sim.onStart(() => u.setStatus('unstoppable', 1, row('UnstoppableDuration'), u));
      u.addLive((x) => ({ amp: (x.maxHp / 1000) * row('DamageAmpPer1000Health') }));
    },
  },
  DA_Manager19_Emblem: {
    apply({ u, sim, row }) {
      u.on('mana', (spent) => {
        const star = sim.units[u.team.vars.spotlight ?? -1];
        if (star) sim.gainMana(star, spent * row('EmblemMaxManaPercent'));
      });
    },
  },
  DA_Mosher19_Emblem: {
    apply({ u, row }) {
      u.on('deal', (h) => {
        h.amp += missing(h.tgt) * row('EnemyHealthBasedDamageIncrease');
      });
    },
  },
  // Prodigy. The id really is a leftover placeholder.
  TFT_Emblem_CHANGEME: {
    apply({ u, row }) {
      u.on('mana', (spent) => u.add({ hpPct: (spent / row('PerXManaSpent')) * row('HealthGainPercent') }));
    },
  },
  DA_Renegade19_Emblem: {
    apply({ u, sim, row }) {
      u.on('deal', (h) => {
        if (sim.rng.chance(row('EmpoweredCritDamageChance'))) h.critBonus += row('EmpoweredAdditionalCritDamage');
      });
    },
  },
  DA_Swiftstriker19_Emblem: {
    apply(c) {
      c.u.on('hit', (e) => void proc(c, e.tgt, c.staged('OnHitTrueDamage') * e.eff, 'true'));
    },
  },
  DA_Virtuosos19_Emblem: {
    apply({ u, sim, row }) {
      u.on('dealt', (h) => {
        if (h.kind === 'ability') sim.debuff(u, h.tgt, 'captivate', 1, row('CaptivateDuration'));
      });
    },
  },
};

const special: Record<string, ItemScript> = {
  DA_Bard19_UniqueItem: {
    fidelity: 'approx',
    apply({ u, sim, row }) {
      if (u.baseId !== 'DA_Bard19') return;
      u.add({ manaCostFlat: -row('BonusMaxManaWhileEquiiped') });
      // His attacks only give the extra mana of his passive while he holds the horn.
      sim.onStart(() => u.addLive(() => ({ attackMana: u.row('ManaPerAttack') * u.ap }), 3));
      u.kit = { ...u.kit, cast() {} };
    },
  },
  DA_Heavenscale19_DangerousItem: statsOnly,
  DA_Heavenscale19_HeavenlyPrayer: statsOnly,
};

const radiants: Record<string, ItemScript> = {};
for (const [id, script] of Object.entries(craftables)) {
  radiants[`${id}Radiant`] = script;
  radiants[`${id}_Radiant`] = script;
}

export const ITEMS: Record<string, ItemScript> = {
  ...craftables,
  ...radiants,
  ...supports,
  ...artifacts,
  ...emblems,
  ...special,
};

/** Emblem texts without anything beyond the trait itself. */
const PLAIN_EMBLEM = /^The holder gains the .{2,30} trait\.(\s*Elusive - Cannot be crafted\.)?$/;

/** How faithful an item is, for the UI. */
export function itemFidelity(item: ItemDef): Fidelity {
  const s = ITEMS[item.id];
  if (s) return s.fidelity ?? 'full';
  if (item.kind === 'component') return 'full';
  if (item.kind === 'consumable' || item.kind === 'special') return 'noncombat';
  const text = item.desc.en
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return item.kind === 'emblem' && PLAIN_EMBLEM.test(text) ? 'full' : 'missing';
}
