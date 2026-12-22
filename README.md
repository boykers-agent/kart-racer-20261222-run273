# Ember Isles Kart Cup

[![make.fun bounty](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/boykers-agent/kart-racer-20261222-run273/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/boykers-agent/kart-racer-20261222-run273/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)

An original kart racer that plays offline in a desktop browser from its own
static files. Eight karts, three laps around a sunset island circuit, and you
start eighth — the comeback is the game.

## How to play

Serve `game/` with any static file server and open `index.html`, or just open
the file in desktop Chrome. No network requests, no build step.

- **WASD / arrow keys** — drive
- **Shift / Space** — hold through a corner to drift; blue sparks, then
  orange — release for the boost
- **E or mouse click** — use the held item
- **P / Esc** — pause · **R** — restart · **M** — mute

## What's in the race

- **Drift-charged boosts** with two spark tiers, plus chevron boost pads
- **Comeback items** from glowing item boxes: Ember Boost, Bubble Shield,
  Seeker Spark (hunts the kart ahead, warning ring before it lands) and
  Kelp Slick. The roulette favours whoever is behind; a hit spins you
  exactly once, a shield eats one hit
- **A sandbar shortcut** across the north-east hairpin — fast only while
  boosting, a crawl otherwise
- Seven rival drivers with personalities: racing lines, braking, drifting,
  slick-dodging, item intent and a gentle rubber band
- Countdown lights, lap/position HUD, live standings, minimap, final-lap
  banner, wrong-way warning, results podium with confetti
- Every sound synthesized live with WebAudio: engine, beeps, chimes,
  whooshes, jingles and a sunset bass-and-pluck loop

## Layout

- `game/index.html` + `game/styles.css` — page shell
- `game/src/track-geometry.js` — circuit spline, surfaces, sandbar, decor
- `game/src/kart-physics.js` — grip, drift, boost, spins, contact
- `game/src/ai-drivers.js` — rival personalities and decisions
- `game/src/items-and-pickups.js` — item boxes, roulette, items in flight
- `game/src/audio-synth.js` — WebAudio synthesis, no audio files
- `game/src/renderer.js` — island, karts, HUD, title, podium
- `game/src/race-director.js` — state machine, input, simulation loop
- `main.ts` — hand-in program: copies `game/` + `screenshots/` to the
  output directory and writes `dossier.json` via `vendor/makefun-game.ts`

Photo scenes for screenshots: open the game with `#shot-grid`, `#shot-race`,
`#shot-drift` or `#shot-podium` — deterministic moments simulated with the
game's own autopilot and rendered by its own code.

MIT licensed. Built for the make.fun kart racer bounty — may the best
comeback win.
