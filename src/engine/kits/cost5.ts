import {
  boardCell,
  CELLS,
  COLS,
  cellAt,
  direction,
  distance,
  distanceToRay,
  gap,
  MIDDLE,
  type Point,
  pointOf,
  ROWS,
  rowOf,
} from '../hex.ts';
import { DT, HEX, RULES } from '../rules.ts';
import type { Kit } from '../script.ts';
import type { Unit } from '../unit.ts';
import { cellBehind } from './cost3.ts';
import {
  around,
  beam,
  bestCluster,
  captivate,
  closest,
  heal,
  healOver,
  INSTANT,
  isBias,
  knockup,
  magic,
  maxBy,
  minBy,
  physical,
  pulse,
  ring,
  rotate,
  SLOW,
  shield,
  stun,
  toward,
} from './lib.ts';

/** The direction `way` turned towards `to` by no more than `most` radians. */
const steer = (way: Point, to: Point, most: number): Point => {
  const from = Math.atan2(way.y, way.x);
  const full = Math.atan2(to.y, to.x) - from;
  const turn = Math.atan2(Math.sin(full), Math.cos(full));
  const angle = from + Math.max(-most, Math.min(most, turn));
  return { x: Math.cos(angle), y: Math.sin(angle) };
};

const aimAt = (u: Unit, t: Unit | null): Unit | null => (t?.targetable ? t : (closest(u, 1)[0] ?? null));

/** Nidalee swaps between two kits; the cougar entry only provides its own base attributes. */
const COUGAR = 'TFT19_Nidalee_Cougar';

/** Whether the current cast of Vladimir is one that also drops the chandelier. */
const dropsChandelier = (u: Unit): boolean => u.casts % u.row('NumCastsForChandelier') === 0;

/** Seconds from the bolts of Aphelios until he attacks again. */
const APHELIOS_RECOVERY = 1.1;

/**
 * With three stars Rell rides off the board, and a whole herd of speakers gallops across it from her own edge.
 * Seconds since the start of the cast, in hexes per second where it is a speed, from a cast in patch 19.2b.
 */
const STAMPEDE = { windup: 0.52, begin: 1.4, leave: 2, back: 6.7, speed: 5, tick: 0.25 };

