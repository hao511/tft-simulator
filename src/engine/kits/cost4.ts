import { direction, distance, distanceToRay, gap, type Point, pointOf, ROWS, rowOf, span } from '../hex.ts';
import type { Kit } from '../script.ts';
import type { AttackEvent, Unit } from '../unit.ts';
import { cellBehind } from './cost3.ts';
import {
  around,
  beam,
  captivate,
  closest,
  farthest,
  heal,
  healOver,
  INSTANT,
  isBias,
  knockup,
  magic,
  minBy,
  missing,
  physical,
  pulse,
  QUICK,
  ring,
  rotate,
  SLOW,
  safeCell,
  shield,
  toward,
} from './lib.ts';

/** First enemy touched by a projectile flying from `from` along `dir`. */
export function firstOnRay(u: Unit, from: Point, dir: Point, length: number, halfWidth = 0.45): Unit | null {
  let best: Unit | null = null;
  let min = Number.POSITIVE_INFINITY;
  for (const x of u.sim.foes(u)) {
    if (distanceToRay(x.pos, from, dir, length) > halfWidth) continue;
    const g = gap(from, x.pos);
    if (g < min) {
      min = g;
      best = x;
    }
  }
  return best;
}

/** Keeps shooting: the given target while it lives, otherwise the closest enemy. */
const keepAim = (u: Unit, t: Unit | null): Unit | null => (t?.targetable ? t : (closest(u, 1)[0] ?? null));

/** Seconds from the start of a cast, when Thresh heals, to the first damage of his drain in patch 19.2b. */
const DRAIN_DELAY = 0.5;

/** Hex widths per second of Locke's nails: they need a third of a second for four hexes. */
const NAIL_SPEED = 11;

