# Link Rework (Milestone 1.5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Each task names a model. Dispatch that task's subagent with that model** (Eric's rule in CLAUDE.md).

**Goal:** Replace the mana-style link with a depth meter that makes the replica superhuman as you fight well, with the relic guarding you at the top tier, and ship it to the live site for Eric's playtest.

**Architecture:** All link logic stays in pure rules (`src/rules/link.ts` plus a new `src/rules/relic.ts`), advanced on the fixed step and emitting `GameEvent`s. Tier effects are multipliers read by movement, weapons and damage code through one function. Render, HUD, audio and comms only react to state and events. All numbers live in `src/content/link.json`.

**Tech Stack:** Three.js 0.160.0, TypeScript, Vite, Vitest (rules), Playwright (smoke and shots), `npm run sim` (headless balance bot).

**Spec:** `docs/superpowers/specs/2026-12-05-link-rework-design.md` (and the main spec `2026-12-05-tether-design.md`). Project rules: `CLAUDE.md`. Read all three.

## Global Constraints

- Eric doesn't write code; explain in plain language. Run every task without stopping; merge each PR when its checks pass. Only pause at Task 7 (playtest).
- PR checks: `npm run build`, `npm test`, `npm run smoke`. Before and after desktop screenshots in every PR that changes UI.
- Rules never import from `three`, `src/render`, `src/ui` or `src/audio`. Numbers and text live in `src/content/*.json`.
- Going deep is **pure reward**: no cost, no risk, no crash at the top. Shallow link is "only human": **no input lag, drift, fuzz, desaturation or locked controls**.
- The relic **never takes the player's controls**: input is never overridden, delayed or redirected. It only adds blocks and counter-strikes.
- The player **always knows** when the relic acted: violet `#a77bff`, its own sound used by nothing else, a small marker, Ash's comms the first few times.
- UI and comms text never says what the relic is or why it acts (story secrets).
- Tier 3 is a **regular peak**: a competent player reaches it in most waves and spends about a fifth of fight time there.
- Saves: removing the penalty setting bumps `SAVE_VERSION` 2 → 3 with a migration; v1 and v2 saves and codes keep loading.
- Debug panel stays behind Ctrl+Shift+D. Version and commit badge stays.

## Review Focus

1. **Restart, victory, defeat and debug jumps:** depth returns to the baseline (20) and tier to 0; no stale guard or counter cooldowns carry over (Task 1, Task 3 tests).
2. **Pause, tab away and the title screen:** depth doesn't drift or decay while the sim isn't running, and a long frame gap can't jump tiers (Task 1 test).
3. **Old saves and save codes with `penalty`:** load as v3 with the field dropped and other settings kept (Task 1 test).
4. **Phase step pressed below Tier 2:** refused with one `phaseDenied` per press, no movement, no cooldown spent (Task 2 test).
5. **Ship pull-away during Tier 3 with a jammer nearby:** depth sinks to at most the cap, never below 0, the guard stops once you fall below Tier 3, and everything recovers when it ends (Task 1, Task 3 tests).

---

## Depth model reference (Task 1 implements; values are starting numbers in `link.json`, tuned in Task 6)

```json
{
  "max": 100, "baseline": 20,
  "tiers": [33, 66, 90],
  "gain": { "hit": 2, "finisher": 4, "kill": 5, "phaseKill": 6, "closeDodge": 10 },
  "loss": { "perDamage": 0.6, "jammerPerSec": 10 },
  "settleTowardBaselinePerSec": 3,
  "pullAway": { "duration": 10, "sinkPerSec": 4, "cap": 50 },
  "tierMods": [
    { "moveSpeed": 1.0,  "attackSpeed": 1.0,  "damageTaken": 1.0,  "regenPerSec": 0, "finisherDamage": 1.0 },
    { "moveSpeed": 1.12, "attackSpeed": 1.12, "damageTaken": 0.85, "regenPerSec": 0, "finisherDamage": 1.0 },
    { "moveSpeed": 1.2,  "attackSpeed": 1.2,  "damageTaken": 0.75, "regenPerSec": 2, "finisherDamage": 1.3 },
    { "moveSpeed": 1.25, "attackSpeed": 1.25, "damageTaken": 0.7,  "regenPerSec": 3, "finisherDamage": 1.4 }
  ],
  "phaseMinTier": 2,
  "closeDodgeWindow": 0.15,
  "relic": { "guardCooldown": [6, 3], "counterCooldown": [4, 2], "counterDamage": 20, "counterRange": 2.2 }
}
```
Tier = number of thresholds at or below depth (0–3). `settleTowardBaselinePerSec` applies only while `encounter.status` is `'intro'` or `'cleared'`. Relic cooldown pairs are `[at depth 90, at depth 100]`, interpolated linearly.