export const cost5: Record<string, Kit> = {
  DA_AkaliKDA19: {
    fidelity: 'approx',
    windup: 0.2,
    time: 1.35,
    init(u) {
      const paint = `paint${u.id}`;
      const cells = new Set<number>();
      u.sim.every(0.25, () => {
        for (const x of u.team.foe.units) {
          if (x.alive && (x.vars[paint] || cells.has(x.cell))) {
            u.sim.debuff(u, x, 'vulnerable', u.row('VunerablePercent') / 100, 0.4);
          }
        }
      });
      paintedCells.set(u, cells);
    },
    castRange: Number.POSITIVE_INFINITY,
    cast(u) {
      const { sim } = u;
      const paint = `paint${u.id}`;
      const cells = paintedCells.get(u)!;
      const foes = sim.foes(u);
      if (!foes.length) return;
      // Longest line of enemies that have not been painted yet.
      let best: { aim: Unit; score: number } | null = null;
      for (const aim of foes) {
        const hits = sim.foesInLine(u, u.pos, aim.pos, 9);
        const score = hits.reduce((s, x) => s + (x.vars[paint] ? 0.1 : 1), 0) + (aim === u.target ? 0.05 : 0);
        if (!best || score > best.score) best = { aim, score };
      }
      const { aim } = best!;
      const from = { ...u.pos };
      const dir = direction(from, aim.pos);
      const hits = sim.foesInLine(u, from, aim.pos, 9);
      const reach = Math.max(...hits.map((x) => gap(from, x.pos)), gap(from, aim.pos)) + 1;
      const end = toward(from, aim.pos, reach);
      beam(u, from, end, 0.5, 0.6, 'paint');
      const speed = 10;
      for (const x of hits) {
        x.vars[paint] = 1;
        sim.after(gap(from, x.pos) / speed, () => void physical(u, x));
      }
      const line = sim.grid.flatMap((_, c) => (distanceToRay(pointOf(c), from, dir, reach) > 0.5 ? [] : [c]));
      for (const c of line) cells.add(c);
      const landing = maxBy(
        sim.freeCells().filter((c) => line.includes(c)),
        (c) => gap(from, pointOf(c)),
      );
      sim.dash(u, landing ?? u.cell, { speed });
      if (u.casts % u.row('NumCastsForMegaCast') === 0) {
        // The fire starts next to her a second after the ride, spreads over the paint and takes it away.
        u.busyUntil = sim.t + 2.2;
        sim.after(1.65, () => {
          const at = { ...u.pos };
          const burnt = [...cells];
          cells.clear();
          for (const x of sim.foes(u)) {
            if (!x.vars[paint] && !burnt.includes(x.cell)) continue;
            sim.after(gap(at, x.pos) / speed, () => void physical(u, x, 'PhysicalDamageCalc3'));
          }
          for (const x of u.team.foe.units) x.vars[paint] = 0;
        });
      }
    },
  },

  DA_Akali_TrueDamage19: {
    // She is gone for the whole shroud, comes back behind the target and the bomb goes off half a second later.
    windup: 0.1,
    time: 2.8,
    lock: (u) => u.row('ShroudDuration'),
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const time = u.row('StrikeDuration');
      u.buff('shroud', { dur: u.row('ShroudDurability'), time: u.row('ShroudDuration') });
      u.setStatus('shroud', 1, u.row('ShroudDuration'), u);
      const n = u.row('NumSlashes');
      let aim: Unit | null = t;
      pulse(
        u,
        time,
        time / n,
        () => {
          aim = aimAt(u, aim);
          if (!aim) return;
          magic(u, aim, 'MagicDamageCalc2', { mul: aim.role?.taunting ? u.row('TankDamageIncrease') : 1 });
        },
        0.6,
      );
      sim.after(u.row('ShroudDuration') - 0.1, () => {
        const x = u.alive ? aimAt(u, aim) : null;
        if (!x) return;
        sim.dash(u, cellBehind(u, x), { speed: 14 });
        sim.after(0.45, () => {
          const r = u.row('ShroudHexRadius');
          ring(u, x.cell, r, 0.5);
          const hits = sim.foesNear(u, x.cell, r);
          for (const y of hits) magic(u, y, u.calc('MagicDamageCalc3') / hits.length);
        });
      });
    },
    castRange: 2,
  },

  DA_Aphelios19: {
    windup: 2.1,
    time: 2.1 + APHELIOS_RECOVERY,
    // His attack speed rises, and his mana stands still, from the end of the cast.
    lock: (u) => APHELIOS_RECOVERY + u.row('PostCaseASDuration'),
    init(u) {
      const max = u.row('HeartsteelStan_MaxChakrams');
      const equip = (n: number) => {
        const before = u.stack;
        u.stack = Math.min(max, u.stack + n);
        if (before < max && u.stack >= max) u.add({ ad: u.row('MaxChakramsExtraAD'), range: 90 });
      };
      u.sim.onStart(() => {
        if (isBias(u)) equip(u.row('HeartsteelStan_CombatStartChakrams'));
      });
      u.on('attack', () => {
        if (u.attacks % u.row('HeartsteelStan_NumAttacksForChakram') === 0) equip(1);
      });
      u.on('hit', (e) => {
        if (u.stack) physical(u, e.tgt, u.calc('PhysicalDamageCalc3') * u.stack * e.eff);
      });
    },
    cast(u) {
      const { sim } = u;
      const n = u.row('NumBoltsToSplitTo');
      for (const x of closest(u, u.row('NumEnemies'))) {
        sim.missile(u, x, (y) => {
          const at = { ...y.pos };
          physical(u, y);
          for (let i = 0; i < n; i++) {
            const a = (2 * Math.PI * i) / n;
            const dir = { x: Math.cos(a), y: Math.sin(a) };
            for (const z of sim.foes(u)) {
              if (z !== y && distanceToRay(z.pos, at, dir, 3) <= 0.32) physical(u, z, 'PhysicalDamageCalc2');
            }
          }
          ring(u, at, 2.5, 0.3, 'physical');
        });
      }
      sim.after(APHELIOS_RECOVERY, () => {
        u.buff('chakram', { as: u.row('PostCaseAS'), time: u.row('PostCaseASDuration') });
      });
    },
  },

  DA_BaronNashor19: {
    fidelity: 'approx',
    windup: 1.1,
    time: 1.75,
    castRange: Number.POSITIVE_INFINITY,
    init(u) {
      u.setStatus('unstoppable', 1, 999, u);
    },
    cast(u) {
      const { sim } = u;
      const foes = sim.foes(u);
      for (const x of foes) knockup(u, x, u.row('KnockupDuration'));
      for (const x of foes) {
        physical(u, x, u.calc('PhysicalDamageCalc2') / foes.length);
        magic(u, x, u.calc('MagicDamageCalc1') / foes.length);
      }
      // The musicians land around the middle of the board and stay there. Each plays at the enemy closest
      // to itself, at the attack speed that the instruments in the shop have.
      for (let i = 0; i < 8; i++) {
        const turn = (i / 8) * 2 * Math.PI;
        const from = { x: MIDDLE.x + 3 * Math.cos(turn), y: MIDDLE.y + 3 * Math.sin(turn) };
        sim.every(
          1.25,
          () => {
            const x = minBy(sim.foes(u), (y) => gap(from, y.pos));
            if (x) sim.missile(u, x, (y) => void physical(u, y), { from, speed: 4 });
          },
          { times: u.row('NumAttacksPerSummon'), first: 0.4 + 0.4 * sim.rng.next() },
        );
      }
    },
  },

  DA_DrMundo19: {
    windup: 0.25,
    castRange: 2,
    lock: (u) => u.row('Duration'),
    init(u) {
      const pump = () => {
        if (u.vars.pumped || u.maxHp < u.row('PumpedUp_MaxHealthReq')) return;
        u.vars.pumped = 1;
        // The bonus multiplies whatever maximum health he has.
        const gain = u.maxHp * (u.row('PumpedUp_PercentHealthGain') - 1);
        u.buff('pumped', { hp: gain / (1 + u.s.hpPct) });
        u.on('hit', (e) => void magic(u, e.tgt, u.calc('MagicDamageCalc1') * e.eff));
      };
      u.sim.onStart(() => {
        pump();
        u.sim.every(0.5, pump, { owner: u });
      });
    },
    cast(u) {
      const { sim } = u;
      const time = u.row('Duration');
      const tick = u.row('TickRate', 1);
      const total = u.calc('GenericCalc1');
      heal(u, total * u.row('ActiveHealInitialPercent'));
      healOver(u, total * u.row('ActiveHealOverTimePercent'), time, tick);
      const r = u.row('AOEHexRadius');
      const hurt = () => {
        ring(u, u.cell, r, 0.4);
        for (const x of sim.foesNear(u, u.cell, r)) magic(u, x, 'MagicDamageCalc2');
      };
      // The first damage comes 0.4 s after the first heal.
      pulse(u, Math.max(tick, Math.floor(time)), tick, hurt, 0.4);
    },
  },

  DA_Gwen19: {
    windup: 0.85,
    time: 1.7,
    init(u) {
      u.on('hit', (e) => {
        if (!e.main) return;
        magic(u, e.tgt, u.calc('MagicDamageCalc1') * e.eff);
        for (const x of u.sim.foesInCone(u, e.tgt.pos, 2.5, 60)) {
          if (x === e.tgt) continue;
          const h = magic(u, x, 'MagicDamageCalc2');
          u.emit('hit', { ...e, tgt: x, eff: u.row('ConeOnHitEffectiveness'), main: false }, h);
        }
      });
    },
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const y = rowOf(t.cell);
      const a = pointOf(cellAt(y, 0));
      const b = pointOf(cellAt(y, 6));
      beam(u, a, b, 0.5, 0.9);
      sim.after(0.7, () => {
        const row = t.alive ? rowOf(t.cell) : y;
        const hits = sim.foes(u).filter((x) => rowOf(x.cell) === row);
        for (const x of hits) magic(u, x, u.calc('MagicDamageCalc3') + u.calc('GenericCalc1') / hits.length);
        if (hits.length <= u.row('RefundManaNumEnemies')) u.mana += u.row('RefundManaAmount');
      });
    },
  },

  DA_Janna19: {
    ...SLOW,
    cast(u) {
      const { sim } = u;
      for (const x of closest(u, u.row('NumMissiles'))) {
        sim.missile(u, x, (y) => void magic(u, y, 'MagicDamageCalc2'), { speed: 8 });
      }
      if (u.casts !== u.row('NumCastsForStorm')) return;
      const time = u.row('StormDuration');
      const tick = u.row('StormTickRate', 0.5);
      sim.every(tick, () => {
        if (u.team.alive.length === 0) return false;
        for (const x of sim.foes(u)) magic(u, x, (u.calc('MagicDamageCalc1') * tick) / time);
      });
    },
  },

  DA_LeeSin19: {
    windup: 0.2,
    time: (u) => 0.3 + 0.45 * Math.min(8, comboLength(u)),
    cast(u, t) {
      const { sim } = u;
      const n = Math.min(12, comboLength(u));
      const mark = `core${u.id}`;
      let aim = t;
      for (let i = 0; i < n; i++) {
        sim.after(i * 0.45, () => {
          if (!u.alive) return;
          aim = aimAt(u, aim);
          if (!aim) return;
          if (distance(u.cell, aim.cell) > 1) sim.dash(u, sim.freeCell(aim.cell, u.pos), { speed: 14 });
          const splash = (r: number, calc: string, share: number) => {
            ring(u, aim!.cell, r, 0.3, 'physical');
            for (const x of around(u, aim!, r)) physical(u, x, u.calc(calc) * share);
          };
          if (i % 3 === 0) {
            splash(u.row('SlamHexRange'), 'PhysicalDamageCalc1', u.row('SlamAOEPercent'));
            physical(u, aim, 'PhysicalDamageCalc1');
          } else if (i % 3 === 1) {
            splash(u.row('SpinHexRange'), 'PhysicalDamageCalc2', u.row('SpinAOEPercent'));
            knockup(u, aim, u.row('SpinKnockupDuration'));
            const hits = u.row('SpinDamageSplitOverNHits');
            for (let k = 0; k < hits; k++) physical(u, aim, 'GenericCalc1');
          } else {
            const h = physical(u, aim, 'PhysicalDamageCalc3');
            if (aim.vars[mark] && aim.alive) {
              const crit = h.crit ? u.critMultiplier : 1;
              sim.spell(u, aim, u.calc('PhysicalDamageCalc3') * u.row('PunchBonusPercent') * crit, 'true', {
                crit: false,
              });
            }
            aim.vars[mark] = 1;
          }
        });
      }
    },
    castRange: 2,
  },

  DA_MissFortune19: {
    fidelity: 'approx',
    windup: 0.3,
    time: 1.05,
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const encore = u.vars.encore ?? 0;
      pinball(u, t);
      if (encore > 0) sim.after(RULES.encoreDelay, () => pinball(u, t, encore));
    },
  },

  DA_Mordekaiser19: {
    windup: 1,
    time: 1.5,
    // The slams last for the rest of the fight, so there is no second cast.
    lock: (u) => u.row('UltDuration'),
    castRange: 3,
    cast(u, t) {
      const { sim } = u;
      u.buff('claw', { dur: u.calc('DurabilityCalc1') || u.row('Durability'), time: 1.2 });
      if (t) {
        beam(u, u.pos, toward(u.pos, t.pos, 9), 1, 0.6);
        const hits = sim.foesInLine(u, u.pos, t.pos, 10, 1.1);
        hits.forEach((x, i) => {
          const pulled = i < u.row('NumToYeet');
          magic(u, x, 'MagicDamageCalc3', { mul: pulled ? 1 + u.row('ClawBonusDamageAmp') : 1 });
          if (!pulled || !x.alive) return;
          stun(u, x, u.row('StunDuration'));
          const near = sim.freeCell(u.cell, x.pos);
          if (near >= 0 && distance(near, u.cell) < distance(x.cell, u.cell)) sim.displace(x, near);
        });
      }
      if (u.vars.mace) return;
      u.vars.mace = 1;
      u.add({ vamp: u.row('Omnivamp'), range: u.row('RangeBonus') });
      u.on('attack', (e) => {
        if (!e.main) return;
        e.ability = true;
        e.type = 'magic';
        e.amount = u.calc('MagicDamageCalc1');
        e.onLand = () => {
          ring(u, e.tgt.cell, u.row('SlamRadius'), 0.3);
          for (const x of around(u, e.tgt, u.row('SlamRadius'))) magic(u, x, 'MagicDamageCalc2');
        };
      });
    },
  },

  DA_Nidalee19: {
    windup: 0,
    time: 1.5,
    init(u) {
      const cat = u.sim.data.units.find((x) => x.id === COUGAR)?.stats;
      const human = { ...u.base };
      const swap = (toCat: boolean) => {
        u.vars.cougar = toCat ? 1 : 0;
        const from = toCat && cat ? cat : human;
        u.base.range = from.range;
        u.base.armor = from.armor;
        u.base.mr = from.mr;
        u.base.mana = from.mana;
      };
      u.vars.cougar = 0;
      u.on('castStart', () => {
        if (!u.vars.cougar && u.hpFrac >= u.row('HealthThresholdCougar')) swap(true);
      });
      // In a broadcast of patch 19.2b she leaps to a far corner after her pounces and is human again at once.
      u.sim.every(
        0.1,
        () => {
          if (!u.vars.cougar || u.disabled || u.move || u.sim.t < u.busyUntil) return;
          if (u.hpFrac >= u.row('HealthThresholdHuman')) return;
          swap(false);
          const foes = u.sim.foes(u);
          const away = maxBy(u.sim.freeCells(), (c) => Math.min(...foes.map((x) => gap(x.pos, pointOf(c)))));
          if (foes.length && away !== null) u.sim.dash(u, away, { speed: 14 });
        },
        { owner: u },
      );
    },
    castRange: 6,
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      if (!u.vars.cougar) {
        // The heal comes when the mana is spent, a quarter of a second after the start, the javelin 0.75 s later.
        sim.after(0.25, () => void (u.alive && heal(u)));
        sim.after(1, () => {
          const aim = aimAt(u, t);
          if (!u.alive || !aim) return;
          sim.missile(u, aim, (x) => {
            const at = { ...x.pos };
            const turn = sim.rng.int(6);
            magic(u, x);
            // The flowers grow a hex away from the target in three directions and burst one after the other.
            for (let i = 0; i < u.row('NumFlowers'); i++) {
              const angle = ((turn + 2 * i) * Math.PI) / 3;
              const flower = { x: at.x + Math.cos(angle), y: at.y + Math.sin(angle) };
              sim.after(0.75 + 0.15 * i, () => {
                ring(u, flower, u.row('AOEHexRange'), 0.3);
                for (const y of sim.foes(u)) {
                  if (gap(flower, y.pos) <= u.row('AOEHexRange') + 0.2) magic(u, y, 'MagicDamageCalc3');
                }
              });
            }
          });
        });
        return;
      }
      const n = Math.min(12, u.row('NumPounces'));
      // In three casts of patch 19.2b she lands after 0.5 to 0.6 s, and then every 0.48 s.
      const first = 0.55;
      const pause = 0.48;
      u.busyUntil = sim.t + first + pause * (n - 1) + 0.2;
      u.manaLockUntil = u.busyUntil;
      let mul = 1;
      let last: Unit | null = null;
      for (let i = 0; i < n; i++) {
        sim.after(first + pause * i, () => {
          if (!u.alive) return;
          const pool = sim.foesNear(u, (last ?? t).cell, u.row('PounceSearchRadius')).filter((x) => x !== last);
          const x = maxBy(pool, (y) => -distance(u.cell, y.cell) - y.hpFrac) ?? aimAt(u, last ?? t);
          if (!x) return;
          last = x;
          if (distance(u.cell, x.cell) > 1) sim.dash(u, sim.freeCell(x.cell, u.pos), { speed: 14 });
          magic(u, x, 'MagicDamageCalc2', { mul });
          mul += u.row('ExtraDamagePercentPerPounce');
          u.target = x;
        });
      }
    },
  },

  /**
   * Broadcasts of patch 19.2b show how Nunu moves: he rolls straight through an enemy, goes on for a
   * little more than a hex, turns and picks another one. Nobody stands in his way. There is no visible
   * rule for whom he picks, but it is nobody he is next to already.
   */
  DA_Nunu19: {
    windup: 0.5,
    time: 0.75,
    fidelity: 'approx',
    castRange: Number.POSITIVE_INFINITY,
    init(u) {
      const { sim } = u;
      u.add({ regen: u.row('ManaRegen') });
      u.noAttack = true;
      u.roams = true;
      const cooldown = u.row('DamageCooldown', 1);
      const last = new Map<Unit, number>();
      let goal: Unit | null = null;
      let passed: Unit | null = null;
      let beyond = 0;
      let first = true;
      let way: Point | null = null;
      sim.every(
        DT,
        (i) => {
          if (u.disabled || u.move || u.has('root')) return;
          const speed = u.row('MinMovementSpeed') + u.row('MoveSpeed') * (u.stack + 1);
          const step = (Math.min(u.row('MaxMovementSpeed'), speed) / HEX) * DT;
          if (beyond <= 0) {
            if (!goal?.targetable) {
              // In four fights of patch 19.2b he went for the closest enemy first. After that he chose neither
              // the closest nor the farthest one, and they were always more than two hexes away.
              const others = sim.foes(u).filter((x) => x !== passed);
              const far = others.filter((x) => gap(u.pos, x.pos) >= 2);
              goal = (first ? closest(u, 1)[0] : sim.rng.pick(far.length ? far : others)) ?? passed;
              first = false;
            }
            if (!goal?.targetable) return;
            const to = direction(u.pos, goal.pos);
            way = way ? steer(way, to, step / 0.5) : to;
            if (gap(u.pos, goal.pos) < 0.5) {
              passed = goal;
              goal = null;
              // He rolls about one and a half hexes past an enemy, unless the board ends there.
              beyond = 2;
            }
          }
          beyond -= step;
          const at = { x: u.pos.x + way!.x * step, y: u.pos.y + way!.y * step };
          sim.drift(u, at);
          if (gap(at, pointOf(u.cell)) > 1) beyond = 0;
          if (i % 2) return;
          const size = 0.5 * (1 + u.row('SizeDamageIncrease') * u.stack);
          const ball = { x: at.x + way!.x * (0.3 + size), y: at.y + way!.y * (0.3 + size) };
          if (i % 6 === 0) ring(u, ball, size, 0.25);
          for (const x of sim.foes(u)) {
            if (gap(ball, x.pos) > size + 0.35 || sim.t - (last.get(x) ?? -9) < cooldown) continue;
            last.set(x, sim.t);
            magic(u, x);
          }
        },
        { owner: u },
      );
    },
    cast(u) {
      u.stack++;
      ring(u, u.cell, 1.5, 0.5);
    },
  },

  DA_Pyke19: {
    windup: 0.48,
    time: 0.65,
    init(u) {
      const { sim } = u;
      // The casts of his passive are free, but they take as long as the others.
      sim.every(
        DT,
        () => {
          if (u.disabled || u.move || u.windingUp || sim.t < u.busyUntil) return;
          const limit = u.calc('GenericCalc1');
          const weak = maxBy(
            sim.foes(u).filter((x) => x.hpFrac < limit),
            (x) => -gap(u.pos, x.pos),
          );
          if (!weak) return;
          sim.beginCast(u, true);
          if (u.casting) u.casting.target = weak;
        },
        { owner: u, first: 0 },
      );
    },
    cast(u, t) {
      if (t) pykeStrike(u, t);
    },
  },

  DA_Rakan19: {
    // He leaps high and lands after 1.25 s.
    windup: 0.9,
    time: 1.25,
    castRange: 4,
    cast(u, t) {
      const { sim } = u;
      const main = !u.vars.clone;
      const r = main ? 2 : 1;
      const spot = bestCluster(u, 1, 4) ?? t;
      if (!spot) return;
      const cell = distance(u.cell, spot.cell) <= 1 ? -1 : sim.freeCell(spot.cell, u.pos);
      const flight = 0.35;
      if (cell >= 0) sim.dash(u, cell, { speed: gap(u.pos, pointOf(cell)) / flight });
      sim.after(flight, () => {
        if (!u.alive) return;
        let hits = sim.foesNear(u, u.cell, r);
        if (!hits.length && spot.targetable) hits = [spot];
        ring(u, u.cell, r, 0.4);
        if (main) for (const x of hits) knockup(u, x, u.row('KnockupDuration'));
        const n = u.row('NumFeathers');
        for (let i = 0; i < n; i++) {
          const x = hits[i % Math.max(1, hits.length)];
          if (x) sim.after(0.03 * i, () => void (x.targetable && magic(u, x)));
        }
      });
    },
  },

  DA_Rell19: {
    fidelity: 'approx',
    // The first of the four waves comes together with the shield.
    windup: STAMPEDE.windup,
    time: (u) => (u.star >= 3 && !u.vars.mounted ? STAMPEDE.back : 2.5),
    castRange: 2,
    cast(u, t) {
      const { sim } = u;
      if (!u.vars.mounted) {
        const time = u.row('ShieldDuration');
        shield(u, 'ShieldCalc1', time);
        if (u.star >= 3) return stampede(u, time);
        const wave = () => {
          const aim = aimAt(u, u.target ?? t);
          if (!aim) return;
          beam(u, u.pos, toward(u.pos, aim.pos, 2.5), 0.9, 0.4);
          const hits = sim.foesInCone(u, aim.pos, 2.5, 120);
          for (const x of hits) magic(u, x);
        };
        pulse(u, time, 1, wave, 0);
        return;
      }
      const x = bestCluster(u, 2, 4) ?? t;
      if (!x) return;
      const cell = distance(u.cell, x.cell) <= 1 ? u.cell : sim.freeCell(x.cell, u.pos);
      sim.dash(u, cell, {
        speed: 11,
        done: () => {
          ring(u, x.cell, 2, 0.5);
          const hits = sim.foesNear(u, x.cell, 2);
          for (const y of hits) magic(u, y, u.calc('MagicDamageCalc2') / hits.length);
          if (x.targetable) magic(u, x, 'MagicDamageCalc3');
        },
      });
    },
  },

  DA_Smeech19: {
    init(u) {
      const { sim } = u;
      u.stack = 0;
      u.vars.beats = 0;
      u.on('attack', (e) => {
        if (!e.main) return;
        const lo = u.row('BeatGainMin');
        const hi = u.row('BeatGainMax');
        u.vars.beats! += lo + sim.rng.int(hi - lo + 1);
        u.stack2 = u.vars.beats!;
      });
      const period = u.row('PassiveDuration');
      sim.every(
        0.1,
        () => {
          // The four seconds start over only when the last strike is done: he casts every seven.
          if (u.disabled || sim.t < u.busyUntil) return;
          u.mana = Math.min(period, u.mana + 0.1 * u.row('ResourcePerSecond', 1));
          if (u.mana < period - 0.01 || u.move || !aimAt(u, u.target)) return;
          u.mana = 0;
          sim.beginCast(u, true);
        },
        { owner: u },
      );
    },
    windup: 0.15,
    time: 3,
    cast(u, t) {
      const { sim } = u;
      shield(u, 'ShieldCalc1', u.row('ShieldDuration'));
      const beats = u.vars.beats!;
      u.vars.beats = 0;
      u.stack += beats;
      sim.after(0.45, () => {
        if (!u.alive) return;
        ring(u, u.cell, 2, 0.4, 'physical');
        for (const x of sim.foesNear(u, u.cell, 2)) physical(u, x);
      });
      const n = u.row('MaxStrikes');
      let aim = t;
      for (let i = 0; i < n; i++) {
        sim.after(1.05 + 0.5 * i, () => {
          aim = u.alive ? aimAt(u, aim) : null;
          if (aim) physical(u, aim, u.calc('PhysicalDamageCalc3') + u.calc('PhysicalDamageCalc2') * beats);
        });
      }
    },
  },

  DA_Sona19: {
    windup: 1.35,
    time: 2.75,
    castRange: Number.POSITIVE_INFINITY,
    params: [
      {
        key: 'variant',
        label: { en: 'Featured band', zh: '合作樂團' },
        type: 'select',
        def: '',
        options: [
          { value: '', label: { en: 'None', zh: '無' } },
          { value: 'DA_Sona19_Heartsteel', label: { en: 'Heartsteel', zh: '心鋼之聲' } },
          { value: 'DA_Sona19_IonicSpark', label: { en: 'Ionic Spark', zh: 'Ionic Spark' } },
          { value: 'DA_Sona19_KDA', label: { en: 'K/DA', zh: 'K/DA' } },
          { value: 'DA_Sona19_Pentakill', label: { en: 'Pentakill', zh: '殺五社' } },
          { value: 'DA_Sona19_TrueDamage', label: { en: 'True Damage', zh: 'True Damage' } },
        ],
      },
    ],
    init(u) {
      const { sim } = u;
      u.noAttack = true;
      u.setStatus('unstoppable', 1, 999, u);
      // Attack damage and attack speed are converted to ability power.
      u.addLive((x) => ({ ap: (x.adRatio - 1 + x.bonusAs) * x.row('StatConversionMult', 1) }), 2);
      sim.onStart(() => {
        if (isBias(u)) u.add({ regen: u.row('HeartsteelManaRegen') });
      });
      // With K/DA she gets less, 22 instead of 30.
      const less = u.def.traits.includes('DA_KDA19') ? u.row('KDA_ManaPerPassiveTickReduction') : 0;
      sim.every(
        u.row('PassiveCadence'),
        () => {
          sim.gainMana(u, u.row('ManaPerPassiveTick') - less + u.s.attackMana);
          for (const x of closest(u, u.row('PassiveNumEnemies'))) {
            sim.missile(u, x, (y) => void magic(u, y, 'MagicDamageCalc2'));
          }
          const pals = sim
            .allies(u)
            .filter((x) => x.counts)
            .sort((a, b) => a.hpFrac - b.hpFrac)
            .slice(0, u.row('PassiveNumAllies'));
          for (const p of pals) sim.shield(u, p, u.calc('ShieldCalc1'), u.row('PassiveDuration'), 'passive');
        },
        { owner: u },
      );
    },
    cast(u) {
      const { sim } = u;
      const foes = sim.foes(u);
      for (const x of foes) {
        stun(u, x, u.row('ActiveStunDuration'));
        magic(u, x, u.calc('MagicDamageCalc1') / foes.length);
      }
      const pals = sim.allies(u).filter((x) => x.counts);
      for (const p of pals) shield(u, u.calc('ShieldCalc2') / pals.length, u.row('ActiveShieldDuration'), p);
    },
  },

  DA_Taliyah19: {
    fidelity: 'approx',
    windup: 0.3,
    time: (u) => (u.casts % u.row('WaveEveryNthCast') === 0 ? 3.5 : 1.95),
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      if (u.casts % u.row('WaveEveryNthCast') !== 0) {
        for (let i = 0; i < u.row('SmallSpellNumRocks'); i++) {
          sim.after(0.4 * i, () => {
            const x = u.alive ? aimAt(u, t) : null;
            if (x) sim.missile(u, x, (y) => void magic(u, y, 'MagicDamageCalc2'));
          });
        }
        return;
      }
      sim.after(WAVE.leave - 0.3, () => void (u.alive && surf(u)));
    },
  },

  DA_Teemo19: {
    windup: 0.95,
    time: 2,
    init(u) {
      const { sim } = u;
      const key = `viral${u.id}`;
      const infect = (x: Unit) => {
        x.vars[key] = sim.t + u.row('ViralDuration');
      };
      infectors.set(u, infect);
      const tick = 0.5;
      sim.every(tick, () => {
        for (const x of sim.foes(u)) {
          if ((x.vars[key] ?? 0) > sim.t) magic(u, x, (u.calc('MagicDamageCalc1') * tick) / u.row('ViralDuration'));
        }
      });
      u.on('hit', (e) => infect(e.tgt));
      sim.on('death', (x) => {
        if (x.team === u.team || (x.vars[key] ?? 0) <= sim.t) return;
        const clean = sim.byDistance(x.cell, sim.foes(u));
        const prey = clean.find((y) => (y.vars[key] ?? 0) <= sim.t) ?? clean[0];
        if (!prey) return;
        sim.missile(
          u,
          prey,
          (y) => {
            ring(u, y.cell, 1, 0.4, 'fire');
            for (const z of sim.foesNear(u, y.cell, 1)) {
              magic(u, z, 'MagicDamageCalc2');
              infect(z);
            }
          },
          { from: { ...x.pos }, speed: 3 },
        );
      });
    },
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const foes = sim.foes(u);
      const spots = Array.from({ length: CELLS }, (_, c) => c).filter(
        (c) => distance(u.cell, c) <= u.row('AbilityCenterHexRange', 4),
      );
      // The most enemies first, then as close to the middle as possible.
      const caught = (c: number) =>
        foes.reduce((s, x) => s + (distance(c, x.cell) <= 3 ? 1 - distance(c, x.cell) / 100 : 0), 0);
      const best = maxBy(spots, caught);
      const at = best !== null && caught(best) > 0 ? best : t.cell;
      const land = () => {
        ring(u, at, 3, 0.6, 'fire');
        for (const y of sim.foesNear(u, at, 3)) {
          infectors.get(u)?.(y);
          magic(u, y, 'MagicDamageCalc3', { mul: 1 - u.row('PercentReductionFromCenter') * distance(at, y.cell) });
        }
      };
      // In the air for a second, however far it goes, and it lands on a hex and not on an enemy.
      const near = sim.byDistance(at, foes)[0] ?? t;
      sim.missile(u, near, land, { speed: gap(u.pos, near.pos), lost: land });
    },
  },

  DA_TwistedFate19: {
    ...INSTANT,
    lockEmpowered: 'all',
    cast(u) {
      const { sim } = u;
      u.buff('cards', { as: u.row('AttackSpeed') });
      u.empower(
        5,
        (e) => {
          e.ability = true;
          e.type = 'magic';
          e.amount = u.calc('MagicDamageCalc2');
          for (const x of around(u, e.tgt, 3).slice(0, 2)) {
            sim.strike(u, x, {
              ability: true,
              type: 'magic',
              amount: u.calc('MagicDamageCalc1'),
              eff: u.row('SecondaryOnHitEffectiveness'),
            });
          }
        },
        () => u.unbuff('cards'),
      );
    },
  },

  DA_Vi19: {
    // She stands behind the fists until the last slam is done.
    windup: 0.3,
    time: (u) => 1.2 + slamEvery(viSlams(u)) * (viSlams(u) - 1),
    cast(u, t) {
      const { sim } = u;
      const edm = u.team.tier('DA_EDM19') > 0;
      const time = u.row('ShieldDuration');
      shield(u, 'ShieldCalc1', time);
      const pals = closest(
        u,
        u.row('NumBonusAlliesForShield'),
        sim.allies(u).filter((x) => x !== u && x.counts),
      );
      for (const p of pals) shield(u, 'ShieldCalc2', time, p);
      const n = viSlams(u);
      const gap = slamEvery(n);
      let aim = t;
      for (let i = 0; i < n; i++) {
        sim.after(0.75 + gap * i, () => {
          if (!u.alive) return;
          aim = aimAt(u, aim);
          if (!aim) return;
          const main = aim;
          let dealt = 0;
          ring(u, main.cell, 2, 0.2, 'physical');
          for (const x of around(u, main, 2)) dealt += physical(u, x, 'PhysicalDamageCalc2').dealt;
          const h = physical(u, main);
          dealt += h.dealt;
          if (i % u.row('NumStrikesForSimulatedAuto', 2) === 1) sim.simulateAttack(u, main, h);
          if (edm) heal(u, dealt * u.row('EDMUpgradeHealPercent'));
        });
      }
    },
  },

  DA_Vladimir19: {
    fidelity: 'approx',
    windup: 0.15,
    time: (u) => (dropsChandelier(u) ? 2 : 1.15),
    init(u) {
      const { sim } = u;
      u.add({ vamp: u.row('PassiveOmnivamp') });
      sim.every(
        0.5,
        () => {
          for (const x of sim.foes(u)) {
            const debuffed = (['burn', 'wound', 'shred', 'sunder', 'weaken', 'slow', 'vulnerable'] as const).some((k) =>
              x.has(k),
            );
            if (debuffed) captivate(u, x, 0.6);
          }
        },
        { owner: u },
      );
    },
    cast(u) {
      const { sim } = u;
      // Mana counts again 0.2 s before he goes on.
      u.manaLockUntil -= 0.2;
      for (const x of closest(u, u.row('NumEnemiesMainCast'))) {
        magic(u, x);
        captivate(u, x, u.row('CaptivateSpellDuration'));
      }
      if (!dropsChandelier(u)) return;
      // It always falls on the middle of the board, 1.8 s after the start of the cast.
      ring(u, MIDDLE, 1.5, 1.65);
      sim.after(1.65, () => {
        ring(u, MIDDLE, 5, 0.4);
        for (const x of sim.foes(u)) {
          const less = u.row('DamageReductionPerHexFromCenter') * gap(MIDDLE, x.pos);
          magic(u, x, 'MagicDamageCalc2', { mul: Math.max(u.row('DamageMinimumPercent'), 1 - less) });
        }
      });
    },
  },

  DA_Zeri19: {
    // She runs around the edge of the arena and is back on her hex before the lasers she left there go off,
    // all six within a third of a second.
    windup: 2.45,
    time: 3.1,
    cast(u, t) {
      const { sim } = u;
      const n = u.row('NumLasers');
      const start = Math.atan2(u.pos.y - MIDDLE.y, u.pos.x - MIDDLE.x);
      let aim = t;
      for (let i = 0; i < n; i++) {
        sim.after(i / 15, () => {
          aim = u.alive ? aimAt(u, aim) : null;
          if (!aim) return;
          const angle = start + (2 * Math.PI * (i + 0.5)) / n;
          const from = { x: MIDDLE.x + 4.6 * Math.cos(angle), y: MIDDLE.y + 4.4 * Math.sin(angle) };
          beam(u, from, toward(from, aim.pos, 11), 0.2, 0.25, 'physical');
          for (const x of sim.foesInLine(u, from, aim.pos, 11, 0.5)) {
            const h = physical(u, x, 'PhysicalDamageCalc1', { pen: u.row('ArmorPen') });
            if (x === aim && i % u.row('SimulateAutoEveryXLasers') === 1) sim.simulateAttack(u, x, h);
          }
        });
      }
    },
  },
};

