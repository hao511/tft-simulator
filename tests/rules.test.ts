import { describe, expect, it } from 'vitest';
import type { UnitDef } from '../src/data/types.ts';
import { boardCell, cellAt, colOf, distance, NEIGHBORS, rowOf } from '../src/engine/hex.ts';
import { DT, HEX, RULES } from '../src/engine/rules.ts';
import type { Kit } from '../src/engine/script.ts';
import type { Unit } from '../src/engine/unit.ts';
import { arena, champion, PLAIN } from './helpers.ts';

/** Two champions next to each other in the middle of the arena. */
function duel(own = champion('A'), foe = champion('B'), o: { kit?: Kit; foeKit?: Kit; stage?: number } = {}) {
  const x = arena(o.stage ? { stage: o.stage } : {});
  const a = x.put(0, own, 4, 3, o.kit);
  const b = x.put(1, foe, 3, 3, o.foeKit);
  return { ...x, a, b };
}
const hit = (a: Unit, b: Unit, amount: number, type: 'physical' | 'magic' | 'true' = 'physical', extra = {}) =>
  a.sim.damage({ src: a, tgt: b, amount, type, kind: 'ability', ...extra }).dealt;

describe('damage', () => {
  it('is reduced by armor and magic resist, but true damage is not', () => {
    const { a, b } = duel(undefined, champion('B', { armor: 100, mr: 50, hp: 1e6 }));
    expect(hit(a, b, 300)).toBeCloseTo(150);
    expect(hit(a, b, 300, 'magic')).toBeCloseTo(200);
    expect(hit(a, b, 300, 'true')).toBeCloseTo(300);
  });

  it('multiplies sources of durability', () => {
    const { a, b } = duel(undefined, champion('B', { hp: 1e6 }));
    b.add({ dur: 0.2 });
    b.add({ dur: 0.5 });
    expect(hit(a, b, 100)).toBeCloseTo(40);
    expect(hit(a, b, 100, 'true')).toBeCloseTo(100);
  });

  it('takes only the strongest Sunder and Shred into account', () => {
    const { a, b, sim } = duel(undefined, champion('B', { armor: 100, hp: 1e6 }));
    sim.debuff(a, b, 'sunder', 0.3, 5);
    sim.debuff(a, b, 'sunder', 0.2, 9);
    expect(hit(a, b, 170)).toBeCloseTo(100);
  });

  it('is raised by Damage Amp, true damage included, but Burn is not', () => {
    const { a, b, sim } = duel(undefined, champion('B', { hp: 1e4 }));
    a.add({ amp: 0.5 });
    expect(hit(a, b, 100, 'magic')).toBeCloseTo(150);
    expect(hit(a, b, 100, 'true')).toBeCloseTo(150);
    a.passive = b.passive = true;
    sim.start();
    sim.burn(a, b, 0.01, 0, 1.2);
    sim.run(1.5);
    expect(a.tally.by.burn).toBeCloseTo(100);
  });

  it('adds up Damage Amp and applies Weaken and Vulnerable on top', () => {
    const { a, b, sim } = duel(undefined, champion('B', { hp: 1e6 }));
    a.add({ amp: 0.2 });
    a.add({ amp: 0.3 });
    expect(hit(a, b, 100)).toBeCloseTo(150);
    sim.debuff(b, a, 'weaken', 0.2, 5);
    sim.debuff(a, b, 'vulnerable', 0.1, 5);
    expect(hit(a, b, 100)).toBeCloseTo(150 * 0.8 * 1.1);
  });

  it('turns critical strike chance above 100% into critical strike damage', () => {
    const { a, b, sim } = duel(champion('A', { crit: 1 }), champion('B', { hp: 1e6 }));
    const attack = () => sim.damage({ src: a, tgt: b, amount: 100, type: 'physical', kind: 'attack' }).dealt;
    expect(attack()).toBeCloseTo(140);
    a.add({ crit: 0.5 });
    expect(attack()).toBeCloseTo(100 * (1.4 + 0.5 * RULES.critOverflow));
  });

  it('lets abilities critically strike only with Precision, and rewards more of it', () => {
    const { a, b } = duel(champion('A', { crit: 1 }), champion('B', { hp: 1e6 }));
    expect(hit(a, b, 100)).toBeCloseTo(100);
    a.precision = 1;
    expect(hit(a, b, 100)).toBeCloseTo(140);
    a.precision = 2;
    expect(hit(a, b, 100)).toBeCloseTo(150);
  });

  it('is absorbed by shields, the one that expires first goes first', () => {
    const { a, b, sim } = duel(undefined, champion('B', { hp: 1000 }));
    sim.shield(b, b, 100, 9, 'late');
    sim.shield(b, b, 50, 3, 'soon');
    hit(a, b, 80);
    expect(b.shields.map((s) => [s.by, Math.round(s.amount)])).toEqual([['late', 70]]);
    expect(b.hp).toBe(1000);
    hit(a, b, 100);
    expect(b.hp).toBeCloseTo(970);
  });

  it('from anyone but the current target is reduced for Assassins', () => {
    const assassin = champion('B', { hp: 1e6 }, { role: { cls: 'Assassin', dmg: 'Attack', resource: 'Mana' } });
    const { a, b } = duel(undefined, assassin);
    b.target = a;
    expect(hit(a, b, 100)).toBeCloseTo(100);
    b.target = null;
    expect(hit(a, b, 100)).toBeCloseTo(85);
  });

  it('does nothing to untargetable or invulnerable champions', () => {
    const { a, b, sim } = duel();
    b.setStatus('invulnerable', 1, 5, b);
    expect(hit(a, b, 100, 'true')).toBe(0);
    sim.vanish(b, 2);
    expect(hit(a, b, 100)).toBe(0);
    expect(b.hp).toBe(1000);
  });

  it('heals the attacker with Omnivamp', () => {
    const { a, b } = duel(undefined, champion('B', { hp: 1e6 }));
    a.add({ vamp: 0.25 });
    a.hp = 100;
    hit(a, b, 400);
    expect(a.hp).toBeCloseTo(200);
  });
});

