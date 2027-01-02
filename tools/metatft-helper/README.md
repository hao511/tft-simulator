# MetaTFT import helper

Optional local helper for **Boards → Files and codes → MetaTFT on this computer → Load MetaTFT matches**.

MetaTFT (the Overwolf extension, or metatft.com in a Chromium browser) stores its recent matches in a local IndexedDB database called `metatft_history`. A web page cannot read that database, so this small HTTP server on `127.0.0.1` reads it and hands the recorded rounds to the simulator page.

## Requirements

- Python 3.9 or newer. Nothing to install: the Chromium IndexedDB reader is vendored in `vendor/` as pure Python.
- MetaTFT's Overwolf extension (Windows or macOS) or metatft.com in Chrome / Edge / Brave / Chromium on the same computer, with at least one finished match of the current set.

## Run

```bash
python metatft_bridge.py
```

On Windows you can also double-click `start-metatft-helper.bat`. Keep the window open; it prints how many matches it found and where they came from. Options: `--port 8765` (default, bound to 127.0.0.1 only) and `--scan 60` (how many recent matches to read; more is slower).

## Use

1. Start the helper.
2. Open the simulator (`https://hao511.github.io/tft-simulator/`, your own copy, or the dev server).
3. Open **Boards → Files and codes → MetaTFT on this computer → Load MetaTFT matches**. The first read takes about 10–20 seconds because the database is copied before it is opened, so a running Overwolf / browser does not lock it. When the simulator is served from a public web address (such as GitHub Pages), Chrome may ask whether the page may access apps and services on this device (local network access to the loopback helper); choose **Allow**. If it was denied by mistake, allow it in the site settings and press the button again.
4. Pick a match (newest first) and a round (the last round with both boards is chosen for you). Where another player's board was recorded, it can be picked as the opponent instead of the actual one. Press **Import this round**.
5. The round loads into the editor: both boards with star levels, items (components, emblems, artifacts and radiant items included), positions, the round, and your level, health and gold. Special forms such as Superstar Seraphine are mapped to their variant.

## What is not in the records

- **Augments**: the local MetaTFT records read here have empty augment fields, so add them by hand after importing.
- **Heartsteel Bias**: MetaTFT does not record it; pick it on the left after importing.
- **Opponent's level**: not recorded; the opponent gets your level.
- **Golden Spatula (金鏟鏟)**: that is a separate game and not in MetaTFT's PC data.
- Units or items that the loaded patch does not contain are listed under "Left out" after importing.

## Privacy

The server binds only `127.0.0.1` and sends nothing anywhere. It reads a copy of the database in a temporary folder and deletes the copy afterwards. CORS and Private Network Access headers are returned so an HTTPS page such as GitHub Pages can call `http://127.0.0.1:8765`.

The JSON endpoints are `/health`, `/matches`, `/match/<id>/rounds` and `/match/<id>/round/<index>`; all read-only. The helper is a single file plus `vendor/`.

## Data and credits

`vendor/ccl_chromium_reader` and `vendor/ccl_simplesnappy` are trimmed copies of CCL Forensics' Chromium reader libraries (MIT license; the license text is in each file's header).
