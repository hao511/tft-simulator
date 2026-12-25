import type { RoleClass } from '../data/types.ts';

/** Game units between the centers of two neighboring hexes. */
export const HEX = 240;
/** Game units a champion walks per second. */
export const WALK_SPEED = 550;

/**
 * Game rules that are not part of the exported data. `docs/MECHANICS.md` lists where each
 * number comes from and which ones are estimates.
 */
export const RULES = {
  /** Simulation steps per second. */
  tickRate: 30,
  /** Overtime starts here (seconds) ... */
  overtimeAt: 30,
  /** ... and an undecided fight ends here, counting as a loss for both sides. */
  endAt: 45,
  /** Added every second of overtime. */
  overtime: { damage: 0.1, attackSpeed: 0.1, antiHeal: 0.1, antiHealCap: 0.7, ccCut: 0.1, ccCutCap: 0.7, speed: 0.5 },

  /** A target can be attacked from this many hex widths farther than the range, in a straight line. */
  attackReach: 0.6,
  /** Attacks per second cannot exceed this. */
  maxAttackSpeed: 5,
  /** Seconds until a hit or projectile is released at base attack speed, for champions not in `timings.json`. */
  attackWindup: 0.3,
  /** Share of the attack cycle after the release during which the champion cannot cast or move yet. */
  attackRecovery: 0.15,
  /** Hexes per second. */
  moveSpeed: WALK_SPEED / HEX,
  /** Game units per second that a role walks faster. The role texts do not mention it. */
  roleSpeed: { Fighter: 200, Assassin: 200 } as Partial<Record<RoleClass, number>>,
  dashSpeed: 1800 / HEX,
  /** Hexes per second of ability projectiles, and of basic attacks for champions not in `timings.json`. */
  projectileSpeed: 2000 / HEX,

  /** Pause before the extra projectile of the Encore trait. */
  encoreDelay: 0.15,
  /** How far a ricochet can jump. Jumps over 3.7 hexes were seen, longer ones may be possible. */
  ricochetRange: 4,
  /** Hexes per second. */
  ricochetSpeed: 16,

  /** Default time from the start of a cast to its effect, and until the champion can act again. */
  castWindup: 0.35,
  castTime: 1,

  /** Tanks gain mana from damage taken: share of pre- and post-mitigation damage, capped per hit. */
  damageMana: { pre: 0.01, post: 0.03, cap: 42.5 },
  /** Critical strike chance above 100% turns into critical strike damage at this rate. */
  critOverflow: 0.5,
  /** Critical strike damage granted by every source of Precision after the first. */
  extraPrecision: 0.1,

  burnTick: 1,
  /** A champion that hurt an enemy this recently shares the takedown. */
  takedownWindow: 3,

  /** Health a player loses on defeat, by stage (1-8), plus one per surviving enemy champion. */
  stageDamage: [0, 2, 6, 7, 9, 11, 17, 150],
} as const;

export const DT = 1 / RULES.tickRate;

/** Stage the Fighter role's attack speed starts and stops growing at. */
export const FIGHTER_STAGES = [2, 7] as const;
