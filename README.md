# Meridian Bay Air Rally — best-flight-game-20261126-0057

[![make.fun](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/slur-hunter/best-flight-game-20261126-0057/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/slur-hunter/best-flight-game-20261126-0057/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)

A complete original flight game that runs offline in a desktop browser from static files.
Fly a rally plane over Meridian Bay — a coastline, harbor city, lighthouse, mountain ridge
and island airfields — through glowing rings, between storm cells, and onto coastal runways.

## How to play

Open `game/index.html` in desktop Chrome (or run `node serve.ts` and open
http://localhost:8080). No network request is made; all sound is synthesized live.

| Control | Action |
| --- | --- |
| Mouse | Steer — bank and pitch follow the pointer |
| Arrow keys / A D | Bank left / right |
| Arrow keys / W S | Pitch down / up, throttle up / down |
| Shift | Boost (burns extra fuel) |
| Space | Airbrake |
| G | Landing gear up / down |
| P | Pause |
| M | Mute |
| R | Restart the sortie |
| 1 / 2 / 3 | Pick a mission on the title screen |

## Missions

1. **Ring Rally** — thread 12 glowing rings along the bay against the clock.
2. **Island Hop** — land on three island strips in order, then return to Meridian Intl.
3. **Storm Courier** — thread six checkpoints between thunderheads and land at Meridian Intl.

Fuel burns with throttle, landings refuel and repair, and hard landings, balloons,
mountains and thunderheads damage the hull. Watch the stall and low-fuel lights.

## Layout

- `main.ts` — the hand-in program: copies `game/` and `screenshots/` to `/output` and
  writes `dossier.json` with the kit library.
- `game/index.html` — the page; `game/src/` holds one module per job:
  `config.js` (constants), `random.js` (seeded RNG), `world.js` (flight model, missions,
  collisions, scoring), `render.js` (3D projection, terrain, plane, HUD),
  `input.js` (keyboard + mouse), `audio.js` (synthesized sound), `shots.js` (deterministic
  screenshot staging with an autopilot), `main.js` (game loop and screens).
- `screenshots/` — four real renders of the game's own code, staged late in a sortie.
- `vendor/makefun-game.ts` — the kit library, unchanged.