---

### Task 1: Depth meter rules, penalty removal, save v3 — **Model: Opus**

**Files:**
- Modify: `src/rules/types.ts` (LinkState, events, settings), `src/rules/link.ts` (rewrite), `src/content/link.json` (new schema above), `src/content/index.ts` (validation), `src/rules/state.ts`, `src/rules/encounters.ts` (restart), `src/rules/debug.ts`, `src/rules/enemies.ts` (jammers call the new loss), `src/save/save.ts`, and every caller of the removed penalty code: `src/input/input.ts` (lag buffer and drift), `src/render/fx.ts` or `overlay.ts` (low-link fuzz), `src/ui/menus.ts` and `src/ui/debug.ts` (penalty selects), `src/ui/hud.ts` ("LINK UNSTABLE"), `src/audio/sfx.ts` (low-link drone), `src/main.ts`.
- Test: `tests/rules/link.test.ts` (rewrite), `tests/rules/save.test.ts`, existing tests that reference penalties.

**Interfaces:**
- Produces in `types.ts`: `interface LinkState { depth: number; tier: 0|1|2|3; pullAway: number }`; `GameState.settings: { godMode: boolean }` (no `penalty`; `PenaltyMode` type deleted).
- Produces events: `{ type: 'tierUp'; tier: 1|2|3 }`, `{ type: 'tierDown'; tier: 0|1|2 }`; keeps `pullAwayStart`/`pullAwayEnd`; deletes `linkLow`/`linkRestored`.
- Produces in `link.ts`: `updateLink(s, dt, c): GameEvent[]` (settle, pull-away sink and cap, tier change events); `addDepth(s, amount, c): GameEvent[]` (clamped to 0..cap, returns tier events); `depthFromEvents(s, events, c): GameEvent[]` (applies `gain` for `hit`/finisher/`enemyDied`; called by `step` after weapons and enemies); `jamAt(s, pos, radius, perSec, dt, c)` (now subtracts depth); `startPullAway(s, seconds)` (unchanged contract: returns `[pullAwayStart]`); `tierOf(depth, c): 0|1|2|3`; `tierMods(s, c): TierMods` with `interface TierMods { moveSpeed; attackSpeed; damageTaken; regenPerSec; finisherDamage }`. Deletes `trySpendLink` and `controlModifiers`.
- Produces in `save.ts`: `SAVE_VERSION = 3`; `SaveData.settings` without `penalty`.
- `hurtPlayer` subtracts `loss.perDamage × damage` from depth (after damage reduction is applied in Task 2).

- [ ] **Step 1: Write the failing tests** in `tests/rules/link.test.ts`: `starts at baseline 20, tier 0`; `hit adds 2, finisher 4, kill 5`; `depth clamps to 0..100`; `crossing 33/66/90 emits tierUp 1/2/3 once each`; `falling below a threshold emits tierDown`; `taking 10 damage removes 6 depth`; `jammer field removes 10/s only inside radius`; `settles toward 20 at 3/s only in intro or cleared, not while fighting`; `pull-away: sinks 4/s, depth never above 50 for 10 s, then pullAwayEnd and cap lifted`; `pull-away with jammer never drives depth below 0`; `restart resets depth to 20, tier 0, pullAway 0`; `a 5 s frame (capped loop) cannot skip tier events` (the tier events for every crossed threshold appear in order). In `tests/rules/save.test.ts`: `v2 save with penalty migrates to v3 without it and keeps volume, shake, reduceFlashing, best`; `v2 save code imports as v3`.
- [ ] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [ ] **Step 3:** Implement the interfaces above; remove every penalty mode path and UI control (input lag and drift, fuzz and desaturation overlay, low-link drone, "LINK UNSTABLE", penalty selects). Keep the code compiling with phase step temporarily allowed only at `tier >= c.link.phaseMinTier` and free (Task 2 tests it properly). Update `link.json` and its validation.
- [ ] **Step 4:** Run `npm run build && npm test && npm run smoke`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(rules): link becomes a depth meter with tiers; remove penalty modes; save v3`, PR, merge when green.

### Task 2: Tier effects, phase step gate, close dodge — **Model: Opus**

**Files:**
- Modify: `src/rules/movement.ts` (speed, dash, `hurtPlayer` damage reduction), `src/rules/weapons.ts` (attack speed, finisher damage, phase gate, phase kills), `src/rules/link.ts` (regen while fighting at tier ≥ 2), `src/rules/enemies.ts` (expose attack timing for dodge check), `src/content/weapons.json` (drop `phaseStep.cost`).
- Test: `tests/rules/tiers.test.ts` (new), `tests/rules/weapons.test.ts`.

**Interfaces:**
- Consumes: `tierMods(s, c)`, `addDepth`, `tierOf` (Task 1).
- Produces event: `{ type: 'closeDodge'; pos: Vec2 }`.
- Produces in `enemies.ts`: `threatsTo(s: GameState, c: Content): { id: number; remaining: number; hits: boolean }[]` (attacks aimed at the player that are in windup or active, with seconds until they land and whether the player is currently inside the hit area).
- Close dodge rule: a dash or phase step that starts while a threat has `remaining <= closeDodgeWindow` and `hits === true`, after which that attack misses → `closeDodge` event and `gain.closeDodge` depth, at most once per attack.

- [ ] **Step 1: Write the failing tests** in `tests/rules/tiers.test.ts`: `tier 1 moves 12% faster than tier 0 over 1 s`; `tier 2 takes 25% less damage from a 20-damage hit`; `tier 2 regenerates 2 hp/s only while encounter is fighting`; `tier 2 finisher deals 18 × 1.3`; `attack speed scales betweenHits and recovery`; `dash out of a rusher lunge in its last 0.15 s emits closeDodge and +10 depth`; `dash 0.5 s before the lunge lands is not a close dodge`; `walking out of range is not a close dodge`; `one closeDodge per attack`. In `tests/rules/weapons.test.ts`: `phase step at tier 1 emits one phaseDenied per press, no move, no cooldown`; `phase step at tier 2 works and costs no depth`; `phase-step kill adds gain.phaseKill`.
- [ ] **Step 2:** Run `npm test`. Expected: new tests fail.
- [ ] **Step 3:** Implement. Multipliers apply on top of base values each step (never written back into content).
- [ ] **Step 4:** Run `npm run build && npm test && npm run smoke`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(rules): tier effects, phase step needs Deep, close dodges`, PR, merge when green.

