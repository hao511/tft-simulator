# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

TFT Combat Simulator plays one round of Teamfight Tactics in the browser, with the champions, traits, items, augments and numbers of the live patch. There is no shop, no economy and no server. People use it to judge boards from real games, so matching the game comes before everything else.

Read what fits the task before you change something:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the parts fit together
- [docs/MECHANICS.md](docs/MECHANICS.md): every combat rule with its source, all estimates, and what was measured in recordings
- [docs/DATA.md](docs/DATA.md): where the numbers come from and how to correct one
- [CONTRIBUTING.md](CONTRIBUTING.md): how to write an effect, what to do after a patch or for a new set, style, releases

## Commands

```bash
npm ci                                           # needs Node 22.18 or newer
npm run dev                                      # the app, reloads on changes
npm run lint && npm run build && npm test        # what CI checks; the build includes the types
npx vitest run tests/effects.test.ts -t Thresh   # one file, or only the tests with a word in their name
npm run format                                   # fixes the style

npm run data:inspect -- unit Thresh              # description, tunables (R), formulas (C); also trait, item, augment
npm run data:check                               # missing scripts, tunables that do not exist, crashes, estimates
npm run sim -- "https://…/#s=…" -n 1000          # win rate and damage for a share link or an exported board
```

Node runs the TypeScript files directly. That is why relative imports end in `.ts` or `.tsx`, and why enums and parameter properties are not allowed. For a quick experiment you need no temporary test:

```bash
node --input-type=module-typescript -e '
import { loadPatch, placed, scenario } from "./tests/helpers.ts";
import { createSim } from "./src/engine/setup.ts";

const board = scenario([placed("DA_Thresh19", 0, 3)], [placed("DA_Annie19", 0, 3)]);
const sim = createSim(loadPatch(), board, { seed: 1 });
sim.on("cast", (u) => console.log(sim.t.toFixed(2), u.def.id));
sim.run(20);
for (const u of sim.units) console.log(u.def.id, Math.round(u.hp), u.tally.by);
'
```

## Branches, commits and releases

- Work on `dev` or a branch made from it. `main` is the default branch on GitHub, but it holds only what is published: it has no tests, and every push to it goes live.
- Release only when the maintainer asks for it, with `npm run release` and from a commit that is already on `dev`. When it stops because `main` had newer data, run the checks, push to `dev` and start it again.
- Never merge `main` into `dev`. That would delete the tests.
- A new file that only development needs belongs in `DEV_ONLY` in `scripts/release.sh`, like this one. Otherwise the next release publishes it.
- Commit messages and pull requests say what changed and why, and nothing else. This replaces the default attribution of Claude Code: no `Co-Authored-By`, no session links, no "Generated with" lines.
- The repository is public. Code, comments, documentation, commits and issues are in English.

## Architecture

Three layers know only the ones below them. `src/data` builds one `GameData` document per patch. `src/engine` plays a fight from it, in plain TypeScript without dependencies or a DOM. On top are the app (`src/state`, `src/ui`) and the command line tools (`scripts`). The same engine runs in the page, in workers, in tests and in Node.

### Scripts for champions, traits, items and augments

Numbers come from the data, behavior comes from scripts that are found by the id of the game: `src/engine/kits/` for champions, `src/engine/effects/` for the rest. A script never contains a number that a patch could change. What the data does not have, such as cast times, comes from recordings or from TFTraits, and MECHANICS.md says which. Constants of the combat rules are in `src/engine/rules.ts`.

- `u.row('StunDuration')` reads a tunable at the star level, `u.calc('MagicDamageCalc1')` a formula with the current attributes. The `row` of a trait uses the active breakpoint, `staged` uses the stage. A name that does not exist counts as 0 without an error, only `npm run data:check` reports it.
- A fight is set up in this order: `prepare` adds allies, champions run `init`, then come item attributes and roles, then `apply` of traits, augments and items. What needs the final attributes goes into `sim.onStart`.
- A cast spends the mana, calls `start(u)` at once and `cast(u, target)` after `windup` seconds, and lets the champion act again `time` seconds after it began.
- All damage goes through `sim.damage`, usually by way of the helpers in `kits/lib.ts`. Its `kind` decides what it sets off: use `proc` for items, traits and augments, and `dot` for damage that triggers nothing.
- Effects react through hooks, `u.on('hit', …)` for one champion and `sim.on('death', …)` for all. `UnitHooks` in `unit.ts` lists them.
- An effect that depends on earlier rounds declares `params`. The app shows the setting by itself.