describe('attributes', () => {
  it('adds percentages of the same kind and applies multipliers of bonuses last', () => {
    const { a } = duel();
    a.add({ ad: 0.2, hp: 200, hpPct: 0.1 });
    a.add({ ad: 0.3, hpPct: 0.1 });
    expect(a.ad).toBeCloseTo(150);
    expect(a.maxHp).toBeCloseTo(1200 * 1.2);
    a.add({ adMul: 0.5 });
    expect(a.ad).toBeCloseTo(175);
  });

  it('limits attack speed', () => {
    const { a } = duel();
    a.add({ as: 50 });
    expect(a.as).toBe(RULES.maxAttackSpeed);
  });

  it('stacks buffs up to their maximum and drops them on time', () => {
    const { a, sim, until } = duel(champion('A', { ad: 1 }), champion('B', { hp: 1e6, ad: 1 }));
    for (let i = 0; i < 5; i++) a.buff('x', { as: 0.1, max: 3, time: 1 });
    expect(a.buffStacks('x')).toBe(3);
    expect(a.as).toBeCloseTo(1.3);
    sim.start();
    until(0.9);
    expect(a.as).toBeCloseTo(1.3);
    until(1.2);
    expect(a.as).toBeCloseTo(1);
  });

  it('converts attributes after every other continuous bonus, whatever was added first', () => {
    const { a } = duel();
    a.addLive((u) => ({ ap: u.adRatio - 1 }), 2);
    a.addLive(() => ({ ad: 0.5 }));
    expect(a.adRatio).toBeCloseTo(1.5);
    expect(a.ap).toBeCloseTo(1.5);
  });

  it('raises current health together with maximum health', () => {
    const { a, sim } = duel();
    sim.start();
    a.hp = 400;
    a.buff('hp', { hp: 300 });
    expect(a.hp).toBeCloseTo(700);
    a.unbuff('hp');
    expect(a.hp).toBeCloseTo(700);
    expect(a.maxHp).toBeCloseTo(1000);
  });
});

