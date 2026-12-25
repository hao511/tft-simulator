# Combat mechanics

How the simulator resolves a fight, where each rule comes from, and what is estimated. Numbers of champions, traits, items and augments are not listed here because they come with the data of each patch, see [DATA.md](DATA.md).

The constants on this page live in `src/engine/rules.ts`. A rule marked **estimate** is a value the game does not publish. If you can measure one better, please [say so](https://github.com/hao511/tft-simulator/issues/new/choose).

- [Time](#time) · [Attributes](#attributes) · [Roles](#roles) · [Basic attacks](#basic-attacks) · [Mana and casting](#mana-and-casting)
- [Damage](#damage) · [Healing, shields and Burn](#healing-shields-and-burn) · [Status effects](#status-effects) · [Movement and targeting](#movement-and-targeting)
- [Overtime and the end of a round](#overtime-and-the-end-of-a-round) · [Partly estimated effects](#partly-estimated-effects) · [Cross-checks](#cross-checks) · [How much the estimates matter](#how-much-the-estimates-matter)

## Time

A fight advances in steps of 1/30 s. Champions act one after another in an order that is random for each fight and reversed in every other step, so neither side has an advantage.

## Attributes

| Rule                                                                                                                                          | Source                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Bonuses of the same kind add up: attack damage, ability power, attack speed, health in percent, Damage Amp, critical strike chance and damage | [18.4] and [19.1] for health, [19.1] for attack speed |
| Durability from several sources multiplies: 20% and 50% leave 40% of the damage                                                               | [19.1]                                                |
| "Increases bonus … from all sources" (Deathblade, Rabadon's Deathcap) multiplies the sum of all bonuses                                       | item text                                             |
| Bonuses to mana from all sources multiply                                                                                                     | [19.1]                                                |
| Ability damage at 4 stars is 1.7 times the value at 3 stars unless the data says otherwise                                                    | [17.1]                                                |
| Attack speed is capped at 5 attacks per second                                                                                                | [wiki][as]                                            |
| When maximum health rises, current health rises by the same amount                                                                            | as in League of Legends                               |

## Roles

What a role does is read from its description, so changes apply by themselves.

| Role       | Mana per attack | Also                                                                                                                                     |
| ---------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Tank       | 5               | Mana from damage taken: 1% of it before and 3% after mitigation, at most 42.5 per hit ([wiki][mana]). Preferred target at equal distance |
| Fighter    | 10              | 5–30% attack speed depending on the stage. It grows evenly from stage 2 to stage 7 (**estimate**: only both ends are known)              |
| Assassin   | 10              | 15% less damage from everyone except the current target ([16.1])                                                                         |
| Marksman   | 10              |                                                                                                                                          |
| Caster     | 7               | 2 mana per second                                                                                                                        |
| Specialist | own resource    |                                                                                                                                          |

## Basic attacks

An attack has a windup, then the hit or projectile is released, then the cycle continues at the current attack speed.

- **Windup and projectile speed** of each champion come from the game files of its most recent appearance, collected by [CommunityDragon][cdragon]. They belong to the animation and hardly change between sets. Champions without an entry use 0.3 s and 2000 units per second (**estimate**). The windup gets shorter with attack speed.
- Attacks from a neighboring hex hit right away. Others arrive when the projectile does.
- An attack is cancelled when the target leaves the range during the windup, or by a stun.
- The attacker stands still for another 15% of the attack cycle after the release (**estimate**).
- Mana is gained when the attack is released.
- Extra bolts and ricochets that deal a share of an attack's damage apply on-hit effects at the same share ([17.1]).

## Mana and casting

- A champion casts as soon as it has enough mana, its current target is in range and it is not busy. The next attack starts right after the cast.
- Mana above the maximum is kept for the next cast, up to one more bar ([14.15], [wiki][mana]).
- No mana is gained during a cast, and for at least one second after it starts ([wiki][mana]). [TFTraits][casts] assumes that only the cast itself counts, which matters for casts shorter than a second. Comparing item builds with real matches did not settle it: both rules fit equally well.
- No mana is gained behind a shield from the champion's own ability ([14.15]), nor while attacks that were improved by the ability remain or a transformation lasts (**estimate**, applies to a few champions).
- **Cast times are rounded.** The data export has none, so abilities are grouped by the lengths that [TFTraits][casts] lists for the current set. By default the effect comes 0.35 s after the start of a cast and the champion acts again after 1 s. Other groups are quick (0.2 s and 0.5 s), slow (0.5 s and 1.5 s) and long (0.5 s and 2 s), and a script can set its own times. Channelled abilities last as long as their description says.
- Abilities without an animation take effect at once and do not interrupt attacks ([TFTraits][casts]).
- A stun pauses a cast that has already started.

## Damage

For each hit, in this order:

1. **Amount** from the ability's formula or the attack damage
2. × (1 + all Damage Amp added up)
3. × critical strike damage, if it is one
4. × (1 − Weaken of the attacker), × overtime bonus, × (1 + Vulnerable of the target)
5. A share that is redirected to somebody else is taken away here
6. Physical and magic damage: × 100 / (100 + resist), after Sunder or Shred and penetration
7. Physical and magic damage: × what each source of Durability lets through, then flat damage reduction
8. Shields absorb first, the one that expires next before the others. The rest is lost health

| Rule                                                                                                                  | Source                                                                       |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Abilities can critically strike only with Precision. Each further source of Precision adds 10% critical strike damage | item text                                                                    |
| Critical strike chance above 100% becomes critical strike damage at half the rate                                     | [13.23]                                                                      |
| Sunder and Shred do not add up with themselves                                                                        | item texts of earlier sets. That the strongest one counts is an **estimate** |
| True damage ignores armor, magic resist and Durability                                                                | **estimate** for Durability                                                  |
| Omnivamp heals for a share of the damage after mitigation, but not of damage over time                                | tooltip, **estimate** for damage over time                                   |
| Damage over time from abilities cannot critically strike or trigger on-hit effects                                    | **estimate**                                                                 |
| Champions that hurt the victim within the last 3 seconds get a takedown                                               | **estimate**                                                                 |

## Healing, shields and Burn

- Healing is multiplied by (1 + the target's bonus to healing received), (1 + the healer's bonus to healing provided) and (1 − Wound). Shields work the same but ignore Wound.
- Burn deals a share of maximum health as true damage once per second. The champion that hurt the target last gets the credit.
- Healing Orbs heal at once: the ally with the lowest share of health within 3 hexes of the fallen enemy, otherwise the closest one ([18.1]).

## Status effects

| Effect         | What it does                                                                       |
| -------------- | ---------------------------------------------------------------------------------- |
| Stun, airborne | No movement, attacks or casting. The champion keeps its target afterwards ([18.1]) |
| Slow           | Less attack speed ([17.1])                                                         |
| Weaken         | Deals less damage ([17.1])                                                         |
| Sunder, Shred  | Less armor, less magic resist                                                      |
| Wound          | Receives less healing                                                              |
| Unstoppable    | Immune to crowd control                                                            |
| Untargetable   | Cannot be targeted or hit. Everyone aiming at the champion picks a new target      |

The same effect from two sources does not add up: the stronger one counts for as long as it lasts.

## Movement and targeting

- Champions walk from hex to hex along the shortest free path at 500 units per second, and a hex is 240 units wide ([game files][cdragon]). Of equally short paths they take the one that stays closer to the target, then chance decides (**estimate**). Dashes use 1800 units per second unless the ability is known to be slower or faster (**estimate**).
- A champion takes the closest enemy. At equal distance Tanks come first (role text), then the smaller straight-line distance, then chance (**estimate**).
- When the target leaves attack range, another enemy in range is preferred before following it ([17.1]). While walking, the closest enemy is looked up again on every hex.
- When every way to the target is blocked, the champion goes for the closest enemy it can reach, or waits (**estimate**).
- Enemies that cannot be targeted by attacks are ignored by everything that picks an attack target ([19.1]).
- During a fight, chance decides whenever an ability or effect could just as well pick another enemy, ally or hex (**estimate**). Which half of the arena a team has makes no difference.

## Overtime and the end of a round

| Rule                                                                                                                                                | Source                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Overtime starts after 30 seconds and lasts 15 seconds                                                                                               | [wiki][wiki]                                        |
| Every second adds 10% damage, 10% attack speed, 10% less healing and shielding received (up to 70%) and 10% less crowd control duration (up to 70%) | [13.22]                                             |
| Champions move 50% faster in overtime                                                                                                               | **estimate**, the patch notes only say "flat bonus" |
| An undecided round is a loss for both players                                                                                                       | [wiki][wiki]                                        |
| Losing costs 0/2/6/7/9/11/17/150 health by stage, plus 1 for each surviving enemy champion                                                          | [14.8], [16.1]                                      |
| Summons fight, but do not add to the damage                                                                                                         | [19.2] and earlier                                  |

## Partly estimated effects

The app marks these with a yellow dot. Numbers are official, but the listed detail is not public.

| Effect                                                                                                    | What is estimated                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nidalee, Zoe, Nunu & Willump, Yorick, Baron Nashor, Smeech, Thresh, Akali (K/DA), Lulu, Seraphine (Indie) | Paths, delays or the choice of targets of an ability with several parts                                                                                                            |
| Encore                                                                                                    | The copy of a projectile follows 0.15 s later                                                                                                                                      |
| Trickshot                                                                                                 | Ricochets reach 3 hexes and deal a share of the damage before mitigation                                                                                                           |
| Ionic Spark                                                                                               | Personal gifts reach one member at a time, those with the most items first. The prismatic form sends 3 fans every 4 seconds                                                        |
| Illbeats                                                                                                  | Health and attack speed per decibel follow [community](https://www.hexandroll.com/en/guides/tft-illbeats-guide/) [tables](https://blitz.gg/tft/articles/tft-set-19-illbeats-guide) |
| Rock                                                                                                      | Health of the Rock Idol by stage, and its Attack Damage and Ability Power for every star level, approximate the values on [TFTraits][rock]                                         |
| Collab                                                                                                    | Inspiration comes once per fight after 8 instances of damage                                                                                                                       |
| Windblessed, Boy Band                                                                                     | Path of the tornado, behavior of the clones                                                                                                                                        |
| Heartsteel                                                                                                | The tour car arrives 2 seconds into the fight                                                                                                                                      |
| Aegis of Dawn and Dusk, Zz'Rot Portal, The Indomitable, Bard's Horn                                       | Growth by stage, how enemies are pulled, or a cast without a combat effect                                                                                                         |
| Electrocharge, Dummify, The Tower, Immortalized in Theater                                                | Range, or health of the dummy at each stage ([17.3], [18.4], [19.1])                                                                                                               |

Effects that depend on earlier rounds, such as permanent stacks, start at a typical value and can be set in the app.

## Cross-checks

How the simulator compared with independent sources in patch 19.2:

| Compared with                                                                                                                          | Result                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Damage per second](https://tftraits.com/damage/) of 64 champions with three items, by TFTraits                                        | Half of them are between 0.89 and 1.18 times the listed value, the median is 0.99                                                                         |
| [Survival time](https://tftraits.com/tanks/) of 29 tanks under steady damage, by TFTraits                                              | 20 of them are within 10% of the listed value, the median is 0.99                                                                                         |
| Average placement of 136 boards at level 8 and 125 at level 9 in real matches (MetaTFT)                                                | Boards that win more often against the others place better, the correlation is 0.43 at level 8 and only 0.16 at level 9                                   |
| Placement by item build in real matches (MetaTFT), 110 pairs of champion and composition with 5 to 14 builds each                      | Builds that win more simulated fights also place better in 82 pairs, the correlation is 0.28 on average (weak)                                            |
| Gain from Spear of Shojin or Blue Buff over other items in real matches (MetaTFT), 57 pairs of champion and composition                | The simulated gain correlates with how often players choose them (0.57) and with how well they place (0.46)                                               |
| Hexes that players use most in real matches (MetaTFT) for 42 boards at level 8, against random hexes, with the same team on both sides | They win more often on all 42 boards, 84% of the fights on average. When the other side at least has everybody in a sensible row, it is 39 boards and 70% |
| Which of two comps places worse when the other one is in the same lobby (MetaTFT), 121 pairs with a difference of at least 0.3         | The simulator names the same winner in 64% of them, chance would give 50%                                                                                 |

TFTraits calculates its values as well, so this shows that two independent models agree, not that both are right. The largest differences come from traits that only one of them includes. Placements depend on much more than one fight, from gold to the choice of opponents, so the rows that use them are rough checks. Nothing here has been compared with recordings of real fights yet.

## How much the estimates matter

Changing one estimate at a time shows how far a result can be trusted. The changes were: champions walk 20% slower or 25% faster, any of the closest enemies can become the target, no pause or twice the pause after an attack, and casts that take 1.3 seconds instead of 1.

- **Win rates** of 15 even matchups moved by 10 points on average, and by less than 25 points in nine of ten cases. Smaller differences between two boards say little.
- **Front and back rows** kept their effect. A carry with range in the front row, or tanks in the last one, did worse in all 108 cases.
- **Left and right** matter as well, mostly because they decide who is attacked first. No such effect turned around, but in 14 of 78 cases it faded to about even.

The last two were measured with the [strong comps](DATA.md#strong-comps) of 25 December 2026 against themselves, so that nothing but the hexes was different.

## How good suggested positions are

The [search for positions](ARCHITECTURE.md#finding-positions) was tried on 24 matchups of the same strong comps, beginning with the positions they are imported with. In 12 of them its first suggestion was clearly better, by at least 20 points on average of the two win rates it shows. These are the win rates of the 12, measured again with other seeds:

| The other side                 | Before | Suggested |
| ------------------------------ | -----: | --------: |
| stands as it did in the search |    26% |       83% |
| has moved one champion         |    33% |       68% |
| has moved three champions      |    34% |       55% |
| has swapped left and right     |    40% |       57% |
| lines up in a different way    |    37% |       43% |

With other walking speeds, pauses after an attack and cast times, one change at a time as above, the suggestions still won between 77% and 80% of the fights. They never fell behind the first positions.

So a suggestion is an answer to one particular board and holds up well against the estimates. It is not a better formation in general: once the other side has lined up in a different way, hardly anything of the advantage is left.

[mana]: https://wiki.leagueoflegends.com/en-us/TFT:Mana
[casts]: https://tftraits.com/cast-timelines/
[rock]: https://tftraits.com/traits/rock/
[cdragon]: https://www.communitydragon.org/
[as]: https://wiki.leagueoflegends.com/en-us/TFT:Attack_Speed
[wiki]: https://wiki.leagueoflegends.com/en-us/Teamfight_Tactics_(game)
[13.22]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-13-22-notes/
[13.23]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-13-23-notes/
[14.8]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-14-8-notes/
[14.15]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-14-15-notes/
[16.1]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-16-1/
[17.1]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-17-1/
[17.3]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-17-3/
[18.1]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-18-1/
[18.4]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-18-4/
[19.1]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-1/
[19.2]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-2/
