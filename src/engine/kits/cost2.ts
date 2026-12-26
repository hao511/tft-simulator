import { direction, distance, gap, type Point, pointOf } from '../hex.ts';
import type { Kit } from '../script.ts';
import type { Unit } from '../unit.ts';
import {
  around,
  beam,
  captivate,
  closest,
  heal,
  isBias,
  magic,
  maxBy,
  physical,
  pulse,
  QUICK,
  ring,
  safeCell,
  shield,
  stacksParam,
  strength,
  toward,
} from './lib.ts';

const seraphine: Kit = {
  fidelity: 'approx',
  time: 2.7,
  windup: 0.2,
  params: [
    {
      key: 'variant',
      label: { en: 'Career', zh: '演藝階段' },
      type: 'select',
      def: '',
      options: [
        { value: '', label: { en: 'Indie', zh: '硬地音樂' } },
        { value: 'DA_SeraphineRisingStar19', label: { en: 'Rising Star', zh: '閃耀新星' }, stars: 1 },
        { value: 'DA_SeraphineSuperstar19', label: { en: 'Superstar', zh: '超級巨星' }, stars: 4 },
      ],
    },
  ],
  cast(u, t) {
    const { sim } = u;
    const superstar = u.traits.has('DA_Seraphine19_SuperstarTrait');
    const rising = superstar || u.traits.has('DA_Seraphine19_RisingStarTrait');
    if (superstar) for (const x of sim.foes(u)) sim.missile(u, x, (y) => void magic(u, y, 'MagicDamageCalc3'));
    // In a broadcast of patch 19.2b one note deals 1/30 of the damage, and the bonus notes come in two volleys.
    const n = 30;
    const volley = rising ? u.calc('GenericCalc1') / 2 : 0;
    let target = t;
    let aimed: Unit[] = [];
    pulse(u, 2.5, 2.5 / n, (i) => {
      if (!target?.targetable) target = closest(u, 1)[0] ?? null;
      if (!target) return;
      sim.missile(u, target, (x) => void magic(u, x, u.calc('MagicDamageCalc1') / n));
      if (!volley || (i !== n / 3 && i !== (2 * n) / 3)) return;
      // Both volleys go to the same enemies. In eight casts of patch 19.2b neither distance nor health explained
      // the choice, her target got none in two of them, and nobody more than six hexes away was hit.
      const nearby = sim.rng.shuffle(sim.foesNear(u, u.cell, 6));
      aimed = [...new Set([...aimed.filter((x) => x.targetable), ...nearby])].slice(0, volley);
      if (!aimed.length) aimed = [target];
      for (const x of aimed) sim.missile(u, x, (y) => void magic(u, y, 'MagicDamageCalc2'));
    });
  },
};

