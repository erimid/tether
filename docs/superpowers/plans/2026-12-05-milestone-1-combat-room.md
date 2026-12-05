# Milestone 1: Combat Room Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Each task names a model. Dispatch that task's subagent with that model** (Eric's rule in CLAUDE.md).

**Goal:** a playable combat room, live on GitHub Pages. One replica fights with the arc cutter, a dash and phase step through 5 escalating encounters (rushers, shooters, jammers, then an elite), with the link meter as a combat resource, in the A3 "Night shift" look.

**Architecture:** pure TypeScript game rules (`src/rules/`, no Three.js, fully unit-tested) advance a `GameState` on a fixed timestep and emit `GameEvent`s. Rendering (`src/render/`), UI (`src/ui/`), audio (`src/audio/`) and input (`src/input/`) read the state and events but never change rules. All tuning numbers and text live in `src/content/*.json`.

**Tech Stack:** Three.js 0.160.0, TypeScript, Vite, Vitest (rule tests), Playwright (smoke test), GitHub Actions and GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-12-05-tether-design.md`. Project rules are in `CLAUDE.md`. Read both.

## Global Constraints

- Eric doesn't write code. Explain things in plain language. Eric tests on the live github.io site.
- Run every task without stopping once the plan is approved. Merge each PR automatically when its checks pass. The only pause is Task 13 (playtest).
- PR checks: `npm run build`, `npm test` (rule tests), and `npm run smoke` (headless load that fails on any console error).
- Deploy: GitHub Actions publishes to GitHub Pages on every merge to `main`. Vite `base: './'`.
- Show the version and commit in the game (bottom corner, small).
- Rules never import from `three`, `src/render`, `src/ui` or `src/audio`.
- Content (numbers and text) lives in `src/content/*.json`, not in code.
- The game view is capped at 16:9. Wider screens fill the sides with UI, never black bars and never extra arena.
- Panels never go past the screen edges.
- Desktop, keyboard and mouse only. No touch controls.
- Tutorial lines come only from a crew character over comms. No pop-ups, and no tour that starts by itself.
- Saves carry a `saveVersion`. Any format change bumps it and adds a migration.
- Debug panel is hidden on the live site and toggled with Ctrl+Shift+D.
- Audio starts only after the first click or key press.
- Never commit secrets. Post before and after desktop screenshots in every PR that changes UI.
- Keep story secrets out of UI text. This milestone's text says nothing about the relic's origin or signal.

## Review Focus

1. **Tab away and back:** a huge frame gap must not teleport or kill anyone. The sim clamps each frame to at most 0.25 s of catch-up in 1/60 s steps (Task 2 test).
2. **Spamming phase step with too little link:** it does nothing and plays a "no" cue. It never drives link negative (Task 3 test).
3. **Phase step or dash into a wall or pillar:** stops at the arena edge or the pillar's edge and never ends inside geometry (Task 4 test).
4. **Window resized mid-fight, including ultrawide and very short windows:** the view stays at most 16:9, the HUD stays on screen, and nothing stretches (Task 7 and Task 9 screenshot checks at 1280×720, 2560×1080, 3440×1440 and 1024×600).
5. **Importing a corrupt or empty save code:** shows a friendly error and leaves the current save untouched (Task 11 test).

---

## File map

```
.github/workflows/ci.yml        PR checks
.github/workflows/deploy.yml    Pages deploy on main
src/main.ts                     boot: load content, start loop
src/version.ts                  VERSION, COMMIT (from Vite define)
src/loop.ts                     fixed-timestep loop (60 Hz, 0.25 s cap)
src/rules/types.ts              all shared rule types
src/rules/step.ts               step(): orchestrates the rule modules
src/rules/movement.ts           move, dash, collision with arena and pillars
src/rules/link.ts               link meter, jam, pull-away, penalties
src/rules/weapons.ts            arc cutter combo, phase step
src/rules/enemies.ts            rusher, shooter, jammer, elite behaviour
src/rules/encounters.ts         5-encounter sequence, victory and defeat
src/content/*.json              player, link, weapons, enemies, encounters, comms
src/content/index.ts            typed loader and validation
src/input/input.ts              keyboard and mouse to InputFrame (reused by ship phase later)
src/render/*.ts                 scene (A3 room), actors, fx, camera
src/ui/*.ts                     hud, side panels, comms, debug, version badge, menus
src/audio/sfx.ts                WebAudio synthesized sounds
src/save/save.ts                save, load, migrate, export and import
tests/rules/*.test.ts           Vitest rule tests
tests/smoke/smoke.spec.ts       Playwright smoke test
DECISIONS.md
```

---

### Task 0 (Eric, one time, about 5 minutes)

- [ ] Make sure Claude Code can use GitHub: run `gh auth status` in Claude Code. If it isn't logged in, Claude Code walks you through `gh auth login`.
- [ ] Choose the repo name. The default is `tether`, giving `https://<your-username>.github.io/tether/`.

### Task 1: Project skeleton, CI and deploy, version badge — **Model: Opus**

**Files:** create `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts`, `src/version.ts`, `src/ui/versionBadge.ts`, `tests/smoke/smoke.spec.ts`, `playwright.config.ts`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `DECISIONS.md`, and `.gitignore` (including `node_modules`, `dist` and `.env*`).

**Interfaces:**
- Produces: `VERSION: string` (from package.json) and `COMMIT: string` (the short SHA from `GITHUB_SHA`, or `"dev"`) in `src/version.ts`, set through Vite `define`.
- Produces: npm scripts `dev`, `build`, `test` (vitest run), `smoke` (builds, serves `dist` with `vite preview`, runs Playwright).

- [ ] **Step 1:** Write `tests/smoke/smoke.spec.ts`. It opens the preview URL, collects `console` errors and `pageerror`, waits 3 s, and asserts that the error list is empty and the text `v0.1.0` is visible.
- [ ] **Step 2:** Run `npm run smoke`. Expected: FAIL (no page yet).
- [ ] **Step 3:** Scaffold Vite and TypeScript, with `package.json` `"version": "0.1.0"`. `index.html` has a full-window `<div id="app">`. `main.ts` renders the version badge (`v{VERSION} · {COMMIT}`, 12px, bottom-right, low contrast).
- [ ] **Step 4:** Run `npm run build && npm run smoke`. Expected: PASS.
- [ ] **Step 5:** Workflows. `ci.yml` runs on `pull_request`: `npm ci`, build, test, then installing Playwright Chromium and running smoke. `deploy.yml` runs on push to `main` and uses `actions/upload-pages-artifact` and `actions/deploy-pages`, passing `GITHUB_SHA` into the build.
- [ ] **Step 6:** Create the GitHub repo with `gh repo create`, enable Pages (source: GitHub Actions), and turn on auto-merge in the repo settings. Push.
- [ ] **Step 7:** Open the first PR, let checks pass, merge, and confirm the github.io link shows the badge. Start `DECISIONS.md` with the stack choices. Commit message: `chore: project skeleton, CI, Pages deploy`.

### Task 2: Rule core: types, loop, movement and dash, health — **Model: Opus**

**Files:** create `src/rules/types.ts`, `src/rules/step.ts`, `src/rules/movement.ts`, `src/loop.ts`, `src/content/player.json`, `src/content/index.ts`, `tests/rules/movement.test.ts`, `tests/rules/loop.test.ts`.

**Interfaces (Produces, used by every later task):**
```ts
type Vec2 = { x: number; z: number };
interface InputFrame { move: Vec2; aim: Vec2; attack: boolean; dash: boolean; phase: boolean } // aim = world point; buttons = pressed this frame
interface Player { pos: Vec2; facing: Vec2; hp: number; maxHp: number; radius: number;
  dash: { active: number; cooldown: number; dir: Vec2 }; invuln: number;
  combo: { step: 0|1|2|3; window: number; cooldown: number } }
type EnemyKind = 'rusher' | 'shooter' | 'jammer' | 'elite';
interface Enemy { id: number; kind: EnemyKind; pos: Vec2; hp: number; maxHp: number; radius: number;
  state: 'spawning'|'chase'|'windup'|'attack'|'recover'|'dead'; t: number; aimDir: Vec2 }
interface Projectile { id: number; pos: Vec2; vel: Vec2; damage: number; life: number }
type PenaltyMode = 'drift' | 'lockSpecials' | 'fuzz';
interface LinkState { value: number; max: number; pullAway: number; low: boolean }
interface GameState { time: number; player: Player; enemies: Enemy[]; projectiles: Projectile[];
  link: LinkState; encounter: { index: number; status: 'intro'|'fighting'|'cleared'|'victory'|'defeat'; t: number };
  arena: { w: number; d: number; pillars: { pos: Vec2; r: number }[] }; nextId: number;
  settings: { penalty: PenaltyMode; godMode: boolean } }
type GameEvent =
  | { type: 'swing'; step: 1|2|3 } | { type: 'hit'; targetId: number; damage: number; pos: Vec2 }
  | { type: 'playerHurt'; damage: number } | { type: 'enemyDied'; id: number; kind: EnemyKind; pos: Vec2 }
  | { type: 'telegraph'; id: number; kind: EnemyKind; duration: number }
  | { type: 'dash' } | { type: 'phase'; from: Vec2; to: Vec2 } | { type: 'phaseDenied' }
  | { type: 'linkLow' } | { type: 'linkRestored' } | { type: 'pullAwayStart' } | { type: 'pullAwayEnd' }
  | { type: 'encounterStart'; index: number } | { type: 'encounterCleared'; index: number }
  | { type: 'victory' } | { type: 'defeat' } | { type: 'shot'; id: number };
function createState(content: Content): GameState;
function step(s: GameState, input: InputFrame, dt: number, content: Content): GameEvent[]; // mutates s
function startLoop(update: (dt: number) => void, render: (alpha: number) => void): () => void; // returns stop()
```
- `Content` is the typed object `loadContent()` returns from `src/content/index.ts`, holding all the JSON files.

**Starting values for `player.json`:** maxHp 100, radius 0.4, speed 6 u/s, dash distance 4 u over 0.15 s, dash cooldown 0.6 s, invulnerable during the dash. Arena 16 × 12 with pillars at (5, 4) and (11, 8), each radius 0.8.

- [ ] **Step 1:** Write the tests:
  - `movement.test.ts`: `moves at speed` (1 s of move (1,0) from (8,6) ends at x≈14); `clamps to arena` (it can't leave 0..16 × 0..12, allowing for radius); `pushes out of pillars` (it never ends with distance to a pillar less than r + radius); `dash covers 4u and grants invuln` (`invuln > 0` during it); `dash respects cooldown` (a second dash within 0.6 s does nothing).
  - `loop.test.ts`: `fixed steps at 60Hz` (a 0.1 s frame gives 6 updates); `caps catch-up` (a 5 s frame gives exactly 15 updates, which is 0.25 s).
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `types.ts`, `movement.ts` (`movePlayer(s, input, dt, c)`), `step.ts` (it calls the rule modules in this order: movement, weapons, link, enemies, projectiles, encounters; modules from later tasks are stubbed), `loop.ts`, and `loadContent()`. `loadContent()` throws a readable error naming the file if a field is missing.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit, open a PR, auto-merge. Commit message: `feat(rules): core state, fixed loop, movement and dash`.

### Task 3: Link rules — **Model: Opus**

**Files:** create `src/rules/link.ts`, `src/content/link.json`, `tests/rules/link.test.ts`. Modify `src/rules/step.ts`.

**Interfaces:** Produces `updateLink(s, dt, c): GameEvent[]`, `trySpendLink(s, amount): boolean`, `jamAt(s, pos, radius, perSec, dt)`, `startPullAway(s, seconds)`, and `controlModifiers(s): { inputLag: number; drift: Vec2; specialsLocked: boolean; fuzz: number }`. Rendering and input read the last one.

**Starting values for `link.json`:** max 100, regen 6/s, low threshold 25 (restored at 35), pull-away drain 8/s for 10 s with regen paused. Low-link penalties: drift mode adds 0.08 s input lag and a slow wobble of 0.15 strength; lockSpecials mode only locks specials; fuzz mode sets fuzz 0–1, scaled by how low the link is. **Specials are locked whenever link is low in all three modes.**

- [ ] **Step 1:** Write the tests: `regenerates to max and no further`; `spend fails without enough link and leaves value unchanged`; `never negative under heavy jam`; `emits linkLow once when crossing 25 and linkRestored at 35`; `pull-away drains 8/s, pauses regen, ends after 10s with pullAwayEnd`; `controlModifiers per mode` (lockSpecials mode gives inputLag 0 and drift zero; drift mode gives inputLag 0.08 when low and 0 when not low).
- [ ] **Step 2:** Run the tests. Expected: FAIL. **Step 3:** Implement. **Step 4:** Expected: PASS.
- [ ] **Step 5:** Commit, PR, auto-merge. Commit message: `feat(rules): link meter, jam, pull-away, penalty modes`.

### Task 4: Arc cutter and phase step — **Model: Opus**

**Files:** create `src/rules/weapons.ts`, `src/content/weapons.json`, `tests/rules/weapons.test.ts`. Modify `step.ts`.

**Interfaces:** Produces `updateWeapons(s, input, dt, c): GameEvent[]`. Consumes `trySpendLink` and `controlModifiers` from Task 3.

**Starting values:**
- Arc cutter: a 3-hit combo dealing 10 / 10 / 18 damage, arc 110°, range 1.6 u, 0.12 s between hits. A 0.45 s window to chain the next hit, then a 0.35 s recovery after hit 3. Hit 3 knocks enemies back 1.5 u. Each enemy is hit at most once per swing.
- Phase step: 5 u toward the aim point, costs 35 link, deals 25 damage to every enemy within 0.8 u of the path, 0.25 s of invulnerability afterwards, 1 s cooldown. It's denied when specials are locked or link is under 35.

- [ ] **Step 1:** Write the tests: `combo deals 10,10,18 in sequence`; `combo resets after 0.45s idle`; `swing only hits enemies inside 110° arc and 1.6u`; `no double hit per swing`; `phase step moves 5u toward aim and damages enemies along path`; `phase step denied below 35 link (event phaseDenied, link unchanged)`; `phase step denied while specials locked`; `phase step into pillar/wall stops at the edge` (Review Focus 3).
- [ ] **Steps 2 to 4:** Run the tests and confirm they fail, implement, run them and confirm they pass. Damage uses a `damageEnemy(s, id, amount, pos)` helper in `weapons.ts` that emits `hit` and also `enemyDied` when the enemy's HP reaches 0 or below.
- [ ] **Step 5:** Commit, PR, auto-merge. Commit message: `feat(rules): arc cutter combo and phase step`.

### Task 5: Enemies and encounters — **Model: Opus**

**Files:** create `src/rules/enemies.ts`, `src/rules/encounters.ts`, `src/content/enemies.json`, `src/content/encounters.json`, `tests/rules/enemies.test.ts`, `tests/rules/encounters.test.ts`. Modify `step.ts`.

**Interfaces:** Produces `updateEnemies(s, dt, c): GameEvent[]`, `updateEncounters(s, dt, c): GameEvent[]` and `restart(s, c)`. Consumes `jamAt` (Task 3) and `damageEnemy` (Task 4).

**Starting values (`enemies.json`):**
- **Rusher:** hp 30, speed 4.5, it winds up 0.45 s within 2.2 u, lunges 3 u, deals 12 contact damage, recovers 0.6 s.
- **Shooter:** hp 25, speed 3, keeps 5–7 u away, winds up 0.6 s, fires a bolt at 9 u/s for 8 damage, waits 1.6 s between shots.
- **Jammer:** hp 40, speed 2, keeps 4–6 u away, has a jam aura of radius 4 that drains 15 link/s, never attacks directly.
- **Elite:** hp 160, speed 3.5, a rusher with a jam aura of radius 3 at 10/s and a 0.6 s windup for 20 damage.
- **All enemies:** a 0.8 s `spawning` state with no collision, and every attack emits `telegraph` at the start of its windup.

**Encounters (`encounters.json`), with a 2 s `intro` before each:**
1. 3 rushers
2. 2 rushers and 2 shooters
3. 1 jammer, 2 rushers and 1 shooter
4. 2 jammers, 2 rushers and 3 shooters
5. The elite and 2 rushers

Clearing encounter 5 gives `victory`. Player HP reaching 0 gives `defeat`, unless `godMode` is on.

- [ ] **Step 1:** Write the tests: `rusher telegraphs before damaging` (a `telegraph` event comes before any `playerHurt`, 0.45 s apart); `shooter keeps distance band`; `jammer drains link only inside radius 4`; `encounter advances only when all enemies dead`; `victory after encounter 5`; `defeat at hp 0, not in godMode`; `restart resets hp, link, enemies, encounter 0`.
- [ ] **Steps 2 to 4:** Run the tests and confirm they fail, implement, run them and confirm they pass.
- [ ] **Step 5:** Commit, PR, auto-merge. Commit message: `feat(rules): enemies, encounter sequence, victory/defeat`.

### Task 6: A3 renderer: room, actors, camera — **Model: Opus**

**Files:** create `src/render/scene.ts`, `src/render/actors.ts`, `src/render/camera.ts`, `src/render/materials.ts`. Modify `src/main.ts`.

**Interfaces:** Produces `createRenderer(container: HTMLElement): { render(s: GameState, alpha: number, events: GameEvent[]): void; viewRect(): DOMRect; dispose(): void }`. `viewRect` is the 16:9 game area that the UI lays out around.

**Look (match the reference mockup "A3 Night shift," https://claude.ai/artifact/LtDdRciS9p6sdQvVZ2Xxrf):**
- Three-step toon gradient (70 / 165 / 255), inverted-hull outlines in `#05060a`, ambient `#7d8fd0` at 0.55.
- Warm lamp pools (`#ffb35c`), teal grow-light (`#5ef2c2`) and a violet accent (`#a77bff`).
- The arena is a derelict ship's cargo hold, 16 × 12, with 2 pillars, crates along the walls and soft shadows.
- Placeholder actors: a capsule and sphere for the replica (navy `#2f4a7a` with a faint violet rim to show it's a replica), and a distinct silhouette for each enemy kind (rusher low and wide, shooter tall and thin, jammer a floating drum with an antenna, elite twice the size).
- **Camera:** orthographic isometric at direction (1, 0.816, 1), framed to the arena. The viewport is letterboxed to 16:9 at most inside the window, and `viewRect` reports it.

- [ ] **Step 1:** Wire `main.ts`: load content, `createState`, `startLoop` with step and render, input stubbed as idle.
- [ ] **Step 2:** Run `npm run build && npm run smoke`. Expected: PASS, with no console errors.
- [ ] **Step 3:** Take screenshots at 1280×720, 2560×1080, 3440×1440 and 1024×600 with a Playwright script (`npm run shots`, saving to `screenshots/`). Check that the view is never wider than 16:9 and the arena is fully visible.
- [ ] **Step 4:** Commit, PR (with screenshots), auto-merge. Commit message: `feat(render): A3 cargo-hold arena, actors, 16:9 camera`.

### Task 7: Input and making it playable — **Model: Opus**

**Files:** create `src/input/input.ts`. Modify `src/main.ts`.

**Interfaces:** Produces `createInput(el: HTMLElement, toWorld: (screen: Vec2) => Vec2): { frame(mods: ReturnType<typeof controlModifiers>): InputFrame; dispose(): void }`.

**Controls:** WASD to move, mouse to aim (the screen position is converted to a point on the floor plane), left click to attack, Space or Shift to dash, right click or E to phase step. Holding attack continues the combo. Input lag from `controlModifiers` is applied by buffering frames, and drift is added to `move`. The right-click menu is suppressed on the canvas. Inputs clear when the window loses focus.

- [ ] **Step 1:** Implement it and wire it into the loop. Add `npm run shots` frames: the moment of a swing, a phase step, and low link.
- [ ] **Step 2:** Run `npm run build && npm test && npm run smoke`. Expected: PASS.
- [ ] **Step 3:** Commit, PR, auto-merge. Commit message: `feat(input): keyboard/mouse controls, playable loop`.

### Task 8: Feel and readability in the dark — **Model: Fable**

**Files:** create `src/render/fx.ts`. Modify `src/render/actors.ts` and `src/render/scene.ts`.

**Required:**
- The arc cutter leaves a glowing slash arc for each swing (hit 3 is bigger).
- Hits trigger hit-stop (60 ms on normal hits, 110 ms on hit 3 and kills) and a white flash on the struck enemy.
- Screen shake is small and capped, and there's an option to turn it off.
- Phase step leaves a violet after-image trail along its path.
- Enemies carry a rim light or outline in their own hue (rusher red-orange, shooter amber, jammer teal, elite magenta).
- Windups show a ground telegraph: a lunge line for rushers, an aim line for shooters, and an aura ring for jammers.
- Low link adds fuzz and desaturation at the screen edges, scaled by `controlModifiers().fuzz` or by how low the link is.
- During pull-away, the screen edge pulses and the cabin lights flicker.
- **Readability rule:** every threat is readable with no colour cues, by shape and motion alone.

Hit-stop is visual only and never pauses rule time. If a frozen-time feel turns out to be needed, it is added as a rule-side feature with a test.

- [ ] **Step 1:** Implement the effects, driven by `GameEvent`s.
- [ ] **Step 2:** `npm run shots` with before and after screenshots of an encounter-4 fight. Check: can you tell every enemy kind and every incoming attack in the screenshot?
- [ ] **Step 3:** Run smoke, then commit, PR (with screenshots), auto-merge. Commit message: `feat(fx): slash arcs, hit-stop, telegraphs, enemy rims, link fuzz`.

### Task 9: HUD, side panels, comms tutorial, menus — **Model: Sonnet** (comms lines: **Haiku**)

**Files:** create `src/ui/hud.ts`, `src/ui/sidePanels.ts`, `src/ui/comms.ts`, `src/ui/menus.ts`, `src/ui/ui.css`, `src/content/comms.json`.

**Required:**
- **HUD inside the 16:9 view:** HP bar, link meter (with a marker at 25 and a "LINK UNSTABLE" state when low), encounter counter "Wave 2 / 5," and a phase step ready indicator.
- **Side panels in the extra width on screens wider than 16:9:** left is the comms feed, right is the controls reference and run stats (time and kills). When the screen is 16:9 or narrower, comms becomes a small overlay in the corner of the game view, and the stats appear in the pause menu.
- **Comms (tutorial):** lines from a crew member (placeholder name "Ash," the pilot) reacting to events: first move, first `telegraph`, first jammer (`linkLow`), first `phaseDenied`, `pullAwayStart`, victory and defeat. Each line shows once per session. Lines can be dismissed, and they never block input. Haiku writes about 15 short lines in a warm, wry Firefly voice. They don't mention the relic's origin or signal.
- **Menus:** a title screen (click to start, which also unlocks audio), pause (Esc), and victory and defeat screens with time, kills and a Restart button.
- **Layout:** every panel stays inside the window from 1024×600 to 3440×1440.

- [ ] **Step 1:** Implement the UI and write `comms.json` (the Haiku sub-step).
- [ ] **Step 2:** Take screenshots at the four sizes (desktop) and check that nothing goes past the edges and there's no empty band on ultrawide.
- [ ] **Step 3:** Run smoke, then commit, PR (with before and after screenshots), auto-merge. Commit message: `feat(ui): HUD, ultrawide side panels, comms tutorial, menus`.

### Task 10: Sound — **Model: Sonnet**

**Files:** create `src/audio/sfx.ts`. Modify `src/main.ts`.

**Required:** synthesized WebAudio sounds with no asset files: a cutter swing (pitch rises over the combo), hits, kills, dash, phase step (a reverse-swell whoosh), phase denied (a dull buzz), enemy windup tells (a distinct sound per kind), player hurt, a low-link warning drone, a pull-away alarm, and victory and defeat stings. A master volume slider in pause, which is saved. Audio starts on the first click or key press only.

- [ ] **Step 1:** Implement it, driven by `GameEvent`s.
- [ ] **Step 2:** Run smoke (no console errors, no audio before a gesture), then commit, PR, auto-merge. Commit message: `feat(audio): synthesized combat sound set`.

### Task 11: Debug panel and saves — **Model: Opus**

**Files:** create `src/ui/debug.ts`, `src/save/save.ts`, `tests/rules/save.test.ts`.

**Interfaces:** Produces `SaveData = { saveVersion: 1; settings: { penalty: PenaltyMode; volume: number; shake: boolean }; best: { clears: number; fastestClear: number | null } }`, `loadSave(): SaveData`, `writeSave(d)`, `exportCode(d): string` (base64 JSON with a checksum), `importCode(code): SaveData | { error: string }`, and `migrate(raw: unknown): SaveData`.

**Debug panel (Ctrl+Shift+D, hidden by default on the live site):**
- Spawn any enemy kind at the cursor, kill all, jump to encounter N, restart.
- God mode, and sliders to set HP and link.
- Penalty mode switch: drift, lockSpecials or fuzz.
- "Trigger ship pull-away" (10 s).
- A live tuning panel: edit any value from `link.json`, `weapons.json` and `enemies.json` in place. Changes apply instantly, and a "Copy tuning JSON" button copies them so Eric can paste the numbers he likes.
- A frame time readout.

**Settings and saves in pause:** penalty mode (also in the debug panel), volume, screen shake, and Export / Import save code.

- [ ] **Step 1:** Write the tests: `round-trips export/import`; `import rejects garbage with error and does not overwrite` (Review Focus 5); `migrate fills defaults for missing fields`; `loadSave survives localStorage throwing`.
- [ ] **Steps 2 to 4:** Run the tests and confirm they fail, implement, run them and confirm they pass.
- [ ] **Step 5:** Commit, PR, auto-merge. Commit message: `feat: debug panel with live tuning, save system with export/import`.

### Task 12: Balance pass, then UI polish pass — **Model: Fable**

- [ ] **Balance:** play all 5 encounters through a scripted Playwright bot plus reasoning, and adjust the JSON numbers. Target: a first clear takes about 8–12 minutes. Encounter 4 should be the first that's likely to kill you. The jammer should force a real decision (chase it down, or fight on low link). Phase step should feel strong but not spammable, about 1 use per 6–8 s in a heavy fight. Log every changed number and the reason in `DECISIONS.md`.
- [ ] **UI polish:** spacing, type sizes, meter animations, a crisp low-link transition, and title screen flair. Take before and after screenshots at the four sizes.
- [ ] Commit, PR, auto-merge. Commit messages: `balance: M1 pass` and `polish: M1 UI pass`.

### Task 13: PLAYTEST PAUSE (Eric)

- [ ] Post the github.io link and a plain-language note on what to try: all three penalty modes (Ctrl+Shift+D), triggering a ship pull-away, and fighting a jammer with and without phase step.
- [ ] Eric answers the three Milestone 1 questions in his own words: **Is it fun for 10 minutes? Can you read the fight in the dark? Does the link add something Hades doesn't have?** He also says which penalty mode wins.
- [ ] Record the answers in `DECISIONS.md`. They feed the Milestone 2 spec.
