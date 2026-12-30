# Contributing

Thank you for helping. You do not have to write code to be useful: a fight that went differently in the real game is the best report there is.

## Reporting a difference

[Open an issue](https://github.com/hao511/tft-simulator/issues/new/choose) with a share link (**Share** in the top bar) and what happened in the game, ideally a short clip or screenshots. The link contains both boards, the settings, the patch and the seed, so nothing else is needed to look at the same fight.

## Setting up

You need [Node.js](https://nodejs.org) 22.18 or newer.

```bash
git clone https://github.com/hao511/tft-simulator.git
cd tft-simulator
git switch dev
npm install
npm run dev
```

The command line tools run the TypeScript files directly, there is nothing to compile.

## Commands

| Command                              | What it does                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `npm run dev`                        | Starts the app and reloads it on changes                                        |
| `npm test`                           | Runs all tests, about ten seconds                                               |
| `npm run lint`, `npm run format`     | Checks or fixes style with [Biome](https://biomejs.dev)                         |
| `npm run typecheck`                  | Checks types                                                                    |
| `npm run build`                      | Checks types and builds the static site into `dist/`                            |
| `npm run sim -- board.json`          | Simulates a board on the command line                                           |
| `npm run data:update`                | Fetches the current patch and the strong comps (`-- --dry` only reports)        |
| `npm run data:check`                 | Lists content without a script and scripts that no longer match the data        |
| `npm run data:inspect -- unit Annie` | Prints description, tunables and formulas of a champion, trait, item or augment |
| `npm run data:timings`               | Reads attack timings for a new set                                              |

Work on the `dev` branch and open pull requests against it. Before you do, please run `npm run lint`, `npm run typecheck` and `npm test`. The same checks run on GitHub.

## Writing an effect

[ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the parts fit together. In short: **numbers come from the data, behavior comes from a script.** A script never contains a number that a patch could change.

Start with the raw material:

```bash
npm run data:inspect -- unit Annie
```

It prints the description, the tunables (`R`) and the formulas (`C`). A script uses them by name:

```ts
// src/engine/kits/cost1.ts
DA_Katarina19: {
  ...QUICK, // a short animation, see lib.ts
  cast(u, target) {
    for (const x of u.sim.foesNear(u, u.cell, u.row('AoERadius'))) {
      magic(u, x, 'MagicDamageCalc1');
      captivate(u, x, u.row('CaptivateDuration'));
    }
    if (target) magic(u, target, 'MagicDamageCalc2');
  },
},
```

Traits, items and augments live in `src/engine/effects/` and look alike:

```ts
// src/engine/effects/items.ts
DA_ArchangelsStaff: {
  apply({ u, sim, row }) {
    sim.every(row('Period'), () => u.add({ ap: row('APStack') / 100 }), { owner: u });
  },
},
```

Some things to keep in mind:

- `row` reads a tunable at the right star level, breakpoint or stage. Asking for one that does not exist is reported by `npm run data:check`, unless you pass a fallback because only some patches have it.
- `u.add` is permanent for the fight, `u.buff` ends or stacks, `u.addLive` follows something that keeps changing. Shares are fractions, so `0.2` means 20%.
- Use `sim.rng` for chance. `Math.random()` would break replays.
- `kits/lib.ts` has helpers for the usual cases, such as the closest enemies, the best line or a group of enemies.
- Does the effect depend on something the simulator cannot know, such as stacks from earlier rounds? Declare it in `params` with a label in both languages and a sensible default. The app shows the setting by itself.
- Set `fidelity: 'approx'` when a detail is a guess, and add it to [MECHANICS.md](docs/MECHANICS.md#partly-estimated-effects). `'noncombat'` is for effects without a role in a fight.

`tests/content.test.ts` puts every champion, trait, item and augment into fights, so new content is tested for crashes automatically. Add a test to `tests/effects.test.ts` when the behavior itself is easy to get wrong. Rule tests use made-up champions with round numbers, which keeps them valid when a patch changes the balance.

## After a patch

The [scheduled workflow](.github/workflows/update-data.yml) fetches the numbers and opens an issue when a script needs attention. To work through it:

1. `npm run data:update`, unless the workflow has already done it.
2. `npm run data:check` lists content that is new, tunables that disappeared, and effects that are worded differently.
3. For each entry, compare the description (`npm run data:inspect`) with the script, and change the script if the effect works differently now. Then run `npm run data:check -- --reviewed <ids>` and commit `scripts/reviewed.json`, or the next update lists it again. The issue closes after the release.
4. Read the [patch notes](https://teamfighttactics.leagueoflegends.com/en-us/news/tags/teamfight-tactics-patch-notes), with the section on bug fixes and the mid-patch updates at the top. Some changes leave no trace in the data because the description stays the same: in 19.2 the duration of Kayle's ability stopped depending on her attack speed. Changes to the rules themselves belong in `src/engine/rules.ts` and [MECHANICS.md](docs/MECHANICS.md).
5. Did an ability change how it works? Then its measured timing in [MECHANICS.md](docs/MECHANICS.md) is out of date. Compare it with a recording of the new patch, or call it an estimate again.
6. Is a number wrong in the sources? Correct it in `public/data/overrides.json`, see [DATA.md](docs/DATA.md#correcting-a-number-by-hand).

The PBE preview shows early which scripts will need work, but the release usually changes more. Do not count a patch as done before these steps were repeated with the live data.

Snapshots of earlier patches use the same scripts. If a tunable was renamed, let the script read the new name first and fall back to the old one.

### A new set

1. `npm run data:update` creates the first snapshot. The app works from then on, with abilities read from their descriptions.
2. `npm run data:timings` collects attack timings of the new champions.
3. Write the scripts: traits first, then champions by cost, then augments. `npm run data:check` keeps track of what is left.
4. Craftable items, artifacts and radiant items usually carry over.

## Style

- English for code, comments and documentation. The interface has English and Traditional Chinese texts in `src/i18n/messages.ts`, and tests make sure that both exist.
- Comments explain why, not what. Names of champions, traits and tunables stay as they are in the game data.
- One topic per pull request, with a sentence or two on where a number or rule comes from.
- Commit messages and pull requests say what changed and why, and nothing else: no links to chat sessions, no "generated by" lines and no trailers that credit a tool.

By contributing you agree that your work is published under the [MIT license](LICENSE).

## Releasing

`main` holds only what is published: the app, its data, the documentation, and the scripts and workflows that keep them up to date. Tests and other development files stay on `dev`.

`npm run release` moves the current commit of `dev` to `main`. It first takes over data that the scheduled update has stored on `main` in the meantime, then adds one commit to `main` and names the `dev` commit in `.release`. The push to `main` publishes the app. Do not merge `main` into `dev` with `git merge`: that would delete the tests.