const paintedCells = new WeakMap<Unit, Set<number>>();
const infectors = new WeakMap<Unit, (x: Unit) => void>();

/** Vi's fists slam once more with EDM active. */
const viSlams = (u: Unit): number =>
  u.row('BoardSlamsTotal') + (u.team.tier('DA_EDM19') > 0 ? u.row('EDMExtraSlams') : 0);
/** Seconds between two slams; dozens of them share the time of six. */
const slamEvery = (n: number): number => Math.min(0.38, 1.9 / Math.max(1, n - 1));

/**
 * Taliyah's wave as four casts in patch 19.2b show it: 1.4 s after the start of the cast she is gone, and 2 s
 * later she lands in the back row of her own side. She crosses the whole board on the way, with a wave that
 * reaches almost two hexes to either side and half a hex ahead of her.
 */
const WAVE = { leave: 1.4, ride: 2, speed: 7, halfWidth: 1.8, ahead: 0.5, depth: 2 };

function surf(u: Unit): void {
  const { sim } = u;
  const foes = sim.foes(u);
  /** How far an enemy is from the landing, along the way and to the side of it. */
  const place = (x: Unit, end: Point, dir: Point) => {
    const v = { x: x.pos.x - end.x, y: x.pos.y - end.y };
    return { along: v.x * dir.x + v.y * dir.y, off: Math.abs(v.x * dir.y - v.y * dir.x) };
  };
  let best: { cell: number; end: Point; dir: Point; score: number } | null = null;
  const row = Array.from({ length: COLS }, (_, c) => boardCell(u.team.id, ROWS / 2 - 1, c));
  for (const cell of row.filter((c) => c === u.cell || !sim.grid[c])) {
    const end = pointOf(cell);
    for (const aim of foes) {
      const dir = direction(end, aim.pos);
      const caught = foes.filter((x) => {
        const { along, off } = place(x, end, dir);
        return along >= 0 && off <= WAVE.halfWidth;
      });
      const score = caught.length - gap(u.pos, end) * 0.01;
      if (!best || score > best.score) best = { cell, end, dir, score };
    }
  }
  if (!best) return;
  const { cell, end, dir } = best;
  sim.vanish(u, WAVE.ride);
  sim.teleport(u, cell);
  const far = { x: end.x + dir.x * 9, y: end.y + dir.y * 9 };
  sim.after(WAVE.ride - 9 / WAVE.speed, () => beam(u, far, end, WAVE.halfWidth, 9 / WAVE.speed));
  const caught = new Set<Unit>();
  sim.every(
    DT,
    (n) => {
      const left = (WAVE.ride - n * DT) * WAVE.speed - WAVE.ahead;
      for (const x of sim.foes(u)) {
        const { along, off } = place(x, end, dir);
        if (caught.has(x) || off > WAVE.halfWidth || along < Math.max(0, left) || along > left + WAVE.depth) continue;
        caught.add(x);
        knockup(u, x, u.row('KnockupDuration'));
        magic(u, x, u.calc('MagicDamageCalc1') + u.calc('GenericCalc1') * x.maxHp);
      }
    },
    { first: 0, times: Math.round(WAVE.ride / DT) },
  );
}