describe('healing', () => {
  it('is cut by Wound and never exceeds maximum health', () => {
    const { a, b, sim } = duel();
    a.hp = 100;
    sim.debuff(b, a, 'wound', 0.33, 5);
    expect(sim.heal(null, a, 100)).toBeCloseTo(67);
    expect(sim.heal(null, a, 5000)).toBeCloseTo(1000 - 167);
  });

  it('adds up Wound and the bonus to healing received, but shields ignore Wound', () => {
    const { a, b, sim } = duel();
    a.hp = 100;
    a.add({ received: 0.2 });
    sim.debuff(b, a, 'wound', 0.33, 5);
    expect(sim.heal(null, a, 100)).toBeCloseTo(87);
    expect(sim.shield(null, a, 100)).toBeCloseTo(120);
  });

  it('gets weaker in overtime', () => {
    const { a, sim } = duel();
    a.hp = 1;
    sim.overtimeStacks = 3;
    expect(sim.heal(null, a, 100)).toBeCloseTo(70);
    sim.overtimeStacks = 15;
    expect(sim.heal(null, a, 100)).toBeCloseTo(100 * (1 - RULES.overtime.antiHealCap));
  });

  it('is outpaced by Burn, which takes a share of maximum health every second', () => {
    const still: Kit = {};
    const x = arena();
    const a = x.put(0, champion('A', { ad: 0.001 }), 7, 0, still);
    const b = x.put(1, champion('B', { hp: 2000, armor: 200, ad: 0.001 }), 0, 0, still);
    a.passive = b.passive = true;
    x.sim.start();
    x.sim.burn(a, b, 0.01, 0.33, 3.5);
    x.until(6);
    expect(b.hp).toBeCloseTo(2000 - 3 * 20);
  });

  it('leaves the credit for Burn to whoever applied it, not to whoever hit last', () => {
    const x = arena();
    const [a, b, c] = [1, 3, 5].map((col) => x.put(0, champion('A'), 7, col)) as [Unit, Unit, Unit];
    const tgt = x.put(1, champion('B', { hp: 2000 }), 0, 0);
    for (const u of [a, b, c, tgt]) u.passive = true;
    x.sim.start();
    x.sim.burn(a, tgt, 0.01, 0, 5.5);
    x.until(2.5);
    hit(c, tgt, 10);
    x.until(3.5);
    expect(a.tally.by.burn).toBeCloseTo(3 * 20);
    // The Burn that lasts longer takes over, a stronger one does so at once.
    x.sim.burn(b, tgt, 0.01, 0, 9);
    x.until(4.5);
    expect([a, b, c].map((u) => Math.round(u.tally.by.burn ?? 0))).toEqual([60, 20, 0]);
    x.sim.burn(c, tgt, 0.02, 0, 1.2);
    x.until(6.5);
    expect([a, b, c].map((u) => Math.round(u.tally.by.burn ?? 0))).toEqual([60, 40, 40]);
  });
});

