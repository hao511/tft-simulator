# Architecture

The project has three layers that only know the ones below them:

```mermaid
flowchart LR
  sources[(Public data sources)] --> data[src/data<br/>one GameData document per patch]
  data --> engine[src/engine<br/>one fight, no browser needed]
  engine --> app[src/state, src/ui<br/>editor, replay, win rates]
  engine --> cli[scripts<br/>command line, checks]
```

| Folder        | What is in it                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `src/data`    | Fetching, normalizing and cross-checking game data. Runs in Node and in the browser.                                                    |
| `src/engine`  | The fight itself. Plain TypeScript without dependencies; the same code runs in the page, in a worker, in tests and on the command line. |
| `src/worker`  | Runs fights off the main thread.                                                                                                        |
| `src/state`   | Application state: loaded patch, boards, comps, undo history, replay clock, saves, share links.                                         |
| `src/ui`      | React components. `board/` draws the hexes, `results/` everything next to a replay.                                                     |
| `src/i18n`    | Interface texts in English and Traditional Chinese. Names and descriptions come with the data.                                          |
| `public/data` | Snapshots of each patch, the manifest that lists them, the strong comps of the day, and hand-made corrections.                          |
| `scripts`     | Command line tools, see [CONTRIBUTING](https://github.com/hao511/tft-simulator/blob/dev/CONTRIBUTING.md#commands).                      |
| `tests`       | On the `dev` branch only. Unit tests, plus a run of every champion, trait, item and augment of every snapshot.                          |

## Data

`GameData` (`src/data/types.ts`) describes one patch and is all the engine and the interface need: champions with attributes, abilities and formulas, traits, items, augments and role rules. Tunables keep the names they have in the game, so a script asks for `u.row('BaseFoxFires')` and gets the value of the current patch. [DATA.md](DATA.md) describes how the document is made.

## Scenario

A `Scenario` (`src/engine/scenario.ts`) is what the player sets up: stage, round and two teams with champions, items, augments and settings. It is plain JSON. Share links, files, saves and the command line all use it, and `cleanScenario` validates it whenever it comes from outside.

## A fight

`createSim(data, scenario, { seed })` in `setup.ts` builds a `Sim`:

1. Resolve champions, hero augments and emblems, and count traits (`roster.ts`).
2. `prepare` scripts add allies that belong to a trait, item or augment.
3. Champions run `init`. Item attributes and role bonuses are added.
4. Traits, augments and items run `apply` in that order.
5. Whatever the player typed in by hand comes last.

`sim.run()` then advances in steps of 1/30 s until one side is gone or the time is up. In every step, delayed effects that are due run first. Then each champion updates its buffs and shields, regenerates mana, and either moves, casts or attacks. `sim.ts` holds the rules for damage, healing, crowd control, movement and targeting, and `unit.ts` the attributes and status effects of a champion. [MECHANICS.md](MECHANICS.md) explains the rules themselves.

**Determinism.** All randomness comes from `sim.rng`, which is seeded. The same data, scenario and seed always give the same fight. Never use `Math.random()` or the clock in `src/engine`.

**Ties.** Often several enemies or hexes are equally good, and always taking the first one would favor a direction, or whoever was placed first. `sim.foes`, `sim.allies` and `sim.freeCells` therefore come in random order, and a script can simply take the first of the best. Do not go through `sim.units` or the numbers of the hexes to choose something.

**Events.** Scripts react to what happens through hooks: `u.on('attack', …)` for one champion, `sim.on('death', …)` for everyone. `UnitHooks` in `unit.ts` lists them all.

**Attributes.** `u.add({ ad: 0.2 })` is permanent for the fight, `u.buff(id, { as: 0.1, time: 4, max: 5 })` runs out or stacks, and `u.addLive(fn)` is computed again in every step. Shares are fractions: `0.2` is 20%.

## Scripts

Numbers come from the data, behaviour from scripts:

- **Champions** in `src/engine/kits/cost1.ts` to `cost5.ts`, and `other.ts` for summons
- **Traits, items and augments** in `src/engine/effects/`

A script may declare `params`: questions such as "How many stacks does it have?" that the interface shows by itself, together with a default. `defWith` changes the default when somebody on the team gives the answer away: whoever has Baron Nashor must have found all five instruments of Malzahar. `fidelity` says how close the script is to the real effect and ends up as the colored dot in the app.

Content without a script still works. `kits/auto.ts` reads the English description of an ability and simulates what it recognizes, item attributes always apply, and the app marks such content. `coverage.ts` counts all of this for the About dialog and for `npm run data:check`.

## Replays

With `record: true` the `Recorder` writes down position, health, mana and status of every champion 15 times per second, and every event in between. A replay is a plain object, so the interface can jump to any moment without simulating again. `src/state/moment.ts` turns such a moment back into a scenario.

Series do not record anything. They only keep the seed and the outcome of each fight, and a fight is recorded when somebody opens it.

## Finding positions

`src/engine/finder.ts` looks for a placement that wins more often. It starts with the current board, its mirror image and its rows turned around front to back, and with random ones that mostly put every champion into a sensible row and now and then into any other. Then it keeps changing the best of them and tests the results in a few fights each. The winners are played again with new seeds, because whoever comes out on top of many short tests has been lucky as well. In half of the fights the other side has moved. Otherwise the search settles on placements that only work against one exact board.

The search is a generator: it yields the fights it wants to see and is given their outcomes. It knows nothing about workers and does not care which fight ends first, so the same seed always gives the same suggestions. `runFinder` in `src/state/runner.ts` hands the fights to the workers, a few at a time.

## Interface

`src/state/store.ts` is a [zustand](https://zustand.docs.pmnd.rs/) store. Changes to boards go through the functions in `edit.ts`, which work on a copy, so undo is a list of earlier scenarios. The preview of attributes and traits in the editor is a real `Sim` that has not been started, which is why it always agrees with the fight.

Styles are plain CSS files in `src/styles`. There is no component library.