/** Every enemy takes the damage of a wave per second, little by little, from the moment the herd reaches its row. */
function stampede(u: Unit, time: number): void {
  const { sim } = u;
  const edge = u.team.id === 0 ? ROWS - 1 : 0;
  sim.after(STAMPEDE.leave - STAMPEDE.windup, () => u.alive && sim.vanish(u, STAMPEDE.back - STAMPEDE.leave));
  const reached = new Map<Unit, number>();
  sim.every(
    STAMPEDE.tick,
    (n) => {
      const far = n * STAMPEDE.tick * STAMPEDE.speed;
      for (const x of sim.foes(u)) {
        if (!reached.has(x) && Math.abs(rowOf(x.cell) - edge) <= far) reached.set(x, n);
        const from = reached.get(x);
        if (from === undefined || (n - from) * STAMPEDE.tick >= time) continue;
        magic(u, x, u.calc('MagicDamageCalc1') * STAMPEDE.tick);
      }
    },
    { first: STAMPEDE.begin - STAMPEDE.windup, times: Math.round((time + ROWS / STAMPEDE.speed) / STAMPEDE.tick) },
  );
}

const comboLength = (u: Unit): number => u.calc('GenericCalc2') + u.row('ExtraMovesPerCast') * Math.max(0, u.casts - 1);

