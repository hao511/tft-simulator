import { direction, distance, gap, pointOf } from '../hex.ts';
import type { Kit } from '../script.ts';
import type { Unit } from '../unit.ts';
import {
  around,
  beam,
  bestDirection,
  closest,
  farthest,
  heal,
  INSTANT,
  isBias,
  isStrongest,
  magic,
  maxBy,
  minBy,
  physical,
  pulse,
  ring,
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

/**
 * The vortex of Draven's record. In broadcasts of patch 19.2b it sticks to its target wherever that goes, also
 * when Locke teleports. When the target dies, it moves on to the closest enemy, even six hexes away. The first
 * of its six pulses comes with the record, the last one 2.5 s later.
 */
function vortex(u: Unit, target: Unit, share: number): void {
  const { sim } = u;
  const tick = 0.5;
  let t = target;
  const turn = () => {
    if (!t.alive) t = sim.byDistance(t.cell, sim.foes(u))[0] ?? t;
    ring(u, t.cell, 1, tick, 'physical');
    const hits = sim.foesNear(u, t.cell, 1);
    const each = (u.calc('PhysicalDamageCalc2') * tick * share) / hits.length;
    for (const x of hits) physical(u, x, each, { lingering: true });
  };
  sim.every(tick, turn, { first: 0, times: Math.round(u.row('Duration') / tick) });
}

export const cost3: Record<string, Kit> = {
  DA_Amumu19: {
    ...INSTANT,
    cast(u) {
      // He keeps attacking, and the effect comes 0.3 s after the start.
      u.sim.after(0.3, () => {
        if (!u.alive) return;
        heal(u);
        for (const x of closest(u, u.row('NumTargets'))) {
          u.sim.missile(u, x, (y) => {
            stun(u, y, u.row('StunDuration'));
            magic(u, y);
          });
        }
      });
    },
  },

  DA_Bard19: {
    windup: 0.5,
    time: 0.9,
    cast(u) {
      const { sim } = u;
      let mul = 1;
      // In broadcasts of patch 19.2b the wave ignores his target and goes where it hits the most enemies. It
      // looks 2.3 hexes wide, crosses about 4.5 hexes per second and hits everyone three times for a third of
      // the damage. Champions are hit by its edge as well.
      const hits = 3;
      const width = 1.4;
      const end = bestDirection(u, 10, width);
      beam(u, u.pos, toward(u.pos, end, 8), 0.6, 1.15);
      for (const x of sim.foesInLine(u, u.pos, end, 10, width)) {
        const share = mul / hits;
        const wash = (y: Unit, strength: number) => {
          for (let i = 0; i < hits; i++) {
            sim.after(0.1 * i, () => {
              if (y.alive) sim.weakened(u, strength, () => magic(u, y, 'MagicDamageCalc1', { mul: share }));
            });
          }
        };
        sim.missile(u, x, wash, { speed: 4.5 });
        mul = Math.max(u.row('MinimumDamagePercent'), mul * (1 - u.row('FalloffPerUnit')));
      }
    },
  },

  DA_Braum19: {
    start: (u) => void shield(u, 'ShieldCalc1', u.row('ShieldDuration')),
    cast(u) {
      ring(u, u.cell, 1);
      for (const x of u.sim.foesNear(u, u.cell, 1)) {
        magic(u, x);
        stun(u, x, u.row('StunDuration'));
      }
    },
  },

  DA_Briar19: {
    // He leaps after half a second and lands 1.15 s after the start.
    windup: 0.5,
    time: 1.4,
    lockEmpowered: 'all',
    cast(u, t) {
      const { sim } = u;
      heal(u);
      const aim = farthest(u, sim.near(u.cell, u.row('HexRangeSnack'), sim.foes(u))) ?? t;
      if (!aim) return;
      const chow = () => {
        if (!u.alive) return;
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
      const leap = 0.65;
      const cell = distance(u.cell, aim.cell) <= 1 ? u.cell : sim.freeCell(aim.cell, u.pos);
      if (cell >= 0 && cell !== u.cell) sim.dash(u, cell, { speed: gap(u.pos, pointOf(cell)) / leap });
      sim.after(leap, chow);
    },
  },

  DA_Draven19: {
    windup: 0.65,
    time: 1.7,
    init(u) {
      // A ricochet of the record leaves a vortex as well, for its share of the damage.
      u.on('ricochet', (from, t, share) => {
        if (from.by === 'ability') vortex(u, t, share);
      });
    },
    cast(u, t) {
      if (!t) return;
      u.sim.missile(u, t, (x, strength) => {
        physical(u, x);
        vortex(u, x, strength);
      });
    },
  },

  DA_Ekko19: {
    windup: 0.1,
    time: 1.15,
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
    windup: 0.2,
    time: 0.6,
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
    windup: 0.35,
    time: 1.6,
    castRange: Number.POSITIVE_INFINITY,
    start: (u) => void shield(u, 'ShieldCalc1', u.row('ShieldDuration')),
    cast(u) {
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
    windup: 0.3,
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
    windup: 0.4,
    time: 2.5,
    cast(u, t) {
      // In a broadcast of patch 19.2b the beam hits nine times, at once and then every quarter of a second. The
      // first of its four explosions comes with the first hit, the others 0.65 s after each other.
      const tick = u.row('PrimaryTickRate', 0.25);
      const n = Math.round(u.row('DamageOverSecondsDONTCHANGE', 2) / tick) + 1;
      const [bursts, beat] = [4, 0.65];
      let aim = t;
      const target = () => {
        if (!aim?.targetable) aim = closest(u, 1)[0] ?? null;
        return aim;
      };
      const burst = () => {
        const at = target();
        if (!at) return;
        ring(u, at.cell, 1, 0.3);
        for (const x of u.sim.foesNear(u, at.cell, u.row('AOEHexRange'))) {
          u.sim.debuff(u, x, 'shred', u.row('ShredPercent') / 100, u.row('ShredDuration'));
          magic(u, x, 'MagicDamageCalc2');
        }
      };
      const burn = () => {
        const at = target();
        if (!at) return;
        beam(u, u.pos, at.pos, 0.15, tick);
        magic(u, at, u.calc('MagicDamageCalc1') / n);
      };
      pulse(u, bursts * beat, beat, burst, 0);
      pulse(u, n * tick, tick, burn, 0);
    },
  },

  DA_Senna19: {
    windup: 0.25,
    time: 1.05,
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
        // The shot itself takes no visible time.
        { speed: 60 },
      );
    },
  },

  DA_Swain19: {
    // The transformation takes longer than the later casts.
    windup: (u) => (u.vars.demon ? 0.3 : 0.65),
    time: (u) => (u.vars.demon ? 0.8 : 1.5),
    castRange: 2,
    cast(u) {
      if (u.vars.demon) {
        heal(u, 'HealthCalc2');
        u.vars.demon++;
        return;
      }
      u.vars.demon = 1;
      u.add({ hp: u.calc('HealthCalc1') });
      // The text says every second. But in three rounds of patch 19.2b the enemies next to him took the whole amount
      // every half second. In two of them the first time could be read, as he transformed, and R&B did not lower it.
      u.sim.every(
        u.row('HealAndDamageTickRate', 0.5),
        () => {
          const amount = u.calc('MagicDamageCalc1') + u.calc('MagicDamageCalc2') * (u.vars.demon! - 1);
          for (const x of u.sim.foesNear(u, u.cell, 1)) magic(u, x, amount, { aura: true });
        },
        { owner: u, first: 0 },
      );
    },
  },

  DA_Syndra19: {
    // She leaps up and spikes the ball from the air.
    windup: 1.45,
    time: 2,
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
    start: (u) => void shield(u, 'ShieldCalc1', u.row('ShieldDuration')),
    cast() {},
  },

  DA_Viego19: {
    // The swords land 1.05 s after the start.
    windup: 0.55,
    time: 1.9,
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
