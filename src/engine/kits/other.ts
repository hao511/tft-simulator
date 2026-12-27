import { findRow, rowAt } from '../../data/curves.ts';
import type { Kit } from '../script.ts';
import type { Unit } from '../unit.ts';
import { cost4 } from './cost4.ts';
import { beam, bestLine, closest, heal, magic, physical, ring, toward } from './lib.ts';

/**
 * An instrument. It cannot act, cannot be hit and does not keep a team alive. Half a second into the
 * fight it breaks, and from then on champions can stand on its hex.
 */
const instrument: Kit = {
  init(u) {
    u.passive = true;
    u.noAttack = true;
    u.counts = false;
    u.setStatus('untargetable', 1, 999, u);
    u.sim.onStart(() => u.sim.after(0.5, () => u.sim.remove(u)));
  },
};

/** Ghouls, fans and the Iron Maiden: health grows with the stage, damage with the star level. */
const byStage = (health: string, damage: string) => (u: Unit) => {
  u.base.hp = rowAt(findRow(u.ability.rows, health), u.sim.stage, 'linear');
  u.base.ad = u.row(damage);
  u.add({});
};

/** The attack speed of a new ghoul. It wears off, and starts over when the ghoul lands after its leap. */
export const rush = (u: Unit): void => {
  u.buff('rush', {
    as: u.row('Ghoul_RapidlyDecayingASAmount') - 1,
    time: u.row('Ghoul_RapidlyDecayingASDuration'),
    decay: true,
  });
};

const ghoul: Kit = {
  init(u) {
    byStage('Ghoul_HealthPerStage', 'Ghoul_AutoAttackDamage')(u);
    rush(u);
  },
};

export const other: Record<string, Kit> = {
  TFT_BlueGolem: {
    cast(u, t) {
      if (t) magic(u, t);
    },
  },

  DA_TrainingDummy: {
    init(u) {
      u.passive = true;
      u.noAttack = true;
    },
  },

  DA_TheTower_TrainingDummy: {
    init(u) {
      u.passive = true;
      u.noAttack = true;
      u.sim.every(
        u.row('TowerAttackInterval'),
        () => {
          for (const x of closest(u, u.row('TowerNumTargets'))) {
            u.sim.missile(u, x, (y) => {
              u.sim.spell(u, y, y.maxHp * u.row('MaxHealthDamageMultiplier'), 'true');
            });
          }
        },
        { owner: u },
      );
    },
  },

  TFT19_Demonvision_InfernalIdol: {
    init(u) {
      // Without an active ability its mana bar stays empty.
      if (!u.row('SpellDamage')) u.base.mana = 0;
    },
    attack(u, e) {
      if (u.attacks % 3 !== 0) return;
      const { sim } = u;
      beam(u, u.pos, toward(u.pos, e.tgt.pos, 4), 0.6, 0.35, 'physical');
      let mul = 1;
      for (const x of sim.foesInLine(u, u.pos, e.tgt.pos, 4, 0.6)) {
        physical(u, x, 'PhysicalDamageCalc1', { mul });
        mul *= 1 - u.row('LaserDamageReductionPerEnemyHit');
      }
      heal(u, 'HealthCalc3');
      return false;
    },
    castRange: 99,
    cast(u) {
      const best = bestLine(u, 9, 0.75);
      if (!best) return;
      beam(u, u.pos, toward(u.pos, best.aim.pos, 9), 0.75, 0.6);
      for (const x of best.hits) magic(u, x);
      heal(u, 'HealthCalc2');
    },
  },

  DA_19_Pentakill_Ghoul: ghoul,
  DA_19_IonicSparkFan: ghoul,

  // Counts the whole team's kills from the moment she appears. When she is dead by then, she comes back where the
  // fifth victim died: seen twice in broadcasts, once three hexes away from her own place.
  DA_19_Pentakill_Maiden: {
    init(u) {
      const { sim } = u;
      byStage('Maiden_HealthPerStage', 'Maiden_AutoAttackDamage')(u);
      let kills = 0;
      sim.on('death', (x, h) => {
        if (x.team === u.team || !x.def.role || h?.src?.team !== u.team || ++kills !== 5) return;
        if (u.alive) heal(u, u.maxHp);
        else if (!sim.revive(u, 1, x.cell)) return;
        ring(u, u.cell, 5, 0.8);
        for (const ally of sim.allies(u)) ally.add({ as: u.row('Maiden_AscensionAS') - 1 });
      });
    },
  },

  // The dragon has its own entry in the data but behaves exactly like the champion.
  TFT_Shyvana19: cost4.DA_Shyvana19!,

  TFT_GoldenEgg: {
    init(u) {
      u.passive = true;
      u.noAttack = true;
      u.counts = false;
    },
  },

  TFT19_Bongos: instrument,
  TFT19_Maracas: instrument,
  TFT19_Panflute: instrument,
  TFT19_Rainstick: instrument,
  TFT19_Steeldrum: instrument,
  TFT19_Ukelele: instrument,
};
