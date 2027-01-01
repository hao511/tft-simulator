# TFT Combat Simulator

**[Open the simulator](https://hao511.github.io/tft-simulator/)**, nothing to install.

Set up any Teamfight Tactics fight, watch it, rewind it, and find out how often it goes the same way. Real champions, traits, items, augments and numbers of the live patch, for one round of combat. No shop, no economy.

TFT has no replays and no custom games, so a fight cannot be looked at twice, let alone repeated with a small change. This simulator is for the questions that leaves open. Was that loss bad luck? Would Ahri have lived one hex further left? Does the third item do more on the carry or on the tank?

![Jax gets another item and then swaps places with Leona, and the win rate over 100 fights goes from 0% to 44% to 84%](docs/images/demo.webp)

The opponent stays the same. One other item on Jax: 0% becomes 44%. Then he swaps places with Leona: 84%.

![The editor: both boards, traits, and the details of the selected champion](docs/images/editor.webp)

## What it does

- **Set up everything that matters.** Both boards, star levels up to 4, items, emblems, augments, trait breakpoints, level, stage, player health and gold. Champions can start with less health, more mana, permanent stacks or any other extra attribute, and effects that depend on earlier rounds ask for the numbers they need.
- **Start from strong comps.** The Boards dialog has the best comps of the last days with their usual items and star levels, refreshed every day. One click puts one on either side, next to comps of your own.
- **Watch the fight.** Play it at up to 4× speed, scrub through it, or go step by step. Damage by source, a combat log and the live attributes of every champion are next to the board.
- **Change the past.** Stop anywhere and continue editing from that moment.
- **Get a win rate.** Hundreds of fights take about a second. Every one of them can be opened and watched, and the same boards with the same seed always give the same fight.
- **Find better positions.** One click tries more than two hundred ways to line up a team and lists the ones that win more often, against the other board as it stands and when it moves. This takes a few seconds.
- **Take boards with you.** Share links contain the complete setup. Boards can also be saved in the browser, exported as files, and exchanged with the in-game Team Planner through its codes.
- **Import a round from MetaTFT.** With a small optional helper on your computer, a round from a finished MetaTFT match (both boards, items, positions, your level, health and gold) loads straight into the editor.
- **English and Traditional Chinese**, switched with one click, on desktop and phone.

![A replay with the damage chart](docs/images/replay.webp)

![Win rate over 100 fights](docs/images/series.webp)

![Three suggested ways to line up a team, with their win rates](docs/images/positions.webp)

## Getting started

You need [Node.js](https://nodejs.org) 22.18 or newer.

```bash
git clone https://github.com/hao511/tft-simulator.git
cd tft-simulator
npm install
npm run dev
```

There is no server part. `npm run build` puts a static site into `dist/` that runs from any web space.

## Command line

Boards exported from the app and share links can be simulated without a browser, for example to compare many variations in a script:

```bash
npm run sim -- board.json --fights 1000
npm run sim -- "https://…/#s=…" --json
```

`npm run sim -- --help` lists all options.

## Following the live game

- **In the browser.** The app asks the public data sources for newer numbers when it starts, so an open tab picks up a patch or a mid-patch balance change on its own.
- **In the repository.** A [scheduled workflow](.github/workflows/update-data.yml) does the same every four hours. It stores each version as a snapshot, refreshes the strong comps once a day, runs the tests and publishes the app again. Older patches stay available in the patch menu.
- **What needs a human.** Numbers, texts, new items and trait breakpoints update themselves. An effect that works differently after a patch needs a small change to its script, and the workflow opens an issue that lists those. Champions without a script fall back to an interpreter that reads their description.

[docs/DATA.md](docs/DATA.md) explains the sources and how the numbers are checked.

## Importing MetaTFT matches

MetaTFT keeps the matches it recorded in a database on your computer. A web page cannot open that database, so [tools/metatft-helper](tools/metatft-helper/README.md) holds a small optional Python program (loopback only, Python 3.9+, nothing to install) that reads it. With the helper running, **Boards → Files and codes → MetaTFT on this computer** loads any round of a finished match, including both boards, star levels, items, positions, your level, health and gold. The records do not include augments, so add those by hand.

## How accurate is it?

Numbers come from the game's own data. Combat rules follow Riot's patch notes, and movement, targets, mana and damage are checked against [a broadcast of real fights](docs/MECHANICS.md#real-fights). The cast times of most champions were measured in broadcasts as well. Those of the others and the way the game breaks ties between targets are approximations.

This makes the simulator good at comparing two versions of the same board, for example with other items or positions. Differences below about 25 points are [within the error of the approximations](docs/MECHANICS.md#how-much-the-estimates-matter). It is weaker at telling which of two unrelated comps wins.

The app marks every champion, trait, item and augment as fully simulated, partly estimated or irrelevant for combat, and `npm run data:check` prints the same as a table. [docs/MECHANICS.md](docs/MECHANICS.md) lists every rule with its source, every estimate, and [how the results compare](docs/MECHANICS.md#cross-checks) with independent calculations and real matches. If a fight in the game goes differently, please [open an issue](https://github.com/hao511/tft-simulator/issues/new/choose): a share link and a short clip are enough.

## Publishing your own copy

1. Fork the repository, or push it to your own account.
2. Under **Settings → Pages**, choose **GitHub Actions** as the source.
3. Push to `main`, or start the **Deploy** workflow by hand.

Scheduled workflows run on the default branch only, and GitHub turns them off in forks until you enable them on the **Actions** tab.

## Contributing

Corrections are very welcome, from a single number to a whole trait. Development happens on the [`dev`](https://github.com/hao511/tft-simulator/tree/dev) branch, which also has the tests; `main` holds what is published. [CONTRIBUTING.md](https://github.com/hao511/tft-simulator/blob/dev/CONTRIBUTING.md) shows how to set the project up, how effects are written and what to do after a patch. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) is a tour of the code.

## Credits

- [MetaTFT](https://www.metatft.com/) for champion, trait, item and augment data
- [DAK.GG](https://dak.gg/tft) for cross-checking mid-patch changes
- [tactics.tools](https://tactics.tools/team-compositions) for the match statistics behind the strong comps
- [Riot Data Dragon](https://developer.riotgames.com/docs/lol#data-dragon) for official names and artwork
- [CommunityDragon](https://www.communitydragon.org/) for attack timings and projectile speeds
- [CCL Forensics](https://github.com/cclgroupltd/ccl_chromium_reader) for the pure-Python Chromium IndexedDB reader used by the MetaTFT helper
- [TFTraits](https://tftraits.com/) for the length of casts that were not measured, and the health of the Rock Idol

## License

The code is available under the [MIT license](LICENSE). Game data, names and artwork belong to Riot Games and are not covered by it.

TFT Combat Simulator is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