### Task 3: The relic guards you (rules) — **Model: Opus**

**Files:**
- Create: `src/rules/relic.ts`. Modify: `src/rules/step.ts` (call order: movement, weapons, link, relic, enemies, projectiles, encounters), `src/rules/movement.ts` (`hurtPlayer` asks the relic first), `src/rules/enemies.ts` (projectile and melee hits go through `hurtPlayer` with a source), `src/rules/types.ts`, `src/rules/encounters.ts` (restart clears relic state), `src/rules/debug.ts` (`debugForceRelic`).
- Test: `tests/rules/relic.test.ts`.

**Interfaces:**
- Consumes: `tierOf`, `tierMods`, `damageEnemy` (weapons), `hurtPlayer`.
- Produces in `types.ts`: `GameState.relic: { guardCd: number; counterCd: number; forced: boolean }`; events `{ type: 'relicGuard'; pos: Vec2; from: Vec2 }`, `{ type: 'relicCounter'; targetId: number; from: Vec2; to: Vec2 }`.
- Produces: `hurtPlayer(s, damage, source?: { pos: Vec2; enemyId?: number }, c?)`; `relicTryGuard(s, damage, source, c): GameEvent[] | null` (returns events if it blocked); `updateRelic(s, dt, c): GameEvent[]` (cooldowns; counter-strike on an enemy within `counterRange` when ready); `relicCooldowns(depth, c): { guard: number; counter: number }`.
- No randomness: the relic acts whenever it is at Tier 3 (or `forced`) and its cooldown is ready. Guard prefers hits whose source is outside the player's facing (angle > 90°); a hit from in front is blocked only if no off-facing hit came in that step. A guard can stop a lethal hit. A counter also fires right after the relic blocks or the player is hit, if ready.

- [ ] **Step 1: Write the failing tests** in `tests/rules/relic.test.ts`: `below tier 3 the relic never acts`; `at tier 3 a hit from behind is blocked: no hp lost, relicGuard emitted, guardCd set to 6 at depth 90 and 3 at depth 100`; `second hit within the cooldown lands normally`; `a lethal hit is blocked when ready`; `counter-strike hits the nearest enemy within 2.2 for 20 damage and emits relicCounter`; `counter respects its cooldown`; `the relic never changes InputFrame, player position or facing` (snapshot before and after a relic action); `dropping below 90 stops the relic immediately`; `restart clears cooldowns and forced`; `godMode still shows guard events` (guard runs before godMode ignores damage); `debugForceRelic makes it act at any depth`.
- [ ] **Step 2:** Run `npm test`. Expected: new tests fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm run build && npm test && npm run smoke`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(rules): relic guard and counter-strike at Resonant`, PR, merge when green.

### Task 4: Feel: tiers, guard and counter you can see and hear — **Model: Fable**

**Files:** Modify `src/render/fx.ts`, `src/render/actors.ts`, `src/render/overlay.ts`, `src/audio/sfx.ts`, `src/content/fx.json`, `src/content/audio.json`, `tests/shots/*`.

