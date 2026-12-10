# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository shape

This is a **single-file browser game**: `index.html` at the repo root (`docs/index.html` is a copy for GitHub Pages — keep them identical). There is no build step, no package manager, no test suite, no linter. All HTML, CSS, and JavaScript live in that one file. The only startup dependency is Three.js r128, loaded from a CDN (`cdnjs.cloudflare.com`) with an SRI hash — there are no `node_modules` and no bundler. (The player model is read by a small built-in GLB reader, `parseGLB`, not Three's GLTFLoader: some Chromebooks block other CDNs.)

Loaded only when a feature is used:
- **Online play:** PeerJS 1.5.4 from cdnjs (SRI pinned), injected by `hostOnline`/`joinOnline`.
- **AI voice:** onnxruntime-web 1.18.0 (jsdelivr `+esm`, wasm from cdnjs, run in a worker with `env.wasm.proxy`), a Piper phonemizer from `@diffusionstudio/vits-web` / `piper-wasm`, and the voice models from Hugging Face (`diffusionstudio/piper-voices`), cached in Cache Storage `ff-ai-voice`. See `aiVoiceLoad`.

The target machines are school Chromebooks: keep per-frame work small, and anything decorative should respect `graphicsLevel === 'low'` (see `applyGraphics`; AUTO drops to LOW under 40 fps).

### The player model

Players are drawn from a Blender model: `models/player.blend` → exported to `models/player.glb` → embedded in `index.html` as base64 inside `<script id="player-model-glb" type="application/octet-stream">` (so the game still works opened straight from disk). `loadPlayerModel()` parses it at startup with `parseGLB` and `splitPlayerModel()` splits it into parts by Blender object name (`Body`, `Head`, `Helmet`, `Facemask`, `Left/RightUpperArm`, `Forearm`, `Hand`, `Thigh`...); `Player.buildFromModel()` bakes each part into one vertex-colored mesh per player look (cached) and hangs it on the same joints the game animates. Uniform colors are matched by Blender **material** names (`Jersey`, `Pants`, `Helmet`, `Skin`, ...), and the decals (`NumberFront/Back`, `NameBack`, `NumberShoulderL/R`) get per-player canvas textures. If the model or loader fails, the classic box players are used. That base64 line is ~300 KB — don't print it; grep with `cut -c1-120`.

To update the model: edit `models/player.blend`, export `player.glb` (glTF binary, +Y up, selection = the `FootballPlayer` collection), then replace the base64 inside that script tag (e.g. PowerShell `[Convert]::ToBase64String([IO.File]::ReadAllBytes('models\player.glb'))`). Keep object and material names, or update `splitPlayerModel`/`buildFromModel` to match. `models/viewer.html` previews the .glb on its own (serve the folder over HTTP).

## Running the game

Just open the HTML file in a browser:

```sh
open index.html
```

For local dev with proper CDN/CORS behavior, serve the directory and load `http://localhost:8000/`:

```sh
python3 -m http.server 8000
```

There is nothing to build, install, or test. Edits are live on browser refresh. (This Windows machine has no Python or Node: `.claude/serve.ps1` is a small PowerShell static server, started by the `game` entry in the parent folder's `.claude/launch.json`. It also takes `POST /__snap` with a dataURL and writes `.claude/snap.jpg`, for screenshots from test scripts.)

### Soak testing with the autopilot

`.claude/autopilot.js` (dev only, never loaded by the game) plays whole seasons by itself in virtual time: timers, frames and `clock.getDelta` are stepped by hand, nothing is rendered, and it calls plays, snaps, throws, kicks, returns and clicks through the offseason, logging every exception and every state that gets stuck. In the page console (served over HTTP):

```js
await import('/.claude/autopilot.js?' + Date.now());
await AP.run(35);                      // real seconds; about 3–4 games each run
await AP.run(35, { defense: true });   // also { p2: true }, { pro: 'WR' | 'RB' | 'QB' }
AP.report();                           // errors, stuck states, recent games
```

Keep each call under ~40 s (browser tool timeouts). `AP.stopOnStuck = true` halts at the first stuck state and leaves `AP.koDump`. `AP.install()/AP.step()/AP.uninstall()` step frames by hand for one-off checks.

## Code architecture

The single `<script>` block at the bottom of the HTML is organized into two halves:

1. **Franchise / scheduling layer** (top): pure data + DOM. Tracks `MY_TEAM`, `NFL_TEAMS`, `seasonSchedule`, `myRecord`, `currentWeek`, `currentOpponent`, and the quarter-by-quarter `qtrScores`. Functions like `generateSchedule`, `updateMenuUI`, `openSchedule`, `openMatchupScreen`, `advanceWeek` only touch DOM and franchise state — they do not touch Three.js.
   - **Saves:** three slots in localStorage (`SAVE_KEY-1..3`, `activeSlot`); the game opens on `openSaveSelect`. Each save holds its team (`setMyTeam` rewrites `MY_TEAM`/`NFL_TEAMS` in place from `ALL_TEAMS`, all 32), league, `roster`, `credits` and stats (`getSaveData`/`applySaveData`).
   - **Roster:** twelve starters (`ALL_SLOTS`: the six on offense in formation order, `K`, and `DEF_SLOTS`), each with the skills in `SLOT_RATINGS`, an age, and season/career lines (`creditPlayer` during a game, rolled up in `finalizeGameStats`). Coaching credits (`awardCredits`, `upgradeRating`) and the starting/rookie drafts (`openDraft`) change it.
   - **Other storage** (all `ff-*` keys): `ff-pro` (Be a Pro career), `ff-achievements`, `ff-practice` (drill bests), `ff-challenges`, `ff-tips` (beginner tips already shown), and settings (`ff-graphics`, `ff-difficulty`, `ff-voice`, `ff-cam`, `ff-menu-tab`, ...). **BACKUP SAVE / LOAD BACKUP** (`downloadBackup`/`loadBackup`, Settings) copy every `ff-*` and `SAVE_KEY*` key to and from one .json file, so a new key is backed up automatically if it uses that prefix.
   - **Main menu** is four tabs (`setMenuTab`: SEASON / TEAM / MODES / MORE). Full-screen screens are `.menu` divs opened by an `openX()` that hides `#main-menu`, closed by `closeInfoScreen(id)`. **HOW TO PLAY** (`openHelp`, `HELP_PAGES`) lists every control — update it when you add a key. Beginner tips (`tipFor`/`checkTip`, called from `animate` on each state change) show once each.
   - Anything that runs at startup (before the end of the script) must only use function declarations or globals declared above it — `const`/`let` further down are still in their temporal dead zone. Per-system state therefore lives either in the globals block near the top (`net`, `pro`, `practice`, `p2`, `refs`, `walkout`, `scenery`, `leagueNews`, `oppQB`, ...) or as properties on a function (`animate.t`, `camMode.cur`, `startPancake.left`).

2. **Three.js engine** (rest): one scene, one camera, one renderer, one `animate()` loop driven by `requestAnimationFrame`. Field/stadium/players/ball are all built imperatively in `init()` → `buildField()` / `buildStadium()` / `setupFormation()`. The ball uses a hand-rolled physics integrator in `updateBallPhysics(dt)` (gravity is the constant `30`, not 9.8 — tuned for arcade feel).

### The `GAME_STATE` state machine

A single string global, `GAME_STATE`, gates everything. Values seen in the code:

`'MENU'`, `'MATCHUP'`, `'PLAYBOOK'`, `'PRE_SNAP'`, `'PLAY'`, `'POST_CATCH'`, `'TACKLED'`, `'GETTING_UP'`, `'PAUSED'`, `'SIMULATING'`, `'GAME_OVER'`, plus the special-teams and defense states (`'XP_ANIM'`, `'KICKOFF_RETURN'` (all live kickoffs and punts, `ko.phase`), `'KICK_CHOICE'` (deep or onside), `'FG_BLOCK'`, `'DEFENSE'` (you play their drive, `dp.phase`), `'DRONE_SIM'` (you watch it), `'INT_RETURN'`, `'TIMEOUT'`, `'REPLAY'`, `'CELEBRATE'` for a defense's turnover celebration, ...), the game-day extras (`'COIN_TOSS'`, `'WALKOUT'`, `'HALFTIME'`, `'QUARTER_BREAK'`, `'EASTER_EGG'`), practice (`'PRACTICE_QB'`, `'PRACTICE_FG'`, `'PRACTICE_DONE'`) and `'ONLINE_GUEST'` (an online friend's screen, drawing the host's snapshots).

The `animate()` loop at the bottom of the file is the master tick: it short-circuits player/ball updates whenever `GAME_STATE` is in its exclusion list (`PAUSED`, `MENU`, `SIMULATING`, `MATCHUP`, `GAME_OVER`, `COIN_TOSS`, `KICK_CHOICE`, `ONLINE_GUEST`, the practice states, ... — the long `if` near the top of `animate`). When adding a new screen or modal, you almost always need to add its state to that list, otherwise the field/players keep updating behind it.

Scoring rules for the drive you play live sit in `_continueHandlePlayResult` (touchdown, turnover, safety when the carrier is down at `z >= 99.5`, downs); the opponent's drives score in `startDroneDriveSim` or the `DEFENSE` play.

State transitions are scattered (search for `GAME_STATE =`) — there is no central reducer. Key transition points: `openMatchupScreen` → `MATCHUP`, `setupFormation` → `PLAYBOOK`, `selectPlay` → `PRE_SNAP`, `snapBall` → `PLAY`, the receiver-catch handler in the player update loop → `POST_CATCH`, `triggerTackle` → `TACKLED` → `GETTING_UP`, `handlePlayResult` → `MENU`.

### Pass mechanics

The trajectory preview, pass power, and actual throw all use the same kinematic equations with gravity `30`, and both go through `throwPlan` (range from pass power and the QB's arm; out-of-range throws come down short, flight time capped). If you change the gravity constant, change it in **both** the trajectory preview block inside `animate()` and `updateBallPhysics`, or the preview will lie to the player.

### Sim mode

When the user skips a game, `startSim` runs `simIntervalTimer` (a `setInterval`) that calls `processSimPlay` repeatedly. This path is entirely separate from the Three.js loop — `GAME_STATE` is `'SIMULATING'` and `animate()` skips physics. `stopSim` and `skipToNextQuarter` are the exits.

### Other systems (where to look)

| System | Entry points |
|---|---|
| Ball carrier moves, tackles, ragdolls | `startCarrierMove`, `triggerTackle`, `ragStart`/`ragStep`, `triggerDive` |
| CPU brains | defense: `pickCpuDefPlay`, `coverRead` (human reaction lag); their QB: `newOppQB`; Be a Pro QB: `proQBRead` |
| At the line | `hotRoute`, `toggleAudibleMenu`/`callAudible`, `startMotion`, `setDefCall` (`DEF_CALLS`) |
| Kicks | `startFullKickoff`/`updateKickoffReturn` (`ko`), `openKickChoice`, `resolveOnside`, `updateOppKick` (FG block) |
| Game day | `openCoinToss`, `startWalkout`, `startHalftimeShow`, `placeRefs`/`refSignal`, `buildScenery` (skyline, clouds, jumbotrons), `startEasterEgg` |
| Modes | Be a Pro: `openBeAPro`, `proTick` (`pro`); Practice: `DRILLS`, `startDrill` (`practice`); 2 players: `p2`, `updateP2`; Online: `hostOnline`/`joinOnline`, `startMatch`, `netHostTick`/`netGuestTick` (host is authoritative) |
| Franchise extras | `openTrades`, `ACHIEVEMENTS`/`achieve`, `simLeagueWeek`/`renderNewsTicker`, `openTeamLook` |
| Commentary | `commentate` → `speakLine` → AI voice (`aiSay`) or browser voices (`sayAs`) |

## Editing conventions to preserve

- Keep everything in the one HTML file. Splitting into modules would require introducing a build step, which the project deliberately avoids.
- The retro look depends on the `Press Start 2P` Google Font and the `#002244` / `#ffcc00` / `#e31837` palette in the CSS — don't refactor those into "design tokens" unless asked.
- Three.js is pinned to **r128** via CDN, with a Subresource Integrity (SRI) hash on the `<script>` tag. APIs from later majors (e.g. removal of `Geometry`, changes to `Lambert` materials) will silently misbehave; verify against r128 docs. **If you ever change the Three.js URL or version, you must regenerate the SRI hash** or the browser will refuse to load the script:

  ```sh
  curl -sS <new-url> | openssl dgst -sha384 -binary | openssl base64 -A
  ```
