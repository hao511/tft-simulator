import { describe, expect, it } from 'vitest';
import { boardCell, cellAt, colOf, distance, gap, MIDDLE, pointOf, rowOf } from '../src/engine/hex.ts';
import { addFight, emptySeries, fight, mergeSeries, totalDamage } from '../src/engine/results.ts';
import type { TeamSetup, UnitSetup } from '../src/engine/scenario.ts';
import { createSim } from '../src/engine/setup.ts';
import type { Sim } from '../src/engine/sim.ts';
import type { Hit, Unit } from '../src/engine/unit.ts';
import { loadPatch, manifest, placed, scenario } from './helpers.ts';

/**
 * Compares effects with the numbers printed in the game. Pinned to one patch, because the numbers
 * change with every new one. `content.test.ts` covers the patches that follow.
 */
const PATCH = '19.2b';

describe.skipIf(!manifest.versions.some((v) => v.id === PATCH))(`effects in patch ${PATCH}`, () => {
  const data = loadPatch(manifest.versions.some((v) => v.id === PATCH) ? PATCH : undefined);
  const inBand = (trait: string, n: number) =>
    data.units
      .filter((u) => u.shop && u.traits.includes(trait))
      .slice(0, n)
      .map((u) => u.id);
  const tanks = data.units.filter((u) => u.shop && u.role?.cls === 'Tank').map((u) => u.id);

  /** Starts a fight and returns the champions of the first team by their position in `own`. */
  function start(own: UnitSetup[], more: Partial<TeamSetup> = {}, foe = [placed(tanks[0]!, 0, 3)], stage = 4) {
    const s = scenario(own, foe, { stage });
    Object.assign(s.teams[0], more);
    const sim = createSim(data, s, { seed: 1 });
    sim.start();
    const units = own.map((o) => sim.units.find((u) => u.setupId === o.uid)!);
    return { sim, units, foes: sim.teams[1].units };
  }
  /** The same champion with and without something, to look at the difference. */
  const holding = (id: string, items: string[]): [without: Unit, holder: Unit] => [
    start([placed(id, 3, 3)]).units[0]!,
    start([placed(id, 3, 3, { items })]).units[0]!,
  ];
  const base = (id: string) => data.units.find((u) => u.id === id)!.stats;

  describe('items', () => {
    it("multiply Attack Damage and Ability Power with Deathblade and Rabadon's Deathcap", () => {
      const [a, b] = holding('DA_Ezreal19', ['DA_Deathblade']);
      expect(b.ad / b.base.ad).toBeCloseTo(1 + (a.adRatio - 1 + 0.6) * 1.15);
      const [c, d] = holding('DA_Ezreal19', ['DA_RabadonsDeathcap']);
      expect(d.ap).toBeCloseTo(1 + (c.ap - 1 + 0.6) * 1.15);
    });

    it("grow maximum health with Warmog's Armor", () => {
      const [a, b] = holding(tanks[1]!, ['DA_WarmogsArmor']);
      expect(b.maxHp).toBeCloseTo((a.maxHp + 550) * 1.18, 0);
      expect(b.hp).toBeCloseTo(b.maxHp, 0);
    });

    it("speed up over time with Guinsoo's Rageblade", () => {
      const own = placed('DA_Ezreal19', 3, 3, { items: ['DA_GuinsoosRageblade'] });
      const { sim, units } = start([own]);
      const before = units[0]!.bonusAs;
      sim.run(5.05);
      expect(units[0]!.bonusAs - before).toBeCloseTo(5 * 0.07);
    });

    it('shield once at half health with Bloodthirster', () => {
      const own = placed('DA_Ezreal19', 3, 3, { items: ['DA_Bloodthirster'] });
      const { sim, units, foes } = start([own]);
      const u = units[0]!;
      const vamp = u.s.vamp;
      const wound = (amount: number) => sim.damage({ src: foes[0]!, tgt: u, amount, type: 'true', kind: 'proc' });
      wound(u.maxHp * 0.45);
      expect(u.shield).toBe(0);
      wound(u.maxHp * 0.1);
      expect(u.shield).toBeCloseTo(u.maxHp * 0.25, 0);
      expect(u.s.vamp - vamp).toBeCloseTo(0.15);
      u.shields = [];
      wound(u.maxHp * 0.1);
      expect(u.shield).toBe(0);
    });

    // Health and stars were read in two broadcast games, 135 attack damage in one of them.
    it.each([
      [2, 1, 1400, 90],
      [3, 1, 1800, 90],
      [4, 2, 2400, 135],
      [5, 2, 2750, 135],
      [6, 3, 3250, 202.5],
    ])("bring a Voidspawn that grows with the stage with Zz'Rot Portal: stage %i", (stage, star, hp, ad) => {
      const spawn = (own: UnitSetup[]) =>
        start(own, {}, undefined, stage).sim.units.find((u) => u.def.id === 'SIM_Voidspawn')!;
      const alone = spawn([placed('DA_Ezreal19', 3, 3, { items: ['DA_ZZRotPortal'] })]);
      expect([alone.star, alone.maxHp, alone.ad]).toEqual([star, hp, ad]);
      // What Sett and Kayn give to the whole team reaches it as well.
      const band = spawn([
        placed('DA_Ezreal19', 3, 3, { items: ['DA_ZZRotPortal'] }),
        placed('DA_Sett19', 0, 0),
        placed('DA_Kayn19', 0, 1),
      ]);
      expect(band.maxHp - alone.maxHp).toBeCloseTo(75);
      expect(band.ad / alone.ad).toBeCloseTo(1.07);
    });

    it('give abilities critical strikes with Infinity Edge', () => {
      const [a, b] = holding('DA_Ezreal19', ['DA_InfinityEdge']);
      expect(a.precision).toBe(0);
      expect(b.precision).toBe(1);
      expect(b.critChance - a.critChance).toBeCloseTo(0.35);
      const [, c] = holding('DA_Ezreal19', ['DA_InfinityEdge', 'DA_InfinityEdge']);
      const excess = (c.critChance - 1) * 0.5;
      expect(excess).toBeGreaterThan(0);
      expect(c.critMultiplier).toBeCloseTo(b.critMultiplier + 0.1 + excess);
    });

    it("draw random items for Thief's Gloves unless they are given", () => {
      const own = placed('DA_Ezreal19', 3, 3, { items: ['DA_ThiefsGloves'] });
      const drawn = start([own]).units[0]!.items;
      expect(drawn).toHaveLength(3);
      expect(start([own]).units[0]!.items).toEqual(drawn);
      const known = { ...own, items: ['DA_ThiefsGloves', 'DA_Deathblade', 'DA_LastWhisper'] };
      expect(start([known]).units[0]!.items).toEqual(known.items);
    });

    it('grant a trait with an emblem', () => {
      const { units } = start([placed('DA_Ezreal19', 3, 3, { items: ['DA_Bodyguard19_Emblem'] })]);
      expect(units[0]!.traits.has('DA_Bodyguard19')).toBe(true);
    });
  });

  describe('champions', () => {
    it('Sona turns Attack Damage into Ability Power, also when an item gives both', () => {
      const [without, holder] = holding('DA_Sona19', ['DA_HandOfJustice']);
      // Hand of Justice gives 18% of each, twice that above half health.
      expect(holder.adRatio - without.adRatio).toBeCloseTo(0.36);
      expect(holder.ap - without.ap).toBeCloseTo(0.36 + 0.36);
    });

    it.each([
      ['', 30],
      ['DA_Sona19_KDA', 22],
    ])('Sona plays for mana every three seconds, featuring "%s"', (variant, mana) => {
      const { sim, units } = start([placed('DA_Sona19', 3, 3, { params: { variant } })]);
      const sona = units[0]!;
      sim.run(2.95);
      const before = sona.mana;
      sim.run(3.05);
      // Her regeneration in the tenth of a second between the two looks is far below 1.
      expect(Math.round(sona.mana - before)).toBe(mana);
    });

    it("every third smack of Renekton's hero version counts as an attack", () => {
      const augments = ['DA_Renekton19_HeroAugment'];
      const { sim, units } = start([placed('DA_Renekton19', 0, 3)], { augments }, [placed('DA_TrainingDummy', 0, 3)]);
      const renekton = units[0]!;
      renekton.noAttack = true;
      const attacks: number[] = [];
      let smacks = 0;
      // He starts with full mana, so the first cast comes right after his dive.
      renekton.on('cast', () => {
        smacks = 0;
      });
      renekton.on('dealt', (h) => {
        if (h.by === 'ability') smacks++;
      });
      renekton.on('attack', () => void attacks.push(smacks));
      sim.run(3);
      expect(renekton.casts).toBe(1);
      expect(smacks).toBe(6);
      expect(attacks).toEqual([3, 6]);
    });

    // The beats of the clip that Riot published for the Pentakill trait.
    it.each([false, true])("Yorick's solo keeps its beats, stunned: %s", (stunned) => {
      const own = placed('DA_Yorick19', 0, 3);
      const { sim, units, foes } = start([own], {}, [placed('DA_TrainingDummy', 0, 3)]);
      const yorick = units[0]!;
      let from = 0;
      const hurt: { at: number; amount: number }[] = [];
      const healed: { at: number; amount: number }[] = [];
      yorick.on('cast', () => {
        from ||= sim.t;
      });
      foes[0]!.on('taken', (h) => {
        if (h.by === 'ability') hurt.push({ at: sim.t, amount: h.amount });
      });
      yorick.on('healed', (amount) => void healed.push({ at: sim.t, amount }));
      yorick.hp = 1;
      sim.gainMana(yorick, 100);
      sim.run(1);
      if (stunned) sim.cc(foes[0]!, yorick, 'stun', 1.5);
      sim.run(4);
      const beats = (list: { at: number }[]) => list.map((x) => Math.round((x.at - from) * 10) / 10);
      expect(beats(hurt)).toEqual([0, 0.3, 0.5, 0.8, 1, 1.3, 1.5, 1.8, 2, 2.3]);
      expect(hurt.map((x) => x.amount)).toEqual([...Array(9).fill(40 * 0.25), 150]);
      expect(foes[0]!.has('slow')).toBe(true);
      expect(beats(healed)).toEqual([0, 0.5, 1, 1.5, 2]);
      const total = 565 + 0.08 * yorick.maxHp;
      expect(healed.map((x) => x.amount / total)).toEqual([0.4, 0.15, 0.15, 0.15, 0.15].map((x) => expect.closeTo(x)));
    });

    /** A board with `n` Pentakill champions in the back rows. */
    const band = (n: number) => inBand('DA_Pentakill19', n).map((c, i) => placed(c, 3 - Math.floor(i / 7), i % 7));
    const slay = (sim: Sim, x: Unit, src: Unit | null = null) => {
      sim.damage({ src, tgt: x, amount: x.hp * 9, type: 'true', kind: 'dot' });
      sim.run(sim.t + 0.1);
    };
    const raised = (sim: Sim, team = 0) => sim.units.filter((u) => u.summon && u.team.id === team);

    // The hexes of 16 leaps, the marks at the health bars and the distance of their lines in broadcasts.
    it.each([
      [3, 4, 'DA_19_Pentakill_Ghoul', cellAt(4, 3), 1, 500, 25],
      [5, 5, 'DA_19_Pentakill_Ghoul', cellAt(4, 3), 2, 650, 37.5],
      [7, 5, 'DA_19_Pentakill_Maiden', cellAt(0, 6), 3, 2500, 140],
    ])('with %i Pentakill in stage %i the first victim brings %s', (n, stage, id, cell, star, hp, ad) => {
      const [back, front] = [placed('DA_TrainingDummy', 3, 0), placed('DA_TrainingDummy', 0, 3)];
      const { sim, foes } = start(band(n), {}, [back, front], stage);
      const [victim, other] = [back, front].map((d) => foes.find((u) => u.setupId === d.uid)!);
      expect([victim!.cell, other!.cell]).toEqual([cellAt(0, 6), cellAt(3, 3)]);
      slay(sim, victim!);
      const [u] = raised(sim);
      expect([u!.def.id, u!.cell, u!.star, u!.maxHp, u!.ad]).toEqual([id, cell, star, hp, ad]);
      // A ghoul fights as soon as it has landed. From then on its 200% attack speed wears off.
      sim.run(0.5);
      expect(u!.attacks).toBe(0);
      if (n > 5) return;
      sim.run(1.55);
      expect(u!.attacks).toBe(3);
      expect(u!.bonusAs).toBeCloseTo(1.5, 1);
    });

    it('raises a ghoul from a ghoul of the enemy', () => {
      const foe = band(3);
      const { sim, units } = start(band(3), {}, foe);
      slay(sim, units[0]!);
      const [ghoul] = raised(sim, 1);
      expect(raised(sim)).toHaveLength(0);
      slay(sim, ghoul!);
      expect(raised(sim).map((u) => u.def.id)).toEqual(['DA_19_Pentakill_Ghoul']);
    });

    it('brings the Iron Maiden back where the fifth victim died', () => {
      const foe = [0, 1, 2, 3, 4, 5, 6].map((i) => placed('DA_TrainingDummy', 3, i));
      const { sim, units, foes } = start(band(7), {}, foe);
      slay(sim, foes[0]!, units[0]);
      const maiden = raised(sim)[0]!;
      sim.kill(maiden);
      for (const x of foes.slice(1, 5)) slay(sim, x, units[0]);
      expect(maiden.alive).toBe(false);
      const spot = foes[5]!.cell;
      slay(sim, foes[5]!, units[0]);
      expect([maiden.alive, maiden.cell]).toEqual([true, spot]);
    });

    // The numbers of the next three were read from a broadcast of this patch.
    const dummies = (...cols: number[]) => cols.map((c) => placed('DA_TrainingDummy', 0, c));
    /** Everything the ability of a champion does during its first cast. */
    function firstCast(own: UnitSetup, foe: UnitSetup[], time: number) {
      const { sim, units, foes } = start([own], {}, foe);
      const u = units[0]!;
      const hits: { at: number; amount: number; foe: number }[] = [];
      let from = 0;
      u.on('cast', () => {
        from ||= sim.t;
        u.noAttack = true;
      });
      foes.forEach((x, i) => {
        x.on('taken', (h) => {
          if (h.by === 'ability') hits.push({ at: sim.t - from, amount: h.amount * h.mul, foe: i });
        });
      });
      const max = u.maxMana;
      sim.gainMana(u, max);
      while (!from) sim.step();
      sim.run(from + time);
      return { sim, u, hits };
    }

    it('Seraphine plays 30 notes, and two volleys of bonus notes once she is a Rising Star', () => {
      const { u, hits } = firstCast(placed('DA_Seraphine19_Indie', 3, 3, { star: 3 }), dummies(1, 3, 4, 6), 4);
      const hitBy = (size: number) => hits.filter((h) => Math.abs(h.amount / size - 1) < 0.01).map((h) => h.foe);
      const notes = hitBy(u.calc('MagicDamageCalc1') / 30);
      expect(notes).toHaveLength(30);
      expect(new Set(notes).size).toBe(1);
      // Both volleys go to the same three enemies.
      const bonus = hitBy(u.calc('MagicDamageCalc2'));
      expect(bonus).toHaveLength(u.calc('GenericCalc1'));
      expect(new Set(bonus).size).toBe(u.calc('GenericCalc1') / 2);
      const indie = firstCast(placed('DA_Seraphine19_Indie', 3, 3, { star: 2 }), dummies(1, 3, 4, 6), 4);
      expect(indie.hits).toHaveLength(30);
    });

    it('Thresh drains three of the enemies around him for three seconds, not always the closest ones', () => {
      const drained = (seed: number) => {
        const foes = [2, 3, 4, 5].map((col) => placed(tanks[0]!, 0, col));
        const sim = createSim(data, scenario([placed('DA_Thresh19', 0, 3)], foes, { stage: 4 }), { seed });
        sim.start();
        const u = sim.teams[0].units[0]!;
        const list = sim.teams[1].units;
        u.mana = u.maxMana;
        const full = list.map((x) => x.maxHp);
        sim.run(0.45);
        expect(list.map((x) => x.maxHp)).toEqual(full);
        sim.run(5);
        const lost = list.map((x, i) => full[i]! - x.maxHp);
        const each = u.calc('MagicDamageCalc1');
        expect(lost.filter((n) => Math.abs(n - each) < 1)).toHaveLength(3);
        return lost.findIndex((n) => n < 1);
      };
      expect(new Set(Array.from({ length: 12 }, (_, i) => drained(i + 1))).size).toBeGreaterThan(1);
    });

    it('Thresh heals at once, then takes maximum health in twelve parts that his Damage Amp raises', () => {
      const { sim, units, foes } = start([placed('DA_Thresh19', 0, 3)], {}, dummies(2, 3, 4));
      const u = units[0]!;
      for (const x of [u, ...foes]) x.noAttack = true;
      u.add({ amp: 0.4, hpPct: 0.5 });
      u.hp = 100;
      u.mana = u.maxMana;
      sim.run(0.1);
      expect(u.hp).toBeCloseTo(100 + u.calc('HealthCalc1'));
      const before = [u, ...foes].map((x) => x.maxHp);
      const each = u.calc('MagicDamageCalc1') * 1.4;
      const parts = [0.5, 0.6, 1.1, 3.2, 4].map((t) => {
        sim.run(t);
        return Math.round((12 * u.tally.true) / (3 * each));
      });
      expect(parts).toEqual([0, 1, 3, 11, 12]);
      expect(u.tally.true).toBeCloseTo(3 * each);
      // He gains exactly what they lose, also with a bonus of 50% maximum health.
      const change = [u, ...foes].map((x, i) => x.maxHp - before[i]!);
      for (const [i, n] of [3 * each, -each, -each, -each].entries()) expect(change[i]).toBeCloseTo(n);
    });

    it("Vayne's true damage grows with Damage Amp and critical strikes, as in a recording", () => {
      // 146, and 205 as a critical strike, on a tank with about 4,510 health: 2.5% of it, raised by Giant Slayer.
      const own = placed('DA_Vayne19', 3, 3, { items: ['DA_InfinityEdge', 'DA_GiantSlayer'] });
      const { sim, units, foes } = start([own], {}, [placed(tanks[0]!, 0, 3, { star: 3 })]);
      const seen = new Set<number>();
      units[0]!.on('dealt', (h) => {
        if (h.type === 'true') seen.add(Math.floor((h.dealt / h.tgt.maxHp) * 4510));
      });
      foes[0]!.noAttack = true;
      foes[0]!.addLive(() => ({ dur: 0.9 }));
      sim.run(25);
      expect([...seen].sort((x, y) => x - y)).toEqual([146, 205]);
    });

    it('Lulu grows the ally with the most health, and herself when nobody else is left', () => {
      const own = [placed('DA_Lulu19', 3, 3), placed('DA_Leona19', 0, 1), placed('DA_Annie19', 0, 5, { star: 3 })];
      const { sim, units, foes } = start(own, {}, dummies(4, 5));
      const [lulu, small, big] = units as [Unit, Unit, Unit];
      for (const x of [...units, ...foes]) x.noAttack = true;
      small.hp = 1;
      const grown = () => {
        const before = units.map((x) => x.maxHp);
        // Every second cast is Wild Growth.
        for (let i = 0; i < 2; i++) {
          sim.gainMana(lulu, lulu.maxMana);
          sim.run(sim.t + 1.2);
        }
        return units.filter((x, i) => x.maxHp > before[i]! + 1);
      };
      expect(grown()).toEqual([big]);
      // The enemies next to it are hurt once per second for five seconds.
      sim.run(sim.t + 6);
      const near = foes.filter((x) => distance(x.cell, big.cell) === 1).length;
      expect(near).toBeGreaterThan(0);
      expect(lulu.tally.magic).toBeCloseTo((5 * near * lulu.calc('MagicDamageCalc2') * 100) / (100 + foes[0]!.mr));
      sim.kill(small);
      sim.kill(big);
      expect(grown()).toEqual([lulu]);
    });

    it('the field of Nasus splits five seconds into eleven parts, the first one at once', () => {
      const { u, hits } = firstCast(placed('DA_Nasus19', 0, 3), dummies(3), 6);
      expect(hits.map((h) => Math.round((h.at - hits[0]!.at) * 10) / 10)).toEqual(
        Array.from({ length: 11 }, (_, i) => i / 2),
      );
      expect(hits.reduce((sum, h) => sum + h.amount, 0)).toBeCloseTo(5 * u.calc('MagicDamageCalc1'));
    });

    it('the field of Nasus opens a second after the start of the cast and moves with him', () => {
      const foes = [placed('DA_TrainingDummy', 0, 3), placed('DA_TrainingDummy', 3, 3)];
      const { sim, units, foes: list } = start([placed('DA_Nasus19', 0, 3)], {}, foes);
      const u = units[0]!;
      for (const x of list) x.noAttack = true;
      let begin = -1;
      const at: number[][] = [[], []];
      u.on('castStart', () => {
        if (begin < 0) begin = sim.t;
      });
      list.forEach((x, i) => {
        x.on('taken', (h) => void (h.by === 'ability' && at[i]!.push(sim.t - begin)));
      });
      sim.gainMana(u, u.maxMana);
      while (at[0]!.length < 3) sim.step();
      expect(at[0]![0]).toBeCloseTo(1, 1);
      expect(at[1]).toEqual([]);
      sim.teleport(u, boardCell(1, 2, 3));
      sim.run(begin + 6.2);
      expect(at[1]).toHaveLength(8);
    });

    it('the wave of Bard hits three times and loses 30% of what is left with every enemy it passes', () => {
      const spots = [
        [0, 3],
        [1, 3],
        [1, 2],
        [2, 3],
        [2, 2],
      ] as const;
      const foes = spots.map(([row, col]) => placed('DA_TrainingDummy', row, col));
      const { u, hits } = firstCast(placed('DA_Bard19', 0, 3), foes, 4);
      const full = u.calc('MagicDamageCalc1');
      const shares = new Map<number, number[]>();
      for (const h of hits) shares.set(h.foe, [...(shares.get(h.foe) ?? []), (3 * h.amount) / full]);
      const expected = [1, 0.7, 0.49, 0.343, 0.25].map((share) => Array(3).fill(expect.closeTo(share)));
      expect([...shares.values()].sort((x, y) => y[0]! - x[0]!)).toEqual(expected);
    });

    it('the wave of Bard ignores his target and goes where it hits the most enemies', () => {
      const group = [
        [0, 1],
        [1, 1],
        [1, 0],
        [2, 0],
      ] as const;
      const foes = [[0, 5] as const, ...group].map(([row, col]) => placed('DA_TrainingDummy', row, col));
      const { sim, u, hits } = firstCast(placed('DA_Bard19', 0, 3), foes, 4);
      expect(u.target).toBe(sim.teams[1].units[0]);
      expect([...new Set(hits.map((h) => h.foe))].sort()).toEqual([1, 2, 3, 4]);
    });

    it("the vortex of Draven's record sticks to its target and moves on when it dies", () => {
      const { sim, units, foes } = start([placed('DA_Draven19', 3, 3)], {}, dummies(3, 0));
      const u = units[0]!;
      const pulses: { at: number; amount: number; foe: number }[] = [];
      foes.forEach((x, i) => {
        x.on('taken', (h) => {
          if (h.lingering) pulses.push({ at: sim.t, amount: h.amount, foe: i });
        });
      });
      u.on('cast', () => {
        u.noAttack = true;
      });
      sim.gainMana(u, u.maxMana);
      while (pulses.length < 2) sim.step();
      sim.teleport(foes[0]!, boardCell(1, 3, 3));
      while (pulses.length < 4) sim.step();
      sim.execute(null, foes[0]!, 'test');
      sim.run(sim.t + 3);
      expect(pulses.map((p) => p.foe)).toEqual([0, 0, 0, 0, 1, 1]);
      expect(pulses.map((p) => p.at - pulses[0]!.at)).toEqual([0, 0.5, 1, 1.5, 2, 2.5].map((t) => expect.closeTo(t)));
      expect(pulses.map((p) => (2 * p.amount) / u.calc('PhysicalDamageCalc2'))).toEqual(Array(6).fill(1));
    });

    it("a ricochet of Draven's record leaves a vortex for its share of the damage, the pulses do not ricochet", () => {
      const own = [placed('DA_Draven19', 3, 3), placed('DA_Gnar19', 3, 6)];
      const { sim, units, foes } = start(own, {}, dummies(3, 0));
      const [u, other] = units as [Unit, Unit];
      other.noAttack = true;
      u.on('cast', () => {
        u.noAttack = true;
      });
      const hits = foes.map((x) => {
        const list: Hit[] = [];
        x.on('taken', (h) => void (h.src === u && list.push(h)));
        return list;
      });
      sim.gainMana(u, u.maxMana);
      sim.run(6);
      const full = u.calc('PhysicalDamageCalc2') / 2;
      const pulses = hits.map((list) => list.filter((h) => h.lingering).map((h) => h.amount / full));
      expect(pulses).toEqual([Array(6).fill(1), Array(6).fill(expect.closeTo(0.22))]);
      const shares = hits[1]!.filter((h) => h.by === 'DA_Trickshot19').map((h) => h.amount / full);
      expect(shares).not.toContainEqual(expect.closeTo(0.22));
    });

    it('the ball of Miss Fortune comes back from the edge of the board until it has hit twelve times', () => {
      const { u, hits } = firstCast(placed('DA_MissFortune19', 3, 3), dummies(2, 3, 4), 25);
      const full = u.calc('PhysicalDamageCalc1');
      expect(hits.map((h) => h.amount / full)).toEqual(
        Array.from({ length: 12 }, (_, i) => expect.closeTo(Math.max(0.2, 0.7 ** i))),
      );
      // About one hit per second. In the broadcast it took 0.9 to 1.1 seconds from one hit to the next.
      const pace = (hits.at(-1)!.at - hits[0]!.at) / 11;
      expect(pace).toBeGreaterThan(0.6);
      expect(pace).toBeLessThan(1.6);
    });
  });

  /** Seconds from the start of a cast until mana from outside counts again. */
  const locked = (id: string) => {
    const { sim, units } = start([placed(id, 0, 3)], {}, [placed('DA_TrainingDummy', 0, 3)]);
    const u = units[0]!;
    let from = -1;
    u.on('castStart', () => {
      if (from < 0) from = sim.t;
    });
    u.noAttack = true;
    u.mana = u.maxMana;
    for (;;) {
      sim.step();
      if (from < 0) continue;
      const before = u.mana;
      sim.gainMana(u, 0.01);
      if (u.mana > before) return sim.t - from;
      if (sim.t > 20) return Number.POSITIVE_INFINITY;
    }
  };

  // Read off the mana bars in broadcasts of this patch, most of them on at least three casts.
  it.each([
    ['DA_Elise19', 1.05],
    ['DA_19_Ahri', 1],
    ['DA_MissFortune19', 1.05],
    ['DA_Yasuo19', 0.7],
    ['DA_Gragas19', 5],
    ['DA_Kobuko19', 8.25],
    ['DA_DrMundo19', 5.25],
    ['DA_Malzahar19', 2.5],
    ['DA_Katarina19', 1.05],
    ['DA_Kayn19', 1.05],
    ['DA_Lillia19', 1.55],
    ['DA_Ziggs19', 0.8],
    ['DA_Ezreal19', 1.2],
    ['DA_Illaoi19', 1.2],
    ['DA_Jax19', 0.57],
    ['DA_Lucian19', 1.05],
    ['DA_Lux19', 1.6],
    ['DA_Seraphine19_Indie', 2.7],
    ['DA_Senna19', 1.05],
    ['DA_Bard19', 0.9],
    ['DA_Draven19', 1.7],
    ['DA_Ekko19', 1.15],
    ['DA_Swain19', 1.5],
    ['DA_Syndra19', 2],
    ['DA_Alune19', 1.35],
    ['DA_Aurora19', 2.05],
    ['DA_Mel19', 2.1],
    ['DA_Locke19', 1.85],
    ['DA_Thresh19', 3.7],
    ['DA_Yorick19', 2.71],
    ['DA_Yuumi19', 1],
    ['DA_Zac19', 3.3],
    ['DA_Nasus19', 5.95],
    ['DA_Aphelios19', 7.2],
    ['DA_Gwen19', 1.7],
    ['DA_Pyke19', 0.65],
    ['DA_Taliyah19', 1.95],
    ['DA_Vladimir19', 0.95],
    ['DA_Zeri19', 3.1],
  ])('the mana of %s stands still for %f seconds from the start of a cast', (id, time) => {
    expect(Math.abs(locked(id) - time)).toBeLessThan(0.06);
  });

  it('the third cast of Yasuo takes twice as long as the first two', () => {
    const { sim, units } = start([placed('DA_Yasuo19', 0, 3)], {}, [placed('DA_TrainingDummy', 0, 3, { star: 3 })]);
    const u = units[0]!;
    const from: number[] = [];
    u.noAttack = true;
    u.on('castStart', () => void from.push(sim.t));
    while (from.length < 4 && sim.t < 20) {
      sim.step();
      sim.gainMana(u, u.maxMana);
    }
    const took = from.slice(1).map((t, i) => t - from[i]!);
    for (const [i, time] of [0.7, 0.7, 1.45].entries()) expect(Math.abs(took[i]! - time)).toBeLessThan(0.08);
  });

  /** Seconds from the start of the first cast until each moment at which the ability deals damage, heals or shields. */
  const moments = (id: string, kind: 'damage' | 'help', foes = 1) => {
    const near = base(id).range <= 2;
    const dummies = [3, 2, 4, 1, 5].slice(0, foes).map((c) => placed('DA_TrainingDummy', 0, c, { star: 3 }));
    const { sim, units } = start([placed(id, near ? 0 : 3, 3)], {}, dummies);
    const u = units[0]!;
    u.noAttack = true;
    u.mana = u.maxMana;
    u.hp *= 0.6;
    let begin = -1;
    const at = new Set<number>();
    const note = () => begin >= 0 && at.add(Math.round((sim.t - begin) * 100) / 100);
    u.on('castStart', () => {
      if (begin < 0) begin = sim.t;
    });
    if (kind === 'damage') u.on('dealt', (h) => h.by === 'ability' && note());
    let health = u.hp + u.shield;
    while (begin < 0 || sim.t < begin + 4) {
      sim.step();
      if (kind === 'help' && u.hp + u.shield > health + 40) note();
      health = u.hp + u.shield;
      u.mana = Math.min(u.mana, 1);
    }
    return [...at];
  };

  // What the pictures of the same broadcasts show, at least two casts each.
  it.each([
    ['DA_Katarina19', [0.25, 0.9]],
    ['DA_Kayn19', [0.35]],
    ['DA_Camille19', [0.55]],
    ['DA_Lillia19', [0.85]],
    ['DA_Illaoi19', [0.8]],
    ['DA_Jax19', [0.45]],
    ['DA_Karthus19', [1.15]],
    ['DA_Senna19', [0.3]],
    ['DA_Viego19', [1.05]],
    ['DA_Alistar19', [0.65]],
    ['DA_Yasuo19', [0.2]],
    ['DA_Gwen19', [1.55]],
    ['DA_Pyke19', [0.48]],
    ['DA_Rell19', [0.52, 1.52, 2.52, 3.52]],
    ['DA_Vladimir19', [0.15]],
  ])('the ability of %s strikes %j seconds after the start of the cast', (id, times) => {
    const hits = moments(id, 'damage');
    for (const [i, time] of times.entries()) expect(Math.abs(hits[i]! - time)).toBeLessThan(0.06);
    if (times.length > 1) expect(hits).toHaveLength(times.length);
  });

  it.each([
    'DA_Lillia19',
    'DA_Annie19',
    'DA_Illaoi19',
    'DA_Braum19',
    'DA_Galio19',
    'DA_Alistar19',
    'DA_Garen19',
    'DA_Leona19',
  ])('%s heals or shields the moment the cast begins', (id) => {
    expect(moments(id, 'help')[0]).toBeLessThan(0.05);
  });

  it.each([
    ['DA_Gragas19', 0, 0.25, 20],
    ['DA_Kobuko19', 0.25, 1, 8],
    ['DA_DrMundo19', 0.25, 1, 6],
  ])('%s heals for the first time after %f seconds and every %f seconds from then on', (id, first, tick, n) => {
    const { sim, units } = start([placed(id, 0, 3)]);
    const u = units[0]!;
    u.mana = u.maxMana;
    let begin = -1;
    u.on('castStart', () => {
      if (begin < 0) begin = sim.t;
    });
    const at: number[] = [];
    u.on('healed', () => {
      if (begin >= 0) at.push(sim.t - begin);
    });
    while (begin < 0 || sim.t < begin + 9) {
      sim.step();
      u.hp = u.maxHp / 2;
      u.mana = Math.min(u.mana, 1);
    }
    expect(at).toHaveLength(n);
    for (const [i, time] of at.entries()) expect(Math.abs(time - first - i * tick)).toBeLessThan(0.08);
  });

  it('the beam of Malzahar hits nine times and explodes four times', () => {
    const { sim, units } = start([placed('DA_Malzahar19', 3, 3)], {}, [placed('DA_TrainingDummy', 0, 3, { star: 3 })]);
    const u = units[0]!;
    u.noAttack = true;
    u.mana = u.maxMana;
    let begin = -1;
    u.on('castStart', () => {
      if (begin < 0) begin = sim.t;
    });
    const hits: { at: number; raw: number }[] = [];
    u.on('dealt', (h) => {
      if (begin >= 0) hits.push({ at: sim.t - begin, raw: h.raw });
    });
    while (begin < 0 || sim.t < begin + 3) {
      sim.step();
      u.mana = Math.min(u.mana, 1);
    }
    const [beam, burst] = [u.calc('MagicDamageCalc1') / 9, u.calc('MagicDamageCalc2')];
    const times = (raw: number) => hits.filter((h) => Math.abs(h.raw - raw) < 0.01).map((h) => h.at);
    expect(times(beam)).toHaveLength(9);
    for (const [i, t] of times(beam).entries()) expect(Math.abs(t - 0.4 - i * 0.25)).toBeLessThan(0.06);
    expect(times(burst)).toHaveLength(4);
    for (const [i, t] of times(burst).entries()) expect(Math.abs(t - 0.4 - i * 0.65)).toBeLessThan(0.06);
  });

  it('every fifth cast of Vladimir drops the chandelier on the middle of the board and takes longer', () => {
    const dummies = [placed('DA_TrainingDummy', 0, 3, { star: 3 }), placed('DA_TrainingDummy', 3, 0, { star: 3 })];
    const { sim, units, foes } = start([placed('DA_Vladimir19', 0, 3)], {}, dummies);
    const u = units[0]!;
    const starts: number[] = [];
    u.on('castStart', () => starts.push(sim.t));
    const drops: { at: number; share: number; far: number }[] = [];
    u.on('dealt', (h) => {
      if (h.kind !== 'ability' || starts.length < 5) return;
      const at = sim.t - starts[4]!;
      if (at > 1) drops.push({ at, share: h.raw / u.calc('MagicDamageCalc2'), far: gap(MIDDLE, h.tgt.pos) });
    });
    while (starts.length < 5 || (sim.t < starts[4]! + 2.5 && starts.length < 6)) {
      u.mana = Math.max(u.mana, u.maxMana - 1);
      for (const x of foes) x.hp = x.maxHp;
      sim.step();
    }
    expect(drops).toHaveLength(2);
    for (const d of drops) {
      expect(Math.abs(d.at - 1.8)).toBeLessThan(0.06);
      expect(d.share).toBeCloseTo(1 - 0.1 * d.far);
    }
    expect(Math.max(...drops.map((d) => d.far))).toBeGreaterThan(3);
    const [normal, long] = [starts[4]! - starts[3]!, starts[5]! - starts[4]!];
    expect(long - normal).toBeCloseTo(0.85, 1);
  });

  it.each([
    ['DA_Lucian19', 0, 0.95],
    ['DA_Vladimir19', 0, 1.15],
    ['DA_Ziggs19', 0, 0.8],
    ['DA_Ziggs19', 1.5, 0.6],
  ])('%s with %f bonus attack speed goes on attacking %f seconds after the start of a cast', (id, as, time) => {
    const near = base(id).range <= 2;
    const { sim, units } = start([placed(id, near ? 0 : 3, 3)], {}, [placed('DA_TrainingDummy', 0, 3, { star: 3 })]);
    const u = units[0]!;
    if (as) u.add({ as });
    u.mana = u.maxMana;
    let begin = -1;
    let next = -1;
    u.on('castStart', () => {
      if (begin < 0) begin = sim.t;
    });
    u.on('attack', () => {
      if (begin >= 0 && next < 0) next = sim.t;
    });
    while (next < 0) sim.step();
    // The next attack is drawn back 0.1 s after the end of the cast.
    expect(Math.abs(next - begin - time - 0.1 - u.windup / u.as)).toBeLessThan(0.08);
  });

  it('Ezreal and Tristana fire one shot after another', () => {
    expect(moments('DA_Ezreal19', 'damage')[0]).toBeGreaterThan(0.85);
    const bombs = moments('DA_Tristana19', 'damage', 3);
    for (const i of [1, 2]) expect(Math.abs(bombs[i]! - bombs[i - 1]! - 0.57)).toBeLessThan(0.12);
  });

  it('Kayn and Lucian dash as soon as the cast begins', () => {
    for (const [id, row] of [
      ['DA_Kayn19', 0],
      ['DA_Lucian19', 1],
    ] as const) {
      const { sim, units } = start([placed(id, row, 3)], {}, [placed('DA_TrainingDummy', 0, 3)]);
      const u = units[0]!;
      u.mana = u.maxMana;
      let begin = -1;
      u.on('castStart', () => {
        if (begin < 0) begin = sim.t;
      });
      while (begin < 0) sim.step();
      sim.step();
      expect(u.move?.dash).toBe(true);
    }
  });

  /** The first cast of a Qiyana in the front row: whom it hits, when, for how much, and if she dashed before. */
  const wave = (foes: UnitSetup[], early?: (sim: Sim, foes: Unit[]) => void) => {
    const { sim, units, foes: enemies } = start([placed('DA_Qiyana19', 0, 3)], {}, foes);
    const qiyana = units[0]!;
    qiyana.mana = qiyana.maxMana;
    const from = qiyana.cell;
    const hits = new Map<Unit, { time: number; raw: number }>();
    let begin = -1;
    let dashed = false;
    qiyana.on('castStart', () => {
      if (begin >= 0) return;
      begin = sim.t;
      sim.after(0.1, () => {
        dashed = qiyana.cell !== from;
        early?.(sim, enemies);
      });
    });
    qiyana.on('dealt', (h) => {
      if (h.by === 'ability' && !hits.has(h.tgt)) hits.set(h.tgt, { time: sim.t - begin, raw: h.raw });
    });
    while (begin < 0 || sim.t < begin + 1.5) sim.step();
    return { hits, enemies, dashed };
  };

  it('the blast of Aurora hits enemies one hex beside its middle, and she fires it from the last row', () => {
    const dummies = [2, 3, 4].map((col) => placed('DA_TrainingDummy', 0, col, { star: 3 }));
    const { sim, units } = start([placed('DA_Aurora19', 2, 3)], {}, dummies);
    const u = units[0]!;
    const hits = new Map<Unit, { raw: number; from: number }>();
    u.on('dealt', (h) => {
      if (h.by === 'ability' && !hits.has(h.tgt)) hits.set(h.tgt, { raw: h.raw, from: rowOf(u.cell) });
    });
    u.mana = u.maxMana;
    sim.run(2);
    expect([...hits.values()].map((h) => h.from)).toEqual([7, 7, 7]);
    const raws = [...hits.values()].map((h) => h.raw / u.calc('MagicDamageCalc2')).sort((x, y) => x - y);
    expect(raws[0]).toBeLessThan(0.5);
    expect(raws[1]).toBeCloseTo(1, 5);
  });

  it("Garen's wave hits enemies one hex beside its middle, one after another", () => {
    // Behind the target stand two enemies one hex beside the middle of the wave, and one almost two hexes beside it.
    const behind = [3, 1, 4].map((col) => placed('DA_TrainingDummy', 1, col, { star: 3 }));
    const { sim, units, foes } = start([placed('DA_Garen19', 0, 3)], {}, [placed('DA_TrainingDummy', 0, 3), ...behind]);
    const u = units[0]!;
    const hits = new Map<Unit, number>();
    let begin = 0;
    u.on('castStart', () => {
      begin = sim.t;
    });
    u.on('dealt', (h) => {
      if (h.by === 'ability' && !hits.has(h.tgt)) hits.set(h.tgt, sim.t - begin);
    });
    u.mana = u.maxMana;
    sim.run(2);
    expect([...hits.keys()]).toEqual(foes.slice(0, 3));
    const times = [...hits.values()];
    expect(times[0]).toBeCloseTo(1.13, 1);
    expect(times[2]! - times[0]!).toBeGreaterThan(0.15);
  });

  it('Qiyana dashes first when her wave hits more enemies from there', () => {
    // From where she stands the second dummy is too far beside the middle of the wave.
    const { hits, enemies, dashed } = wave([placed('DA_TrainingDummy', 0, 3), placed('DA_TrainingDummy', 0, 1)]);
    expect(dashed).toBe(true);
    const [near, far] = enemies.map((x) => hits.get(x)!.time);
    expect(near).toBeGreaterThan(0.94);
    expect(near).toBeLessThan(1.15);
    // The wave comes to the second one almost two hexes later.
    expect(far! - near!).toBeCloseTo(0.33, 1);
  });

  it("Qiyana's wave hits the enemy next to her target for half, but nobody behind her", () => {
    const spots = [
      [0, 3],
      [0, 4],
      [3, 0],
    ] as const;
    const foes = spots.map(([row, col]) => placed('DA_TrainingDummy', row, col, { star: 3 }));
    const { hits, enemies, dashed } = wave(foes, (sim, all) => sim.displace(all[2]!, boardCell(0, 1, 3), 50));
    expect(dashed).toBe(false);
    expect(hits.has(enemies[2]!)).toBe(false);
    const [low, high] = [enemies[0]!, enemies[1]!].map((x) => hits.get(x)!.raw).sort((a, b) => a - b);
    expect(low! / high!).toBeCloseTo(0.5, 5);
    for (const { time } of hits.values()) expect(Math.abs(time - 0.45)).toBeLessThan(0.06);
  });

  it("the color of Qiyana's ring is up to chance", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const s = scenario([placed('DA_Qiyana19', 0, 3)], [placed('DA_TrainingDummy', 0, 3)], { stage: 4 });
      const sim = createSim(data, s, { seed });
      sim.start();
      const qiyana = sim.units.find((u) => u.def.id === 'DA_Qiyana19')!;
      const plain = qiyana.calc('PhysicalDamageCalc1');
      qiyana.mana = qiyana.maxMana;
      const colors: string[] = [];
      qiyana.on('dealt', (h) => {
        if (h.by !== 'ability' || colors.length) return;
        // Blue gives mana back at once, green heals after the hit.
        colors.push(h.raw > plain * 1.1 ? 'red' : qiyana.mana > 0 ? 'blue' : 'green');
      });
      while (!colors.length && sim.t < 5) sim.step();
      seen.add(colors[0]!);
    }
    expect([...seen].sort()).toEqual(['blue', 'green', 'red']);
  });

  it('the casts Pyke gets for weak enemies are free, but take as long as the others', () => {
    const { sim, units, foes } = start([placed('DA_Pyke19', 0, 3)], {}, [
      placed('DA_TrainingDummy', 0, 3, { star: 3 }),
      placed('DA_TrainingDummy', 2, 3),
    ]);
    const pyke = units[0]!;
    const starts: number[] = [];
    const attacks: number[] = [];
    pyke.on('castStart', () => starts.push(sim.t));
    pyke.on('attack', (e) => void (e.main && attacks.push(sim.t)));
    while (attacks.length < 1) sim.step();
    const { mana } = pyke;
    const weak = foes[1]!;
    weak.hp = weak.maxHp * 0.05;
    sim.step();
    sim.step();
    expect(starts).toHaveLength(1);
    expect(pyke.mana).toBe(mana);
    sim.run(starts[0]! + 0.4);
    expect(weak.alive).toBe(true);
    sim.run(starts[0]! + 0.55);
    expect(weak.alive).toBe(false);
    while (attacks.length < 2) sim.step();
    expect(attacks[1]! - starts[0]!).toBeGreaterThan(0.65);
    // He is back at the target he left.
    expect(distance(pyke.cell, foes[0]!.cell)).toBe(1);
  });

  it('Taliyah leaves on her third cast and rides a wave from the far side to her back row', () => {
    const { sim, units, foes } = start([placed('DA_Taliyah19', 3, 1)], {}, [
      placed('DA_TrainingDummy', 0, 5, { star: 3 }),
      placed('DA_TrainingDummy', 3, 5, { star: 3 }),
      placed('DA_TrainingDummy', 1, 4, { star: 3 }),
    ]);
    const taliyah = units[0]!;
    taliyah.casts = 2;
    taliyah.mana = taliyah.maxMana;
    let begin = -1;
    const hits = new Map<Unit, number>();
    taliyah.on('castStart', () => {
      if (begin < 0) begin = sim.t;
    });
    taliyah.on('dealt', (h) => void (h.by === 'ability' && !hits.has(h.tgt) && hits.set(h.tgt, sim.t - begin)));
    while (begin < 0) sim.step();
    sim.run(begin + 1.3);
    expect(taliyah.targetable).toBe(true);
    sim.run(begin + 1.5);
    expect(taliyah.targetable).toBe(false);
    sim.run(begin + 3.3);
    expect(taliyah.targetable).toBe(false);
    sim.run(begin + 3.45);
    expect(taliyah.targetable).toBe(true);
    expect(rowOf(taliyah.cell)).toBe(7);
    // The enemies in the back are hit first.
    const [front, back, middle] = foes as [Unit, Unit, Unit];
    expect(hits.get(back)!).toBeLessThan(hits.get(middle)!);
    expect(hits.get(middle)!).toBeLessThan(hits.get(front)!);
    expect(hits.get(back)!).toBeGreaterThan(2);
    expect(hits.get(front)!).toBeLessThan(3.4);
  });

  it.each([
    ['DA_Vayne19', 3],
    ['DA_TwistedFate19', 5],
    ['DA_Graves19', 1],
  ])('%s gets no mana from the %i improved attacks after a cast', (id, without) => {
    const { sim, units } = start([placed(id, 0, 3)], {}, [placed('DA_TrainingDummy', 0, 3)]);
    const u = units[0]!;
    let attacks = -1;
    u.on('castStart', () => {
      if (attacks < 0) attacks = 0;
    });
    u.on('attack', (e) => {
      if (e.main && attacks >= 0) attacks++;
    });
    while (attacks < 0) sim.step();
    while (u.mana < 5) sim.step();
    expect(attacks).toBe(without + 1);
  });

  it('Nunu rolls through the enemies, no matter who stands in his way', () => {
    const dummies = [0, 2, 4, 6].flatMap((col) => [
      placed('DA_TrainingDummy', 0, col),
      placed('DA_TrainingDummy', 3, col),
    ]);
    const { sim, units, foes } = start([placed('DA_Nunu19', 0, 3)], {}, dummies);
    const nunu = units[0]!;
    const hits = foes.map(() => [] as number[]);
    foes.forEach((x, i) => {
      x.on('taken', (h) => void (h.by === 'ability' && hits[i]!.push(sim.t)));
    });
    sim.run(1 / 30);
    const from = { ...nunu.pos };
    sim.run(1);
    // 250 units per second and 75 more to begin with, in a straight line.
    expect(gap(from, nunu.pos)).toBeCloseTo(325 / 240, 1);
    sim.run(20);
    expect(sim.grid).not.toContain(nunu);
    expect(foes.every((x) => sim.grid[x.cell] === x)).toBe(true);
    expect(hits.filter((list) => list.length > 1).length).toBeGreaterThan(3);
    for (const list of hits)
      for (let i = 1; i < list.length; i++) expect(list[i]! - list[i - 1]!).toBeGreaterThan(0.99);
  });

  it("Akali's third ride sets the paint on fire, which spreads from her and takes the paint away", () => {
    const foes = [2, 3, 4].map((col) => placed('DA_TrainingDummy', 0, col));
    const { sim, units, foes: dummies } = start([placed('DA_AkaliKDA19', 3, 3)], {}, foes);
    const akali = units[0]!;
    const hits: number[] = [];
    const rides: number[] = [];
    akali.on('deal', (h) => void (h.by === 'ability' && hits.push(sim.t)));
    akali.on('castStart', () => void rides.push(sim.t));
    while (rides.length < 3) {
      akali.mana = akali.maxMana;
      sim.step();
    }
    const from = rides[2]!;
    sim.run(from + 1.8);
    hits.length = 0;
    sim.run(from + 3);
    expect(hits).toHaveLength(dummies.length);
    expect(hits.at(-1)! - hits[0]!).toBeGreaterThan(0.05);
    expect(dummies.every((x) => !x.vars[`paint${akali.id}`])).toBe(true);
  });

  it('Nidalee pounces four times, and leaps to a corner to heal once she has lost half her health', () => {
    const foes = [2, 3, 4].map((col) => placed('DA_TrainingDummy', 0, col));
    const { sim, units } = start([placed('DA_Nidalee19', 3, 3)], {}, foes);
    const nidalee = units[0]!;
    const hits: number[] = [];
    nidalee.on('deal', (h) => void (h.by === 'ability' && hits.push(sim.t)));
    nidalee.mana = nidalee.maxMana;
    sim.run(4);
    expect(hits).toHaveLength(4);
    for (let i = 1; i < 4; i++) expect(hits[i]! - hits[i - 1]!).toBeCloseTo(0.48, 1);
    expect(nidalee.range).toBe(1);

    nidalee.hp = nidalee.maxHp * 0.4;
    sim.run(6);
    expect(nidalee.range).toBe(6);
    expect(rowOf(nidalee.cell)).toBe(7);
    hits.length = 0;
    nidalee.mana = nidalee.maxMana;
    sim.run(6.8);
    expect(nidalee.hpFrac).toBeGreaterThan(0.6);
    sim.run(10);
    // The javelin, then three flowers that all reach the target.
    expect(hits.length).toBeGreaterThanOrEqual(4);
  });

  // Hexes counted in rows and columns of the arena, as read from a broadcast of this patch.
  const at = (u: Unit) => [rowOf(u.cell), colOf(u.cell)];

  it('Vayne tumbles to the safest hex on every cast, and at most every four seconds when she is hit', () => {
    const own = placed('DA_Vayne19', 3, 0);
    const foe = [1, 2, 3, 4, 5].map((col) => placed('DA_TrainingDummy', 0, col));
    const { sim, units, foes } = start([own, placed('DA_Ezreal19', 3, 1)], {}, foe);
    const vayne = units[0]!;
    const hit = (kind: 'attack' | 'dot') =>
      sim.damage({ src: foes[0]!, tgt: vayne, amount: 1, type: 'true', kind, by: 'test' });
    vayne.noAttack = true;
    sim.run(0.1);
    hit('dot');
    expect(at(vayne)).toEqual([7, 0]);
    hit('attack');
    // Ezreal stands on the hex next to her.
    expect(at(vayne)).toEqual([7, 2]);
    expect(vayne.durabilityKeep).toBeCloseTo(1 - 0.4);
    sim.run(1);
    hit('attack');
    expect(at(vayne)).toEqual([7, 2]);
    // A cast does not wait for the cooldown.
    sim.gainMana(vayne, vayne.maxMana);
    sim.run(2);
    expect(at(vayne)).toEqual([7, 0]);
    sim.run(4.2);
    hit('attack');
    expect(at(vayne)).toEqual([7, 2]);
  });

  it('Lucian dashes two hexes and keeps his target in range', () => {
    const { sim, units, foes } = start([placed('DA_Lucian19', 3, 0)], {}, [placed('DA_TrainingDummy', 0, 5)]);
    const lucian = units[0]!;
    let from = -1;
    let dashes = 0;
    lucian.on('castStart', () => {
      from = lucian.cell;
    });
    lucian.on('cast', () => {
      dashes++;
      expect(distance(from, lucian.cell)).toBe(2);
      expect(sim.reaches(lucian, foes[0]!)).toBe(true);
    });
    sim.run(15);
    expect(dashes).toBeGreaterThan(2);
  });

  it('Olaf lies on the ground while he comes back, and bleeds two seconds after his death', () => {
    const foe = [placed('DA_TrainingDummy', 0, 3), placed('DA_Lucian19', 3, 3)];
    const { sim, units, foes } = start([placed('DA_Olaf19', 0, 3), placed('DA_TrainingDummy', 3, 0)], {}, foe);
    const olaf = units[0]!;
    const lucian = foes.find((x) => x.def.id === 'DA_Lucian19')!;
    sim.run(1);
    expect(lucian.target).toBe(olaf);
    sim.cc(null, lucian, 'disarm', 10);
    const attacks: number[] = [];
    const bleeds: number[] = [];
    const died = sim.t;
    olaf.on('attack', () => attacks.push(sim.t - died));
    sim.damage({ src: lucian, tgt: olaf, amount: 9999, type: 'true', kind: 'proc' });
    while (sim.t < died + 3.2) {
      const before = olaf.hp;
      sim.step();
      if (sim.t < died + 0.75) expect(lucian.target).not.toBe(olaf);
      if (sim.t > died + 0.82 && olaf.hp < before) {
        bleeds.push(sim.t - died);
        expect(before - olaf.hp).toBeCloseTo(olaf.maxHp * 0.11, 0);
      }
    }
    expect(attacks[0]).toBeGreaterThan(0.8);
    expect(bleeds).toHaveLength(3);
    for (const [i, t] of bleeds.entries()) expect(Math.abs(t - 2 - i / 2)).toBeLessThan(0.06);
  });

  it('Swain deals the whole amount every half second from the moment he transforms, and more with each cast', () => {
    // As read in rounds 5-3 and 5-6 of the second game, where the enemies had R&B: 30 and 32 against 60 and 50
    // magic resist.
    const foe = [placed('DA_TrainingDummy', 0, 3, { star: 3 }), placed('DA_Mel19', 3, 0)];
    const { sim, units, foes } = start([placed('DA_Swain19', 0, 3, { star: 3 })], {}, foe);
    const swain = units[0]!;
    const dummy = foes[0]!;
    const casts: number[] = [];
    const ticks: { at: number; amount: number; taken: number }[] = [];
    swain.on('castStart', () => casts.push(sim.t));
    swain.on('dealt', (h) => {
      if (h.by === 'ability' && h.tgt === dummy) ticks.push({ at: sim.t, amount: h.amount, taken: h.dealt / h.pre });
    });
    swain.mana = swain.maxMana;
    sim.run(4);
    swain.mana = swain.maxMana;
    sim.run(8);
    expect(casts).toHaveLength(2);
    const first = ticks.filter((h) => h.at < casts[1]!);
    expect(Math.abs(first[0]!.at - casts[0]! - 0.65)).toBeLessThan(0.08);
    for (const [i, h] of first.entries()) {
      expect(h.amount).toBeCloseTo(48);
      expect(h.taken).toBeCloseTo(100 / (100 + dummy.mr));
      if (i) expect(h.at - first[i - 1]!.at).toBeCloseTo(0.5, 1);
    }
    expect(ticks.at(-1)!.amount).toBeCloseTo(60);
  });

  it("K'Sante taunts everybody who can attack him from where they stand", () => {
    // From round 5-5 of the broadcast, turned around: ranged champions in the back row were taunted as well.
    const foe = [
      placed('DA_TrainingDummy', 0, 3),
      placed('DA_Vayne19', 3, 2),
      placed('DA_TwistedFate19', 3, 1),
      placed('DA_Olaf19', 2, 5),
    ];
    const { sim, units, foes } = start([placed('DA_KSante19', 0, 3)], {}, foe);
    const ksante = units[0]!;
    for (const x of foes) sim.cc(null, x, 'root', 10);
    sim.gainMana(ksante, 200);
    const taunted = new Map<string, number>();
    let from = 0;
    ksante.on('castStart', () => {
      from = sim.t;
    });
    while (sim.t < 4) {
      sim.step();
      for (const x of foes) if (x.tauntedBy && !taunted.has(x.def.id)) taunted.set(x.def.id, sim.t - from);
    }
    expect([...taunted.keys()].sort()).toEqual(['DA_TwistedFate19', 'DA_Vayne19']);
    for (const time of taunted.values()) expect(time).toBeCloseTo(1.3, 1);
  });

  it('measures attack range in a straight line', () => {
    const { sim, units, foes } = start([placed('DA_Lucian19', 0, 3)]);
    const reach = (from: [number, number], to: [number, number], range: number) => {
      foes[0]!.cell = cellAt(...to);
      return sim.reaches(units[0]!, foes[0]!, range, cellAt(...from));
    };
    // Five steps away, but these were attacked with a range of four.
    expect(reach([0, 6], [4, 3], 4)).toBe(true);
    expect(reach([2, 6], [7, 5], 4)).toBe(true);
    expect(reach([3, 4], [7, 1], 4)).toBe(true);
    expect(reach([0, 0], [0, 5], 4)).toBe(false);
    // Graves, with a range of two, turned to a closer enemy instead.
    expect(reach([1, 3], [4, 4], 2)).toBe(false);
    expect(reach([1, 3], [3, 2], 2)).toBe(true);
    expect(reach([1, 3], [2, 3], 1)).toBe(true);
    expect(reach([1, 3], [3, 3], 1)).toBe(false);
  });

  it('Syndra leaps before she spikes the ball, and does not attack meanwhile', () => {
    const { sim, units } = start([placed('DA_Syndra19', 3, 3)]);
    const [syndra] = units as [Unit];
    const at: Record<string, number[]> = { castStart: [], cast: [], attack: [] };
    for (const name of ['castStart', 'cast', 'attack'] as const) syndra.on(name, () => at[name]!.push(sim.t));
    sim.run(12);
    const begin = at.castStart![0]!;
    expect(at.cast![0]! - begin).toBeCloseTo(1.45, 1);
    expect(at.attack!.find((t) => t > begin)! - begin).toBeGreaterThan(2.1);
  });

  it('Zeri stays on her hex and fires all her lasers in one volley', () => {
    const { sim, units } = start([placed('DA_Zeri19', 3, 3)]);
    const [zeri] = units as [Unit];
    const at: Record<string, number[]> = { castStart: [], cast: [], attack: [] };
    let cell = -1;
    for (const name of ['castStart', 'cast', 'attack'] as const) zeri.on(name, () => at[name]!.push(sim.t));
    zeri.on('castStart', () => {
      cell = zeri.cell;
    });
    while (!at.castStart!.length || sim.t < at.castStart![0]! + 3.2) sim.step();
    const begin = at.castStart![0]!;
    expect(at.cast![0]! - begin).toBeCloseTo(2.45, 1);
    // Every second laser counts as an attack.
    expect(at.attack!.filter((t) => t > begin + 0.05 && t < begin + 3.1)).toHaveLength(3);
    expect(at.attack!.filter((t) => t > begin + 0.05 && t < begin + 2.45)).toEqual([]);
    expect(zeri.cell).toBe(cell);
  });

  it('Vi does not attack until the last slam is done', () => {
    const { sim, units } = start([placed('DA_Vi19', 3, 3)]);
    const [vi] = units as [Unit];
    const starts: number[] = [];
    const attacks: number[] = [];
    vi.on('castStart', () => starts.push(sim.t));
    vi.on('attack', (e) => {
      if (e.main) attacks.push(sim.t);
    });
    while (!starts.length || sim.t < starts[0]! + 4.5) sim.step();
    const next = attacks.find((t) => t > starts[0]!)! - starts[0]!;
    expect(next).toBeGreaterThan(2.9);
    expect(next).toBeLessThan(3.8);
  });

  it('Smeech only starts to charge again when his three seconds of strikes are over', () => {
    const { sim, units } = start([placed('DA_Smeech19', 0, 3)]);
    const [smeech] = units as [Unit];
    let begin = 0;
    smeech.on('castStart', () => {
      begin ||= sim.t;
    });
    while (!begin) sim.step();
    expect(begin).toBeCloseTo(4, 0);
    sim.run(begin + 2.9);
    expect(smeech.mana).toBe(0);
    // The tanks may stun him, which only makes it longer.
    const { casts } = smeech;
    while (smeech.casts === casts && sim.t < 25) sim.step();
    expect(smeech.casts).toBe(casts + 1);
    expect(sim.t - begin).toBeGreaterThan(6.7);
  });

  it("Teemo's mushroom takes a second and lands within four hexes of him", () => {
    const { sim, units } = start([placed('DA_Teemo19', 3, 6)]);
    const [teemo] = units as [Unit];
    let begin = 0;
    const hits: number[] = [];
    teemo.on('castStart', () => {
      begin ||= sim.t;
    });
    const strongest = teemo.calc('MagicDamageCalc3') * 0.3;
    teemo.on('dealt', (h) => {
      if (h.dealt > strongest) hits.push(sim.t);
    });
    while (!begin) sim.step();
    while (sim.t < begin + 1.85) sim.step();
    expect(hits).toEqual([]);
    while (sim.t < begin + 2.1) sim.step();
    expect(hits.length).toBeGreaterThan(0);
  });

  it('Kayle rains her swords a second after her form ends', () => {
    const { sim, units } = start([placed('DA_Kayle19', 3, 3)]);
    const [kayle] = units as [Unit];
    let begin = 0;
    const attacks: number[] = [];
    kayle.on('castStart', () => {
      begin ||= sim.t;
    });
    kayle.on('attack', (e) => {
      if (e.main) attacks.push(sim.t);
    });
    while (!begin) sim.step();
    while (sim.t < begin + 7.5) sim.step();
    const rest = attacks.filter((t) => t > begin + 4.8);
    expect(rest[0]! - begin).toBeGreaterThan(5.9);
    expect(rest[0]! - begin).toBeLessThan(7);
  });

  it('Locke throws three nails a third of a second apart and strikes after he has landed', () => {
    // The nails need a third of a second for the four hexes to the target.
    const { sim, units } = start([placed('DA_Locke19', 0, 3)], {}, [placed('DA_TrainingDummy', 3, 3)]);
    const [locke] = units as [Unit];
    sim.cc(null, locke, 'root', 10);
    let begin = 0;
    const hits: number[] = [];
    locke.on('castStart', () => {
      begin ||= sim.t;
    });
    locke.on('dealt', (h) => {
      if (begin && h.kind === 'ability') hits.push(sim.t - begin);
    });
    sim.gainMana(locke, 25);
    while (!begin || sim.t < begin + 1.8) sim.step();
    const reach = gap(pointOf(boardCell(0, 0, 3)), sim.teams[1].units[0]!.pos);
    expect(hits).toHaveLength(4);
    const nail = 0.35 + reach / 11;
    for (const [i, t] of [nail, nail + 0.33, nail + 0.67, 1.7].entries()) {
      expect(Math.abs(hits[i]! - t)).toBeLessThan(0.08);
    }
  });

  it('Locke appears behind his target', () => {
    // As in round 5-6 of the second game, where he goes past Draven and from there past Twisted Fate.
    const { sim, units, foes } = start([placed('DA_Locke19', 0, 3)], {}, [placed('DA_TrainingDummy', 3, 3)]);
    const [locke] = units as [Unit];
    const dummy = foes[0]!;
    const from = locke.cell;
    sim.cc(null, locke, 'root', 10);
    sim.gainMana(locke, 25);
    while (locke.cell === from && sim.t < 5) sim.step();
    expect(distance(locke.cell, dummy.cell)).toBe(1);
    expect(gap(pointOf(from), locke.pos)).toBeGreaterThan(gap(pointOf(from), dummy.pos));
  });

  it('Tango speeds up Twisted Fate and the closest ally, and both burn', () => {
    const { sim, units } = start([
      placed('DA_TwistedFate19', 3, 0),
      placed('DA_Kaisa19', 3, 1),
      placed('DA_Draven19', 3, 4),
    ]);
    const [fate, kaisa, draven] = units as [Unit, Unit, Unit];
    expect(fate.bonusAs).toBeCloseTo(0.15);
    expect(kaisa.bonusAs).toBeCloseTo(0.15);
    expect(draven.bonusAs).toBeCloseTo(0);
    const burning = new Set<Unit>();
    for (const u of [fate, kaisa]) u.on('dealt', (h) => h.tgt.has('burn') && burning.add(u));
    sim.run(3);
    expect(burning.size).toBe(2);
  });

  it("Kai'Sa casts after every third attack, even if mana is left over", () => {
    const { sim, units } = start([placed('DA_Kaisa19', 3, 3, { star: 3 })]);
    const [kaisa] = units as [Unit];
    // The trait counts stars, so three of them already lower the cost.
    expect(kaisa.maxMana).toBeLessThan(28);
    const at: number[] = [];
    kaisa.on('castStart', () => at.push(kaisa.attacks));
    sim.run(12);
    expect(at.length).toBeGreaterThan(2);
    expect(at).toEqual(at.map((_, i) => 3 * (i + 1)));
  });

  it('Bard gains extra mana from attacks only while he holds his horn', () => {
    const [without, holder] = holding('DA_Bard19', ['DA_Bard19_UniqueItem']);
    expect(without.attackMana).toBe(10);
    expect(holder.attackMana).toBe(17);
    expect(holder.maxMana - without.maxMana).toBe(130);
  });

  // Patch 15.4 lists 5/10/20/30/30% for stages 2 to 6.
  it.each([
    [2, 0.05],
    [3, 0.1],
    [4, 0.2],
    [5, 0.3],
    [6, 0.3],
    [7, 0.3],
  ])('Fighters gain attack speed with the stage, on top of items: stage %i', (stage, bonus) => {
    const id = data.units.find((u) => u.shop && u.role?.cls === 'Fighter')!.id;
    const speed = (items: string[], at: number) =>
      start([placed(id, 3, 3, { items })], {}, undefined, at).units[0]!.bonusAs;
    expect(speed([], stage) - speed([], 2)).toBeCloseTo(bonus - 0.05);
    const bow = data.items.find((x) => x.name.en === 'Recurve Bow')!;
    expect(speed([bow.id], stage) - speed([], stage)).toBeCloseTo(bow.stats.as!);
  });

  describe('traits', () => {
    it('protect the team with Bodyguards', () => {
      const [jax, kennen, ezreal] = start([
        placed('DA_Jax19', 0, 0),
        placed('DA_Kennen19', 0, 2),
        placed('DA_Ezreal19', 3, 3),
      ]).units;
      expect(ezreal!.armor - base('DA_Ezreal19').armor).toBeCloseTo(15);
      expect(jax!.armor - base('DA_Jax19').armor).toBeCloseTo(37);
      expect(kennen!.mr - base('DA_Kennen19').mr).toBeCloseTo(37);
    });

    it('raise Ability Power with Arcanists', () => {
      const ids = inBand('DA_Arcanist19', 2);
      const { units } = start([...ids.map((id, i) => placed(id, 3, i)), placed(tanks[1]!, 0, 3)]);
      expect(units[2]!.ap).toBeCloseTo(1.12);
      expect(units[0]!.ap).toBeGreaterThan(units[2]!.ap);
    });

    it('lets the herd of a Rell with three stars cross the whole board while she is away', () => {
      const foes = [placed(tanks[0]!, 0, 3, { bonus: { hp: 1e5 } }), placed(tanks[0]!, 3, 0, { bonus: { hp: 1e5 } })];
      const {
        sim,
        units,
        foes: [near, far],
      } = start([placed('DA_Rell19', 0, 3, { star: 3 })], {}, foes);
      const rell = units[0]!;
      // Everybody stays where they were placed.
      far!.setStatus('stun', 1, 99, null);
      let began = 0;
      rell.on('castStart', () => {
        began ||= sim.t;
      });
      const first = new Map<Unit, number>();
      rell.on('dealt', (h) => {
        if (h.kind === 'ability' && !first.has(h.tgt)) first.set(h.tgt, sim.t - began);
      });
      while (!began) sim.run(sim.t + 0.05);
      sim.run(began + 3);
      expect(rell.targetable).toBe(false);
      sim.run(began + 6.8);
      expect(rell.targetable).toBe(true);
      expect(first.get(near!)).toBeGreaterThan(1.3);
      expect(first.get(far!)).toBeGreaterThan(first.get(near!)!);
    });
    it('let the orchestra of Baron Nashor play four times, each musician at the closest enemy', () => {
      const foes = [placed(tanks[0]!, 0, 0, { star: 3 }), placed(tanks[0]!, 0, 6, { star: 3 })];
      const { sim, units } = start([placed('DA_BaronNashor19', 0, 3, { star: 1 })], {}, foes);
      const baron = units[0]!;
      let began = 0;
      baron.on('castStart', () => {
        began ||= sim.t;
      });
      const hits: { t: number; on: Unit; type: string }[] = [];
      const power = baron.ap;
      baron.on('dealt', (h) => {
        if (h.kind === 'ability') hits.push({ t: sim.t - began, on: h.tgt, type: h.type });
      });
      while (!began) sim.run(sim.t + 0.05);
      sim.run(began + 7);
      expect(hits[0]!.t).toBeCloseTo(1.1, 1);
      // What he steals from both enemies already counts for the first cast.
      expect(baron.ap).toBeCloseTo(power + 2 * baron.row('UniqueTrait_StatSteal'), 2);
      const notes = hits.slice(4);
      expect(notes).toHaveLength(8 * 4);
      expect(new Set(notes.map((h) => h.on)).size).toBe(2);
      expect(notes[0]!.t).toBeGreaterThan(1.5);
    });
    it('take it that whoever has Baron Nashor has found all instruments', () => {
      const [mage, malzahar, baron] = ['DA_Ezreal19', 'DA_Malzahar19', 'DA_BaronNashor19'];
      const ap = (ids: string[], params?: TeamSetup['params']) => {
        const { units } = start(
          ids.map((id, col) => placed(id, 3, col)),
          params ? { params } : {},
        );
        return units[0]!.ap;
      };
      const instruments = (n: number) => ({ DA_Malzahar19_UniqueTrait: { instruments: n } });
      const alone = ap([mage]);
      expect(ap([mage, malzahar])).toBeCloseTo(alone);
      expect(ap([mage, malzahar, baron])).toBeCloseTo(alone + 0.15);
      expect(ap([mage, malzahar, baron], instruments(2))).toBeCloseTo(alone + 0.06);
      expect(ap([mage, malzahar], instruments(5))).toBeCloseTo(alone + 0.15);
    });

    // The tooltip promises 140%. Health bars in broadcasts of this patch show 120%.
    it('give seven Heartsteel champions 120% more of their bonuses', () => {
      const ids = inBand('DA_Heartsteel19', 7);
      expect(ids).toHaveLength(7);
      const { units } = start([...ids.map((id, i) => placed(id, 3, i)), placed('DA_Kennen19', 0, 3)]);
      const caster = units.find((u) => u.baseId === 'DA_Ezreal19')!;
      expect(units[7]!.s.vamp).toBeCloseTo(0.05);
      expect(caster.s.vamp).toBeCloseTo(0.05 * 2.2);
    });

    it('do nothing below the first breakpoint', () => {
      const [id] = inBand('DA_Bodyguard19', 1);
      const { units, sim } = start([placed(id!, 0, 0)]);
      expect(units[0]!.armor).toBeCloseTo(base(id!).armor);
      expect(sim.teams[0].tier('DA_Bodyguard19')).toBe(0);
    });
  });

  describe('augments', () => {
    const ezreal = (more: Partial<UnitSetup> = {}, col = 3) => placed('DA_Ezreal19', 3, col, more);
    const compare = (own: UnitSetup[], id: string, more: Partial<TeamSetup> = {}): [Unit[], Unit[]] => [
      start(own, more).units,
      start(own, { ...more, augments: [id] }).units,
    ];

    it('Solo Leveling helps a champion that fights alone', () => {
      const [[a], [b]] = compare([ezreal()], 'DA_SoloLeveling');
      expect(b!.maxHp - a!.maxHp).toBeCloseTo(525);
      expect(b!.adRatio - a!.adRatio).toBeCloseTo(0.5);
      expect(b!.durabilityKeep).toBeCloseTo(0.8);
      const [c, d] = compare([ezreal(), placed(tanks[1]!, 0, 0)], 'DA_SoloLeveling');
      expect(d[0]!.maxHp).toBeCloseTo(c[0]!.maxHp);
    });

    it('Twin Guardians needs exactly two champions in the first row', () => {
      const row = (n: number) => [...tanks.slice(1, 1 + n).map((id, i) => placed(id, 0, i * 2)), ezreal()];
      const [a, b] = compare(row(2), 'DA_TwinGuardians');
      expect(b[0]!.maxHp - a[0]!.maxHp).toBeCloseTo(100);
      expect(b[1]!.armor - a[1]!.armor).toBeCloseTo(35);
      expect(b[2]!.armor).toBeCloseTo(a[2]!.armor);
      const [c, d] = compare(row(3), 'DA_TwinGuardians');
      expect(d[0]!.maxHp).toBeCloseTo(c[0]!.maxHp);
    });

    it('Double Trouble needs exactly two copies', () => {
      const [a, b] = compare([ezreal({}, 0), ezreal({}, 2)], 'DA_DoubleTrouble');
      expect(b[0]!.adRatio - a[0]!.adRatio).toBeCloseTo(0.3);
      expect(b[1]!.mr - a[1]!.mr).toBeCloseTo(30);
      const [c, d] = compare([ezreal({}, 0), ezreal({}, 2), ezreal({}, 4)], 'DA_DoubleTrouble');
      expect(d[0]!.mr).toBeCloseTo(c[0]!.mr);
    });

    it('Solo Plate needs a holder without company in its row', () => {
      const plate = placed(tanks[1]!, 0, 3, { items: ['DA_GargoyleStoneplate'] });
      const [[a], [b]] = compare([plate, ezreal()], 'DA_SoloPlate');
      expect(b!.maxHp / a!.maxHp).toBeCloseTo(1.17, 1);
      const [[c], [d]] = compare([plate, placed(tanks[2]!, 0, 5)], 'DA_SoloPlate');
      expect(d!.maxHp).toBeCloseTo(c!.maxHp);
    });

    it('Battle of the Bands counts active bands, Bronze For Life bronze traits', () => {
      const bands = ['DA_KDA19', 'DA_Heartsteel19'];
      const own = [...inBand(bands[0]!, 3), ...inBand(bands[1]!, 3)].map((id, i) =>
        placed(id, Math.floor(i / 7), i % 7),
      );
      const [a, b] = compare([...new Map(own.map((u) => [u.id, u])).values()], 'DA_BattleOfTheBands');
      expect(b[0]!.adRatio - a[0]!.adRatio).toBeCloseTo(0.18);
      const guards = [...inBand('DA_Bodyguard19', 2), 'DA_Ezreal19'].map((id, i) => placed(id, 0, i * 2));
      const [c, d] = compare(guards, 'DA_BronzeForLifeI');
      const bronze = d[0]!.s.amp - c[0]!.s.amp;
      expect(bronze).toBeGreaterThan(0);
      expect(bronze / 0.025).toBeCloseTo(Math.round(bronze / 0.025));
    });

    it('The Drop has a row of its own instead of counting for a champion', () => {
      const own = [placed(tanks[1]!, 0, 3, { bonus: { hp: 1e6 } })];
      const s = scenario(own, [placed(tanks[0]!, 0, 3, { bonus: { hp: 1e6 } })], { stage: 4 });
      s.teams[0].augments = ['DA_TheDrop'];
      const [a, b] = [fight(data, s, 1), fight(data, s, 2)];
      for (const r of [a, b]) {
        expect(r.effects.map((e) => [e.team, e.id, e.physical, e.magic])).toEqual([[0, 'DA_TheDrop', 0, 0]]);
        expect(r.effects[0]!.true).toBeGreaterThan(0.08 * 1e6);
        expect(r.units.some((u) => 'DA_TheDrop' in u.tally.by)).toBe(false);
        const dealt = r.units.filter((u) => u.team === 0).reduce((n, u) => n + totalDamage(u.tally), 0);
        const taken = r.units.filter((u) => u.team === 1).reduce((n, u) => n + u.tally.taken, 0);
        expect(taken - dealt).toBeCloseTo(r.effects[0]!.true, 0);
      }
      const [sum, other] = [emptySeries(), emptySeries()];
      addFight(sum, a);
      addFight(other, b);
      mergeSeries(sum, other);
      expect(sum.units['0:DA_TheDrop']?.true).toBeCloseTo(a.effects[0]!.true + b.effects[0]!.true);
    });

    // 25/40/60/80 according to the patch notes. The curve leaves out the third value.
    it.each([
      [2, 40],
      [3, 60],
      [4, 80],
      [6, 80],
    ])('Electrocharge in stage %i deals %i damage', (stage, amount) => {
      const own = [placed(tanks[1]!, 0, 3, { bonus: { hp: 1e6 } })];
      const { sim, foes } = start(own, { augments: ['DA_ElectrochargeI'] }, undefined, stage);
      const seen = new Set<number>();
      for (const x of foes) x.on('taken', (h) => void (h.by === 'DA_ElectrochargeI' && seen.add(Math.round(h.raw))));
      sim.run(20);
      expect([...seen]).toEqual([amount]);
    });

    it.each([
      ['DA_TheTower', 'DA_TheTower_TrainingDummy', {}, [450, 700, 1250, 1700]],
      ['DA_Pinata', 'DA_TrainingDummy', {}, [1100, 1100, 1620, 1620]],
      ['DA_Dummify', 'DA_TrainingDummy', {}, [1500, 7950, 9100, 10250]],
      ['DA_Dummify', 'DA_TrainingDummy', { lost: 4000, taken: 2 }, [3000, 4150, 5300, 6450]],
      ['DA_Dummify', 'DA_TrainingDummy', { lost: 8000, taken: 4 }, [6000, 6000, 6000, 7150]],
      ['DA_Dummify', 'DA_TrainingDummy', { hp: 7000 }, [7000, 7000, 7000, 7000]],
    ])('%s brings a dummy with health by stage', (id, unit, params, hp) => {
      const at = (stage: number) =>
        start(
          [ezreal()],
          { augments: [id], params: { [id]: { unit: [21], ...params } } },
          undefined,
          stage,
        ).sim.units.find((u) => u.def.id === unit)?.maxHp;
      expect([2, 3, 4, 5].map(at)).toEqual(hp);
    });

    it('Soul Awakening starts with the fight and has all of its stacks after nine seconds', () => {
      const own = [ezreal({ bonus: { hp: 1e6 } })];
      const power = (t: number, augments: string[]) => {
        const { sim, units } = start(own, { augments }, [placed(tanks[0]!, 0, 0, { bonus: { hp: 1e6 } })]);
        sim.run(t);
        return units[0]!.adRatio;
      };
      const gain = (t: number) => power(t, ['DA_SoulAwakening']) - power(t, []);
      expect(gain(0.5)).toBeCloseTo(0.015);
      expect(gain(9.1)).toBeCloseTo(0.15);
      expect(gain(15)).toBeCloseTo(0.15);
    });

    it('Pain into Passion turns collected Bling into attributes', () => {
      const ids = inBand('DA_TrueDamage19', 3);
      const own = ids.map((id, i) => placed(id, 0, i * 2));
      const params = { DA_TrueDamage19_PainIntoPassion: { stacks: 95 } };
      const [a, b] = compare(own, 'DA_TrueDamage19_PainIntoPassion', { params });
      expect(b[0]!.maxHp - a[0]!.maxHp).toBeCloseTo(30);
      expect(b[0]!.bonusAs - a[0]!.bonusAs).toBeCloseTo(0.03);
    });
  });

  describe('traits seen in recordings', () => {
    const rock = inBand('DA_DemonVision19', 3).map((id, i) => placed(id, 0, i, { star: 1 }));

    // Read off the health bar of the Infernal Idol in broadcasts of this patch.
    it.each([
      [2, 3, 760],
      [3, 4, 960],
      [3, 5, 1080],
      [5, 5, 1665],
    ])('the Infernal Idol grows with the stage and the stars: stage %i, %i stars', (stage, stars, health) => {
      const own = rock.map((u, i) => ({ ...u, star: i < stars - 3 ? 2 : 1 }) as UnitSetup);
      const { sim } = start(own, {}, undefined, stage);
      const idol = sim.teams[0].units.find((u) => u.def.id === 'TFT19_Demonvision_InfernalIdol')!;
      expect(Math.abs(idol.maxHp / health - 1)).toBeLessThan(0.05);
    });

    // Six fights with three Rock champions show an empty bar.
    it.each([
      [3, 0],
      [4, 0],
      [5, 80],
    ])('the Infernal Idol of %i Rock champions has a maximum mana of %i', (count, mana) => {
      const { sim } = start(inBand('DA_DemonVision19', count).map((id, i) => placed(id, i % 4, i)));
      const idol = sim.teams[0].units.find((u) => u.def.id === 'TFT19_Demonvision_InfernalIdol')!;
      expect(idol.maxMana).toBe(mana);
    });

    it('Frontmen gain the rest of their health as soon as they begin their first cast', () => {
      const { sim, units } = start([placed('DA_Swain19', 0, 2), placed('DA_Thresh19', 0, 4)]);
      const swain = units[0]!;
      const seen = [swain.maxHp];
      swain.on('castStart', () => void seen.push(swain.maxHp));
      sim.run(20);
      const health = base('DA_Swain19').hp[1]! + 100;
      expect(seen[0]).toBeCloseTo(health * 1.15);
      expect(seen[1]).toBeCloseTo(health * 1.25);
    });

    // They broke 0.44 to 0.58 s into four fights. In two of them somebody stood on their hex after that.
    it('instruments break soon after the start and free their hex', () => {
      const own = inBand('DA_OceanSong19', 3).map((id, i) => placed(id, 3, i));
      const { sim } = start(own, { params: { DA_OceanSong19: { instruments: [5] } } });
      const drums = sim.teams[0].units.find((u) => u.def.id === 'TFT19_Ukelele')!;
      let deaths = 0;
      sim.on('death', () => void deaths++);
      sim.run(0.4);
      expect(sim.freeCells()).not.toContain(drums.cell);
      sim.run(0.6);
      expect(sim.freeCells()).toContain(drums.cell);
      expect(deaths).toBe(0);
    });

    it('Trickshot ricochets deal their share of the damage before mitigation', () => {
      const own = inBand('DA_Trickshot19', 2).map((id, i) => placed(id, 3, i * 2));
      const { sim, foes } = start(own, {}, [placed(tanks[0]!, 0, 3), placed(tanks[0]!, 0, 4)]);
      const seen: { raw: number; by: string }[] = [];
      for (const x of foes) x.on('taken', (h) => void seen.push({ raw: h.raw, by: h.by }));
      sim.run(8);
      const hits = seen.filter((h) => h.by !== 'DA_Trickshot19');
      const ricochets = seen.filter((h) => h.by === 'DA_Trickshot19');
      expect(ricochets.length).toBeGreaterThan(0);
      for (const r of ricochets) expect(hits.some((h) => Math.abs(h.raw * 0.22 - r.raw) < 0.01)).toBe(true);
    });

    it('Trickshot ricochets go to the closest other enemy', () => {
      const own = inBand('DA_Trickshot19', 2).map((id, i) => placed(id, 3, i * 2));
      const foe = [3, 4, 6].map((c) => placed(tanks[0]!, 0, c, { bonus: { hp: 1e6 } }));
      const { sim, units, foes } = start(own, {}, foe);
      const closest: Unit[][] = [];
      let ricochets = 0;
      units[0]!.on('dealt', (h) => {
        if (h.by === 'DA_Trickshot19' || h.lingering) return;
        const others = foes.filter((x) => x !== h.tgt);
        const near = Math.min(...others.map((x) => distance(h.tgt.cell, x.cell)));
        closest.push(others.filter((x) => distance(h.tgt.cell, x.cell) === near));
      });
      units[0]!.on('dealt', (h) => {
        if (h.by !== 'DA_Trickshot19') return;
        ricochets++;
        expect(closest.shift()).toContain(h.tgt);
      });
      sim.run(6);
      expect(ricochets).toBeGreaterThan(0);
    });

    it("Rakan's clones have half of his health and fight on without him", () => {
      const { sim, units } = start([placed('DA_Rakan19', 3, 3)], {}, [placed(tanks[0]!, 3, 3, { bonus: { hp: 1e6 } })]);
      const clones = sim.teams[0].units.filter((u) => u.owner === units[0]);
      expect(clones.length).toBe(2);
      for (const c of clones) expect(c.maxHp / units[0]!.maxHp).toBeCloseTo(0.5, 2);
      sim.run(1);
      sim.kill(units[0]!);
      const attacks = clones.map((c) => c.attacks);
      sim.run(4);
      expect(clones.some((c, i) => c.attacks > attacks[i]!)).toBe(true);
    });

    it('Collab champions are inspired once per fight', () => {
      const own = tanks
        .slice(1, 4)
        .map((id, i) => placed(id, 3, i * 2, { traits: ['DA_Collab19'], bonus: { hp: 1e6 } }));
      const foe = [0, 2, 4].map((c) => placed(tanks[0]!, 3, c, { bonus: { hp: 1e6 } }));
      const { sim, units } = start(own, {}, foe);
      const rises = units.map(() => 0);
      let last = units.map((u) => u.s.ad);
      while (sim.t < 20) {
        sim.step();
        const now = units.map((u) => u.s.ad);
        now.forEach((v, i) => void (v - last[i]! > 0.1 && rises[i]!++));
        last = now;
      }
      expect(Math.max(...rises)).toBe(1);
    });

    it('nobody gets two personal gifts from Ionic Spark fans', () => {
      const own = inBand('DA_IonicSpark19', 5).map((id, i) => placed(id, 3, i));
      const { sim, units } = start(own, {}, [placed(tanks[0]!, 0, 3, { bonus: { hp: 1e6 } })]);
      const power = () => units.map((u) => u.s.ad + u.s.ap);
      const before = power();
      sim.run(8.1);
      const gifts = power().map((v, i) => v - before[i]! > 0.2);
      expect(gifts.filter(Boolean).length).toBe(2);
    });

    it('three waves of Ionic Spark fans hit every enemy, each harder than the last', () => {
      const ids = data.units.filter((u) => u.shop && u.traits.includes('DA_IonicSpark19')).map((u) => u.id);
      const own = ids.slice(0, 10).map((id, i) => placed(id, 3 - Math.floor(i / 7), i % 7));
      const spatula = ids.length < 10 ? 10 - ids.length : 0;
      for (let i = 0; i < spatula; i++) own.push(placed(tanks[i + 1]!, 1, i, { items: ['DA_IonicSpark19_Emblem'] }));
      const foe = [0, 3, 6].map((c) => placed('DA_Ezreal19', 3, c, { bonus: { hp: 1e6 } }));
      const { sim, foes } = start(own, { params: { DA_IonicSpark19: { prismatic: true } } }, foe);
      const waves = foes.map((x) => {
        const raw: number[] = [];
        x.on('taken', (h) => void (h.by === 'DA_IonicSpark19' && raw.push(h.raw)));
        return raw;
      });
      sim.run(7);
      for (const w of waves) expect(w).toEqual([350, 700, 1050]);
    });

    it('ten members of Ionic Spark stay golden until the prismatic quest is done', () => {
      const own = [placed('DA_Jinx19', 3, 3)];
      const tier = (more: Partial<TeamSetup>) =>
        start(own, { traitBonus: { DA_IonicSpark19: 9 }, ...more }).sim.teams[0].traits.get('DA_IonicSpark19');
      expect(tier({})).toEqual({ count: 10, tier: 3 });
      expect(tier({ params: { DA_IonicSpark19: { prismatic: true } } })).toEqual({ count: 10, tier: 4 });
    });

    it("Janna's tornado crosses the board in her own column", () => {
      const foe = [placed(tanks[0]!, 3, 6), placed('DA_Ezreal19', 3, 0)];
      const { sim, units, foes } = start([placed('DA_Janna19', 3, 0)], {}, foe);
      const up = new Map<Unit, number>();
      while (sim.t < 1.8) {
        sim.step();
        for (const x of foes) if (x.has('airborne') && !up.has(x)) up.set(x, sim.t);
      }
      const inColumn = foes.filter((x) => Math.abs(x.pos.x - units[0]!.pos.x) < 0.6);
      expect([...up.keys()].every((x) => inColumn.includes(x))).toBe(true);
      expect(up.size).toBe(1);
      expect([...up.values()][0]).toBeGreaterThan(0.7);
    });
  });

  describe('starting values set by hand', () => {
    it('are used as they are', () => {
      const own = placed('DA_Ezreal19', 3, 3, { hpPct: 0.4, mana: 17, bonus: { ad: 0.5, armor: 12 } });
      const { units } = start([own]);
      const plain = start([placed('DA_Ezreal19', 3, 3)]).units[0]!;
      const u = units[0]!;
      expect(u.hp).toBeCloseTo(u.maxHp * 0.4);
      expect(u.mana).toBe(17);
      expect(u.adRatio - plain.adRatio).toBeCloseTo(0.5);
      expect(u.armor - plain.armor).toBeCloseTo(12);
    });
  });

  it('player damage depends on the stage and the survivors', () => {
    const strong = tanks.slice(1, 4).map((id, i) => placed(id, 0, i * 2, { star: 4 }));
    for (const [stage, base] of [
      [2, 2],
      [4, 7],
      [5, 9],
    ] as const) {
      const r = fight(data, scenario(strong, [placed('DA_Ezreal19', 3, 3, { star: 1 })], { stage }), 1);
      expect(r).toMatchObject({ winner: 0, survivors: [3, 0], playerDamage: [0, base + 3] });
    }
  });
});