export const cost2: Record<string, Kit> = {
  DA_Annie19: {
    start: (u) => void shield(u, 'ShieldCalc1', u.row('ShieldDuration')),
    cast(u, t) {
      if (!t) return;
      const hits = u.sim.foesInCone(u, t.pos, 2, 80);
      beam(u, u.pos, toward(u.pos, t.pos, 2), 0.8, 0.5, 'fire');
      for (const x of hits.length ? hits : [t]) {
        magic(u, x);
        u.sim.burn(u, x, u.row('BurnLevel') / 100, u.row('WoundLevel') / 100, u.row('BurnDuration'));
      }
    },
  },
  DA_Annie19_HeroAugment_Override: {
    fidelity: 'approx',
    init(u) {
      const { sim } = u;
      sim.onStart(() => {
        const bear = maxBy(
          sim.allies(u).filter((x) => x.baseId === 'DA_Tibbers19'),
          strength,
        );
        if (!bear) return;
        u.setStatus('untargetable', 1, 99, u);
        u.setStatus('invulnerable', 1, 99, u);
        sim.every(
          u.row('Interval'),
          () => {
            if (!bear.alive) return false;
            u.add({ ap: u.row('APPerSecond') });
          },
          { owner: u },
        );
        bear.on('death', () => u.clearStatus('untargetable', 'invulnerable'));
      });
    },
    cast(u, t) {
      if (!t) return;
      const others = around(u, t, u.row('SearchHexRange')).slice(0, u.row('NumEnemies'));
      u.sim.missile(u, t, (x) => void magic(u, x));
      for (const o of others) u.sim.missile(u, o, (x) => void magic(u, x, 'MagicDamageCalc2'));
    },
  },

  DA_Ashe19: {
    ...QUICK,
    lockEmpowered: 'all',
    cast(u) {
      const n = u.row('NumFlurryAttacks');
      u.buff('flurry', { as: u.calc('AttackSpeedCalc1') });
      u.empower(
        n,
        (e) => {
          e.ability = true;
          e.amount = u.calc('PhysicalDamageCalc1');
          e.eff = u.row('OnHitEffectivenessPerFlurryArrow');
          for (let i = 1; i < u.row('ArrowsPerFlurry'); i++) {
            u.sim.strike(u, e.tgt, { ability: true, amount: e.amount, eff: e.eff });
          }
        },
        () => u.unbuff('flurry'),
      );
    },
  },

  DA_Camille19: {
    windup: 0.5,
    time: 1,
    init(u) {
      const { sim } = u;
      sim.on('death', (dead) => {
        if (dead.team === u.team || dead !== u.target || !u.alive || u.disabled) return;
        sim.after(0.05, () => {
          if (!u.alive || u.move) return;
          const next = sim.pickTarget(u);
          if (!next) return;
          u.target = next;
          const cell = distance(u.cell, next.cell) <= 1 ? u.cell : sim.freeCell(next.cell, u.pos);
          sim.dash(u, cell, {
            speed: 10,
            done: () => void (next.targetable && physical(u, next, 'PhysicalDamageCalc2')),
          });
        });
      });
    },
    cast(u, t) {
      if (!t) return;
      beam(u, u.pos, toward(u.pos, t.pos, 1.6), 0.7, 0.3, 'physical');
      const hits = u.sim.foesInCone(u, t.pos, 1.8, 110);
      for (const x of hits.length ? hits : [t]) physical(u, x);
    },
  },

  DA_Ezreal19: {
    // The mark leaves after 0.35 s, the blast that sets it off after 0.85 s.
    windup: 0.85,
    time: 1.2,
    cast(u, t) {
      if (!t) return;
      const bias = isBias(u);
      const mul = bias ? 1 + u.row('HeartsteelStan_PercentIncreasedAbilityDamage') : 1;
      const radius = bias && u.casts % 3 === 0 ? 2 : 1;
      u.sim.missile(u, t, () => {
        ring(u, t.cell, radius, 0.4, 'physical');
        for (const x of around(u, t, radius)) physical(u, x, 'PhysicalDamageCalc2', { mul });
        physical(u, t, 'PhysicalDamageCalc1', { mul });
      });
    },
  },

  DA_Gragas19: {
    // The first of his heals comes the moment the cast begins.
    windup: 0,
    time: 0.7,
    lock: (u) => u.row('Duration'),
    cast(u) {
      const time = u.row('Duration');
      const fans = u.team.units.filter((x) => x !== u && x.star >= 3 && x.traits.has('DA_KDA19') && !x.summon).length;
      const boost = 1 + u.row('KDAIncrease') * fans;
      const tick = u.row('HealTickRate', 0.25);
      pulse(u, time, tick, () => heal(u, u.calc('HealthCalc1') * boost * tick), 0);
      const off = u.on('hit', (e) => void magic(u, e.tgt, u.calc('MagicDamageCalc1') * boost * e.eff));
      u.sim.after(time, off);
    },
  },

  DA_Illaoi19: {
    windup: 0.8,
    time: 1.2,
    params: [stacksParam('Fame', '聲望', 400)],
    init(u) {
      u.stack = u.param('stacks', 0);
      if (u.stack >= u.row('BlingRequired')) u.add({ dur: u.row('BlingDurability') });
    },
    start: (u) => void heal(u),
    cast(u, t) {
      const goal = u.row('BlingRequired');
      if (u.stack < goal) {
        u.stack +=
          u.row('BlingBaseGainPerCast') + Math.floor(Math.min(u.team.gold, u.row('MaxGoldToEarnBlingFrom')) / 10);
        if (u.stack >= goal) u.add({ dur: u.row('BlingDurability') });
      }
      if (!t) return;
      beam(u, u.pos, toward(u.pos, t.pos, 2), 0.5);
      const hits = u.sim.foesInLine(u, u.pos, t.pos, 2.2);
      for (const x of hits.length ? hits : [t]) magic(u, x);
    },
  },

  DA_Jax19: {
    // The damage and the heal of 5 casts, the end of 14.
    windup: 0.45,
    time: 0.57,
    cast(u, t) {
      u.add({ as: u.row('ASonCast') });
      if (!t) return;
      const h = magic(u, t);
      heal(u, h.dealt * u.row('PercentHeal'));
      if (!u.team.tier('DA_EDM19')) return;
      for (const x of closest(u, u.row('EDM_NumBeams'))) {
        beam(u, u.pos, toward(u.pos, x.pos, 4), 0.3, 0.4);
        let mul = 1;
        for (const y of u.sim.foesInLine(u, u.pos, x.pos, 4.2)) {
          magic(u, y, 'MagicDamageCalc2', { mul });
          mul *= 1 - u.row('EDM_DamageReductionPerEnemyHit');
        }
      }
    },
  },

  DA_Karthus19: {
    // The damage comes 1.15 s after the start.
    windup: 0.55,
    time: 1.35,
    cast(u, t) {
      const { sim } = u;
      const strike = (x: Unit | null, mul: number, depth: number) => {
        if (!x || depth > 20) return;
        ring(u, x.cell, 0.5, 0.6);
        sim.after(0.6, () => {
          const v = x.targetable ? x : closest(u, 1)[0];
          if (!v) return;
          if (magic(u, v, 'MagicDamageCalc1', { mul }).killed) {
            const next = Math.max(mul * u.row('PercentDamageOfPreviousCast'), u.row('MinimumDamagePercent', 0));
            strike(closest(u, 1)[0] ?? null, next, depth + 1);
          }
        });
      };
      strike(t, 1, 0);
    },
  },

  DA_Lucian19: {
    // The dash comes at once, the shots after 0.4 and 0.55 s. Mana counts again after 1.05 s, a little later
    // than he goes on attacking.
    windup: 0,
    time: 0.95,
    lock: 1.02,
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const cell = safeCell(u, t, 2, 2) ?? safeCell(u, t, 1, 1);
      if (cell !== null) sim.dash(u, cell);
      const shoot = () => {
        const aim = t.targetable ? t : closest(u, 1)[0];
        if (u.alive && aim) sim.missile(u, aim, (x) => void physical(u, x));
      };
      sim.after(0.4, shoot);
      sim.after(0.55, shoot);
    },
  },

  DA_Lulu19: {
    fidelity: 'approx',
    // Wild Growth first hurts 1.42 to 1.53 seconds after the start of the cast, in 12 casts of patch 19.2b.
    windup: 0.45,
    castRange: Number.POSITIVE_INFINITY,
    cast(u) {
      const { sim } = u;
      const mates = sim.allies(u).filter((x) => x !== u && !x.passive);
      if (u.casts % 2 === 1) {
        const time = u.row('WhimsyDuration');
        // In five fights from broadcasts of patch 19.2b it went to whoever had probably dealt the most damage so far:
        // to a tank early in the fight, and to the carry later on.
        const pal = maxBy(mates, (x) => x.tally.physical + x.tally.magic + x.tally.true) ?? u;
        pal.buff('whimsy', { as: u.calc('AttackSpeedCalc1'), time, decay: true });
        const off = pal.on('hit', (e) => {
          if (u.alive || u.team.alive.length) magic(u, e.tgt, u.calc('MagicDamageCalc3') * e.eff);
        });
        sim.after(time, off);
        return;
      }
      const time = u.row('WildGrowthDuration');
      // In 15 fights from broadcasts of patch 19.2b the tank with the most health grew, hurt or not, and Lulu herself
      // only once, when the tanks were dead.
      const pal = maxBy([u, ...mates], (x) => x.maxHp) ?? u;
      pal.buff('wildgrowth', { hp: u.calc('HealthCalc1'), time });
      sim.every(
        u.row('WildGrowthTickInterval', 1),
        () => {
          for (const x of sim.near(pal.cell, 1, sim.foes(u))) magic(u, x, 'MagicDamageCalc2');
        },
        { owner: pal, times: time },
      );
    },
  },

  DA_Lux19: {
    windup: 1.05,
    time: 1.6,
    cast(u, t) {
      if (!t) return;
      const refund = (x: Unit, killed: boolean) => {
        if (killed && x) u.mana += u.row('ManaRefundOnKill');
      };
      const others = around(u, t, 3).slice(0, u.row('NumSecondaryTargets'));
      u.sim.missile(u, t, (x) => refund(x, magic(u, x).killed), { speed: 40 });
      for (const o of others) {
        u.sim.missile(u, o, (x) => refund(x, magic(u, x, 'MagicDamageCalc2').killed), { speed: 40 });
      }
    },
  },

  DA_Nasus19: {
    // The field opens 1 s after the start and moves with him, his bar stays empty until it closes.
    windup: 0.95,
    time: 2,
    castRange: 2,
    lock: (u) => u.row('FieldDuration'),
    cast(u) {
      const { sim } = u;
      const r = u.row('FieldHexRange');
      const tick = u.row('FieldTickRate', 0.5);
      const time = u.row('FieldDuration');
      // In a broadcast of patch 19.2b the 5 seconds are split into 11 parts: one at once, the last one at the end.
      const parts = Math.round(time / tick) + 1;
      const share = time / parts;
      ring(u, u, r, time, 'field');
      sim.every(
        tick,
        () => {
          heal(u, u.calc('GenericCalc1') * share);
          for (const a of sim.near(u.cell, r, sim.allies(u))) if (a !== u) heal(u, u.calc('HealthCalc2') * share, a);
          for (const x of sim.foesNear(u, u.cell, r)) {
            magic(u, x, u.calc('MagicDamageCalc1') * share);
            if (x.maxHp < u.maxHp) captivate(u, x, u.row('CaptivateDuration'));
          }
        },
        { owner: u, times: parts, first: 0 },
      );
    },
  },

  DA_Qiyana19: {
    fidelity: 'approx',
    // The hit comes 0.45 s after the start and the cast ends after 0.88 s. A dash takes 0.4 s and delays both.
    windup: 0,
    time: 0.88,
    castRange: 2,
    init(u) {
      const red = u.row('RedWeight');
      const green = u.row('GreenWeight');
      const all = red + green + u.row('BlueWeight');
      // The colors come in no fixed order: in three fights blue came right after red as well as before it.
      const change = () => {
        const roll = u.sim.rng.next() * all;
        u.vars.color = roll < red ? 0 : roll < red + green ? 1 : 2;
      };
      change();
      u.sim.every(u.row('TimeRingChange'), change, { owner: u });
    },
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const behind = u.row('WaveNumHexesBehindTarget');
      // The wave hits enemies up to one hex beside its middle, but nobody beside or behind her.
      const wave = (from: Point) => {
        const dir = direction(from, t.pos);
        const reach = gap(from, t.pos) + behind + 0.2;
        return sim
          .foesInLine(u, from, t.pos, reach, 1.1)
          .map((x) => ({ x, way: (x.pos.x - from.x) * dir.x + (x.pos.y - from.y) * dir.y }))
          .filter(({ way }) => way > 0.2 && way <= reach);
      };
      const strike = () => {
        if (!u.alive) return;
        // Gold uses one of the other effects.
        if (sim.rng.chance(u.row('GoldChanceIndependent'))) u.stack += u.row('GoldAmount');
        const color = (['red', 'green', 'blue'] as const)[u.vars.color ?? 0];
        const mul = color === 'red' ? 1 + u.row('RedBonusDamagePercent') : 1;
        beam(u, u.pos, toward(u.pos, t.pos, gap(u.pos, t.pos) + behind), 0.85, 0.5, 'physical');
        for (const { x, way } of wave(u.pos)) {
          // It crosses 5.6 hexes per second.
          sim.after(Math.max(0, way - 1) / 5.6, () => {
            if (!x.targetable) return;
            const { dealt } = physical(u, x, x === t ? 'PhysicalDamageCalc1' : 'PhysicalDamageCalc2', { mul });
            if (color === 'green') heal(u, dealt * u.row('GreenHealPercent'));
          });
        }
        if (color === 'blue') u.mana += u.row('BlueManaRefund');
      };
      // In 12 of 31 casts she first dashed one or two hexes to hit more enemies. Whenever her target was known, she
      // landed next to it.
      const spots = sim.freeCells().filter((c) => distance(u.cell, c) <= 2 && distance(t.cell, c) === 1);
      const spot = maxBy(spots, (c) => wave(pointOf(c)).length - distance(u.cell, c) / 10);
      if (spot === null || wave(pointOf(spot)).length <= wave(u.pos).length) {
        sim.after(0.45, strike);
        return;
      }
      sim.dash(u, spot, { speed: gap(u.pos, pointOf(spot)) / 0.4 });
      u.busyUntil += 0.4;
      u.manaLockUntil += 0.4;
      sim.after(0.95, strike);
    },
  },

  DA_RenataGlasc19: {
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const mark = `toxin${u.id}`;
      const poison = (x: Unit, n: number) => {
        x.vars[mark] = (x.vars[mark] ?? 0) + n;
        captivate(u, x, u.row(x.star < u.star ? 'CaptivateDurationLong' : 'CaptivateDurationShort'));
        const time = u.row('ToxinDuration');
        const tick = 0.5;
        const each = (n * u.calc('MagicDamageCalc3') * tick) / time;
        sim.every(tick, () => (x.alive ? void sim.spell(u, x, each, 'magic') : false), { times: time / tick });
      };
      sim.missile(u, t, (x) => {
        poison(x, u.row('PrimaryTargetStacks'));
        const near = around(u, x, 3).sort((a, b) => (a.vars[mark] ?? 0) - (b.vars[mark] ?? 0));
        for (const y of near.slice(0, u.row('NumSecondaryTargets'))) poison(y, u.row('SecondaryTargetStacks'));
      });
    },
  },

  DA_Renekton19: {
    cast(u) {
      u.add({ hp: u.calc('HealthCalc1') });
      ring(u, u.cell, 1, 0.4, 'physical');
      for (const x of u.sim.foesNear(u, u.cell, u.row('AOEHexRange'))) physical(u, x);
    },
  },
  DA_Renekton19_HeroAugment_Override: {
    fidelity: 'approx',
    time: 1.2,
    init(u) {
      const { sim } = u;
      u.passive = true;
      const limit = u.row('HealthThreshold');
      sim.every(
        1,
        () => {
          if (!u.passive) return false;
          u.add({ ad: u.row('ADPerSecond') });
        },
        { owner: u },
      );
      const dive = (ally: Unit) => {
        if (!u.passive || !u.alive) return;
        u.passive = false;
        shield(u, 'ShieldCalc1', u.row('ShieldDuration'), ally);
        const aim = ally.target?.targetable ? ally.target : closest(ally, 1, sim.foes(u))[0];
        sim.dash(u, sim.freeCell(aim ? aim.cell : ally.cell, u.pos), {
          speed: 12,
          done: () => {
            ring(u, u.cell, u.row('AOEHexRange'), 0.5, 'physical');
            for (const x of sim.foesNear(u, u.cell, u.row('AOEHexRange'))) physical(u, x);
          },
        });
      };
      sim.on('taken', (x) => {
        if (u.passive && x.team === u.team && x.hpFrac < limit) dive(x);
      });
      sim.on('death', (x) => {
        if (u.passive && x.team === u.team && u.team.alive.length <= 1) dive(u);
      });
      sim.onStart(() => {
        if (u.team.alive.length <= 1) dive(u);
      });
    },
    cast(u, t) {
      const n = u.row('NumSmacks');
      const every = u.row('NumSmacksPerSimAuto');
      let aim = t;
      pulse(u, 0.9, 0.9 / n, (i) => {
        if (!aim?.targetable) aim = u.target?.targetable ? u.target : null;
        if (!aim) return;
        const h = physical(u, aim, 'PhysicalDamageCalc2');
        if (i % every === every - 1) u.sim.simulateAttack(u, aim, h);
      });
    },
  },

  DA_Samira19: {
    time: 1.1,
    windup: 0.15,
    init(u) {
      u.on('dealt', (h) => {
        if (h.crit) captivate(u, h.tgt, u.row('CaptivateDuration'));
      });
    },
    cast(u, t) {
      const n = u.row('NumBullets');
      let aim = t;
      pulse(u, 0.9, 0.9 / n, () => {
        if (!aim?.targetable) aim = closest(u, 1)[0] ?? null;
        if (aim) u.sim.missile(u, aim, (x) => void physical(u, x), { speed: 16 });
      });
    },
  },

  DA_Seraphine19_Indie: seraphine,

  DA_Tristana19: {
    // The bombs leave one after another, 0.65, 1.2 and 1.8 s after the start.
    windup: 0.65,
    time: 2.3,
    cast(u, t) {
      if (!t) return;
      const others = closest(u, 4)
        .filter((x) => x !== t)
        .slice(0, 2);
      const list = [...others, t];
      list.forEach((x, i) => {
        const last = i === list.length - 1;
        u.sim.missile(u, x, (y) => void physical(u, y, last ? 'PhysicalDamageCalc2' : 'PhysicalDamageCalc1'), {
          delay: 0.57 * i,
        });
      });
    },
  },
};