**Interfaces:** Consumes events `tierUp`, `tierDown`, `closeDodge`, `relicGuard`, `relicCounter`, `phaseDenied`, and `state.link.depth`/`tier`.

Required:
- The replica shows depth: a faint violet rim at Tier 1, stronger at 2, at Tier 3 violet light visibly bleeding through it. Never so bright it hides the replica's pose or nearby threats.
- Tier-up: a crisp pulse on the replica and a rising tone, one pitch per tier. Tier-down: gentler falling version.
- Close dodge: a short time-slowed shimmer on the replica (visual only, never rule time) and a distinct "whiff" sound.
- Relic guard: a violet shield shard appears between attacker and replica, cracks, fades; a deep resonant sound unlike any player sound; a small relic glyph marker above the replica for ~0.6 s.
- Relic counter: a fast violet lash from the replica to the target, with the same glyph and its own sound.
- All of it respects Reduce flashing and screen-shake settings. Remove leftover low-link visuals and the drone if Task 1 missed any.
- `npm run shots`: before and after frames at Tier 0, Tier 2, Tier 3 with a guard, and a counter, at 1280×720 and 2560×1080. Look at them; check threats stay readable.

- [ ] **Step 1:** Implement, driven by events and state.
- [ ] **Step 2:** Run `npm run build && npm test && npm run smoke && npm run shots`. Expected: PASS; screenshots saved.
- [ ] **Step 3:** Commit `feat(fx): depth glow, tier beats, close dodge, relic guard and counter`, PR with screenshots, merge when green.

### Task 5: HUD meter, debug panel, Ash's new lines — **Model: Sonnet** (comms lines: **Haiku**)

**Files:** Modify `src/ui/hud.ts`, `src/ui/debug.ts`, `src/ui/ui.css`, `src/content/comms.json`, `src/main.ts` (comms triggers), `tests/ui/comms.test.ts`, `tests/smoke/smoke.spec.ts`.

Required:
- Link meter restyled: fills in relic violet as depth rises, marks at 33/66/90, current tier name (Synced, Deep, Resonant; nothing at Tier 0), a crisp animation on tier change. Phase-step indicator says "needs Deep" below Tier 2.
- Debug panel: depth slider and tier buttons (replace the link slider), "Force relic guard" toggle, pull-away button kept, live tuning covers every `link.json` field, penalty switch gone.
- Comms (Haiku writes, about 8 lines, warm and wry, no story secrets): first tier-up, first time reaching Deep ("phase step's yours"), first close dodge, first relic guard ("…that wasn't you, was it?"), first relic counter, jammer pulling you out. Each line once per session through the existing comms queue. Remove lines that talk about specials locking or sloppy controls.
- Smoke: opening the debug panel and pressing a tier button shows the tier name with no console errors.
- Before and after screenshots of the HUD at the four sizes (1280×720, 2560×1080, 3440×1440, 1024×600); nothing past the edges.

- [ ] **Step 1:** Haiku sub-step: write the new `comms.json` lines.
- [ ] **Step 2:** Implement HUD, debug panel and triggers; update tests.
- [ ] **Step 3:** Run `npm run build && npm test && npm run smoke && npm run shots`. Expected: PASS.
- [ ] **Step 4:** Commit `feat(ui): depth meter, tier names, debug depth tools, Ash's link lines`, PR with screenshots, merge when green.

### Task 6: Balance pass, then UI polish pass — **Model: Fable**

- [ ] **Balance:** update the sim bot (`tests/sim/`) to report time share per tier, relic guards and counters per minute, close dodges per minute and phase steps per minute. Tune `link.json` so that: a competent bot spends about 20% of fight time in Tier 3 and reaches it in at least 4 of 5 waves; a novice reaches Tier 1 regularly and Tier 3 rarely; the first clear stays near 8 minutes median for a first-time session; encounter 4 is still the first likely killer (tier boosts make the replica stronger, so enemy numbers may need a matching nudge). Log every changed number and why in `DECISIONS.md` under "Link rework (M1.5)".
- [ ] **UI polish:** meter and tier-name animation timing, how the tier glow sits with the A3 lighting, guard and counter readability in busy fights. Before and after screenshots at the four sizes.
- [ ] Add a "Known issues" list for M1.5 to `DECISIONS.md`.
- [ ] Commit `balance: link rework pass` and `polish: link rework UI pass`, PR, merge when green.

### Task 7: PLAYTEST PAUSE (Eric)

- [ ] Post the github.io link and what to try: climb to Resonant and let the relic guard you, compare fighting a jammer from deep versus shallow, try a ship pull-away while deep, and use the debug tier buttons to feel each tier.
- [ ] Eric answers the playtest questions in the spec (§9). Record them in `DECISIONS.md`. Next project: the replica's model and combat animations.
