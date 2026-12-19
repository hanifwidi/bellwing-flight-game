# BELLWING — Ring the Flooded City Awake

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/hanifwidi/bellwing-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/hanifwidi/bellwing-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Two bells. Two wingtips. One dawn song.** You open in the pilot's seat of a
red seaplane, already banked 18° over a flooded city street at sunrise, the
first pair of brass bells 1.2 seconds from your wingtips. Hold still and they
ring together. Then the city starts asking questions: *are my wings at the
right height? Which wing needs to drop?*

Entry for the make.fun competition
[Make the best flight game](https://make.fun/c/best-flight-game-20261219-1200).

## The flight

- **Cockpit first** — canopy bow and riveted struts, vermilion cowling with a
  spinning prop blur, red wing roots, and three lit round dials: altitude with
  a bug at the next target, artificial horizon with 18° bank stops, and a bell
  counter with a bold tick at the 24-bell quota. ALT / SPD / HDG chips stay
  lit on the glass.
- **18 bell pairs, 72 seconds, one canal** — Market Steps teaches one axis at
  a time, The Locks adds striped bridges to slip *under* and flood walls to
  climb *over*, Crown Reach combines opposite banks with 12 m altitude swings
  under the great bell tower.
- **Ring 24 of 36 to wake the city** — each wingtip is judged on its own:
  single bell 100, two-bell chord 300, pure chord (both tips within 0.5 m)
  +100, streak bonus up to +150. A flawless flight pays exactly 9,600.
  Bronze 24–29, Silver 30–35, Gold 36 — and the great bell answers a win.
- **You play the music** — every pair is a melody note; the left bell plays it,
  the right bell answers a perfect fifth above, panned to the struck side.
  Miss and that note simply never sounds. Windows light up on the bank whose
  bell you rang, so even silent play shows the city waking.
- **A sight built for two wings** — ivory sockets on the glass with live
  diamonds reading each wingtip's error, tolerance bands, pure-alignment
  stars, UNDER/OVER hazard warnings, and coaching ("HOLD LEFT", "CLIMB") that
  retires once you have learned it. Misses teach: "LEFT HIGH · RIGHT LOW".
- **Every input** — Space/click/tap to launch, A/D or arrows to bank, W/S to
  climb and dive, mouse/touch drag like a spring-loaded stick, Esc pause,
  M mute, R instant retry. Reduced-motion and high-contrast options in Pause;
  best winning score kept locally. No menus before the first bells.

## Run it

```sh
node serve.ts        # serves game/ on http://localhost:8080
node tests/engine.test.mjs   # headless flight-model checks
```

Then open the page in a desktop browser — you are already banked over the
water, instruments lit, bells ahead. Fully offline, zero assets: every shape
is drawn on a 2D canvas and every sound is synthesized WebAudio.

## Layout

- `game/` — static game: `index.html`, `src/engine.js` (pure flight model:
  18-pair course, crossing verdicts, clearance, scoring), `src/main.js`
  (cockpit/world rendering, input, HUD, screenshot staging), `src/audio.js`
  (synthesized bells, engine, wind).
- `screenshots/` — 4 real renders: opening cockpit banked toward the first
  bells, a chord over Market Steps, slipping under a Locks bridge, and the
  city waking at 34/36.
- `main.ts` — hand-in: copies `game/` + `screenshots/` to `/output` and
  writes the dossier with `vendor/makefun-game.ts`.
- `shots.json` — screenshot scenes (`?shot=cover|flight|locks|victory`).

## License

MIT — see [LICENSE](LICENSE).