describe('mana', () => {
  const caster = (stats = {}, cls: 'Marksman' | 'Caster' | 'Tank' = 'Marksman') =>
    champion('A', { mana: 50, ...stats }, { role: { cls, dmg: 'Attack', resource: 'Mana' } });

  it('comes from attacks, or steadily for Casters', () => {
    const wall = champion('B', { hp: 1e6, ad: 0.001 });
    const marksman = duel(caster({ mana: 1000 }), wall);
    marksman.until(5.1);
    expect(marksman.a.mana).toBeCloseTo(marksman.a.attacks * 10);
    expect(marksman.a.attacks).toBe(5);
    const mage = duel(caster({ mana: 1000 }, 'Caster'), wall);
    mage.until(5);
    expect(mage.a.mana).toBeCloseTo(mage.a.attacks * 7 + 10, 0);
  });

  it('is multiplied by every bonus to mana from all sources', () => {
    const { a, sim } = duel(caster({ mana: 1000 }));
    a.add({ manaMul: 0.2 });
    a.add({ manaMul: 0.5 });
    sim.gainMana(a, 100);
    expect(a.mana).toBeCloseTo(180);
  });

  it('comes from damage taken for Tanks, up to a limit per hit', () => {
    const { a, b } = duel(caster({ mana: 1000, armor: 100, hp: 1e6 }, 'Tank'));
    hit(b, a, 1000);
    expect(a.mana).toBeCloseTo(1000 * 0.01 + 500 * 0.03);
    a.mana = 0;
    hit(b, a, 100000);
    expect(a.mana).toBeCloseTo(RULES.damageMana.cap);
  });

  it('is spent on casting and locked until the cast ends', () => {
    let casts = 0;
    const kit: Kit = { cast: () => void casts++, time: 0.5 };
    const { a, sim, until } = duel(caster({ manaStart: 65 }), champion('B', { hp: 1e6 }), { kit });
    until(0.2);
    expect(a.casting).not.toBeNull();
    expect(a.mana).toBeCloseTo(15);
    sim.gainMana(a, 20);
    expect(a.mana).toBeCloseTo(15);
    until(0.45);
    expect(casts).toBe(1);
    sim.gainMana(a, 20);
    expect(a.mana).toBeCloseTo(15);
    until(0.6);
    sim.gainMana(a, 20);
    expect(a.mana).toBeCloseTo(35);
  });

  it('starts a cast right after the attack that fills the bar, and the next attack right after the cast', () => {
    const at: Record<string, number[]> = { attack: [], castStart: [], cast: [] };
    const kit: Kit = { windup: 0.4, time: 0.8, cast: () => {} };
    const { a, until } = duel(caster({ mana: 20 }), champion('B', { hp: 1e6, ad: 0 }), { kit });
    for (const name of ['attack', 'castStart', 'cast'] as const) a.on(name, () => at[name]!.push(a.sim.t));
    until(6);
    const [begin] = at.castStart as [number];
    expect(begin - at.attack![1]!).toBeLessThan(0.05);
    expect(at.cast![0]! - begin).toBeCloseTo(0.4, 1);
    // No second to wait for: only the cast, a tenth of a second and the windup of the attack.
    const pause = at.attack![2]! - begin - 0.8 - a.windup / a.as;
    expect(pause).toBeGreaterThan(RULES.castRecovery - 0.04);
    expect(pause).toBeLessThan(RULES.castRecovery + 0.1);
  });

  it('starts a cast as soon as the bar is full, instead of an attack that is still drawn back', () => {
    const kit: Kit = { windup: 0.2, time: 0.8, cast: () => {} };
    const { a, sim } = duel(caster({ mana: 1000 }), champion('B', { hp: 1e6, ad: 0 }), { kit });
    while (!a.windingUp) sim.step();
    sim.step();
    a.mana = 1000;
    sim.step();
    expect(a.casting).not.toBeNull();
    sim.run(sim.t + 0.7);
    expect(a.attacks).toBe(0);
  });

  it('can pay for the next cast the moment the last one ends', () => {
    const starts: number[] = [];
    const kit: Kit = {
      windup: 0.4,
      time: 0.8,
      cast(u) {
        u.mana = 50;
      },
    };
    const { a, until } = duel(caster({ manaStart: 50 }), champion('B', { hp: 1e6, ad: 0 }), { kit });
    a.on('castStart', () => starts.push(a.sim.t));
    until(4);
    expect(a.attacks).toBe(0);
    expect(starts.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeCloseTo(0.8, 1);
  });

  it('pays for what a champion does the moment a cast begins', () => {
    const log: string[] = [];
    const kit: Kit = {
      windup: 0.5,
      start: (u) => void log.push(`start ${u.casts} ${u.mana}`),
      cast: (u) => void log.push(`cast ${(u.sim.t - begin).toFixed(1)}`),
    };
    let begin = 0;
    const { a, until } = duel(caster({ manaStart: 50 }), champion('B', { hp: 1e6, ad: 0 }), { kit });
    a.on('castStart', () => {
      log.push('castStart');
      begin ||= a.sim.t;
    });
    until(0.9);
    expect(log).toEqual(['start 1 0', 'castStart', 'cast 0.5']);
  });

  it('is locked for longer by abilities that go on after the cast', () => {
    const { a, sim, until } = duel(caster({ manaStart: 50 }), champion('B', { hp: 1e6, ad: 0 }), {
      kit: { cast: () => {}, windup: 0.5, time: 1, lock: 3 },
    });
    a.noAttack = true;
    until(3.4);
    sim.gainMana(a, 20);
    expect(a.mana).toBe(0);
    until(3.7);
    sim.gainMana(a, 20);
    expect(a.mana).toBeCloseTo(20);
  });

  it('above the maximum is kept only from the gain that fills the bar', () => {
    const { a, sim } = duel(caster());
    a.mana = 40;
    sim.gainMana(a, 30);
    expect(a.mana).toBeCloseTo(70);
    sim.gainMana(a, 30);
    expect(a.mana).toBeCloseTo(70);
    a.mana = 0;
    sim.gainMana(a, 500);
    expect(a.mana).toBeCloseTo(100);
  });

  it('above the maximum is never kept from damage taken', () => {
    const { a, b } = duel(caster({ hp: 1e6 }, 'Tank'));
    a.mana = 40;
    hit(b, a, 1000);
    expect(a.mana).toBeCloseTo(50);
  });

  it('can pay for an ability that does not interrupt attacks', () => {
    const wall = champion('B', { hp: 1e6, ad: 0.001 });
    let casts = 0;
    const cast = () => void casts++;
    const run = (kit: Kit) => {
      casts = 0;
      const { a, until } = duel(caster({ mana: 20 }), wall, { kit });
      until(10.1);
      return a.attacks;
    };
    const undisturbed = run({});
    expect(run({ cast, windup: 0, time: 0 })).toBe(undisturbed);
    expect(casts).toBeGreaterThan(1);
    expect(run({ cast })).toBeLessThan(undisturbed);
  });

  it('is wasted when the champion dies from starting to cast', () => {
    let casts = 0;
    for (const time of [0, 1]) {
      const kit: Kit = { cast: () => void casts++, windup: 0, time };
      const { a, b, until } = duel(caster({ manaStart: 50 }), champion('B', { hp: 1e6 }), { kit });
      a.on('mana', () => a.sim.damage({ src: b, tgt: a, amount: 1e6, type: 'true', kind: 'proc' }));
      until(2);
      expect(a.alive).toBe(false);
    }
    expect(casts).toBe(0);
  });

  it('is not gained behind a shield from the own ability', () => {
    const { a, sim } = duel(caster({ mana: 1000 }));
    sim.shield(a, a, 100, 5);
    sim.gainMana(a, 20);
    expect(a.mana).toBe(0);
  });
});

describe('crowd control', () => {
  it('stops attacks and is shorter in overtime', () => {
    const { a, b, sim, until } = duel(undefined, champion('B', { hp: 1e6 }));
    sim.start();
    sim.cc(b, a, 'stun', 2);
    until(1.9);
    expect(a.attacks).toBe(0);
    until(2.6);
    expect(a.attacks).toBe(1);
    sim.overtimeStacks = 5;
    sim.cc(b, a, 'stun', 2);
    expect(a.statusUntil('stun') - sim.t).toBeCloseTo(1);
  });

  it('does not affect unstoppable champions', () => {
    const { a, b, sim } = duel();
    a.setStatus('unstoppable', 1, 5, a);
    expect(sim.cc(b, a, 'stun', 2)).toBe(false);
    expect(a.disabled).toBe(false);
  });

  it('delays a cast that has already started', () => {
    let at = 0;
    const kit: Kit = {
      windup: 0.5,
      cast(u) {
        at ||= u.sim.t;
      },
    };
    const x = duel(champion('A', { mana: 10, manaStart: 10 }), champion('B', { hp: 1e6 }), { kit });
    x.until(0.1);
    x.sim.cc(x.b, x.a, 'stun', 1);
    x.until(3);
    expect(at).toBeCloseTo(1.5, 1);
  });

  it('does not prolong a cast that has taken effect', () => {
    const kit: Kit = { windup: 0.2, time: 2, cast: () => {} };
    const attacks = (stun: number) => {
      const x = duel(champion('A', { mana: 500, manaStart: 500 }), champion('B', { hp: 1e6, as: 0 }), { kit });
      x.sim.start();
      x.until(1);
      x.sim.cc(x.b, x.a, 'stun', stun);
      let first = 0;
      x.a.on('attack', () => {
        first ||= x.sim.t;
      });
      x.until(5);
      return first;
    };
    expect(attacks(1)).toBeCloseTo(attacks(0), 1);
    expect(attacks(2)).toBeCloseTo(attacks(0) + 1 - RULES.castRecovery, 1);
  });

  it('makes a taunted champion attack the taunter', () => {
    const x = arena();
    const a = x.put(0, champion('A', { range: 4 }), 5, 3);
    x.put(1, champion('B', { hp: 1e6 }), 3, 3);
    const far = x.put(1, champion('C', { hp: 1e6 }), 2, 3);
    x.sim.start();
    x.until(0.2);
    expect(a.target?.def.id).toBe('B');
    x.sim.cc(far, a, 'taunt', 1);
    x.until(0.5);
    expect(a.target).toBe(far);
  });
});

describe('targeting and movement', () => {
  it('goes for the closest enemy, and for Tanks among equally close ones', () => {
    const tank = champion('T', {}, { role: { cls: 'Tank', dmg: 'Attack', resource: 'Mana' } });
    for (let seed = 1; seed < 10; seed++) {
      const x = arena({ seed });
      const a = x.put(0, champion('A', { range: 4 }), 4, 3);
      x.put(1, champion('B'), 3, 2);
      x.put(1, tank, 3, 3);
      expect(x.sim.pickTarget(a)?.def.id).toBe('T');
    }
  });

  it('goes for the enemy that takes the fewest steps to reach, not for the closest one', () => {
    for (let seed = 1; seed < 10; seed++) {
      const x = arena({ seed });
      const a = x.put(0, champion('A', { ad: 0.001 }), 5, 0);
      const wall = champion('W', { ad: 0.001 });
      const behind = x.put(1, champion('B', { ad: 0.001 }), 3, 0);
      const free = x.put(1, champion('F', { ad: 0.001 }), 4, 3);
      // Two of the own team close the direct way to the closer enemy.
      for (const cell of NEIGHBORS[behind.cell]!) {
        if (rowOf(cell) > 2 && !x.sim.grid[cell]) x.put(0, wall, rowOf(cell), colOf(cell)).passive = true;
      }
      behind.passive = free.passive = true;
      expect(distance(a.cell, behind.cell)).toBeLessThan(distance(a.cell, free.cell));
      expect(x.sim.pickTarget(a)).toBe(free);
      x.until(3);
      expect(a.target).toBe(free);
      expect(distance(a.cell, free.cell)).toBe(1);
    }
  });

  it.each([
    ['Tank', 550],
    ['Caster', 550],
    ['Fighter', 750],
    ['Assassin', 750],
  ] as const)('walks at the speed of a %s, %i units per second, until the target is in range', (cls, speed) => {
    const x = arena();
    const a = x.put(0, champion('A', { ad: 0.001 }, { role: { cls, dmg: 'Attack', resource: 'Mana' } }), 7, 3);
    const b = x.put(1, champion('B', { ad: 0.001 }), 1, 3);
    b.passive = true;
    // The first step is taken to set out.
    x.until(1 + DT);
    expect(7 - a.pos.y / (Math.sqrt(3) / 2)).toBeCloseTo(speed / HEX, 3);
    x.until(6);
    expect(a.move).toBeNull();
    expect(a.attacks).toBeGreaterThan(0);
  });

  it('loses no time between two hexes', () => {
    const x = arena();
    const a = x.put(0, champion('A'), 7, 3);
    x.put(1, champion('B'), 0, 3).passive = true;
    // Six hexes take 2.62 seconds. Rounding every hex up to whole steps would make it 2.8.
    x.until((6 * HEX) / 550 + 2 * DT);
    expect(rowOf(a.cell)).toBe(1);
    expect(a.move).toBeNull();
  });

  it('has champions with range choose a target before anybody moves', () => {
    for (let seed = 1; seed < 10; seed++) {
      const x = arena({ seed });
      const archer = x.put(0, champion('A', { range: 4, ad: 0.001 }), 7, 3);
      const near = x.put(1, champion('N', { ad: 0.001 }), 3, 3);
      // Would come closer than the other one with its first step.
      const runner = x.put(1, champion('R', { ad: 0.001 }), 2, 3);
      expect(distance(archer.cell, near.cell)).toBeLessThan(distance(archer.cell, runner.cell));
      x.until(DT);
      expect(archer.target).toBe(near);
    }
  });

  it('never puts two champions on the same hex', () => {
    const x = arena({ seed: 3 });
    for (let i = 0; i < 7; i++) {
      x.put(0, champion('A', { ad: 5 }), 7, i);
      x.put(1, champion('B', { ad: 5 }), 0, i);
    }
    x.sim.start();
    for (let t = 0; t < 400; t++) {
      x.sim.step();
      const cells = x.sim.units.filter((u) => u.alive).map((u) => u.cell);
      expect(new Set(cells).size).toBe(cells.length);
      for (const u of x.sim.units) if (u.alive) expect(x.sim.grid[u.cell]).toBe(u);
    }
  });

  it('takes one of several equally short ways by chance', () => {
    const first = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      const x = arena({ seed });
      const a = x.put(0, champion('A'), 7, 3);
      x.put(1, champion('B'), 1, 3).passive = true;
      x.until(0.1);
      first.add(a.cell);
    }
    expect([...first].sort()).toEqual([cellAt(6, 3), cellAt(6, 4)]);
  });

  it('does not depend on the order in which the board was filled', () => {
    const first = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const x = arena({ seed });
      const a = x.put(0, champion('A'), 4, 3);
      x.put(1, champion('B'), 3, 2);
      x.put(1, champion('C'), 3, 3);
      first.add(x.sim.byDistance(a.cell, x.sim.foes(a))[0]!.def.id);
    }
    expect([...first].sort()).toEqual(['B', 'C']);
  });

  it('gives a team the same chances on both halves of the arena', () => {
    const tank = champion('T', { hp: 1400, armor: 30 }, { role: { cls: 'Tank', dmg: 'Attack', resource: 'Mana' } });
    const fighter = champion('F', { hp: 1200, ad: 90, crit: 0.25 });
    const bruiser = champion('G', { hp: 1400, ad: 90, crit: 0.25 });
    const shooter = champion('S', { hp: 700, ad: 75, range: 4, crit: 0.25 });
    type Line = [UnitDef, number, number][];
    const wide: Line = [
      [tank, 0, 1],
      [tank, 0, 5],
      [fighter, 1, 3],
      [shooter, 3, 0],
      [shooter, 3, 6],
    ];
    const corner: Line = [
      [tank, 0, 4],
      [bruiser, 0, 5],
      [bruiser, 0, 6],
      [shooter, 2, 6],
      [shooter, 3, 5],
    ];
    const winsFrom = (side: 0 | 1): number => {
      let wins = 0;
      for (let seed = 1; seed <= 150; seed++) {
        const { sim } = arena({ seed });
        for (const id of [0, 1] as const) {
          for (const [def, row, col] of id === side ? wide : corner) {
            sim.addUnit(sim.teams[id], def, 1, boardCell(id, row, col), PLAIN);
          }
        }
        sim.run();
        if (sim.winner === side) wins++;
      }
      return wins;
    };
    const [bottom, top] = [winsFrom(0), winsFrom(1)];
    expect(Math.min(bottom, top)).toBeGreaterThan(45);
    expect(Math.abs(bottom - top)).toBeLessThan(25);
  });

  it('forgets champions that become untargetable', () => {
    const { a, b, sim, until } = duel(undefined, champion('B', { hp: 1e6 }));
    until(0.2);
    expect(a.target).toBe(b);
    sim.vanish(b, 1);
    until(0.6);
    expect(a.target).toBeNull();
    until(1.6);
    expect(a.target).toBe(b);
  });
});

