# Game data

Everything the simulator knows about a patch is in one file such as `public/data/set19/19.2b.json`. `public/data/manifest.json` lists the files and names the one the app opens by default.

## Sources

| Source                                                                   | Used for                                                                                                                                       |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [MetaTFT](https://www.metatft.com/) exports                              | Champions, abilities with their formulas, traits, items, augments, role rules. English and Traditional Chinese, for the live game and the PBE. |
| [DAK.GG](https://dak.gg/tft)                                             | Cross-check. Its pages change right after a mid-patch update, the export does not.                                                             |
| [tactics.tools](https://tactics.tools/team-compositions)                 | Strong comps of the last days, see [below](#strong-comps).                                                                                     |
| [Riot Data Dragon](https://developer.riotgames.com/docs/lol#data-dragon) | Which set is live, official Traditional Chinese names, images.                                                                                 |
| [CommunityDragon](https://www.communitydragon.org/)                      | Release times and projectile speeds of basic attacks (`src/data/timings.json`).                                                                |

All of them are public and need no key. Please keep the number of requests low: a check for updates makes two small requests and only downloads the rest when something changed. The strong comps take a single request per day, made by the workflow and never by visitors.

## How a snapshot is made

`fetchLive` in `src/data/live.ts` runs the same steps in the browser and in the update script:

1. Find the live set from the champion ids of the newest Data Dragon release.
2. Download the export in both languages and bring it into the format of `src/data/types.ts` (`normalize.ts`). The export leaves out the minus sign of some terms. It is put back in formulas that would give a wrong share without it, such as the one for Vayne's tumble.
3. Fill in what the export lacks, such as the health of some champions or breakpoints that are set by game code.
4. Compare every number in ability breakdowns and descriptions with DAK.GG. What differs is a **mid-patch change** and becomes a `hotfix` of the snapshot. Changes that look implausible, such as a number that suddenly triples, are logged and ignored.
5. Apply the hand-made corrections from `public/data/overrides.json`.
6. Repeat steps 2 and 3 for the PBE to get a preview of the next patch, and carry known export mistakes over to it.

A snapshot is only stored when its content has changed. The first version of a patch is called `19.2`, later ones `19.2b`, `19.2c` and so on, which matches how players talk about B patches. Earlier versions stay available, so old share links keep working.

## Tunables

Numbers keep the names they have in the game. A tunable is a constant or a list of points:

```jsonc
"rows": {
  "StunDuration": 1.5,
  "ShieldAP": [[1, 300], [2, 350], [3, 475], [4, 700]]
}
```

The first value of a point is a star level for champions, a breakpoint for traits (counted from 1), and a stage for effects that grow during the game. Champions and items keep a value until the next point. Traits and augments blend between points, which is how a breakpoint or stage without a value of its own gets one.

`npm run data:inspect -- unit Annie` prints everything a snapshot contains about a champion, and `trait`, `item` or `augment` do the same for the rest. It is the quickest way to find the names a script needs.

## Strong comps

`public/data/comps.json` holds the comps that the Boards dialog offers. `pickComps` in `src/data/comps.ts` takes them from the statistics of ranked games from Diamond up, where similar final boards form a group:

- Groups that make up less than 0.5% of all boards are left out. Of the rest, the twelve with the best average placement stay.
- A group is represented by its most common board without emblems. Champions get the star level they usually have in that group.
- The three champions that hold full builds most often get their most common pair of items, and the item that is most often combined with both.
- Champions that change during a game have a unique trait for every form, and the statistics count traits. That is how Seraphine arrives as the Superstar she mostly is by then (`form` in the file).
- The statistics do not know positions, so `arrange` in `src/state/comps.ts` puts everybody where players usually have them: tanks in the middle of the front row, melee damage dealers behind them, champions with range in the last row and those with items in its corners.

`matches` lists the pairs that win between 30% and 70% of 40 simulated fights against each other. **Load an example** picks one of these, because most pairs of comps are not close.

The file is replaced on the first run of each day (UTC) and whenever the game data changes. When there are not enough games yet, as on the day of a patch, or the source does not answer, the previous comps stay. The app leaves out comps with champions or items that the loaded patch does not have.

## Correcting a number by hand

When the sources are wrong, add the right number to `public/data/overrides.json` and say where it comes from:

```json
{
  "19.2": [
    { "id": "DA_Annie19", "row": "ShieldAP", "to": [300, 350, 475], "source": "19.2 patch notes" },
    { "id": "DA_Crownguard", "row": "stats.hp", "to": [150], "source": "19.1 patch notes" }
  ]
}
```

`to` lists the values per star level or breakpoint, or a single one. Star levels that are left out keep their value, and the fourth star of an ability follows by itself. Corrections belong to one patch and stop applying with the next, but the preview takes them over where it has the same mistake. Run `npm run data:update -- --no-comps` afterwards. It replaces the snapshot of the patch and does not start a new one.

The export can be older than the patch. The one for 19.2 was made 17 hours before the release and lacked two late changes, to Kayle and Ashe. That is why the [patch notes](https://teamfighttactics.leagueoflegends.com/en-us/news/tags/teamfight-tactics-patch-notes) have to be compared with the snapshot.

## Updating

- `npm run data:update` does everything above and writes a new snapshot if there is one, and new comps once a day. With `-- --dry` it only reports.
- `npm run data:check` compares the scripts with the data: content without a script, tunables that a script asks for but the patch does not have, effects that are worded differently than in the patch before, and anything that crashes. `-- --reviewed <ids>` stores in `scripts/reviewed.json` that the script fits a new text, so the effect is only listed again when its text changes once more.
- `npm run data:timings` reads attack timings again. It is only needed when a set brings new champions.

The workflow [`update-data.yml`](../.github/workflows/update-data.yml) runs the first two every four hours, tests the result, commits it and opens an issue when a script needs attention or the comps have not changed for days. The issue closes by itself once nothing is left to look at. The app does not depend on it: every browser makes the same check when the page is opened, and keeps newer data in its own cache.

### A new set

The pipeline notices a new set on its own and the app opens it right away: attributes, items and trait breakpoints work, and abilities run through the interpreter in `kits/auto.ts`. Writing proper scripts is the work that remains. `npm run data:check` prints the list, and [CONTRIBUTING](https://github.com/hao511/tft-simulator/blob/dev/CONTRIBUTING.md#after-a-patch) describes the steps.