/** Hexes per second, and how close to a champion the ball hits. */
const PINBALL = { speed: 1500 / HEX, reach: 0.4 };
/** Where the ball turns around at the edge of the board. */
const WALLS = { left: -0.5, right: COLS, top: 0, bottom: pointOf(cellAt(ROWS - 1, 0)).y };

/**
 * A ball that flies in straight lines and bounces off enemies and the edge of the board until it has
 * hit often enough. Path, speed and edges were measured in a broadcast of patch 19.2b, the angles are
 * part of the export: every bounce goes astray a little, but the ball turns to an enemy close to its way.
 */
function pinball(u: Unit, t: Unit, strength = 1): void {
  const { sim } = u;
  const least = u.row('MinimumDamagePercent');
  const astray = u.row('PinballBounceRandomAngleAmount');
  const helped = Math.cos((u.row('PinballAimbotMaxAngleCheck') * Math.PI) / 180);
  const speed = PINBALL.speed * DT;
  let at = { ...u.pos };
  let way = direction(at, t.pos);
  let trail = at;
  let left = u.row('ProjectileHitNumBeforeExpire');
  let mul = 1;
  let last: Unit | null = null;
  const bounce = (off: Point) => {
    const against = way.x * off.x + way.y * off.y;
    if (against < 0) way = { x: way.x - 2 * against * off.x, y: way.y - 2 * against * off.y };
    way = rotate(way, (sim.rng.next() * 2 - 1) * astray);
    const straight = (x: Unit) => {
      const d = direction(at, x.pos);
      return d.x * way.x + d.y * way.y;
    };
    const goal = maxBy(
      sim.foes(u).filter((x) => x !== last),
      straight,
    );
    if (goal && straight(goal) >= helped) way = direction(at, goal.pos);
  };
  sim.every(DT, (n) => {
    at = { x: at.x + way.x * speed, y: at.y + way.y * speed };
    const hit = sim.foes(u).find((x) => x !== last && gap(x.pos, at) <= PINBALL.reach);
    if (hit) {
      sim.weakened(u, strength, () => physical(u, hit, 'PhysicalDamageCalc1', { mul }));
      mul = Math.max(least, mul * (1 - u.row('DamageReductionPerHit')));
      last = hit;
      bounce(direction(hit.pos, at));
      left--;
    } else if (at.x < WALLS.left || at.x > WALLS.right) {
      last = null;
      bounce({ x: at.x < WALLS.left ? 1 : -1, y: 0 });
    } else if (at.y < WALLS.top || at.y > WALLS.bottom) {
      last = null;
      bounce({ x: 0, y: at.y < WALLS.top ? 1 : -1 });
    }
    if (n % 3 === 2 || hit) {
      beam(u, trail, at, 0.15, 0.3, 'physical');
      trail = at;
    }
    return left > 0;
  });
}