describe('attacks', () => {
  it('follow attack speed, and projectiles need time to arrive', () => {
    const x = arena();
    const a = x.put(0, champion('A', { range: 5, ad: 10 }), 7, 3);
    const b = x.put(1, champion('B', { hp: 1e6, ad: 0.001 }), 3, 3);
    b.passive = true;
    x.sim.start();
    let landed = -1;
    b.on('attacked', () => {
      if (landed < 0) landed = x.sim.t;
    });
    x.until(10);
    expect(a.attacks).toBe(10);
    const flight = (4 * Math.sqrt(3)) / 2 / RULES.projectileSpeed;
    expect(landed).toBeCloseTo(RULES.attackDelay + RULES.attackWindup + flight, 1);
  });

  it('begin a moment after the start of the fight and after every walk', () => {
    const x = arena();
    const near = x.put(0, champion('A', { ad: 1 }), 4, 1);
    x.put(1, champion('B', { hp: 1e6, ad: 0.001 }), 3, 1).passive = true;
    const far = x.put(0, champion('C', { ad: 1 }), 7, 5);
    x.put(1, champion('D', { hp: 1e6, ad: 0.001 }), 3, 5).passive = true;
    const begun: number[] = [];
    x.sim.start();
    let stopped = 0;
    while (begun.length < 2 && x.sim.t < 5) {
      x.sim.step();
      if (far.move) stopped = x.sim.t;
      if (near.windingUp && !begun.length) begun.push(x.sim.t);
      else if (begun.length === 1 && far.windingUp) begun.push(x.sim.t - stopped);
    }
    expect(stopped).toBeGreaterThan(0.5);
    for (const wait of begun) expect(Math.abs(wait - RULES.attackDelay)).toBeLessThan(0.07);
  });

  it('can be empowered a number of times', () => {
    const { a, b, until } = duel(champion('A', { ad: 10 }), champion('B', { hp: 1e6, ad: 0.001 }));
    let done = false;
    a.empower(
      2,
      (e) => {
        e.mul = 3;
      },
      () => {
        done = true;
      },
    );
    until(4.1);
    expect(done).toBe(true);
    expect(b.maxHp - b.hp).toBeCloseTo(30 + 30 + 10 + 10);
  });
});

