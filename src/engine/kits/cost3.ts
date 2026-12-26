import { direction, distance, gap, pointOf } from '../hex.ts';
import type { Kit } from '../script.ts';
import type { Unit } from '../unit.ts';
import {
  around,
  beam,
  closest,
  farthest,
  heal,
  INSTANT,
  isBias,
  isStrongest,
  LONG,
  magic,
  maxBy,
  minBy,
  physical,
  pulse,
  QUICK,
  ring,
  SLOW,
  shield,
  stacksParam,
  strength,
  stun,
  totalDealt,
  toward,
} from './lib.ts';

/** Free cell on the far side of `t`, as seen from the champion. */
export function cellBehind(u: Unit, t: Unit): number {
  const behind = toward(u.pos, t.pos, gap(u.pos, t.pos) + 1);
  const spots = u.sim.freeCells().filter((c) => distance(c, t.cell) === 1);
  return minBy(spots, (c) => gap(pointOf(c), behind)) ?? u.sim.freeCell(t.cell);
}

export const cost3: Record<string, Kit> = {
  DA_Amumu19: {
    ...INSTANT,
    cast(u) {
      heal(u);
      for (const x of closest(u, u.row('NumTargets'))) {
        u.sim.missile(u, x, (y) => {
          stun(u, y, u.row('StunDuration'));
          magic(u, y);
        });
      }
    },
  },

  DA_Bard19: {
    cast(u, t) {
      if (!t) return;
      let mul = 1;
      // In a broadcast of patch 19.2b the wave is 2.3 hexes wide and crosses about 4.5 hexes per second.
      beam(u, u.pos, toward(u.pos, t.pos, 8), 0.6, 1.15);
      for (const x of u.sim.foesInLine(u, u.pos, t.pos, 9, 1.15)) {
        const share = mul;
        u.sim.missile(u, x, (y) => void magic(u, y, 'MagicDamageCalc1', { mul: share }), { speed: 4.5 });
        mul = Math.max(u.row('MinimumDamagePercent'), mul - u.row('FalloffPerUnit'));
      }
    },
  },

  DA_Braum19: {
    cast(u) {
      shield(u, 'ShieldCalc1', u.row('ShieldDuration'));
      ring(u, u.cell, 1);
      for (const x of u.sim.foesNear(u, u.cell, 1)) {
        magic(u, x);
        stun(u, x, u.row('StunDuration'));
      }
    },
  },

  DA_Briar19: {
    windup: 0.5,
    time: 1,
    lockEmpowered: 'all',
    cast(u, t) {
      const { sim } = u;
      heal(u);
      const aim = farthest(u, sim.near(u.cell, u.row('HexRangeSnack'), sim.foes(u))) ?? t;
      if (!aim) return;
      const chow = () => {
        ring(u, aim.cell, u.row('HexRangeAOE'), 0.4, 'physical');
        for (const x of sim.foesNear(u, aim.cell, u.row('HexRangeAOE'))) physical(u, x);
        if (aim.targetable) u.target = aim;
        u.buff('frenzy', { as: u.row('FrenzyAS') });
        u.empower(
          u.row('NumFrenzyAttacks'),
          (e) => {
            e.ability = true;
            e.amount = u.calc('PhysicalDamageCalc2');
          },
          () => u.unbuff('frenzy'),
        );
      };
      const cell = distance(u.cell, aim.cell) <= 1 ? u.cell : sim.freeCell(aim.cell, u.pos);
      sim.dash(u, cell, { done: chow });
    },
  },

  DA_Draven19: {
    ...SLOW,
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      sim.missile(u, t, () => {
        const at = t.cell;
        physical(u, t);
        const time = u.row('Duration');
        ring(u, at, 1, time, 'physical');
        const tick = 0.5;
        sim.every(
          tick,
          () => {
            const hits = sim.foesNear(u, at, 1);
            for (const x of hits) physical(u, x, (u.calc('PhysicalDamageCalc2') * tick) / hits.length);
          },
          { times: time / tick },
        );
      });
    },
  },

  DA_Ekko19: {
    init(u) {
      const pending: { left: number; rate: number }[] = [];
      const tick = u.row('RewindTickRate', 0.25);
      u.on('taken', (h) => {
        const total = h.lost * u.row('RewindPercent');
        if (total > 0) pending.push({ left: total, rate: (total * tick) / u.row('RewindOverTime') });
        u.vars.rewind = pending.reduce((s, p) => s + p.left, 0);
      });
      u.sim.every(
        tick,
        () => {
          let sum = 0;
          for (const p of pending) {
            const x = Math.min(p.left, p.rate);
            p.left -= x;
            sum += x;
          }
          for (let i = pending.length - 1; i >= 0; i--) if (pending[i]!.left <= 0.01) pending.splice(i, 1);
          if (u.vars.flush) {
            u.vars.flush = 0;
            sum += pending.reduce((s, p) => s + p.left, 0);
            pending.length = 0;
          }
          if (sum > 0) heal(u, sum);
        },
        { owner: u },
      );
    },
    cast(u, t) {
      u.vars.flush = 1;
      heal(u);
      if (t) magic(u, t);
    },
  },

  DA_Evelynn19: {
    ...QUICK,
    init(u) {
      const { sim } = u;
      sim.onStart(() => {
        const t = sim.pickTarget(u);
        if (t) {
          sim.teleport(u, cellBehind(u, t));
          u.target = t;
        }
        const until = u.row('PassiveDuration');
        const veiled = () =>
          sim.t < until &&
          u.team.units.filter((x) => x.alive && x !== u && x.counts).length >= u.row('PassiveNumAllies');
        u.addLive(() => (veiled() ? { dur: u.row('PassiveDurability') } : {}));
        sim.every(
          0.1,
          () => {
            if (sim.t >= until) return false;
            if (veiled()) u.setStatus('shroud', 1, 0.15, u);
          },
          { owner: u, first: 0 },
        );
        if (veiled()) u.setStatus('shroud', 1, 0.15, u);
      });
    },
    cast(u, t) {
      if (!t) return;
      const pen = u.row('MRPercentIgnore');
      const r = u.row('SemiCircleHex');
      beam(u, u.pos, toward(u.pos, t.pos, r), 0.7, 0.3);
      for (const x of u.sim.foesInCone(u, t.pos, r, 180)) if (x !== t) magic(u, x, 'MagicDamageCalc2', { pen });
      magic(u, t, 'MagicDamageCalc1', { pen });
    },
  },

  DA_Galio19: {
    ...SLOW,
    castRange: Number.POSITIVE_INFINITY,
    cast(u) {
      shield(u, 'ShieldCalc1', u.row('ShieldDuration'));
      const mark = maxBy(u.sim.foes(u), totalDealt);
      if (!mark) return;
      stun(u, mark, u.row('StunDuration'));
      magic(u, mark);
      ring(u, mark.cell, 0.6);
    },
  },

  DA_Kaisa19: {
    ...INSTANT,
    // Her bar is empty after each of ten casts in two fights of patch 19.2b, although a tenth of it was left over.
    overflow: false,
    init(u) {
      u.on('attack', (e) => {
        if (u.attacks % u.row('NumAttacksForMissiles') !== 0) return;
        const near = around(u, e.tgt, u.row('HexSearchRangeAroundCurrentTarget')).slice(
          0,
          u.row('MaxSecondaryTargets'),
        );
        const n = u.row('NumMissiles');
        const main = near.length ? Math.ceil(n * u.row('PercentMissilesOnCurrentTarget')) : n;
        for (let i = 0; i < n; i++) {
          const x = i < main ? e.tgt : near[(i - main) % near.length]!;
          u.sim.missile(u, x, (y) => void physical(u, y), { delay: 0.05 * (i + 1) });
        }
      });
    },
    cast(u) {
      u.add({ as: u.row('ASOnCast') });
    },
  },

  DA_KSante19: {
    init(u) {
      u.sim.onStart(() => {
        if (!isBias(u)) return;
        const r = u.row('HeartsteelStan_ArmorMR');
        u.add({ armor: r, mr: r });
        u.on('hit', (e) => void physical(u, e.tgt, u.calc('PhysicalDamageCalc2') * e.eff));
      });
    },
    cast(u, t) {
      const { sim } = u;
      shield(u, 'ShieldCalc1', u.row('ShieldDuration'));
      if (!t) return;
      const end = toward(t.pos, { x: 2 * t.pos.x - u.pos.x, y: 2 * t.pos.y - u.pos.y }, 1.5);
      const hits = sim.foesInLine(u, u.pos, t.pos, gap(u.pos, t.pos) + 1.5);
      const landing = minBy(sim.freeCells(), (c) => gap(pointOf(c), end));
      const spot = t.cell;
      if (landing !== null && gap(pointOf(landing), t.pos) < 2.2) sim.displace(t, landing);
      if (!sim.grid[spot]) sim.dash(u, spot);
      for (const x of hits) stun(u, x, u.row('StunDuration'));
      sim.after(0.45, () => {
        if (u.alive) for (const x of hits) if (x.targetable) physical(u, x);
      });
      // "Nearby" are all enemies that can attack him from where they stand, even from the back row.
      sim.after(1, () => {
        if (!u.alive) return;
        for (const x of sim.foes(u)) if (!x.disabled && sim.reaches(x, u)) sim.cc(u, x, 'taunt', 2);
      });
    },
  },

  DA_Malzahar19: {
    time: 2.2,
    windup: 0.2,
    cast(u, t) {
      const time = u.row('DamageOverSecondsDONTCHANGE', 2);
      const tick = u.row('PrimaryTickRate', 0.25);
      const n = Math.round(time / tick);
      let aim = t;
      pulse(u, time, tick, (i) => {
        if (!aim?.targetable) aim = closest(u, 1)[0] ?? null;
        if (!aim) return;
        beam(u, u.pos, aim.pos, 0.15, tick);
        magic(u, aim, u.calc('MagicDamageCalc1') / n);
        if (i % 2 === 1) {
          ring(u, aim.cell, 1, 0.3);
          for (const x of u.sim.foesNear(u, aim.cell, u.row('AOEHexRange'))) {
            u.sim.debuff(u, x, 'shred', u.row('ShredPercent') / 100, u.row('ShredDuration'));
            magic(u, x, 'MagicDamageCalc2');
          }
        }
      });
    },
  },

  DA_Senna19: {
    // The cast fits between two attacks: she casts every four seconds, which is three attacks.
    windup: 0.3,
    time: 0.6,
    init(u) {
      u.on('kill', (x) => {
        if (x.vars[`mark${u.id}`]) u.add({ amp: u.row('BonusDA') });
      });
    },
    cast(u, t) {
      if (!t) return;
      const mark = `mark${u.id}`;
      u.sim.missile(
        u,
        t,
        (x) => {
          if (!x.vars[mark]) {
            x.vars[mark] = 1;
            physical(u, x);
            return;
          }
          x.vars[mark] = 0;
          ring(u, x.cell, 0.6, 0.3, 'physical');
          physical(u, x, 'PhysicalDamageCalc2');
          u.add({ amp: u.row('BonusDA') });
        },
        { speed: 18 },
      );
    },
  },

  DA_Swain19: {
    ...SLOW,
    castRange: 2,
    cast(u) {
      if (u.vars.demon) {
        heal(u, 'HealthCalc2');
        u.vars.demon++;
        return;
      }
      u.vars.demon = 1;
      u.add({ hp: u.calc('HealthCalc1') });
      const tick = u.row('HealAndDamageTickRate', 0.5);
      u.sim.every(
        tick,
        () => {
          const amount = u.calc('MagicDamageCalc1') + u.calc('MagicDamageCalc2') * (u.vars.demon! - 1);
          for (const x of u.sim.foesNear(u, u.cell, 1)) magic(u, x, amount * tick);
        },
        { owner: u },
      );
    },
  },

  DA_Syndra19: {
    // She leaps up and spikes the ball from the air. Measured on three casts of a broadcast.
    windup: 1.2,
    time: 1.85,
    cast(u, t) {
      if (!t) return;
      const { sim } = u;
      const from = { ...u.pos };
      sim.missile(u, t, (x) => {
        const at = { ...x.pos };
        const dir = direction(from, at);
        const behind = (angle: number) =>
          sim.foes(u).filter((y) => {
            if (y === x) return false;
            const v = direction(at, y.pos);
            return v.x * dir.x + v.y * dir.y >= Math.cos((angle * Math.PI) / 360) - 0.01;
          });
        magic(u, x);
        let list: Unit[] = [];
        for (
          let a = u.row('StartingBounceAngle', 120);
          a <= 360 && !list.length;
          a += u.row('SearchAngleIncreasePerCheck', 30)
        ) {
          list = behind(a);
        }
        const next = minBy(list, (y) => y.items.length * 100 + gap(at, y.pos));
        if (next) sim.missile(u, next, (y) => void magic(u, y, 'MagicDamageCalc2'), { from: at });
      });
    },
  },

  DA_Tibbers19: {
    castRange: Number.POSITIVE_INFINITY,
    init(u) {
      const rush = () => u.buff('rage', { as: u.row('EnrageAS'), time: u.row('DecayOverSeconds'), decay: true });
      const enrage = () => {
        if (u.vars.enraged || !u.alive) return;
        u.vars.enraged = 1;
        u.add({ hp: u.row('EnrageHealth'), ad: u.row('EnrageAD') });
        rush();
      };
      u.onBelow(u.row('EnrageThreshold'), enrage);
      u.sim.onStart(() => {
        const girl = maxBy(
          u.team.units.filter((x) => x.baseId === 'DA_Annie19' && !x.summon),
          strength,
        );
        girl?.on('death', enrage);
      });
      u.vars.rush = 0;
      u.on('cast', () => {
        if (u.vars.enraged) rush();
      });
    },
    cast(u) {
      shield(u, 'ShieldCalc1', u.row('ShieldDuration'));
    },
  },

  DA_Viego19: {
    ...LONG,
    params: [stacksParam('Takedowns this game', '本場參與擊殺數', 200)],
    init(u) {
      u.stack = u.param('stacks', 0);
      u.vars.GenericCalc2 = 0;
      u.on('takedown', () => {
        if (isStrongest(u) || !u.summon) u.stack++;
      });
    },
    cast(u, t) {
      if (!t) return;
      const swords = u.row('NumBaseSwords') + Math.floor(u.stack / u.row('KillsToGainSword')) * u.row('SwordPerStack');
      ring(u, t.cell, 0.7, 0.6, 'physical');
      u.sim.after(0.5, () => {
        const x = t.targetable ? t : u.target;
        if (!x?.targetable) return;
        // Swords land one after another, so split them into a few hits.
        const waves = 5;
        for (let i = 0; i < waves; i++) {
          u.sim.after(i * 0.06, () => {
            const y = x.targetable ? x : u.target;
            if (y?.targetable) physical(u, y, (u.calc('PhysicalDamageCalc1') * swords) / waves);
          });
        }
      });
    },
  },
};
