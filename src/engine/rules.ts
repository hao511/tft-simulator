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

  /** Attacks per second cannot exceed this. */
  maxAttackSpeed: 6,
  /** Share of an attack cycle that passes before the hit or projectile is released. */
  attackWindup: 0.3,
  /** Hexes per second a basic attack projectile travels. */
  projectileSpeed: 11,
  /** Hexes per second. Champions walk 550 units/s and hexes are 180 units apart. */
  moveSpeed: 550 / 180,
  dashSpeed: 9,

  /** Default time from the start of a cast to its effect, and until the champion can act again. */
  castWindup: 0.3,
  castTime: 0.6,
  /** No mana is gained for this long after an ability goes off. */
  manaLock: 1,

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