describe('repeated effects', () => {
  it('keep their pace when the interval ends between two steps', () => {
    const { sim } = duel(champion('A', { hp: 1e6 }), champion('B', { hp: 1e6 }));
    const times: number[] = [];
    sim.every(0.25, () => void times.push(sim.t), { times: 12 });
    sim.run(4);
    expect(times).toHaveLength(12);
    for (const [i, t] of times.entries()) {
      expect(t).toBeGreaterThan((i + 1) * 0.25 - 1e-6);
      expect(t).toBeLessThan((i + 1) * 0.25 + DT);
    }
  });

  it('can repeat several times within one step', () => {
    const { sim } = duel(champion('A', { hp: 1e6 }), champion('B', { hp: 1e6 }));
    let n = 0;
    sim.every(DT / 4, () => void n++, { times: 40 });
    sim.run(10 * DT);
    expect(n).toBe(40);
  });
});

describe('the end of a fight', () => {
  it('comes when one side has nobody left', () => {
    const { sim } = duel(champion('A', { ad: 300 }), champion('B', { hp: 500 }));
    sim.run();
    expect(sim.winner).toBe(0);
    expect(sim.teams[1].alive).toHaveLength(0);
  });

  it('is a draw after 45 seconds', () => {
    const wall = { hp: 1e7, ad: 1 };
    const { sim } = duel(champion('A', wall), champion('B', wall));
    sim.run();
    expect(sim.winner).toBe(-1);
    expect(sim.t).toBeCloseTo(RULES.endAt, 1);
    expect(sim.overtimeStacks).toBe(16);
  });

  it('credits kills and takedowns', () => {
    const x = arena();
    const a = x.put(0, champion('A'), 4, 3);
    const helper = x.put(0, champion('H'), 4, 2);
    const late = x.put(0, champion('L'), 4, 1);
    const b = x.put(1, champion('B', { hp: 100 }), 3, 3);
    const events: string[] = [];
    for (const u of [a, helper, late]) {
      u.on('kill', () => void events.push(`kill ${u.def.id}`));
      u.on('takedown', () => void events.push(`takedown ${u.def.id}`));
    }
    hit(late, b, 10);
    x.sim.t = RULES.takedownWindow + 1;
    hit(helper, b, 10);
    hit(a, b, 500);
    expect(events.sort()).toEqual(['kill A', 'takedown A', 'takedown H']);
    expect(a.tally.kills).toBe(1);
  });

  it('can be prevented by an effect that saves the champion', () => {
    const { a, b, sim } = duel();
    b.on('dying', () => {
      b.hp = 1;
      return true;
    });
    const h = sim.damage({ src: a, tgt: b, amount: 5000, type: 'true' });
    expect(h.killed).toBe(false);
    expect(b.alive).toBe(true);
    expect(b.hp).toBe(1);
  });
});