### Easy to get wrong

- Chance comes only from `sim.rng`, never from `Math.random()` or the clock: the same data, scenario and seed always give the same fight.
- `sim.foes`, `sim.allies` and `sim.freeCells` come in random order on purpose, so take the first of the best. Choosing by `sim.units`, `team.units` or the number of a cell favors a direction, or whoever was placed first.
- There are two distances. `distance` counts steps from hex to hex. `gap` and `span` measure a straight line in hex widths, which is what attack range uses. One hex width is 240 units of the game.
- There are two coordinates. In a scenario, row 0 is the front row as its owner sees it. In the arena, cells count from 0 to 55 with the enemy on top. `boardCell` and `toBoard` convert between them.
- `sim.run(5)` runs until second 5 of the fight, not for five seconds.

### App

- `src/state/store.ts` holds the state of the app, apart from the replay clock in `player.ts`. Boards change through its `edit()` with the functions in `edit.ts`, which is what makes undo work.
- A `Scenario` is plain JSON that share links, saves, files and the command line have in common. `cleanScenario` checks whatever comes from outside, and old links have to keep working.
- A fight that somebody watches is recorded as a plain object. Win rates and the search for positions record nothing and run in workers (`src/state/runner.ts`).
- Interface texts are in `src/i18n/messages.ts`, always in English and Traditional Chinese. A test fails when one is missing or not in use. Names of game content come from the data (`name.en`, `name.zh`), so never translate one yourself.

### Data

- Scripts write `public/data`. To correct a number, add it to `overrides.json` with its source and run `npm run data:update -- --no-comps`.
- Always add `--no-comps` when you run `data:update` by hand, also with `--dry`. The source of the strong comps gets one request a day, and the workflow on `main` makes it.
- A snapshot is a single line of more than 800 KB. Do not print or grep it, use `data:inspect` or a short script.

### Tests

- `content.test.ts` puts everything that a patch contains into fights, so new content is covered for crashes.
- `rules.test.ts` uses made-up champions with round numbers (`arena` and `champion` in `tests/helpers.ts`), which keeps it valid when the balance changes.
- `effects.test.ts` compares effects with the numbers of the patch named at its top.
- `fights.test.ts` reads the first table of rebuilt fights and its links out of MECHANICS.md, so keep their format.

## Accuracy

- A recording of the current patch outweighs the tables of other sites, such as TFTraits. Make sure by its date that it shows this patch, mid-patch updates included. If the game seems far off from the simulator, look for more clips before you change anything.
- Many odd numbers in the scripts were measured. Look the ability up in MECHANICS.md before you "fix" one.
- Write down only what was measured, and on how many casts or fights it rests. Check each sentence against the measurements once more before you commit it. Anything else is an **estimate**: `fidelity: 'approx'` in the script and an entry under [Partly estimated effects](docs/MECHANICS.md#partly-estimated-effects).
- [Real fights](docs/MECHANICS.md#real-fights) also lists what was searched for without success and what still differs from the game. Look there before you search again.
- Keep these out of the repository: frames of broadcasts, image files of the game (the app loads them from their public source), copies of other sites' tables, and the names of other players in a recording.

After a change to a rule or a script, add a test and play the rebuilt fights again. This takes about half a minute:

```bash
grep -oE '^\[[rn][0-9]-[0-9]\]: [^ ]+' docs/MECHANICS.md | xargs -P4 -L1 bash -c \
  'echo "$0 $(npm run --silent sim -- "$1" -n 1000 2>/dev/null | grep -E "^(You win|Length)" | xargs)"' | sort
```

Compare the result with both tables in [Real fights](docs/MECHANICS.md#real-fights), `r` for the first and `n` for the second, and update them when the numbers moved.
