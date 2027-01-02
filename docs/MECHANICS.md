# Combat mechanics

How the simulator resolves a fight, where each rule comes from, and what is estimated. Numbers of champions, traits, items and augments are not listed here because they come with the data of each patch, see [DATA.md](DATA.md).

The constants on this page live in `src/engine/rules.ts`. A rule marked **estimate** is a value the game does not publish. If you can measure one better, please [say so](https://github.com/hao511/tft-simulator/issues/new/choose). The clips in Riot's [overview of the set][overview] show real fights and are a good place to start.

- [Time](#time) · [Attributes](#attributes) · [Roles](#roles) · [Basic attacks](#basic-attacks) · [Mana and casting](#mana-and-casting)
- [Damage](#damage) · [Healing, shields and Burn](#healing-shields-and-burn) · [Status effects](#status-effects) · [Movement and targeting](#movement-and-targeting)
- [Overtime and the end of a round](#overtime-and-the-end-of-a-round) · [Partly estimated effects](#partly-estimated-effects) · [Cross-checks](#cross-checks) · [Real fights](#real-fights) · [How much the estimates matter](#how-much-the-estimates-matter)

## Time

A fight advances in steps of 1/30 s. Champions act one after another in an order that is random for each fight and reversed in every other step, so neither side has an advantage. Effects that repeat keep their pace even when the interval ends between two steps.

## Attributes

| Rule                                                                                                                                          | Source                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Bonuses of the same kind add up: attack damage, ability power, attack speed, health in percent, Damage Amp, critical strike chance and damage | [18.4] and [19.1] for health, [19.1] for attack speed                   |
| Durability from several sources multiplies: 20% and 50% leave 40% of the damage                                                               | [19.1]                                                                  |
| "Increases bonus … from all sources" (Deathblade, Rabadon's Deathcap) multiplies the sum of all bonuses                                       | item text                                                               |
| Bonuses to mana from all sources multiply                                                                                                     | [19.1]                                                                  |
| Ability damage at 4 stars is 1.7 times the value at 3 stars unless the data says otherwise                                                    | [17.1]                                                                  |
| Attack speed is capped at 5 attacks per second                                                                                                | [wiki][as]                                                              |
| When maximum health rises, current health rises by the same amount                                                                            | as in League of Legends; a Swain gained 690 of both when he transformed |

## Roles

What a role does is read from its description, so changes apply by themselves.

| Role       | Mana per attack | Also                                                                                                                                     |
| ---------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Tank       | 5               | Mana from damage taken: 1% of it before and 3% after mitigation, at most 42.5 per hit ([wiki][mana]). Preferred target at equal distance |
| Fighter    | 10              | 5, 10, 20, 30 and 30% attack speed in stages 2 to 6 ([15.4]), on top of items, traits and augments                                       |
| Assassin   | 10              | 15% less damage from everyone except the current target ([16.1])                                                                         |
| Marksman   | 10              |                                                                                                                                          |
| Caster     | 7               | 2 mana per second                                                                                                                        |
| Specialist | own resource    |                                                                                                                                          |

## Basic attacks

An attack has a windup, then the hit or projectile is released, then the cycle continues at the current attack speed.

- **Windup and projectile speed** of each champion come from the game files of its most recent appearance, collected by [CommunityDragon][cdragon]. They belong to the animation and hardly change between sets. Champions without an entry use 0.3 s and 2000 units per second (**estimate**). The windup gets shorter with attack speed. The first attacks of 28 champions were seen at least twice in broadcasts of patch 19.2b, and for 19 of them the windup fits within 0.08 s. Only Nidalee's is corrected, from 0.6 to 0.24 s, after three fights.
- The first attack of a fight begins 0.15 s after others set off, and so does the first one after a walk. The mana bars show 0.19 s in the middle of 109 attacks of 43 champions, and 0.14 s in the middle of 63 attacks after a walk. The damage numbers of ten first attacks in five fights show 0.05 to 0.2 s, 0.12 s in the middle.
- Attacks from a neighboring hex hit right away. Others arrive when the projectile does.
- An attack is cancelled when the target leaves the range during the windup, or by a stun.
- The attacker does not walk for another 15% of the attack cycle after the release (**estimate**), but a cast does not wait for it. In boxbox's [broadcast][vod] of 24 December 2026, ten champions set out between 0 and 0.5 s after their target had died, half of them within 0.1 s, which is in the same range as in the simulator.
- Mana is gained when the attack is released.
- Extra bolts and ricochets that deal a share of an attack's damage apply on-hit effects at the same share ([17.1]).

## Mana and casting

- A champion casts as soon as it has enough mana, its current target is in range and it is not busy. In broadcasts of patch 19.2b the cast begins together with the attack that fills the bar, although the bar itself falls only 0.25 s later. When regeneration fills it, the cast does not wait for an attack that is still drawn back, it takes its place: 13 of 126 casts began in the middle of a windup.
- After a cast the next one can begin at once. The next attack or step begins 0.1 s later: in 70 casts of 24 champions the pause was 0.12 s in the middle. It does not wait for the attack speed.
- Mana above the maximum is kept for the next cast, but only from the gain that fills the bar, and never from damage taken ([14.15]). A full bar gains nothing. The [broadcast][vod] agrees: after four casts of one Yone 13%, 21%, 2% and 11% of a bar are left, and this rule gives 12%, 20%, 0% and 12%.
- **Kai'Sa** is the exception: ten casts in three fights left nothing in her bar, although some mana was above the maximum.
- Regeneration comes four times a second, at moments that differ from champion to champion, as the bars in more than 30 fights show. The simulator spreads it evenly, which gives the same on average.
- No mana is gained during a cast ([wiki][mana]). The wiki also names a minimum of one second, but the bars of Jax, Evelynn and Pyke move again after 0.57 to 0.65 s.
- **Mana lock.** Riot does not list which abilities keep the bar empty after the cast. These do in recordings, or are listed by [TFTraits][casts]:
  - A shield from the champion's own ability, until it breaks or ends ([14.15]). For Shyvana this takes 4.1 to 4.6 s when nobody breaks it, and 1.5 to 2.6 s when somebody does.
  - Abilities that last for some time: the field of Nasus (about 6 s in six fights), the forms of Kayle, Kobuko, Gragas, Dr. Mundo and Aphelios, the drain of Thresh, the shroud of Akali (True Damage), and Mordekaiser for the rest of the fight.
  - Attacks improved by an ability. The bar of Vayne is empty for 2.8 s and that of Twisted Fate for 3.7 to 4 s: it moves again with the first normal attack, also for Briar. The same rule for Ashe is an **estimate**. Graves gets mana from his last volley already.
  - Nothing gives mana during a lock: no attack, no damage taken, no regeneration and no item.
- **Cast times** are not in the data export. Those of most champions were [measured](#cast-times) in broadcasts of patch 19.2b. The others are grouped by the lengths that [TFTraits][casts] lists for the current set: by default the effect comes 0.35 s after the start of a cast, which ends after 1 s. Other groups are quick (0.2 s and 0.5 s) and slow (0.5 s and 1.5 s). Channelled abilities last as long as their description says.
- Many abilities do something the moment the cast begins, before the bar falls: the heals of Alistar, Garen, Gragas, Illaoi and Lillia, the shields of Annie, Braum, Galio, Leona, Shyvana and Tibbers, and the dashes of Kayn, Lucian, Qiyana and Yasuo.
- Abilities without an animation take effect at once and do not interrupt attacks ([TFTraits][casts]).
- A stun during the windup of a cast delays its effect (**estimate**). After that it changes nothing: in Riot's [clip of the Pentakill trait][overview] Yorick is stunned in the middle of his solo, plays on, and attacks right after the stun.

## Damage

For each hit, in this order:

1. **Amount** from the ability's formula or the attack damage
2. × (1 + all Damage Amp added up), but not for Burn
3. × critical strike damage, if it is one
4. × (1 − Weaken of the attacker), × overtime bonus, × (1 + Vulnerable of the target)
5. A share that is redirected to somebody else is taken away here
6. Physical and magic damage: × 100 / (100 + resist), after Sunder or Shred and penetration
7. Physical and magic damage: × what each source of Durability lets through, then flat damage reduction
8. Shields absorb first, the one that expires next before the others. The rest is lost health

| Rule                                                                                                                  | Source                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Abilities can critically strike only with Precision. Each further source of Precision adds 10% critical strike damage | item text                                                                                                                 |
| Critical strike chance above 100% becomes critical strike damage at half the rate                                     | [13.23]                                                                                                                   |
| Sunder and Shred do not add up with themselves                                                                        | item texts of earlier sets. That the strongest one counts is an **estimate**                                              |
| True damage ignores armor, magic resist and Durability                                                                | [wiki][true]                                                                                                              |
| Damage Amp and critical strikes raise true damage as well, but not Burn                                               | measured, see [Vayne](#real-fights) and [Thresh](#real-fights). The [wiki][true] says that true damage ignores Damage Amp |
| Omnivamp heals for a share of the damage after mitigation, but not of damage over time                                | tooltip, **estimate** for damage over time                                                                                |
| Damage over time from abilities cannot critically strike or trigger on-hit effects                                    | **estimate**                                                                                                              |
| Champions that hurt the victim within the last 3 seconds get a takedown                                               | **estimate**                                                                                                              |

## Healing, shields and Burn

- Healing is multiplied by (1 + the target's bonus to healing received − Wound) and (1 + the healer's bonus to healing provided). Shields work the same but ignore Wound. That Wound and the bonus add up was measured with Crownguard (20%) in four casts of three games: Amumu heals for 550 with two stars and 693 with three, Thresh twice for 523, which is 87% of their amounts. Multiplied it would be 80%.
- Burn deals a share of maximum health as true damage once per second. The champion that applied it gets the credit, also when others hurt the target afterwards: the damage panels of seven fights below show it. When several champions apply it, the one whose Burn lasts longest gets the credit, which is an **estimate**.
- Healing Orbs heal at once: the ally with the lowest share of health within 3 hexes of the fallen enemy, otherwise the closest one ([18.1]).

## Voidspawn

The data export does not have the Voidspawn of Zz'Rot Portal. Its health was read off the health bars in broadcasts of 19.2b, to about 30: 1400, 1800, 2400, 2750 and 3250 in stages 2 to 6. Stage 4 was read in two games, stages 2 and 3 in [one][portal] of them, stages 5 and 6 in the [other][portal2]. The Voidspawn has one star in stages 2 and 3, two in stages 4 and 5, and three in stage 6. It also gets what Frontman and Heartsteel give to the whole team. Stage 1 uses the numbers of stage 2.

In a fight of stage 5, its eleven hits on three champions fit an attack damage of 135 with two stars. That one star has 90 and three stars have 202.5 follows from the usual factor of 1.5 (**estimate**). It strikes every 1.43 seconds, which is an attack speed of 0.7. Armor and magic resist (30) are the last ones that were published ([14.7]).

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

- When the fight starts, champions with range choose their target before anyone moves ([15.4]).
- Champions walk from hex to hex along the shortest free path at 550 units per second, Fighters and Assassins at 750. A hex is 240 units wide ([game files][cdragon]). The speeds are measured in boxbox's [broadcast][vod] of 24 December 2026, which was patch 19.2b: 0.44 s per hex, and 0.32 s for Fighters. The role texts leave the difference out, but [16.2] mentions it for Fighters and [TFTips][tips] for both roles. Akali crossed 3.1 hexes in 1.05 s, so Assassins are as fast as Fighters. Not everything fits: Jax and Kayn were still this fast in the middle of fights, but some walks of Pyke, Gwen and Viego from the eighth second on were hardly faster than those of the others. No source explains it, so the simulator leaves them fast for the whole fight (**estimate**).
- Of equally short paths they take the one that stays closer to the target, then chance decides (**estimate**). Dashes use 2500 units per second, measured for Graves and Lucian in the same broadcast. That the other dashes without a speed of their own are as fast is an **estimate**.
- Range is measured in a straight line, from the center of one hex to the center of the other. Champions with a range of four attacked enemies 4.58 hex widths away in the broadcast, which is five steps on the hexes. One with a range of two did not attack an enemy at 2.65. The simulator adds 0.6 hex widths to every range. The exact limit is an **estimate**.
- A champion takes the closest enemy in range. If nobody is, it goes for the enemy it can attack after the fewest steps around everyone else, which is not always the closest one. On every hex it looks around again. This comes from the broadcast as well: a champion whose way to the closest enemy is taken does not walk around the crowd, but turns to somebody else at once.
- Among equally close enemies Tanks come first (role text), then the smaller straight-line distance, then chance (**estimate**).
- When the target leaves attack range, another enemy in range is preferred before following it ([17.1]).
- When there is no way to any enemy, the champion waits (**estimate**).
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

| Effect                                                                   | What is estimated                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zoe, Nunu & Willump, Thresh, Akali (K/DA), Lulu, Seraphine, Miss Fortune | Paths, delays or the choice of targets of an ability with several parts                                                                                                                                                                                                                                                                                 |
| Rell                                                                     | Only with three stars: that the herd deals the damage of one wave per second to everybody it has reached, and for 4 seconds. Her cast while mounted was not seen with three stars                                                                                                                                                                       |
| Baron Nashor                                                             | Where exactly his eight musicians land and which enemy each of them plays at                                                                                                                                                                                                                                                                            |
| Taliyah, Qiyana                                                          | Which line Taliyah's wave takes and that nobody can hit her until she is back, and when Qiyana dashes before she strikes                                                                                                                                                                                                                                |
| Vladimir                                                                 | How many hexes an enemy is away from the chandelier, which lands between two rows: here it is the straight line                                                                                                                                                                                                                                         |
| Ionic Spark                                                              | The prismatic form. That there are three waves, 1.5 seconds apart, is listed by [TFTraits][ionic], their damage of 700 and that they ignore half of the magic resist by the [notes][19.2]. How they "ramp up over combat" is not public, and nobody reached it in the games that were looked at: here they deal 50%, 100% and 150% of it to every enemy |
| Heartsteel                                                               | The tour car arrives 2 seconds into the fight. Seven members gain 120% more of their bonuses, as eight champion panels from seven broadcasts show, while the tooltip promises 140%                                                                                                                                                                      |
| Aegis of Dawn and Dusk, The Indomitable, Bard's Horn                     | Growth by stage, how enemies are pulled, or a cast without a combat effect                                                                                                                                                                                                                                                                              |
| Zz'Rot Portal                                                            | Armor and magic resist of the Voidspawn, and its attack damage with one and three stars                                                                                                                                                                                                                                                                 |
| The hero augments of Annie, Elise, Kennen, Lillia, Renekton and Sett     | Delays, paths or the choice of targets of the new ability                                                                                                                                                                                                                                                                                               |
| Electrocharge                                                            | How far it reaches: 2 hexes                                                                                                                                                                                                                                                                                                                             |
| Dummify                                                                  | The health of the champions given up, unless it is entered: 10600, from three dummies in broadcasts of 19.2b. The dummy has 75% of it and gains 1150 for every stage since, as described; over the broadcast games it grew by 700 to 1800 per stage                                                                                                     |
| The Tower                                                                | Its health in stages 3 and 4: 700 and 1250, from the last time it was published ([17.3]). In broadcasts of 19.2b it had 450 to 480 in stage 2, which is the same as then, and about 1700 in stage 5 instead of 1600                                                                                                                                     |
| Immortalized in Theater                                                  | The health of the statue ([19.1])                                                                                                                                                                                                                                                                                                                       |

Effects that depend on earlier rounds, such as permanent stacks or kills, count as 0 until they are entered in the app, so a board without them is weaker than in the game. Illbeats is an exception: an untouched mixer is filled channel by channel.

## Cross-checks

How the simulator compared with independent sources in patch 19.2, before most of the [cast times](#cast-times) were measured:

| Compared with                                                                                                                          | Result                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Damage per second](https://tftraits.com/damage/) of 65 champions with three items, by TFTraits                                        | Half of them are between 0.80 and 1.15 times the listed value, the median is 0.97                                                                         |
| [Survival time](https://tftraits.com/tanks/) of 29 tanks under steady damage, by TFTraits                                              | 22 of them are within 10% of the listed value, the median is 0.99                                                                                         |
| Average placement of 136 boards at level 8 and 125 at level 9 in real matches (MetaTFT)                                                | Boards that win more often against the others place better, the correlation is 0.53 at level 8 and 0.48 at level 9                                        |
| Placement by item build in real matches (MetaTFT), 110 pairs of champion and composition with 5 to 14 builds each                      | Builds that win more simulated fights also place better in 84 pairs, the correlation is 0.28 on average (weak)                                            |
| Gain from Spear of Shojin or Blue Buff over other items in real matches (MetaTFT), 57 pairs of champion and composition                | The simulated gain correlates with how often players choose them (0.50) and with how well they place (0.34)                                               |
| Hexes that players use most in real matches (MetaTFT) for 42 boards at level 8, against random hexes, with the same team on both sides | They win more often on all 42 boards, 86% of the fights on average. When the other side at least has everybody in a sensible row, it is 41 boards and 71% |
| Which of two comps places worse when the other one is in the same lobby (MetaTFT), 121 pairs with a difference of at least 0.3         | The simulator names the same winner in 60% of them, chance would give 50%                                                                                 |

TFTraits calculates its values as well, so this shows that two independent models agree, not that both are right. The largest differences come from traits that only one of them includes. Placements depend on much more than one fight, from gold to the choice of opponents, so the rows that use them are rough checks.

## Real fights

Recordings were gone through frame by frame. Riot's [clip of the Pentakill trait][overview] shows two solos of Yorick. "The broadcast" on this page is one game that boxbox [streamed][vod] on 24 December 2026, in patch 19.2b. Eighteen more broadcasts of the same patch were searched for single abilities.

Every champion of the set was compared with its description and its numbers. All of them were also seen casting in a recording or belong to the fights below. The Tower in stages 3 and 4, the statues of Immortalized in Theater, Electrocharge and the prismatic forms of Ionic Spark and Heartsteel were looked for as well and not found, the last two also in the records of 11,072 final boards from 1,384 games. And neither two enemies at the same distance nor walks in overtime could be told apart well enough to measure those rules.

| Measured                                                           | In the game                                      | In the simulator                                           |
| ------------------------------------------------------------------ | ------------------------------------------------ | ---------------------------------------------------------- |
| One hex on foot                                                    | 0.44 s, for Fighters 0.32 s                      | The same, because the speeds were taken from here          |
| Hexes on which 83 champions stand after 3 seconds, in eight fights |                                                  | The same hex in 88% of the simulated fights                |
| Maximum health, of which The Drop II and Burn print a share        | About 50 numbers in eight fights                 | The same numbers                                           |
| Damage and healing in the first seconds of round 5-1               | About 40 numbers                                 | The same numbers, after Seraphine and Nasus were corrected |
| Yorick's heal                                                      | 283, then 4 × 106. In Riot's clip 1,114 in total | 284, then 4 × 106. For the board in the clip 1,102         |
| Time between two hits of Miss Fortune's ball                       | 0.9 and 1.1 s                                    | 1.0 s on average                                           |

They also show details of abilities that no text mentions:

- **Baron Nashor** knocks everybody up 1.1 seconds after his mana is spent, in 13 casts from nine fights, all of them with one or two stars. He gains mana again after 2 seconds (1.8 to 2.25). What he steals already counts for the damage of that first cast: one without items dealt 106 magic damage to one of eight enemies, more than his share without the theft. His musicians land at the same time, in a wide ring around the middle of the board, start to play 0.4 to 0.7 seconds later and then play every 1.25 seconds, as four of them in three fights show. In one fight, three of four notes went to the same enemy at the edge of the board, so they do not share out four targets evenly. That each plays at the enemy closest to itself is an **estimate**.
- **Yorick** restores 40% of his heal at once and 15% every half second after it. His zone hurts at once and eight more times, and the final note lands after 2.25 seconds.
- **Seraphine** plays 30 notes in 2.5 seconds. As a Rising Star or a Superstar she also sends two volleys of bonus notes, after one and two thirds of them. Both volleys go to the same three enemies. Eight casts of patch 19.2b could be followed: in both casts of one fight a closer enemy got none, in two others her own target got none, and health does not explain the choice either. Nobody more than six hexes away was hit. So the simulator picks three at random within six hexes. She becomes a Rising Star with the first champion that reaches three stars, herself included, and a Superstar with the fourth. The simulator picks at least the stage that the board allows.
- **K'Sante** charges 0.3 seconds after the start of his cast, slams about half a second later and taunts another half second later. All enemies who can attack him from where they stand are taunted, so champions with range follow even from the back row, while melee champions have to be next to him. This held for all six casts that were looked at. That enemies he has stunned are left out was seen as well. The length of the taunt, two seconds, is an **estimate**.
- **Vayne** really moves when she tumbles: on every cast, and when she is hit, but not by Burn. The cooldown only counts for the tumbles when she is hit. She goes to the free hex within three that is the farthest from the closest enemy while her target stays in range, which fits all 11 tumbles in the broadcast. Damage Amp raises her true damage. With Infinity Edge and Giant Slayer she hit a tank for 146, and for 205 with a critical strike, twice. The 45 per second that he took from Burn mean about 4,510 health, so these are 2.5% of it times 1.30, and times 1.4. Burn itself stays the same: the Red Buff of a champion with at least 38% Damage Amp from Classical burned a two-star Yorick for 34 again and again, who has more than 3,100 health with his items alone.
- **Lucian** dashes two hexes, chosen in the same way, as soon as he casts. His two shots follow after 0.4 and 0.55 seconds. His next attack gives mana 1.3 to 1.5 seconds after the start of the cast in 22 casts, so he goes on about 0.1 seconds before his mana counts again.
- **Graves** lands next to his target. How far he goes for a target that is in range anyway is an **estimate**.
- **Nasus** opens his field 1 second after the start of his cast, and it moves with him when he walks, in two casts from two fights. It splits its five seconds into eleven parts, the first one at once.
- **Miss Fortune** shoots a ball that flies at about 1500 units per second and turns around at the edge of the board. It hits about once per second, so its twelve hits take more than ten seconds. Each deals 70% of the one before: 109, 76, 53 and 36 in one cast, 104, 73 and 48 in another. It hits a champion when it comes within 0.4 hexes: at nine hits it turned around 0.33 hexes from the middle on average, and it moves 0.2 hexes per step.
- **Zoe**'s ball flies away behind her first, passes her again 1.2 seconds after her mana is spent, and then goes for the farthest enemy with 13 hexes per second.
- **Nidalee** starts to pounce as soon as she casts above three quarters of her health. The first pounce lands after 0.5 to 0.6 seconds and the others 0.48 seconds apart, in three casts. When she has less than half of her health after that, she leaps to a far corner at once and is human again. There her heal comes as soon as the bar falls, the javelin leaves 0.75 seconds later, and the flowers grow one hex from the target in three directions. They burst one after the other, between 0.75 and 1.05 seconds after the hit.
- **Thresh** heals as soon as he casts. Half a second later he begins to drain three enemies, in twelve parts a quarter of a second apart. His Damage Amp raises them although they are true damage: in three casts of two broadcasts, with six Classical members, they show 11, 9 to 10 and 10 to 11, where 7.9, 7.0 and 7.9 would be the plain amounts. In the one cast where his bar could be read he gained about 360 maximum health, which is the raised amount as well, not the plain 250. Three casts of patch 19.2b could be followed, each with at least four enemies in reach. One left out the second closest and marked two enemies farther away, the next one of the same Thresh marked the closest three, and in the third only two marks could be read, neither of them on the closest enemy. So he does not simply take the closest: the simulator picks three at random within the 2.8 hexes from the game data.
- **Lulu** gave Whimsy to a carry in three fights and to a tank in the front in two. That it goes to the ally with the most damage dealt so far fits, but is an **estimate**. Wild Growth went to the tank with the most maximum health in all 32 casts of 15 fights, hurt or not, and to herself only once, after the tanks had died. The simulator takes maximum health for the rule. Its first damage comes a second after the growth, 1.42 to 1.53 seconds after the start of the cast.
- **Nunu & Willump** roll to the closest enemy first, straight through and about one and a half hexes further or to the edge of the board, and then turn around within half a hex to the next one. Followed through four fights, the next one was neither the closest nor the farthest enemy, but always more than two hexes away. The simulator picks one of those at random, which is an **estimate**.
- **Syndra** leaps up for her spike: the ball leaves 1.45 seconds after the start of the cast, which ends after 2 seconds. TFTraits lists 0.19 seconds, so its value for her damage is higher.
- **Ezreal** marks his target first. The blast that sets the mark off leaves half a second later.
- **Katarina** strikes twice, 0.65 seconds apart.
- **Tristana**'s bombs leave one after another, a little more than half a second apart.
- **Olaf** lies on the ground for 0.8 seconds when he comes back, while his health returns in nine steps, the first of them at the moment of his death. 16 revivals show it. Enemies who aimed at him turned to somebody else meanwhile in 12 of 31 cases, and at other moments in 26 of 708, so he cannot be targeted. He loses the first 11% of his health two seconds after his death, in 11 of the 16, and then as much every half second.
- **Swain** needs 1.5 seconds for his first cast, in which he transforms, and 0.8 seconds for the others. The text promises his damage to the enemies next to him every second, but they take the whole amount every half second: 48 before mitigation, and 60 after his second cast. Three rounds show it, two of them from the first time on, which is when he transforms. R&B does not lower it, although it does lower the missiles of Kai'Sa and the vortex of Draven.
- **Aurora** is gone after 0.55 seconds, fires from the other hex half a second later and is back after 1.65 seconds. All 12 casts show it. Her blast is wide: in eight casts from five fights it hit enemies on both sides who stood 0.87 to 1 hexes from its middle, but nobody 1.4 hexes or more from it. With this width, no hex within her reach would have hit more enemies in 9 of 12 casts. In eight of the nine several hexes were equally good, and she always took the one farthest back.
- **Garen**'s wave crosses about 7.5 hexes per second. In both casts that could be read, it hit two enemies in its middle and one 0.87 hexes beside it. That it ends 1.1 hexes beside its middle, like Qiyana's, is an **estimate**.
- **Yasuo** dashes first when his target is farther than one hex away, which delays the thrust by 0.3 seconds. His third cast lifts the target with the thrust, slams 0.7 seconds later and is over after 1.45 seconds.
- **Frontman** gives the rest of its health at the start of the first cast, not when the ability takes effect: the marks on the health bar move at that moment in ten first casts of Swain, Thresh, Kobuko and Sett from six broadcasts. When Swain transforms 0.65 seconds later, they move a second time.
- **Encore** projectiles leave 0.1 to 0.15 seconds after the ones they copy, 0.15 here.
- **Trickshot** ricochets deal their share of the damage before mitigation, then the armor of the new target counts: attacks that deal 30, or 38 once the target is sundered, both send on a 6. They need about 0.06 seconds per hex and go to the closest other enemy, counted in hexes: about 45 of 50 ricochets in six more fights did. The others jumped one hex further, and an earlier fight had a longer jump past a closer enemy. No rule was found for those. If two enemies are equally close, the game keeps to one of them, while the simulator takes the one that is closer in a straight line. The pulses of Draven's vortex do not bounce.
- **Draven**'s vortex sticks to the champion that the record hits, also when Locke teleports away with it. It pulses six times, half a second apart, the first time together with the record. When its target dies, it moves on to the closest enemy within 0.35 seconds, once over six hexes. Four deaths show it. A ricochet of the record leaves a vortex of its own with the share of the ricochet: 10 and 10 next to 49 and 49 on the same two wolves.
- **Janna**'s tornado sets out 0.2 seconds into the fight, crosses the whole board in her column at 5.5 hexes per second and lifts champions about half a hex from its middle, but not those 0.85 hexes away. Two fights show it.
- **Ionic Spark** stays golden with ten members until its prismatic quest is done. In two games with ten members the record of the game lists the golden tier, and the trait list on the screen of one of them says 10/7.
- **The Drop** has a row of its own in the damage panel, in seven fights, and so has K/DA, even with 0 damage below the breakpoint of its wave. So the damage of a trait or an augment itself counts for no champion here either. That Light up the Sky and the fans of Ionic Spark have rows as well is an **estimate**.
- The **Infernal Idol** of Rock has the health that [TFTraits][rock] lists for the stage and the stars: 760, 960, 1080 and 1670 were read off its bar in stages 2, 3 and 5, where the simulator gives 735, 963, 1085 and 1680. Below five Rock champions it has no active ability, and in six fights with three of them its mana bar stays empty.
- The instruments of **Beach Pop** break half a second after the fight begins: 0.44 to 0.58 seconds in four fights. Until then they are in the way, and afterwards their hexes are free. In round 5-5 of the broadcast Taric first steps back from one and then goes onto its hex, and in round 4-3 Graves dashes onto the hex of another.
- **Pentakill** ghouls leap out of their victim onto the free hex next to an enemy that is the closest to the middle of the board, never onto the victim's own hex. All 16 leaps that could be read in eleven fights fit, one of them over more than four hexes. They fly for about half a second, and their 200% Attack Speed wears off from the landing on. One ghoul hit 0.7 seconds after the death of its victim, and then 0.47, 0.9, 1.4, 2.05, 2.7 and 3.4 seconds after this first hit. In the simulator these are 0.6 seconds, and 0.43, 0.9, 1.43, 2.03, 2.73 and 3.67. The star level follows the breakpoint of the trait, as the mark at the health bar shows, and the data list the damage by it. The lines in the bar are 300 health apart, which gives 500 in stage 4 and 650 to 680 in stage 5, so the health also grows between the stages that the data list. Ghouls of the enemy count as victims too, twice in one fight.
- **The Iron Maiden** rises on the hex of her victim, ten times out of ten. When she is dead by the fifth kill after that, she comes back on the hex of the fifth victim. Two fights show it.
- **Illbeats** shows 13% health and 24% Attack Damage for 8 decibels, as in the table that the community measured.
- **Rakan**'s clones have half of his health, his items and their own mana. They fight and cast on after he dies.
- **Collab** champions are inspired once per fight each: the counter of the trait went up by exactly the number of members per fight, seven after fights with four and three of them and six after two fights with three, twice.
- **Twisted Fate** gets the Attack Speed and the Burn of Tango as well, not only his partner. The Chinese text names just the ally, the English one says "they". In three fights both glow, and he attacks every 1.05 to 1.1 seconds, which needs the 15%.
- **Qiyana** hits 0.45 seconds after the start of her cast. Her wave is wide: in eleven casts from eight fights it also hit enemies one hex beside its middle. One enemy next to her and one behind her were left out. It flies about 5.6 hexes per second, so enemies two hexes farther away lost their health 0.36 to 0.42 seconds later in three casts. In 12 of 31 casts she dashed one or two hexes first and hit half a second later. In the eight of them whose target is known she landed next to it. The simulator lets her do so when the wave hits more enemies from there. That fits 10 of the 15 casts whose target is known, so it is an **estimate**. The color of her ring is up to chance: in three fights blue came right after red as well as right before it.
- **Pyke**'s passive gives him a real cast: it takes as long as the others, 0.65 seconds, only the mana is free. Two casts show the delay of his next attack.
- **Rell**'s speakers send their first wave together with her shield and three more a second apart, in two casts. With three stars her cast is a different one. In the only one that was found she rides off the board 2 seconds after it began, a herd of speakers gallops over the whole board from her edge to the other one, which it reaches about 1.5 seconds after it appeared, and she comes back 6.7 seconds after the start. An enemy more than four hexes away lost no health until the herd was there and then all of it within 0.7 seconds, little by little. She dealt 23,193 damage in that fight, and between 22,300 and 23,800 in five fights of the same teams here, whose positions were guessed.
- **Taliyah**'s three rocks leave 0.4 seconds apart. On every third cast she leaves the board after 1.4 seconds and comes back on a wave from the far side, which crosses everything at 7 hexes per second and reaches almost two hexes to either side. She lands in her own back row after 3.4 seconds, on her old hex in two of four casts. That she takes the line with the most enemies, and cannot be hit while she is gone, is an **estimate**.
- **Bard** gains extra mana from attacks only while he holds his horn. His wave is 2.3 hexes wide and crosses about 4.5 hexes per second. It hits everyone three times, about 0.1 seconds apart, and each time for a third of the damage. Every enemy takes 70% of what the one before took: 173, 121, 85 and 59 on four wolves. The wave does not follow his target. In 30 casts from five broadcasts it moved in a multiple of 10 degrees. For 24 of them the enemies were counted: in 19 no other of these 36 directions hits more of them, in the other five one direction hits one more.
- **Locke** throws his three nails a third of a second apart, and they need a third of a second for four hexes. Two casts show it. Then he appears on the free hex behind his target, in five casts out of five, and deals the final damage 0.35 seconds later, in four of them.
- **Vi** stands behind her fists until the last slam. The first one lands 1.05 seconds after the start of her cast, the others 0.38 seconds apart. With EDM her next attack lands 3.4 to 3.8 seconds after the start of her cast, in five casts from three fights.
- **Smeech** hits the ground 0.6 seconds after he starts to cast and strikes four times, half a second apart. Only then do the four seconds until the next cast begin, so he casts every seven seconds. Two fights show it.
- **Zeri** runs around the edge of the arena, comes back to her hex and only then fires, 2.45 seconds after the start of her cast. The six lasers come 0.07 seconds apart, in three casts from three fights.
- **Akali** (True Damage) is gone for the whole shroud. Her bomb goes off about half a second after she comes back.
- **Akali** (K/DA) needs about 0.6 seconds for her ride across the board and attacks again 1.45 seconds after her mana is spent. The paint covers the hexes within half a hex of her line, as it does here. After her third ride she stands still. The fire starts next to her a second later, spreads at about 10 hexes per second, and the paint is gone afterwards.
- **Briar** lands 0.9 seconds after her mana is spent, slashes three times without gaining mana, and hits normally again after 2.9 to 3 seconds. Two casts show it.
- **Teemo** launches his mushroom 0.95 seconds after his last attack. It flies for one second whatever the distance and lands on a hex within four of him, so a denser group farther away is left alone. He attacks again 1.4 seconds after the launch. Four casts in two fights show it.
- **Kayle** keeps her form for 4.5 seconds. Then she rises into the air, her swords come down a second later, and she attacks again after about 1.6 to 1.8 seconds. Two fights show it.
- **Wukong** heals in five parts after the first one.
- **Gragas** heals every quarter of a second, the first time at once. **Kobuko** and **Dr. Mundo** heal 0.25 seconds after the start of their cast, and then once a second. Dr. Mundo's first heal is the big one, and he hurts the enemies around him 0.4 seconds after it. One cast of each was read number by number.
- **Malzahar**'s beam hits nine times, at once and then every quarter of a second. The first of its four explosions comes with the first hit, the others 0.65 seconds after each other. One cast was read number by number.
- **Ziggs** goes on 0.8 seconds after the start of his cast at a normal attack speed, and after 0.6 seconds with 1.5 attacks per second or more, in ten casts from five fights.
- **Vladimir** attacks again 1.35 to 1.6 seconds after the start of his cast, in eleven casts, although his mana counts after 0.95 seconds already. The chandelier of every fifth cast takes 0.85 seconds longer. In two fights all enemies lost health 1.8 seconds after the start of that cast. It lies on the middle of the board in all six fights that show one, also when the last two enemies both stand about two hexes away from there.

Other games of the same broadcast were used to compare the time between two casts. Draven cast every 5.5 seconds with a Spear of Shojin and every 5.47 in the simulator, Renata Glasc every 6.8 seconds in both, and Ahri every 2.9 and 3.0. Kai'Sa casts after every third attack in both. Senna and Lucian cast every 4.0 seconds in both, and a Senna with two Spears of Shojin in another broadcast every 1.73 to 1.8 seconds, here every 1.8. The cast times measured afterwards changed these intervals by at most 0.15 seconds.

Every fight of that game against another player from round 4-3 to 5-6 is rebuilt here, with the champions, stars, items, hexes and augments in the picture. The links open the boards in the simulator, and the simulated values are averages of 1000 fights.

| Round       | boxbox in the game | Simulated wins | Length in the game | Simulated length |
| ----------- | ------------------ | -------------: | -----------------: | ---------------: |
| [4-3][r4-3] | lost               |             0% |               22 s |           23.8 s |
| [4-5][r4-5] | lost               |             1% |             29.5 s |           30.0 s |
| [4-6][r4-6] | lost               |             0% |               22 s |           21.3 s |
| [5-1][r5-1] | lost               |            20% |               26 s |           26.9 s |
| [5-2][r5-2] | won                |           100% |             24.4 s |           24.8 s |
| [5-3][r5-3] | won                |            96% |             24.5 s |           25.3 s |
| [5-5][r5-5] | won                |            99% |             22.5 s |           22.3 s |
| [5-6][r5-6] | lost               |            39% |               26 s |           29.2 s |

The side that won is the favorite in all eight fights, though boxbox still wins 20% of the simulations of round 5-1 and 39% of those of round 5-6. In round 5-1 two items were added about six seconds after the start: the board has the opponent's Jeweled Gauntlet from the beginning and leaves out boxbox's Chain Vest, with which he would win 26%. This is not a test with unknown fights: the rules on this page were corrected with the same game. What a player has collected before, for example the decibels of Illbeats, is not in the picture and was set to a typical value.

Three fights from the end of [another game][vod2] of boxbox were not looked at before the rules above were set. They did show mistakes afterwards: the timing of Locke, Bard and Qiyana, the width of Qiyana's wave, her dash, Tango, Kai'Sa's mana, the direction of Bard's wave, Draven's vortex, the ghouls of Pentakill, Olaf's revival and Swain's damage were corrected with them.

| Round       | boxbox in the game | Simulated wins | Length in the game | Simulated length |
| ----------- | ------------------ | -------------: | -----------------: | ---------------: |
| [5-3][n5-3] | lost               |             7% |             22.5 s |           21.7 s |
| [5-6][n5-6] | lost               |            57% |             24.5 s |           24.3 s |
| [6-3][n6-3] | lost               |            53% |             23.6 s |           25.6 s |

The last two are close to even here, though boxbox lost both. In round 6-3 the difference lies in the first eight seconds. Continued from the positions, targets, health and mana that the game shows then, boxbox loses 93% of about 1300 simulations. Until then mostly Braum differs: he has 29% of his health left in the game, and about 50% in 169 simulated fights that begin like it. boxbox's own side is right as far as it can be checked: the first four attacks of Kai'Sa, Draven, Vayne and Twisted Fate come within 0.2 seconds of the ones in the game and fill their bars by the same amounts, and Kai'Sa has 113, 118 and 123 Attack Damage after about 5, 6 and 7 seconds, and 115, 118 and 123 in the simulator.

The opponents in round 5-6 of that game deal 38,500 damage in the game and 39,200 here: Kayle 11,900 and 12,300, Bard 9,700 and 8,000, Locke 4,400 and 6,500. In the game Locke goes for Draven first and dies after 8.6 seconds and three casts. In the simulated fights that begin like this he deals 5,000.

### Cast times

Read off more than 60 fights in broadcasts of patch 19.2b, picture by picture. Seconds count from the start of the cast, which is the moment that fills the bar, 0.25 seconds before it falls. The cast ends when mana counts again. The effect is the first damage of the ability, or the moment its projectile leaves. What the simulator uses is rounded to 0.05 seconds. The last column counts the casts that could be read.

| Champion          | Effect    | End  | Casts | Champion            | Effect     | End       | Casts |
| ----------------- | --------- | ---- | ----: | ------------------- | ---------- | --------- | ----: |
| Elise             |           | 1.05 |     3 | Swain, first, later | 0.6, 0.3   | 1.5, 0.8  |     6 |
| Katarina          | 0.25, 0.9 | 1.05 |     4 | Syndra              | 1.45       | 2.0       |    18 |
| Kayn              | 0.35      | 1.05 |     5 | Viego               | 1.05       | 1.9       |     2 |
| Kennen (hero)     |           | 1.2  |     4 | Ahri                | 0.3        | 1.0       |    34 |
| Lillia            | 0.85      | 1.55 |     7 | Alistar             | 0.65       | 1.15      |     5 |
| Ziggs             |           | 0.8  |    13 | Alune               | 0.95       | 1.35      |    14 |
| Camille           | 0.55      | 1.0  |     2 | Aurora              | 1.05       | 2.05      |    12 |
| Ezreal            | 0.85      | 1.2  |    10 | Garen               | 1.0        |           |     2 |
| Gragas            | 0         | 5.0  |     5 | Jinx                |            | 2.25      |     3 |
| Illaoi            | 0.8       | 1.2  |     6 | Locke               | 0.35       | 1.85      |     5 |
| Jax               | 0.45      | 0.57 |    14 | Mel                 | 0.5        | 2.1       |     6 |
| Karthus           | 1.15      | 1.35 |     6 | Thresh              | 0.5        | 3.7       |     3 |
| Lucian            | 0.4, 0.55 | 1.05 |    25 | Xayah               |            | 2.0       |     4 |
| Lulu, Wild Growth | 0.45      |      |    12 | Yasuo, third        | 0.2, 0.9   | 0.7, 1.45 |    20 |
| Lux               | 1.05      | 1.6  |     8 | Yone                |            | 1.95      |     2 |
| Qiyana            | 0.45      | 0.88 |    19 | Yorick              |            | 2.71      |     3 |
| Seraphine         |           | 2.7  |    13 | Gwen                | 1.55       | 1.7       |     3 |
| Tristana          | 0.65      | 2.3  |     2 | Miss Fortune        | 0.33       | 1.05      |    16 |
| Bard              | 0.5       | 0.9  |     8 | Nidalee (cougar)    | 0.5 to 0.6 | 2.2       |     5 |
| Draven            | 0.7       | 1.7  |    19 | Pyke                | 0.5        | 0.65      |     7 |
| Ekko              | 0.12      | 1.15 |     9 | Taliyah             | 0.3        | 1.95      |     8 |
| Evelynn           | 0.2       | 0.6  |    40 | Vladimir, fifth     | 0.15, 1.8  | 0.95, 1.8 |    15 |
| Malzahar          | 0.4       | 2.5  |     1 | Zeri                | 2.45       | 3.1       |     3 |
| Senna             | 0.3       | 1.05 |    13 |                     |            |           |       |

TFTraits agrees about nearly every effect, but its lengths are often shorter than what the bars show: 0.67 seconds for Ezreal, 0.60 for Katarina, 0.64 for Tristana, 0.91 for Seraphine and 0.52 for Aurora, for example.

## How much the estimates matter

Changing one estimate at a time shows how far a result can be trusted. This and the next section were measured before most of the [cast times](#cast-times) were. The changes were: Assassins walk as slowly as everyone else, any of the equally close enemies can become the target, no pause or twice the pause after an attack, and casts that take 1.3 seconds instead of 1.

- **Win rates** of 15 even matchups moved by 7 points on average, and by at most 23 points in nine of ten cases. Smaller differences between two boards say little. The largest change was 41 points.
- **Front and back rows** kept their effect. A carry with range in the front row, or tanks in the last one, did worse in all 85 cases.
- **Left and right** matter as well, mostly because they decide who is attacked first. This is less certain: the effect stayed in 51 of 65 cases, faded to about even in 13 and turned around in one.

The last two were measured with the [strong comps](DATA.md#strong-comps) of 25 December 2026 against themselves, so that nothing but the hexes was different.

## How good suggested positions are

The [search for positions](ARCHITECTURE.md#finding-positions) was tried on 24 matchups of the same strong comps, beginning with the positions they are imported with. In 13 of them its first suggestion was clearly better, by at least 20 points on average of the two win rates it shows. These are the win rates of the 13, measured again with other seeds:

| The other side                 | Before | Suggested |
| ------------------------------ | -----: | --------: |
| stands as it did in the search |    21% |       87% |
| has moved one champion         |    27% |       70% |
| has moved three champions      |    30% |       57% |
| has swapped left and right     |    43% |       47% |
| lines up in a different way    |    33% |       44% |

With the changes named above, again one at a time, the suggestions still won between 78% and 87% of the fights. They never fell behind the first positions.

So a suggestion is an answer to one particular board and holds up well against the estimates. It is not a better formation in general: once the other side has lined up in a different way, hardly anything of the advantage is left.

[overview]: https://teamfighttactics.leagueoflegends.com/en-us/news/media/tft-set-19-prismatic-tour-overview/
[vod]: https://www.twitch.tv/videos/2968040497
[r4-3]: https://hao511.github.io/tft-simulator/#s=jZRJb9swEIX_y5x5kLxk0S1LYThNmyAKXLSBYEykkTQNTQok5dQw9N8LyUpKx6qRG8Hle2_IN9xChg4hgulZ_jyeTKan58FpgMEzCLApKTSsIdrCGqJQgHVYEEQTAUbXKoNoLMARrixET1uQtCYJ0YmAklC6EqIwCAQUWmYQTQMBtWK321pzBhFsAhDQja4vlt_R1jY8h07FdGijXyEKBKRadqLsqJNqt1_pVaUVKbe8KpHVgqwD0S7EFRt2C7at1aQR72KhJ_aVlCLlqY0-qI3_qfmMkce4ZSkZjzBGw4yxx_jFRWEHEGGPCP9X9IxROXtJ0u3VOPHYMRmsSlYUni_nKmM6UBn3KtN9lYXmLHaY53voqYe-wT8Dpt9wJ_u4uCI0d3lc6t-sdm_0yA6VfSCr5Zp2U5dS68yVbKwjA0mTCMC6WJFyb5x7VJk2aOctez7_xqq2u7M39EqSslvtaruc9xIlXRtdzdrwJQKcQXaXuj0SbRsBFZouttumLbFP7tmnk0t-che4aS_5s_cxVzkrdpsvWdHXPqtZWa3tAxb0LDHrp2_Ruh8l26q7kPeXID_IM4XmiPR0MILkx_h-8-KbDz8QgmGCH-JHNJwOmBgddq6P8LM6M7gmO2BjdLQfyQ_lncT8iIvhbqQTj_BTG05fBlyExxmnfkdjOgAY-FYO_qpdFNAUeiMpdlpRJdH18xfGcY6p65pzhrVyktxBmxwLeku5ppVWC7as278v2gJnraunUZA0ncxdSqhirYp-WVln6jd6GCRN0yRN8xc
[r4-5]: https://hao511.github.io/tft-simulator/#s=jZRbb-IwEIX_yzz7IeFSSt7oRV1Y9qKm22q1QmggA5mtsSN7Qlsh_nuVAF2zzbJ9ixz7Oz4zZ7yBDAUhge75YtbudLq9ftSLMJqBAj8ng44tJBtYQxIr8IJLgqSjwNnSZJB0FQjhykPyawOa1qQhOVOQE2rJIYmjSMHS6mpnpKA0LLutJWeQwEsECuqvq8H0K_rSx32oVRwk7UrkCZJIwdzqWpSFaqlq-6VdFdaQkelljmzuyQuo6kdasGO5Z19ddbJVb2JxIPaZjCFzQq39Ry1ktALGmLVmDBitvxitZkY7ZJA1ISLeI1rvTYeIToBIyWGRs6G4Px2ajOmdp_Ye1j2u4L3lLBVcLI6q1A3QI3xusHfAnR3j0oLQfVukuf3NZteKOxY0_pa81WvaLV1oazPJ2XkhB5PtRAGWyxUZOXC-o8msQz-s2MPhFzal350d0RNpysZWSj8d7iVyunK2uKkyNlEgDlkubHUk2WwVFOjqdG62lcV9QM8_HFAKAzpi89zQqn-UY4xeHnL2RW3zrb4UpnBQOuua2t8-mSAKU_izNOiaUnhgxMf3GjjhBc5l-sDir022K-MVoeQzjdm-TTclG2-tv8Ul7ZZD_TDBN09Hc3RwEJ92EAb4WrOnE2PUbUaEQR0Yw6cQzWNEZ-GLkKKRU4zmF4F6AeOOZzNy_mNPQn3vDAvhNX0ivdoXHt3SvmhKxRoqNAo1DsnQGp6nBbrHuD8d8zKXH8VdTunjy3-mYLLdvgI
[r4-6]: https://hao511.github.io/tft-simulator/#s=jZRbj9owEIX_yzz7IeG6-G3ZrRB7a7upkKoKoYEMZIqxI9thixD_vUqAroGA-hY59jkzZz57Cyl6BAntu_m02Wq1u72oG2E0BQFuRhotG5BbWIOMBTiPCwLZEmBNoVOQHQGecOVA_tqCojWpai0jVD4DGUeRgIVRKch2JKDQ7PdbC05BwiYCAdXX4_3kDV3h4h5ULhZkszT5ABkJmBkFsiGAPVVW5fYHs8qNJu0nDxmyHpHzIMofSc6W_YhdWep4J_6ZxYHZc4LaU-AWn7k1P91CjUag8cJKMQYajTONVr1GM6yDtCZd03XjsutQoxVoJGQxz1hT3JsMdcp0IdY8iMXXIhwwau_6pA4Zjgynicf5_CTAdmD6hH9qOj8aRadGSU5ov86TzPxmvXf4wR61eydn1Jr2S31lTOozts6ThfFuLACLxYq0P-p8Q50ai25Yag-Hr6wLtz_7RB-kKH0xvnCT4cEio0dr8kGJ31iAt8i-b8ojcrsTkKOtwN3uyhYP7N79N7sUsjvQaGuGeIyjUztECoF84xQV1RHZvKSpyoK0xyUrFfcmX1ZTRatwVhSC-owbdUu5nnU64RStz06u5_nI60GlENRXY1NaIjuyN6o5g_SUimqwg4K1M8a944KmCtMDP98Lni0dq3VFz2cJIbb3WjPduLJXougEEiOmhbkhcSWIbiDx01ieLW-8PucZWCwnfOWN22eCdmE2ihJvNOUKPV3coNt3YLzb_QU
[r5-1]: https://hao511.github.io/tft-simulator/#s=jZXdbtpAEIXfZa59YQMOie9CQ5HTpK3iCqmqEBrwGG-13kH7A4mQ370yOOk6sdxegUfr8-2enTM-QY4WIYH4utiMJ5N4ehNOQww3EIDZkkItGJITHCCJAjAWdwRJHIBmp_JzzRJWBpJfJ5B0IAnJNICSUNoSkigMA9ixzCGJwwCcEvay1IkcEngJIYDzv7vb9Vc0zkQ3cKZoSMYN5AhJGMCWJSSjAISlM6pZ_l2zpa1lbZZ8hKApZXuhhV0K02xyVQdvmMjDfMlQWfI40TvO-C_H1xh5Gg9CSoGexuidxqRfY-zvg5Qi1XPe0cfz-hoTTyMjjftSKIpu1qnKBX0QG7diUde8mXQ0c0Vx8e2RNUnJiiuxZXWpLVnkmcWi6BgZe_B7fO7Z_Ssw7AKzPaH-VmQl_xYt4YewqMwTGZYHupRmkjm3pdDGku6Ar3z3iRX2XOC47wJXAaDbVaTsW-OgylmjSZs1afoolDMX_D0dSVL-wNaZddrusqQ7zftF08OrAKxGYWfcvJKc6gD2qM_df6qbzbYBuP7vAJAfgHuhngeOddV1NFWFUMK-zPNd694doS03EvP2eeGEMszmCXd0KXuOkp-Jn85VoqedX9FxFz3cL76VC3TKSrIdcidJbitQDZz6XR991qxs1byxnlcbSVVH2c9XVr4cUA2FNP7nQPmk-ah2DnV-eZ4fSJlSs8s7WD-SqZTIfV4OjxfykzWXwtCARP9kID8jC5SCBySifompP4-dcgNjMhxO2W3z8TCC1WBqWsc2hLYZ_ckJyv35YrD5qet6Vdd_AA
[r5-2]: https://hao511.github.io/tft-simulator/#s=jZTbattAEIbfZa73QvIhTvbOxmCcQxOi4lKCMRNpZG2z2jG7q7jB6N2LbKdZpYronVhG_zenfw6QoUeQML7Mn4ej0XhyFU0ijJ5BgEvJoFUM8gCvIGMBzuOWQI4FWK5MBnIgwBOWDuTTATS9kgY5EVAQal-AjKNIwJZ1BnIcCaiM8qfQSmUg4S0CAcev-XTzDV3l4is4UizIYQPZg4wEpKyPKOXpiGrCvyuPxj2SY_1KIJqnB8ueUs_WrXh_ekp2yiq_Uq7Je12Lv-Q4IF_j7x7usM1NdoT2Pk8K_qXMCdKRykwzZ75Q1nmyLfAgAN-QMWR62KMPdqgxDDUSNJ4CjcFZIz5rxN0ao0DjVmmtsEdj0K0xDjQSsrgrlKH4arM0maJ_ihqexaJ2Q2e6olmV56fG3bElrdlwqVI-93fFKks85nmrkRdhAcQmzD_-hLwI818LwGpbkvHvKTygydiiWzYxy-WdMpU7oa9pT5qyW_aV2yzP4y5obnm3aNZ6LcBbVH7GzS_yUAvYoT0a4lA3yZ49cfnfnqDQEzf4prtm21FXE_5I2Ucnp9arHFO_WWD5rMm6mcaMWmUtsDJekw_7SqEzZmizHvyoje-cE4ULf0e6Z0rdW0bhti9QK-7I6N0w426JcNl_slXpS4_Gp6oSTxZf3KK5IMfm_UBb8tZNbcn29LJAu-U3TYlnQzuNvnVrqGWTPSrTAx92F9Badk5fupbii0M5tWmBZkvanWbTuQD9R4smAf5eY95Dj7-2Wp9ZGuU5lWxWyiluOiQPoLJG8Sla13W9rus_
[r5-3]: https://hao511.github.io/tft-simulator/#s=lZTbbtswDIbfhde6sHNoGt8la9Gmh62ohw7DEARMTNsaFNGQ5HRZ4HcfHLutkjnBdmcT4veTIn_tIEGHEMHwMl32B4PhaByMAgyWIMCuSKORDNEONhCFAqzDjCAaCjBc6gSivgBHuLYQ_diBog0piEYCckLlcojCIBCQsUogGgYCSi1dc7SUCUSwDUDA_utqsviMtrThGPYqZo82_ApRIGDFCqKBAOloL1Uf_yodavtMltWGQNShJ8OOVo6NfeHXJhQX0kj3Im1d97wS78qhp3wfo3bkSfeOpPsf0j6j5zNIa9Jnyu91M_oe44FYo4cIW0TYIsJuxMBHSKUkdrTyxgi6GUOPEZPBIpeawvFiphNJf_XUb2HDw5FMVUnTMk2bq39kQ0qx5rVcsW5iLyyT2GGaHsziwhO_w18dl_gmeHEoGBeE5ksa5_xTtgodazFVzInLpbGODMyruQAsszVp98Z5Qp2wQTur2bPZo9SlbXLv6JUUJQ_sSruYtRI5XRkubuq1ngtwBqWbcp0S7SoBBZq9IXZV3WLrict_9gT5npgUOSnJtmMpTlzJFaHLlwqTtvkbidrFCrdk2kAptWW2z5hRc84bBfm2-M66yxQnhj9JsHByQ7ek1o3STKdSS7e9TrK2mAe07lsubbGfw4eqb6Tr34ZQndHtdgH5Rpqo8mzp3SYg30j3uNVnbNT9ItDwjJuPEb2jXS51Kg19wuJwIhcHznTuDPHEzYz-56k7emVv0GS8VRQ71lQodNTxrooTJ7usNml-w_HiltA464jUYiqzmBWfdVOd_JESjuvQUqKld7LvFb_VeVVV86r6Aw
[r5-5]: https://hao511.github.io/tft-simulator/#s=jZTbbuIwEIbfZa5zkXAobe5a0bL0sFSkYrVboWqIJ4m3xo5sBxahvPsqIXSdkqK9ixz7_-b0zx4YWoQQhpfJqj8YDEdX_shHfwUemJgkaq4g3MMGwsADYzElCIceaFVIVn9ZwrWB8HUPgjYkIBx5kBEKm0EY-L4HqRLVTd-DQnJ7uFpwBiHsfPCg_hpfv31HU5jgCmqKhrBfQbYQ-h7ESkA48IBbqlHV9RduUZo5GSU2BF519KyVpdgqbRZqeziKcq65XXBTxb0svQ9y4JDv8c8Zbr_NjXJCPUuiTP3m8gDpCOVGKMVsxrWxpFvgngN-iFBacti9T-xemz0puDRKmTmmtBLIPmAF3RRJ0kSTcUrMRKgNmRa575JJSpJnsg7-kV2NgaPxSEqiIxE0EsF5iaErwYXg2FGAo4bfrXHhaESkMc-4pODqbSoZp5Oc-t2dbJftSWkSQkm15rFqGrtQnEUWkwSW5dIDLNI1SXt8_4ySKY1mWmlOp09cFubw7p62JIg9KluYt-mxLTTWKp9UZlh6YDVye6OqJ-G-9CBHXdtoX1ZpNk66_G8nkeuk5907dfTlWIaLzpqS64iZwKSjKx2FdBXc0X7ZcmOJ3aE9F0rQ7sicJKXIqk7erleC1ofSzXGFTEkzJrRZjLk71eRO9QJ3sstO_dNpqq5PZcIlt7tbljZO-sJgDxrfSZq7Qu9abNcNL6h53MHuna4vV8J1w0TjhswZjU8D7IZVx_kNJZsl94WxPG5Cf0Rjf2Tc5O01RK6DfirN4_czLvwi9pGj8Qu7kv9yhzpb-VB41KnaCYqskpQLtM35tbY8wdjWVpxgIa0ge-LGc36qVMa0VnLBDVfVygv3wFkV1WvvYlnWmFlMKCMl0-a3NFYXR_XAX5ZluSzLvw
[r5-6]: https://hao511.github.io/tft-simulator/#s=jZVbb9pAEIX_yzxblc0lBL8FpaGkJE1jmjxUCA32GE9Zdq3dNRQh_ntlLu0SNjRvluU9Z87sfOMNZGgRYmhf59Nmq9XudMNOiOEUAjApSdSsIN7AEuIoAGNxRhC3A9CqkhnEVwFYwoWB-OcGBC1JQNwJoCAUtoA4CsMAZkpkELfDACrJdv9pxRnEsA4hgN3T7c3kEU1loi7sXDTEzdpkBXEYQKoExI0A2NLOqv58xBaleSajxJIgqF89aWUptUqbF7Xav0pK1mxf2NR1j7fBX-fIcR6Skug4R2-cm_-cXYmGI_GVpCR5ofqWX6PpaNzjb49AdBCITuMnJaH-lieF-sVyn9XTkZ5QKrMFa2NJn-RvuflZCHYb0Hjj3fAX33YbkKC05NFoHDTCN_VbzXPS5k4gi32xj2gKpc1IKVscEhVMuekLtSRzUv2V45yQxrJgSVF3MpAZ01kLm_4SeqKiXpXne68HpUkIJdWCU3Xo6IviLLGY5zDejgPAarYgaY_nn1BmSqMZ1JqDwQPLyuzP3dOKBGVDZSszGRyz0K1WZb-GYRyA1ci2p-oj8WYbQIl6h9FmW8c8kNT9MEnkknRTaaV999n0o9SvWBqlzDPOaCowOwxPYknj3PRrdC5eB7kwPbAxd0rbSvqmoemf5u8Vp3PDYkn6yO3ZeA_R2NeCTXk6yeRieM_y9wXXNwNwS2gLJ_A7fTh_7dq7BPdXJzsgeh-j3TVpyzmmdvLK1nyW2Ymsy-eIp1PSxhPsuF3aXkDJBfSZhLiw4_z7iU5AK9ZLlL658izKXcAMS8tL-kJicWgl6plaC0qsklQKtFSzMD1gAEX5lFqIw09Re-sU0fnInvH8Jtwg1-6fppLVhVZErsI59gMlOU1K1POoOxnyrLA_ylFByXz9H67H2-0f
[vod2]: https://www.twitch.tv/videos/2967263197
[n5-3]: https://hao511.github.io/tft-simulator/#s=jVTfT-JAEP5f5nkfKAiefQMVztOLRojmzhAytgOdY7tLdrdyhvR_v7RFWUpt7q2dbL4fM_PNDmxECg1rCHfwBmEgwDpcEYR9AUZnKoawJ8ARphbClx1IeiMJ4bmAhFC6BMKg0xGw0jKGcCAgU-yqlxnHEMJ7BwSUX1fDxchglgYXUJKYEtnoLYQdAZGWEHYFsKOSqXh-afRWrTI0MYjif7phw-6JbSGwrDyjSfXKDk2qDcxz8ckaeKz3EpceabdG2juQ-ghdD-FGStTcgnHWjNHzMKZbZNXivd8MceZBzLZsHcVjdOQBBXug3h6oc9zE7_TXUZRMMvUqMd737Q6te07YbshUhaFxvMTILa4dGYXyASN31NC-p-MW2WKDlQ8FwbGCT-wJpq-SjB0dhNwaXJOy48y8V4W6XF_DwNNwZfCNmvrZa96l6YbQ3C-nif7DqqK6UUtW7N6v4491OiWfC8BslZJyBzcpxUMVT0iR0Znd90_KWYJumnCakrEwF-AMshtplVkId7mADZoyRLu8sLTP0UVjjjqnOSI_R795tbIN6_jhfdC4S-SH4ifJlh3q15q35aWzzvCaTHCxuC7GmPqjIT8tIzRxi7iT7YhQsXUHXPHFvJ40x1OHy-URc-9oMd8ltVDXovGDtiQpnmCmnCS3J65s2rFEllXpkeJRVqP1c_lLG47WLeeh1s6x0cqlqE4s18-bdwB9bj-LdzpaN1luuEzlbGRGpZfKGL5irJW9InRJhJuqWm-LTz34-q4G_3VX6bzlJtbFB80Q3zyICUrWLRC1kV_qdKMVKbeYMCpnRyQ_504G13ZSNL8p94-0kRyhY71fx1lCsyLiM0P0ILP2zJcni1KtntiyLjyHO-C4UPjSned5Ps_zfw
[n5-6]: https://hao511.github.io/tft-simulator/#s=fVVdb9pAEPwv--wHPkLS-A2SQNOkSlQQURshtLEXvOV8h-7WoRHyf6-wSTiM8Zu1smZmZ3f2tuAi0mjZQLiFdwjbATjBJUHYC8CaTMcQXgYghKmD8HULit5JQXgVQEKoJIGw3WoFsDQqhrDbCyDTLOWvGccQwkcLAii-bvvz8QZZt6-hYLEQdnckGwhbAURGQdgJgIUKquL3NVuWKbudolkefGG2PcyBxSxtwLw4xryxZqOXGdoYghOOovKCNjVL17epsUesHY_1SeHCI-3sSTt70taB1Efoegj3SqHhBoxOPcaFh3Fr8Z3qDO2e6iibJbRPi3Fi_rIuu73XC9YsH3fxZ__f6Z9QlIwy_aYwPja-55FPNuyE4iEKeQraFQXdYwVV8ILxEZ28JOzWZMtC3wovMJL5nZDVqJ4xkiMdl56OB2SHDR5UFuALe4TpmyLrBgchDxZXpN0wsx_nvJgFgNkyJS0HwJTivo5HpMmazO1bUGqSoIwTTlOyDmYBiEWWgdGZg3CbB7BGW8Rqm-862yfrujZZrdNgkR-sP7xcuppd-vTgsnaXyM_RT1INY-xVFmnDC3FieUW2fT2_2zmZ-hMiPywDtHGDuHZ1QBFqdnLADc7s7tRwPBZcLI6Yu0e78aGogbqSjx-0IUXxCDMtimRPXLbphgpZlaVfFA-yCu3F-evQrpykM9Pww_XbWI5WNcpb9QMZWqMlRX1iWvW6effP5_YD9WiiVZ1pZy7qQGVUuFFag28YG-1uCSWJcF1Wq8b61FcND0SVuv4m0jcPYoSKTQNEZeQ3Jl0bTVrmI0YtbkBqP_dna4QiMdZNzeZzFcjiyo3K9-j0FPyiteIIhc1-QycJTXapn1iiZ5U1n4HiolNq9JQdm50N4RY43ol-7c7yPJ_l-X8
[n6-3]: https://hao511.github.io/tft-simulator/#s=jZRNU9swEIb_i84-2EkJ4FsCIVBaQgkDBybDLPba3kaWMis5qSfj_96JE4pMlbQ3WyO9z369uxEmQQVMWsQbsRJxFAhjIUcRDwLBulKpiPuBsAilEfHLRkhcoRTxWSAKBGkLEUdhGIhcy-3NMBCVIru7WlEqYlGHIhDt1-XwdbYGUtG5aCncSrNeizgMRKJl-08WW9T2-iVDrpW5kLAWQft-SUz2icw2xHkT_IFEDmTEUJVHIIMu5IL1WuUVcOphtCfPwKXOzZBLzR1qz6E-Qa3Qofb21J6fOrNMC2RzJYHkDnONvywmxaRSbxLSPfsbGPtckFliF9130FMJ2RFy74PsKnxxFG6kBE1HNPp-jRNH43FNxmJ6BdYtQ7QX6u-FvnTLMGRLGST2dWyRFch7SGwnz4FDuAUy4Gnsu_bJAe0JlG8S2Yw-ynrLsEBlriqu_cV3Yzh1YrhkWKFvhPsH-rxE4Gk2K_RPUjvUjcpIka3H6fuA_Q2fBwKqvERlP7IpMR2qdIIKWVdm93Io5WMBdlZQWSIbMQ-EZSA70qoyIt40gVgCt-bdtOFjqdUTGdLbHOKNoHQb9EsUzptmm_Le3-def3vsja697-vFsd4PvEOErneHFWsGzyC-a4Td8n7XjFJqpUtKtHK7hq45x4uF_j9vugqux8YrlLXyNb7nj-wOTKHZPGpti32vOClA5SjNzEKWdYJ1zTjZjpjxhBv5SZ55ApVOs6-VsZQc3yPoOvgWlerMdvQJfKBOHY_OQFnfHvz39nUlT7v1yMEcWejR59WKkGZg7DUC2136E-Bc1xJnVitcSrD7shzAnzn4H1SD8q2d0N-ObRum2R3lhT3Yjc7RA6QEynpd_4AKc0gxOn-9prx40FKSynci-3cPKCnZnYwonzC8jSA_ugiaZt40vwE
[portal]: https://www.twitch.tv/videos/2965921752
[portal2]: https://www.twitch.tv/videos/2967767882
[tips]: https://tftips.app/en/specs/roles
[mana]: https://wiki.leagueoflegends.com/en-us/TFT:Mana
[casts]: https://tftraits.com/cast-timelines/
[rock]: https://tftraits.com/traits/rock/
[ionic]: https://tftraits.com/traits/ionic-spark/
[cdragon]: https://www.communitydragon.org/
[as]: https://wiki.leagueoflegends.com/en-us/TFT:Attack_Speed
[wiki]: https://wiki.leagueoflegends.com/en-us/Teamfight_Tactics_(game)
[13.22]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-13-22-notes/
[13.23]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-13-23-notes/
[14.7]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-14-7-notes/
[true]: https://wiki.leagueoflegends.com/en-us/TFT:True_damage
[14.8]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-14-8-notes/
[14.15]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-14-15-notes/
[15.4]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-15-4-notes/
[16.1]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-16-1/
[16.2]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-16-2/
[17.1]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-17-1/
[17.3]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-17-3/
[18.1]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-18-1/
[18.4]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-18-4/
[19.1]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-1/
[19.2]: https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-2/