/** Damages the target and everyone standing on an X through it, executing the weak ones. */
function pykeStrike(u: Unit, t: Unit): void {
  const { sim } = u;
  const back = u.cell;
  const home = u.target && u.target !== t ? u.target : null;
  if (distance(u.cell, t.cell) > 1) sim.dash(u, sim.freeCell(t.cell, u.pos), { speed: 16 });
  const limit = u.calc('GenericCalc1');
  const arms: Point[] = [60, 120, 240, 300].map((d) => ({
    x: Math.cos((d * Math.PI) / 180),
    y: Math.sin((d * Math.PI) / 180),
  }));
  ring(u, t.cell, 1.6, 0.4, 'physical');
  const others = sim.foes(u).filter((x) => x !== t && arms.some((a) => distanceToRay(x.pos, t.pos, a, 2.2) <= 0.45));
  physical(u, t);
  for (const x of others) physical(u, x, 'PhysicalDamageCalc2');
  for (const x of [t, ...others]) if (x.alive && x.hpFrac < limit) sim.execute(u, x, 'ability');
  if (home) {
    sim.after(0.15, () => {
      if (u.alive && home.alive && !u.move && distance(u.cell, home.cell) > 1) {
        sim.dash(u, sim.freeCell(home.cell, pointOf(back)), { speed: 16 });
        u.target = home;
      }
    });
  }
}
