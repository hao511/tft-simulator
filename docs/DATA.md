# Game data

Everything the simulator knows about a patch is in one file such as `public/data/set19/19.2b.json`. `public/data/manifest.json` lists the files and names the one the app opens by default.

## Sources

| Source                                                                   | Used for                                                                                                                                       |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [MetaTFT](https://www.metatft.com/) exports                              | Champions, abilities with their formulas, traits, items, augments, role rules. English and Traditional Chinese, for the live game and the PBE. |
| [DAK.GG](https://dak.gg/tft)                                             | Cross-check. Its pages change right after a mid-patch update, the export does not.                                                             |
| [Riot Data Dragon](https://developer.riotgames.com/docs/lol#data-dragon) | Which set is live, official Traditional Chinese names, images.                                                                                 |
| [CommunityDragon](https://www.communitydragon.org/)                      | Release times and projectile speeds of basic attacks (`src/data/timings.json`).                                                                |

All of them are public and need no key. Please keep the number of requests low: a check for updates makes two small requests and only downloads the rest when something changed.

## How a snapshot is made

`fetchLive` in `src/data/live.ts` runs the same steps in the browser and in the update script:

1. Find the live set from the champion ids of the newest Data Dragon release.
2. Download the export in both languages and bring it into the format of `src/data/types.ts` (`normalize.ts`).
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

The first value of a point is a star level for champions, a breakpoint for traits (counted from 1), and a stage for effects that grow during the game. Champions, items and augments keep a value until the next point. Traits blend between points, which is how a breakpoint without a value of its own gets one.

`npm run data:inspect -- unit Annie` prints everything a snapshot contains about a champion, and `trait`, `item` or `augment` do the same for the rest. It is the quickest way to find the names a script needs.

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

`to` lists the values per star level or breakpoint, or a single one. The fourth star of an ability follows by itself. Corrections belong to one patch and stop applying with the next. Run `npm run data:update` afterwards.

## Updating

- `npm run data:update` does everything above and writes a new snapshot if there is one. With `-- --dry` it only reports.
- `npm run data:check` compares the scripts with the data: content without a script, tunables that a script asks for but the patch does not have, effects that are worded differently than in the patch before, and anything that crashes.
- `npm run data:timings` reads attack timings again. It is only needed when a set brings new champions.

The workflow [`update-data.yml`](../.github/workflows/update-data.yml) runs the first two every four hours, tests the result, commits it and opens an issue when a script needs attention. The app does not depend on it: every browser makes the same check when the page is opened, and keeps newer data in its own cache.

### A new set

The pipeline notices a new set on its own and the app opens it right away: attributes, items and trait breakpoints work, and abilities run through the interpreter in `kits/auto.ts`. Writing proper scripts is the work that remains. `npm run data:check` prints the list, and [CONTRIBUTING](../CONTRIBUTING.md#after-a-patch) describes the steps.