export const cost4: Record<string, Kit> = {
  DA_19_Ahri: {
    windup: 0.3,
    time: 1,
    init(u) {
      u.stack = u.row('BaseFoxFires');
    },
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const flow = u.stack >= u.row('MaxFoxFires');
      const n = u.stack;
      if (flow) {
        sim.missile(u, t, (x) => void magic(u, x, 'MagicDamageCalc2'));
        const near = sim.foesNear(u, t.cell, u.row('HexRangeAroundTarget'));
        for (let i = 0; i < n; i++) {
          sim.missile(u, near[i % near.length] ?? t, (x) => void magic(u, x), { delay: 0.04 * i });
        }
        return;
      }
      for (let i = 0; i < n; i++) sim.missile(u, t, (x) => void magic(u, x), { delay: 0.04 * i });
      u.stack = Math.min(u.row('MaxFoxFires'), u.stack + u.row('FoxFiresPerCast'));
      if (u.stack >= u.row('MaxFoxFires')) u.add({ speed: 0.5 });
    },
  },

  DA_Alistar19: {
    windup: 0.65,
    time: 1.15,
    start(u) {
      heal(u, u.calc('HealthCalc1') * (1 + missing(u) * u.row('HealingIncreaseBasedOnMissingHealthMax')));
    },
    cast(u, t) {
      if (!t) return;
      ring(u, t.cell, u.row('HexRange'), 0.5);
      for (const x of u.sim.foesNear(u, t.cell, u.row('HexRange'))) {
        knockup(u, x, u.row('StunDuration'));
        magic(u, x);
      }
    },
  },

  DA_Alune19: {
    windup: 0.75,
    time: 1.35,
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      ring(u, t.cell, u.row('HexRadius'), 0.5);
      sim.after(0.2, () => {
        const x = keepAim(u, t);
        if (!x) return;
        const near = sim.foesNear(u, x.cell, u.row('HexRadius'));
        const split = u.calc('MagicDamageCalc3') / Math.max(1, near.length);
        for (const y of near) if (y !== x) magic(u, y, split);
        const amount = u.calc('MagicDamageCalc1') + (near.includes(x) ? split : 0);
        const h = magic(u, x, amount);
        if (h.killed && h.over > 1) {
          const next = closest(u, 99).filter((y) => y !== x);
          const list = sim.byDistance(x.cell, next).slice(0, u.row('OverkillNumTargets'));
          for (const y of list) magic(u, y, (amount * h.over) / h.dealt / list.length);
        }
        if (isBias(u)) {
          for (let i = 0; i < u.row('HeartsteelStan_NumMissiles'); i++) {
            sim.after(0.1 * i, () => {
              const y = keepAim(u, x);
              if (y) sim.missile(u, y, (z) => void magic(u, z, 'MagicDamageCalc2'));
            });
          }
        }
      });
    },
  },

  DA_Aurora19: {
    // She steps through the portal after 0.55 s, fires after 1.05 s and is back after 1.65 s.
    windup: 0.55,
    time: 2.05,
    castRange: Number.POSITIVE_INFINITY,
    cast(u) {
      const { sim } = u;
      const home = u.cell;
      const foes = sim.foes(u);
      if (!foes.length) return;
      // The blast hits enemies up to one hex beside its middle.
      const blast = (from: Point, aim: Unit) => sim.foesInBand(u, from, aim.pos, 10, 1.1).map(({ foe }) => foe);
      let best = { cell: home, aim: foes[0]!, score: -1 };
      for (const c of [home, ...sim.freeCells()]) {
        if (distance(home, c) > u.row('MaximumHexMove')) continue;
        // Of the hexes with the best line she took the rearmost in all eight casts with a choice.
        const back = u.team.id === 0 ? rowOf(c) : ROWS - 1 - rowOf(c);
        const place = back / 100 + Math.min(...foes.map((x) => distance(c, x.cell))) / 10000;
        for (const aim of foes) {
          const score = blast(pointOf(c), aim).length + place;
          if (score > best.score) best = { cell: c, aim, score };
        }
      }
      sim.teleport(u, best.cell);
      sim.after(0.5, () => {
        if (!u.alive) return;
        const hits = blast(u.pos, best.aim);
        beam(u, u.pos, toward(u.pos, best.aim.pos, 9), 0.85, 0.4);
        const top = new Set([...hits].sort((a, b) => b.hp - a.hp).slice(0, 2));
        for (const x of hits) magic(u, x, top.has(x) ? 'MagicDamageCalc2' : 'MagicDamageCalc1');
        sim.after(0.6, () => {
          if (u.alive && best.cell !== home) sim.teleport(u, sim.freeCell(home, pointOf(home)));
        });
      });
    },
  },

  DA_Garen19: {
    // The heal begins at once, the wave leaves after 1 s and reaches enemies one hex beside its middle.
    windup: 1,
    time: 1.75,
    start(u) {
      const total = u.calc('HealthCalc1');
      const now = u.row('PercentHealUpFront');
      heal(u, total * now);
      healOver(u, total * (1 - now), u.row('HealOverSeconds', 0.9), 0.3);
    },
    cast(u, t) {
      if (!t) return;
      beam(u, u.pos, toward(u.pos, t.pos, u.row('HexRange')), 0.85, 0.6, 'physical');
      for (const { foe: x } of u.sim.foesInBand(u, u.pos, t.pos, u.row('HexRange'), 1.1)) {
        u.sim.missile(
          u,
          x,
          (y) => {
            physical(u, y);
            u.sim.debuff(u, y, 'weaken', u.row('WeakenPercent') / 100, u.row('WeakenDuration'));
          },
          { speed: 7.5 },
        );
      }
    },
  },

  DA_Graves19: {
    ...INSTANT,
    // His bar moves again with the second volley, 0.8 to 1 s after a cast without a dash.
    lockEmpowered: 'but-last',
    cast(u) {
      const { sim } = u;
      u.buff('barrage', { as: u.row('AttackSpeed') });
      const volley = (e: AttackEvent) => {
        const eff = u.row('OnHitEffectivenessPerBullet');
        const n = u.row('NumMissiles');
        const dir = direction(u.pos, e.tgt.pos);
        beam(u, u.pos, toward(u.pos, e.tgt.pos, 2.5), 0.7, 0.25, 'physical');
        for (let i = 1; i < n; i++) {
          const x = firstOnRay(u, u.pos, rotate(dir, (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 13), 3);
          if (x) sim.strike(u, x, { ability: true, amount: u.calc('PhysicalDamageCalc1'), eff });
        }
        e.ability = true;
        e.amount = u.calc('PhysicalDamageCalc1');
        e.eff = eff;
      };
      // He lands next to the target. If it is in range anyway he does not go around it.
      const close = (t: Unit | null | undefined) => {
        if (!t || distance(u.cell, t.cell) <= 1) return;
        const spot = minBy(
          sim.freeCells().filter((c) => distance(c, t.cell) === 1),
          (c) => span(u.cell, c),
        );
        const inRange = sim.reaches(u, t);
        if (spot !== null && (!inRange || distance(u.cell, spot) <= 2)) sim.dash(u, spot);
        else if (!inRange) sim.dash(u, sim.freeCell(t.cell, u.pos));
      };
      const reward = u.on('kill', () => {
        const x = u.empowered.find((y) => y.fn === volley);
        if (!x) return;
        x.left += u.row('ExtraAttackPerKill');
        sim.after(0, () => {
          if (!u.alive || u.disabled) return;
          u.target = sim.pickTarget(u);
          close(u.target);
        });
      });
      u.empower(u.row('NumAttacks'), volley, () => {
        u.unbuff('barrage');
        reward();
      });
      close(u.target ?? closest(u, 1)[0]);
    },
    castRange: 4,
  },

  DA_Jhin19: {
    init(u) {
      u.fixedAttackSpeed = true;
      u.base.as = u.row('BaseAttackSpeed');
      u.addLive((x) => ({ ad: x.bonusAs * x.row('ASToADRatio') }), 2);
      u.mana = 4;
    },
    attack(u, e) {
      const { sim } = u;
      const beat = ((u.attacks - 1) % 4) + 1;
      u.mana = 4 - (beat % 4);
      const ascended = u.stack >= u.row('Num4thShotsToAscend');
      const violins = ascended ? 3 : Math.min(3, beat);
      const pierce = (first: Unit, hit: (x: Unit, mul: number) => void) => {
        hit(first, 1);
        if (!ascended) return;
        let mul = 1;
        for (const x of sim.foesInLine(u, u.pos, first.pos, 12)) {
          if (x === first) continue;
          mul = Math.max(u.row('MinDamagePercent'), mul * (1 - u.row('DamageReductionPerHit')));
          hit(x, mul);
        }
      };
      for (let i = 0; i < violins; i++) {
        sim.after(0.05 * (i + 1), () => {
          if (!u.alive || !e.tgt.targetable) return;
          pierce(e.tgt, (x, mul) =>
            sim.missile(u, x, (y) => {
              physical(u, y, 'PhysicalDamageCalc1', { mul });
              captivate(u, y, u.row('CaptivateDuration'));
            }),
          );
        });
      }
      if (beat === 4) {
        e.ability = true;
        e.amount = u.calc('PhysicalDamageCalc2');
        u.stack++;
        if (u.stack === u.row('Num4thShotsToAscend')) u.add({ range: 90 });
      }
      if (ascended) {
        const amount = e.amount;
        const ability = e.ability;
        pierce(e.tgt, (x, mul) => {
          if (x !== e.tgt) sim.strike(u, x, { amount, mul, eff: mul, ...(ability ? { ability } : {}) });
        });
      }
    },
  },

  DA_Jinx19: {
    windup: 0.4,
    time: 2.25,
    cast(u, t) {
      const { sim } = u;
      const n = u.row('BaseMissiles') + Math.floor(Math.max(0, u.bonusAs) / u.row('BonusASPerBonusMissile'));
      const every = u.row('NumMissilesPerSimulatedAuto');
      let aim = t;
      pulse(u, 1.6, 1.6 / n, (i) => {
        aim = keepAim(u, u.target?.targetable ? u.target : aim);
        if (!aim) return;
        const roll = (i * 0.618) % 1;
        let x: Unit = aim;
        if (roll >= u.row('PercentMissilesOnCurrentTarget')) {
          const near = around(u, aim, u.row('NHex'));
          const wide = sim.foes(u).filter((y) => y !== aim);
          const pool =
            roll < u.row('PercentMissilesOnCurrentTarget') + u.row('PercentMissilesOnNHexWithinTarget') && near.length
              ? near
              : wide;
          x = sim.rng.pick(pool) ?? aim;
        }
        sim.missile(
          u,
          x,
          (y) => {
            const h = physical(u, y);
            if (i % every === every - 1) sim.simulateAttack(u, y, h);
          },
          { speed: 11 },
        );
      });
    },
  },

  DA_Kayle19: {
    ...QUICK,
    lock: (u) => u.row('Duration'),
    init(u) {
      u.on('hit', (e) => void magic(u, e.tgt, u.calc('MagicDamageCalc1') * e.eff));
    },
    cast(u) {
      const { sim } = u;
      const time = u.row('Duration');
      u.buff('ascended', { as: u.row('BonusAttackSpeed'), range: 90, time });
      let swords = 0;
      const off = u.on('attack', () => void swords++);
      sim.after(time, () => {
        off();
        if (!u.alive) return;
        // She rises into the air first. The swords come down a second later.
        u.busyUntil = Math.max(u.busyUntil, sim.t + 1.4);
        sim.after(1, () => {
          if (!u.alive) return;
          const t = keepAim(u, u.target);
          if (!t) return;
          ring(u, t.cell, u.row('AOEHexRange'), 0.6);
          for (const x of sim.foesNear(u, t.cell, u.row('AOEHexRange'))) magic(u, x, 'MagicDamageCalc2');
          for (let i = 0; i < swords; i++) {
            sim.after(0.03 * i, () => {
              const x = keepAim(u, t);
              if (x) magic(u, x, 'MagicDamageCalc3');
            });
          }
        });
      });
    },
  },

  DA_Leona19: {
    ...SLOW,
    start: (u) => void shield(u, 'ShieldCalc1', u.row('ShieldDuration')),
    cast(u) {
      const { sim } = u;
      const n = u.row('NumLasers');
      const pool = () => {
        const near = sim.foesNear(u, u.cell, u.row('LaserShowHexRange'));
        return near.length ? near : closest(u, u.row('LaserShowFallbackN'));
      };
      sim.every(
        1 / n,
        (i) => {
          const list = pool();
          const x = list[i % Math.max(1, list.length)];
          if (!x) return;
          ring(u, x.cell, 0.4, 0.2);
          magic(u, x);
          x.add({ mr: -Math.min(u.row('MRShred'), Math.max(0, x.mr)) });
        },
        { times: n },
      );
    },
  },

  DA_Locke19: {
    castRange: 4,
    // In five casts in two broadcasts of patch 19.2b he appears behind his target 1.35 s after the start. In four of
    // them he strikes it after 1.7 s. The nails were read twice: the first leaves after 0.35 s, the others a third of
    // a second apart.
    windup: 0.35,
    time: 1.85,
    init(u) {
      const mark = `nail${u.id}`;
      u.on('deal', (h) => {
        const n = h.tgt.vars[mark];
        if (n) h.mul *= 1 + n * u.row('BonusPercentPerNail');
      });
      u.on('hit', (e) => void magic(u, e.tgt, u.calc('MagicDamageCalc2') * e.eff));
    },
    cast(u, t) {
      const { sim } = u;
      const mark = `nail${u.id}`;
      const reach = sim.near(u.cell, u.row('SearchHexRange'), sim.foes(u)).filter((x) => !x.has('shroud'));
      const aim = farthest(u, reach) ?? t;
      if (!aim) return;
      if (u.hasRow('Heal')) heal(u, 'HealthCalc1');
      const from = { ...u.pos };
      const strike = (x: Unit) => {
        if (!x.targetable) return;
        magic(u, x);
        x.vars[mark] = (x.vars[mark] ?? 0) + 1;
      };
      for (let i = 0; i < 3; i++) {
        sim.after(i / 3, () => {
          if (!u.alive) return;
          beam(u, from, aim.pos, 0.15, gap(from, aim.pos) / NAIL_SPEED);
          const hits = new Set([...sim.foesInLine(u, from, aim.pos, gap(from, aim.pos) + 0.3), aim]);
          for (const x of hits) sim.after(gap(from, x.pos) / NAIL_SPEED, () => strike(x));
        });
      }
      sim.after(1, () => {
        if (!u.alive) return;
        const x = keepAim(u, aim);
        if (!x) return;
        sim.teleport(u, cellBehind(u, x));
        u.target = x;
        sim.after(0.35, () => {
          if (u.alive && x.targetable) magic(u, x, 'MagicDamageCalc3');
        });
      });
    },
  },

  DA_Mel19: {
    windup: 0.45,
    time: 2.1,
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const n = u.row('NumMissiles');
      const share = u.row('PercentDamageOnCurrentTarget');
      const mark = `blues${u.id}`;
      sim.every(
        1.6 / n,
        (i) => {
          const near = closest(u, u.row('NumEnemies'));
          const main = t.targetable ? t : near[0];
          if (!main) return;
          const others = near.filter((x) => x !== main);
          const x = (i * 0.618) % 1 < share || !others.length ? main : others[i % others.length]!;
          sim.missile(
            u,
            x,
            (y) => {
              const stacks = y.vars[mark] ?? 0;
              const bonus =
                Math.floor(stacks / u.row('RadianceStacksForNegativeDR')) * u.row('NegativeDRForRadianceBundle');
              magic(u, y, 'MagicDamageCalc1', { mul: 1 + bonus });
              y.vars[mark] = stacks + 1;
            },
            { speed: 11 },
          );
        },
        { owner: u, times: n },
      );
    },
  },

  DA_Shyvana19: {
    ...INSTANT,
    castRange: Number.POSITIVE_INFINITY,
    init(u) {
      u.onBelow(u.row('TransformHealthThreshold'), () => {
        u.vars.dragon = 1;
        u.add({ hp: u.row('DragonHealth'), as: u.row('DragonAttackSpeed') });
        let n = 0;
        u.on('hit', (e) => {
          if (++n % u.row('NumAttacksDragon') !== 0) return;
          ring(u, e.tgt.cell, 1, 0.3, 'fire');
          for (const x of u.sim.foesNear(u, e.tgt.cell, 1)) magic(u, x);
        });
      });
    },
    cast(u) {
      shield(u, 'ShieldCalc1', u.row('ShieldDuration'));
    },
  },

  DA_Thresh19: {
    fidelity: 'approx',
    windup: DRAIN_DELAY,
    // His mana stands still a little longer than he drains.
    time: (u) => DRAIN_DELAY + u.row('DrainDuration') + 0.2,
    init(u) {
      u.sim.every(
        u.row('CaptivateTimer'),
        () => {
          const x = farthest(
            u,
            u.sim.foes(u).filter((y) => !y.has('captivate')),
          );
          if (x) captivate(u, x, u.row('CaptivateDuration'));
        },
        { owner: u },
      );
    },
    start: (u) => heal(u),
    cast(u) {
      const { sim } = u;
      const time = u.row('DrainDuration');
      const tick = u.row('TickRate');
      const reach = u.row('SearchHexRange');
      u.buff('drain', { dur: u.row('Durability'), time });
      // Not the closest three: one cast of patch 19.2b left out the second closest for two farther away.
      const near = sim.foes(u).filter((x) => gap(u.pos, x.pos) <= reach);
      const list = sim.rng.shuffle(near).slice(0, u.row('NumEnemiesToDrain'));
      sim.every(
        tick,
        () => {
          const amount = (u.calc('MagicDamageCalc1') * tick) / time;
          for (const x of list) {
            const { dealt } = sim.damage({ src: u, tgt: x, amount, type: 'true', kind: 'dot' });
            x.shiftMaxHp(-dealt);
            u.shiftMaxHp(dealt);
          }
        },
        { owner: u, first: 0, times: time / tick },
      );
    },
  },

  DA_Vayne19: {
    ...QUICK,
    lockEmpowered: 'all',
    init(u) {
      const { sim } = u;
      const tumble = () => {
        const spot = safeCell(u, u.target, 1, u.row('MaxTumbleHexDistance', 3));
        if (spot !== null && !u.has('root')) sim.dash(u, spot, { speed: 10 });
        u.buff('tumble', { dur: u.calc('GenericCalc1'), time: u.row('DurabilityDuration') });
      };
      // Every cast is a tumble. The cooldown is only for the one when she is hit.
      u.on('castStart', tumble);
      u.on('taken', (h) => {
        if (h.kind === 'dot' || !h.src || !u.alive || u.disabled || sim.t < (u.vars.tumbleAt ?? 0)) return;
        u.vars.tumbleAt = sim.t + u.calc('GenericCalc3');
        tumble();
      });
    },
    cast(u) {
      u.empower(u.row('NumAttacks'), (e) => {
        e.ability = true;
        e.amount = u.calc('PhysicalDamageCalc1');
        e.onLand = () => {
          if (e.tgt.targetable) u.sim.spell(u, e.tgt, e.tgt.maxHp * u.row('PercentMaxHealthDamage'), 'true');
        };
      });
    },
  },

  DA_Wukong19: {
    ...INSTANT,
    cast(u) {
      const { sim } = u;
      const total = u.calc('HealthCalc1');
      const now = u.row('HealPercentInitial');
      heal(u, total * now);
      healOver(u, total * (1 - now), 1.25, 0.25);
      ring(u, u.cell, 2, 0.8, 'physical');
      const n = u.row('NumClones');
      const steal = u.row('ResistStealPerHit');
      let gained = 0;
      const pass = () => {
        for (let i = 0; i < n; i++) {
          const dir = rotate({ x: 1, y: 0 }, (360 / n) * i);
          for (const x of sim.foes(u)) {
            if (distanceToRay(x.pos, u.pos, dir, 2.2) > 0.6) continue;
            physical(u, x);
            x.add({ armor: -Math.min(steal, Math.max(0, x.armor)), mr: -Math.min(steal, Math.max(0, x.mr)) });
            gained += steal;
          }
        }
      };
      sim.after(0.25, () => void (u.alive && pass()));
      sim.after(0.7, () => {
        if (!u.alive) return;
        pass();
        u.add({ armor: gained, mr: gained });
      });
    },
  },

  DA_Xayah19: {
    windup: 0.5,
    time: 2,
    cast(u, t) {
      const n = u.row('NumFeathers');
      const { sim } = u;
      let aim = t;
      sim.every(
        1.6 / n,
        () => {
          aim = keepAim(u, aim);
          if (!aim) return;
          sim.missile(
            u,
            aim,
            (x) => {
              physical(u, x);
              x.add({ armor: -Math.min(u.row('ArmorReduction'), Math.max(0, x.armor)) });
            },
            { speed: 12 },
          );
        },
        { owner: u, times: n },
      );
    },
  },

  DA_Yasuo19: {
    // The thrust hits 0.2 s after the start, and the slam of every third cast 0.7 s after the knock-up. That
    // cast is over 1.45 s after its start. A dash to a target farther away comes first and delays the rest.
    windup: 0,
    time: 0.7,
    castRange: 2,
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const ult = u.casts % u.row('NumCastsToUlt') === 0;
      const cell = distance(u.cell, t.cell) > 1 ? sim.freeCell(t.cell, u.pos) : -1;
      const dashes = cell >= 0;
      if (dashes) sim.dash(u, cell, { speed: gap(u.pos, pointOf(cell)) / 0.25 });
      const more = (ult ? 0.75 : 0) + (dashes ? 0.17 : 0);
      u.busyUntil += more;
      u.manaLockUntil += more;
      sim.after(dashes ? 0.5 : 0.2, () => {
        if (!u.alive) return;
        if (!ult) {
          const length = u.row('SlashHexLength');
          beam(u, u.pos, toward(u.pos, t.pos, length), 0.45, 0.3, 'physical');
          const hits = sim.foesInLine(u, u.pos, t.pos, length + 0.2);
          for (const x of hits.length ? hits : [t]) physical(u, x);
          return;
        }
        knockup(u, t, u.row('UltKnockupDuration'));
        physical(u, t, 'PhysicalDamageCalc2');
        sim.after(0.7, () => {
          if (!u.alive) return;
          ring(u, t.cell, u.row('AOEHexRadius'), 0.4, 'physical');
          for (const x of sim.foesNear(u, t.cell, u.row('AOEHexRadius'))) physical(u, x, 'PhysicalDamageCalc3');
        });
      });
    },
  },

  DA_Yone19: {
    // The final slash lands 1.7 s after the start.
    windup: 0.2,
    time: 1.95,
    init(u) {
      const spirit = () => u.ap > u.adRatio;
      u.on('attack', (e) => {
        if (!e.main || e.ability || !spirit()) return;
        e.amount = u.calc('MagicDamageCalc3');
        e.type = 'magic';
      });
    },
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const ap = u.ap > u.adRatio;
      const type = ap ? 'magic' : 'physical';
      const pre = ap ? 'MagicDamageCalc' : 'PhysicalDamageCalc';
      const bias = isBias(u);
      const pen = bias && !ap ? u.row('HeartsteelStan_ArmorIgnore') : 0;
      const n = u.row('NumSpirits') + (bias ? u.row('HeartsteelStan_ExtraClones') : 0);
      const main = Math.round(n * u.row('PercentStrikesOnTarget'));
      let aim: Unit | null = t;
      sim.every(
        0.9 / n,
        (i) => {
          aim = aim?.targetable ? aim : (closest(u, 1)[0] ?? null);
          if (!aim) return;
          const others = around(u, aim, u.row('AOERangeAroundCurrentTarget')).slice(0, u.row('NumBonusEnemies'));
          const x = i < main || !others.length ? aim : others[i % others.length]!;
          sim.spell(u, x, u.calc(`${pre}1`), type, { pen });
        },
        { owner: u, times: n },
      );
      sim.after(1.5, () => {
        const x = u.alive ? keepAim(u, aim) : null;
        if (!x) return;
        beam(u, u.pos, toward(u.pos, x.pos, 2), 0.5, 0.3, 'physical');
        sim.spell(u, x, u.calc(`${pre}2`), type, { pen });
      });
    },
  },

  /**
   * Riot's clip of the Pentakill trait shows two whole solos, one of them under a stun that changes
   * nothing: the zone hurts at once and eight more times, the rest of the heal comes in four parts,
   * and the final note lands after 2.25 seconds. The clip is older than the release: half of the heal
   * came at once in it. Broadcasts of patch 19.2b show the share that is in the data.
   * https://teamfighttactics.leagueoflegends.com/en-us/news/media/tft-set-19-prismatic-tour-overview/
   */
  DA_Yorick19: {
    windup: 0.15,
    time: 2.71,
    cast(u) {
      const { sim } = u;
      const time = 2.25;
      const at = u.cell;
      const r = u.row('HexRange');
      const total = u.calc('HealthCalc1');
      const now = u.row('UpfrontHealPercent');
      heal(u, total * now);
      healOver(u, total * (1 - now), 2);
      ring(u, at, r, time, 'field');
      const tick = u.row('ZoneTickRate', 0.25);
      const play = () => {
        for (const x of sim.foesNear(u, at, r)) magic(u, x, u.calc('MagicDamageCalc2') * tick);
      };
      play();
      pulse(u, time - tick, tick, play);
      pulse(u, time, time, () => {
        ring(u, at, r);
        for (const x of sim.foesNear(u, at, r)) {
          magic(u, x);
          sim.debuff(u, x, 'slow', u.row('ChillAmount') / 100, u.row('DebuffDuration'));
        }
      });
    },
  },

  DA_Yuumi19: {
    init(u) {
      const { sim } = u;
      const key = `disc${u.id}`;
      const weight = `${key}w`;
      sim.every(1, () => {
        for (const x of sim.foes(u)) {
          const n = x.vars[key] ?? 0;
          if (n > 0) x.add({ mr: -Math.min(n * u.row('MRShredPerSecond'), Math.max(0, x.mr)) });
        }
      });
      sim.on('death', (x) => {
        const n = x.vars[key] ?? 0;
        if (!n || x.team === u.team) return;
        const next = sim.byDistance(x.cell, sim.foes(u))[0];
        if (next) {
          next.vars[key] = (next.vars[key] ?? 0) + n;
          next.vars[weight] = (next.vars[weight] ?? 0) + x.vars[weight]!;
        }
        x.vars[key] = 0;
        x.vars[weight] = 0;
      });
    },
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const key = `disc${u.id}`;
      const weight = `${key}w`;
      sim.missile(u, t, (x, strength) => {
        magic(u, x);
        x.vars[key] = (x.vars[key] ?? 0) + 1;
        x.vars[weight] = (x.vars[weight] ?? 0) + strength;
        if (!x.alive || x.vars[key]! < u.calc('GenericCalc1')) return;
        // Undo the scaling of a weaker last disc: the toppling stack counts every disc at its own strength.
        const total = (u.calc('MagicDamageCalc1') * x.vars[weight]!) / strength;
        x.vars[key] = 0;
        x.vars[weight] = 0;
        ring(u, x.cell, 1, 0.4);
        const others = sim
          .byDistance(x.cell, sim.foes(u))
          .filter((y) => y !== x)
          .slice(0, u.row('NumTargetsToDistributeDiscs'));
        for (const y of others) magic(u, y, (total * u.row('PoppedDotPercentToOtherTargets')) / others.length);
        magic(u, x, total * u.row('PoppedDotPercentToMainTarget'));
      });
    },
  },

  DA_Zac19: {
    windup: 0.1,
    time: (u) => u.row('ChargeDuration') + 1.3,
    cast(u, t) {
      const { sim } = u;
      const time = u.row('ChargeDuration');
      const leap = 0.9;
      const total = u.calc('HealthCalc1');
      const now = u.row('HealPercentInitial');
      u.buff('charge', { dur: u.row('Durability'), time });
      heal(u, total * now);
      healOver(u, total * (1 - now), time, 0.25);
      sim.after(time, () => {
        if (!u.alive) return;
        const x = keepAim(u, t);
        if (!x) return;
        const cell = distance(u.cell, x.cell) <= 1 ? u.cell : sim.freeCell(x.cell, u.pos);
        if (cell !== u.cell) sim.dash(u, cell, { speed: gap(u.pos, pointOf(cell)) / leap });
        // He is in the air for as long when he lands where he stood.
        sim.after(leap, () => {
          if (!u.alive) return;
          const r = u.row('HexRangeAOE');
          ring(u, u.cell, r, 0.4);
          for (const y of new Set([...sim.foesNear(u, u.cell, r), ...(x.targetable ? [x] : [])])) {
            knockup(u, y, u.row('KnockupDuration'));
            magic(u, y);
          }
        });
      });
    },
  },
};
