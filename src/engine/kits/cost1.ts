import { distance, gap, pointOf } from '../hex.ts';
import type { Kit } from '../script.ts';
import type { Unit } from '../unit.ts';
import {
  around,
  beam,
  captivate,
  closest,
  farthest,
  heal,
  INSTANT,
  isBias,
  isStrongest,
  lowest,
  magic,
  maxBy,
  minBy,
  missing,
  physical,
  pulse,
  ring,
  SLOW,
  shield,
  stacksParam,
  stun,
  totalDealt,
  toward,
} from './lib.ts';

/** Dashes through the target and ends up behind it. The enemies on the way are hit `delay` seconds after the start. */
function dashThrough(u: Unit, t: Unit, length: number, delay: number, hit: (x: Unit) => void): void {
  const { sim } = u;
  const from = { ...u.pos };
  const end = toward(from, t.pos, length);
  beam(u, from, end, 0.5, 0.3, 'physical');
  const hits = sim.foesInLine(u, from, t.pos, length + 0.3);
  const landing = minBy([u.cell, ...sim.freeCells()], (c) => gap(pointOf(c), end))!;
  if (gap(pointOf(landing), end) < 0.8) sim.dash(u, landing, { speed: 11 });
  sim.after(delay, () => {
    if (!u.alive) return;
    for (const x of hits.length ? hits : [t]) if (x.targetable) hit(x);
  });
}

