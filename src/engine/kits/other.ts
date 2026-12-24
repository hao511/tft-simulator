import { findRow, rowAt } from '../../data/curves.ts';
import type { Kit } from '../script.ts';
import type { Unit } from '../unit.ts';
import { cost4 } from './cost4.ts';
import { beam, bestLine, closest, heal, magic, physical, ring, toward } from './lib.ts';

/** Stands on the board without taking part: cannot act, cannot be hit, does not keep a team alive. */
const prop: Kit = {
  init(u) {
    u.passive = true;
    u.noAttack = true;
    u.counts = false;
    u.setStatus('untargetable', 1, 999, u);
  },
};

/** Value for the current stage. Some tables stop early and are padded with zeros. */
const stageRow = (u: Unit, name: string): number => {
  for (let stage = u.sim.stage; stage > 0; stage--) {
    const v = rowAt(findRow(u.ability.rows, name), stage);
    if (v > 0) return v;
  }
  return 0;
};

/** Ghouls and fans grow with the stage instead of having a star level. */
const byStage = (health: string, damage: string) => (u: Unit) => {
  u.base.hp = stageRow(u, health);
  u.base.ad = stageRow(u, damage);
  u.add({});
};

const ghoul: Kit = {
  init(u) {
    byStage('Ghoul_HealthPerStage', 'Ghoul_AutoAttackDamage')(u);
    u.buff('rush', {
      as: u.row('Ghoul_RapidlyDecayingASAmount'),
      time: u.row('Ghoul_RapidlyDecayingASDuration'),
      decay: true,
    });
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
    canCast: (u) => u.row('SpellDamage') > 0,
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

  // Counts the whole team's kills from the moment she appears.
  DA_19_Pentakill_Maiden: {
    init(u) {
      const { sim } = u;
      byStage('Maiden_HealthPerStage', 'Maiden_AutoAttackDamage')(u);
      let kills = 0;
      sim.on('death', (x, h) => {
        if (x.team === u.team || !x.def.role || h?.src?.team !== u.team || ++kills !== 5) return;
        if (u.alive) heal(u, u.maxHp);
        else if (!sim.revive(u, 1)) return;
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

  TFT19_Bongos: prop,
  TFT19_Maracas: prop,
  TFT19_Panflute: prop,
  TFT19_Rainstick: prop,
  TFT19_Steeldrum: prop,
  TFT19_Ukelele: prop,
};