export const cost1: Record<string, Kit> = {
  DA_Elise19: {
    time: 1.05,
    cast(u) {
      const { sim } = u;
      if (!u.vars.spider) {
        u.vars.spider = 1;
        u.add({ hp: u.calc('HealthCalc2') });
      } else heal(u);
      const mark = maxBy(sim.foes(u), totalDealt);
      if (!mark) return;
      const first = sim.foesInLine(u, u.pos, mark.pos, gap(u.pos, mark.pos) + 0.2)[0] ?? mark;
      sim.missile(u, first, (x) => {
        stun(u, x, u.row('StunDuration'));
        magic(u, x);
      });
    },
    castRange: Number.POSITIVE_INFINITY,
  },

  DA_Gnar19: {
    attack(u, e) {
      u.mana = (u.mana + 1) % 3;
      if (u.attacks % 3 !== 0) return;
      e.ability = true;
      e.amount = u.calc('PhysicalDamageCalc1');
      u.add({ as: u.calc('AttackSpeedCalc1') - 1 || u.row('AttackSpeedAP') * u.ap });
    },
  },

  DA_Katarina19: {
    windup: 0.25,
    time: 1.05,
    cast(u, t) {
      ring(u, u.cell, 1, 0.4);
      const time = u.row('CaptivateDuration');
      for (const x of u.sim.foesNear(u, u.cell, u.row('AoERadius'))) {
        magic(u, x, 'MagicDamageCalc1');
        captivate(u, x, time);
      }
      u.sim.after(0.65, () => {
        if (!u.alive || !t?.targetable) return;
        magic(u, t, 'MagicDamageCalc2');
        captivate(u, t, time);
      });
    },
  },

  DA_Kayn19: {
    // The dash comes at once, the damage at its end.
    windup: 0,
    time: 1.05,
    castRange: 2,
    init(u) {
      u.sim.onStart(() => {
        if (!isBias(u)) return;
        u.onBelow(u.row('HeartsteelStan_PercentHealthTrigger'), () => {
          u.sim.vanish(u, 0.5);
          u.vars.assassin = 1;
        });
        u.on('dealt', (h) => {
          if (!u.vars.assassin || h.kind === 'proc' || h.kind === 'dot') return;
          u.sim.damage({
            src: u,
            tgt: h.tgt,
            amount: h.pre * u.row('HeartsteelStan_MagicDamagePostTransform'),
            type: 'magic',
            kind: 'proc',
            by: 'ability',
            // The original hit already includes amplification.
            mul: 1 / (1 + u.s.amp),
          });
        });
      });
    },
    cast(u, t) {
      if (t) dashThrough(u, t, u.row('SpellHexLength'), 0.35, (x) => physical(u, x));
    },
  },

  DA_Kennen19: {
    init(u) {
      u.addLive(() => ({ block: u.calc('GenericCalc2') }), 3);
      u.sim.every(
        u.row('RefreshDuration'),
        () => {
          if (u.disabled) return;
          for (const x of u.sim.foesNear(u, u.cell, 1)) magic(u, x);
        },
        { owner: u },
      );
    },
  },
  DA_Kennen19_HeroAugment_Override: {
    fidelity: 'approx',
    time: 1.2,
    params: [stacksParam('Kills this game', '本場擊殺數', 200)],
    castRange: 3,
    init(u) {
      u.add({ as: u.row('HiddenExtraAS') - 1 });
      u.stack = u.param('stacks', 0);
      u.on('takedown', () => {
        u.stack++;
      });
    },
    cast(u, t) {
      const { sim } = u;
      const reach = u.row('HexDistance');
      const aim = farthest(u, sim.near(u.cell, reach, sim.foes(u))) ?? t;
      if (!aim) return;
      const from = { ...u.pos };
      const hits = new Set([...sim.foesInLine(u, from, aim.pos, gap(from, aim.pos) + 0.3), ...around(u, aim), aim]);
      sim.dash(u, sim.freeCell(aim.cell, from), {
        done: () => {
          for (const x of hits) magic(u, x, 'MagicDamageCalc2');
          sim.after(0.35, () => {
            for (const x of hits) {
              if (!x.targetable) continue;
              magic(u, x, 'MagicDamageCalc1');
              const bonus = u.calc('TrueDamageCalc1');
              if (bonus > 0) sim.spell(u, x, bonus, 'true');
            }
          });
        },
      });
    },
  },

  DA_Kobuko19: {
    windup: 0.25,
    lock: (u) => u.row('Duration'),
    castRange: Number.POSITIVE_INFINITY,
    init(u) {
      u.sim.onStart(() => {
        const hype = u.team.params.DA_GlitterBomb19?.hype;
        if (typeof hype === 'number' && isStrongest(u)) u.add({ hp: Math.max(0, hype) * u.row('HealthPerHype') });
      });
    },
    cast(u) {
      pulse(u, u.row('Duration'), 1, () => heal(u), 0);
    },
  },

  DA_Lillia19: {
    windup: 0.85,
    time: 1.55,
    start: (u) => void heal(u),
    cast(u, t) {
      if (!t) return;
      ring(u, t.cell, 1);
      for (const x of u.sim.foesNear(u, t.cell, 1)) {
        magic(u, x);
        u.sim.debuff(u, x, 'weaken', u.row('WeakenPercent') / 100, u.row('WeakenDuration'));
      }
    },
  },
  DA_Lillia19_HeroAugmentOverride: {
    fidelity: 'approx',
    castRange: 3,
    init(u) {
      u.add({ vamp: u.row('Omnivamp') });
    },
    cast(u, t) {
      const { sim } = u;
      const dust = (x: Unit) => x.vars[`dust${u.id}`] ?? 0;
      const aim =
        maxBy(sim.near(u.cell, u.row('MaxHopDistance'), sim.foes(u)), (x) => -dust(x) * 10 + around(u, x).length) ?? t;
      if (!aim) return;
      sim.dash(u, sim.freeCell(aim.cell, u.pos), {
        done: () => {
          ring(u, u.cell, 1);
          for (const x of sim.foesNear(u, u.cell, u.row('AoEHexRange'))) {
            magic(u, x, 'MagicDamageCalc2');
            x.vars[`dust${u.id}`] = dust(x) + 1;
            const time = u.row('Duration');
            const tick = 0.5;
            const each = (u.calc('MagicDamageCalc1') * tick) / time;
            sim.every(tick, () => (x.alive ? void sim.spell(u, x, each, 'magic') : false), { times: time / tick });
          }
        },
      });
    },
  },

  DA_Neeko19: {
    params: [stacksParam('Permanent Ability Power', '永久魔攻', 300)],
    init(u) {
      u.stack = u.param('stacks', 0);
      u.add({ ap: u.stack / 100 });
    },
    cast(u, t) {
      if (!t) return;
      const n = u.row('NumProjectiles');
      let rewarded = false;
      for (let i = 0; i < n; i++) {
        u.sim.missile(
          u,
          t,
          (x) => {
            if (!magic(u, x).killed || rewarded) return;
            rewarded = true;
            u.stack += u.row('APGain') * 100;
            u.add({ ap: u.row('APGain') });
          },
          { delay: i * 0.12 },
        );
      }
    },
  },

  DA_Olaf19: {
    init(u) {
      u.on('attack', () => void heal(u));
      u.on('dying', () => {
        if (u.vars.berserk) return false;
        u.vars.berserk = 1;
        // In 16 revivals in broadcasts of patch 19.2b he lies on the ground while his health returns in nine steps,
        // and enemies go for somebody else. In 11 of them he begins to bleed two seconds after his death.
        const { sim } = u;
        const steps = 9;
        const time = u.row('ReviveHealOverTimeDuration');
        const tick = u.row('HealthDrainTickRate');
        const bleed = Math.ceil((time + u.row('HealthDrainTimer')) / tick) * tick;
        u.hp = 1;
        u.windingUp = false;
        u.busyUntil = sim.t + time;
        u.add({ as: u.row('BonusAS') });
        sim.cleanse(u);
        sim.vanish(u, time);
        const refill = () => {
          u.hp = Math.min(u.maxHp, u.hp + u.maxHp / steps);
        };
        const drain = () => {
          u.hp -= u.maxHp * u.row('HealthDrainPercent') * tick;
          if (u.hp <= 0) sim.kill(u);
        };
        sim.every(time / (steps - 1), refill, { owner: u, first: 0, times: steps });
        sim.every(tick, drain, { owner: u, first: bleed });
        return true;
      });
    },
  },
  DA_Olaf19_HeroAugment_Override: {
    lock: 2,
    cast(u) {
      const n = u.row('NumAttacks') + u.row('ExtraAttacksPerCast') * (u.casts - 1);
      u.empower(n, (e) => {
        e.ability = true;
        e.amount = u.calc('PhysicalDamageCalc1');
      });
    },
  },

  DA_Sett19: {
    init(u) {
      u.add({ hpMul: u.row('BonusMaxHealth') - 1 });
      u.sim.onStart(() => {
        if (!isBias(u)) return;
        u.sim.every(
          u.row('HeartsteelStan_RefreshDuration'),
          () => {
            const boost = 1 + missing(u) * u.row('HeartsteelStan_PercentIncreaseMaxBasedOnMissingHealth');
            heal(u, u.calc('HealthCalc2') * boost);
          },
          { owner: u },
        );
      });
    },
    cast(u, t) {
      heal(u);
      if (!t) return;
      physical(u, t);
      u.sim.after(0.25, () => void (u.alive && t.targetable && physical(u, t)));
    },
  },
  DA_Sett19_HeroAugment_Override: {
    fidelity: 'approx',
    init(u) {
      u.add({ as: u.row('HiddenExtraAS') - 1 });
      u.on('deal', (h) => {
        if (isBias(u) && h.tgt.role?.taunting && u.adRatio > 0) h.mul *= 1 + u.row('BiasAD') / u.adRatio;
      });
    },
    cast(u, t) {
      const { sim } = u;
      const limit = u.row('ExecuteThreshold');
      const punch = (x: Unit, amount: number, depth: number) => {
        physical(u, x, amount);
        if (depth > 6 || !x.alive || x.hpFrac >= limit) return;
        const from = { ...x.pos };
        const end = toward(from, { x: 2 * from.x - u.pos.x, y: 2 * from.y - u.pos.y }, 6);
        beam(u, from, end, 0.4, 0.4, 'physical');
        const hits = sim.foesInLine(u, from, end, 6).filter((y) => y !== x);
        sim.execute(u, x, 'ability');
        for (const y of hits) if (y.targetable) punch(y, u.calc('PhysicalDamageCalc2'), depth + 1);
      };
      if (t) punch(t, u.calc('PhysicalDamageCalc1'), 0);
    },
  },

  DA_Taric19: {
    castRange: Number.POSITIVE_INFINITY,
    cast(u) {
      const time = u.row('Duration');
      shield(u, 'ShieldCalc1', time);
      const hurt = closest(
        u,
        1,
        u.sim.allies(u).filter((x) => x !== u && x.hpFrac < 1 && distance(u.cell, x.cell) <= 3),
      )[0];
      if (hurt) shield(u, 'ShieldCalc1', time, hurt);
    },
  },

  DA_Varus19: {
    cast(u, t) {
      if (!t) return;
      u.sim.missile(u, t, () => {
        const slow = (x: Unit) => u.sim.debuff(u, x, 'slow', u.row('SlowLevel') / 100, u.row('SlowDuration'));
        ring(u, t.cell, 1, 0.5, 'physical');
        for (const x of around(u, t, u.row('AOEHexRange'))) {
          physical(u, x, 'PhysicalDamageCalc2');
          slow(x);
        }
        physical(u, t);
        slow(t);
      });
    },
  },

  DA_Yunara19: {
    ...INSTANT,
    init(u) {
      u.on('attack', (e) => {
        for (let i = 0; i < u.stack; i++) {
          u.sim.missile(u, e.tgt, (x) => void physical(u, x), { delay: 0.05 * (i + 1) });
        }
      });
    },
    cast(u) {
      u.stack += u.row('NumOrbsToAdd');
    },
  },

  DA_Ziggs19: {
    // Ten casts in five fights: 0.8 s at most, and shorter with more attack speed, but not below 0.6 s.
    time: (u) => Math.min(0.8, Math.max(0.6, 0.85 / u.as)),
    init(u) {
      u.on('hit', (e) => void magic(u, e.tgt, u.calc('MagicDamageCalc3') * e.eff));
    },
    cast(u, t) {
      if (!t) return;
      u.sim.missile(u, t, () => {
        ring(u, t.cell, 1);
        for (const x of around(u, t)) magic(u, x, 'MagicDamageCalc2');
        magic(u, t);
      });
    },
  },

  DA_Zoe19: {
    ...SLOW,
    fidelity: 'approx',
    cast(u) {
      // In two broadcasts of patch 19.2b the ball first flies away behind her. It passes her again 1.45 seconds
      // after the start of the cast and goes straight for the farthest enemy.
      const back = 0.95;
      const { sim } = u;
      const seen = new Set<Unit>();
      const throwBall = (amount: number, from = { ...u.pos }) => {
        const list = sim.foes(u).filter((x) => !seen.has(x));
        const aim = maxBy(list, (x) => gap(from, x.pos));
        if (!aim) return;
        const first = sim.foesInLine(u, from, aim.pos, gap(from, aim.pos) + 0.2).find((x) => !seen.has(x)) ?? aim;
        seen.add(first);
        sim.missile(
          u,
          first,
          (x) => {
            const h = magic(u, x, amount);
            if (h.killed && h.over > 1 && h.dealt > 0) throwBall((amount * h.over) / h.dealt, { ...x.pos });
          },
          { from, speed: 13 },
        );
      };
      sim.after(back, () => throwBall(u.calc('MagicDamageCalc1')));
    },
  },

  /** Hero augment version of Elise: a magic assassin. */
  TFT19_Elise: {
    fidelity: 'approx',
    cast(u, t) {
      const { sim } = u;
      const bite = (x: Unit, falloff: number, depth: number) => {
        const h = magic(u, x, u.calc(x.role?.taunting ? 'MagicDamageCalc2' : 'MagicDamageCalc1') * falloff);
        if (!h.killed || depth > 8) return;
        const next = lowest(sim.near(u.cell, u.row('HexRange'), sim.foes(u)));
        if (!next) return;
        sim.vanish(u, 0.6);
        u.busyUntil = Math.max(u.busyUntil, sim.t + 0.7);
        sim.after(0.6, () => {
          if (!u.alive) return;
          const prey = next.targetable ? next : lowest(sim.foes(u));
          if (!prey) return;
          sim.teleport(u, sim.freeCell(prey.cell, u.pos));
          u.target = prey;
          bite(prey, falloff * u.row('BiteDamageFalloff'), depth + 1);
        });
      };
      if (t) bite(t, 1, 0);
    },
  },
};
