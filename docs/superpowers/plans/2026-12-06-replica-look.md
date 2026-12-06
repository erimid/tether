# Replica Look (Mech Suit and Combat Animation) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Each task names a model. Dispatch that task's subagent with that model** (Eric's rule in CLAUDE.md).

**Goal:** Replace the capsule replica with Corin in the approved Industrial mech suit (face behind a big visor), animated for every combat action, and ship it to the live site for Eric's playtest.

**Architecture:** Blender scripts in `tools/replica/` turn the CC0 Quaternius body plus our round 3 suit into one committed `public/models/replica.glb` with all clips. The game loads it at start-up. A new `src/render/replica/` folder turns it into toon materials with outlines, drives its suit lights from link depth, and plays clips through an animation mixer chosen by small pure functions. Rules don't change; the animation only reacts to state and events.

**Tech Stack:** Blender 5.3 as Python `bpy` (venv `/opt/bl`, Python 3.13) for assets; Three.js 0.160.0 (`GLTFLoader`, `AnimationMixer`), TypeScript, Vite, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-replica-look-design.md` (approved look: `game/mockups/armour-concepts/7-mech-suit-round-3.png`, colour scheme Industrial). Concept scripts to start from: `game/mockups/armour-concepts/source/` (`mech.py`, `mech4.py`, `mechparts.py`, `concepts.py`, `scene.py`, `body.py`, `look.py`) in the project folder. Project rules: `CLAUDE.md`. Read all of them.

## Global Constraints

- Eric doesn't write code; explain in plain language. Run every task without stopping and merge each PR when its checks pass. **Pause only at Task 3 (look review) and Task 8 (playtest).**
- PR checks: `npm run build`, `npm test`, `npm run smoke`. Every PR that changes what's on screen posts before and after desktop screenshots.
- Rules (`src/rules/`) are not touched. Animation never delays, cancels or overrides input. The rule's hit lands on the step it always did, and the animation is timed to it.
- Licences: only our own work or CC0 (Quaternius). Credit them in `CREDITS.md`. No Mixamo, no store assets.
- Budget: the replica (body, suit and weapon) has at most **40,000 triangles** and `replica.glb` is at most **4 MB**.
- Look: Industrial scheme, with plates `#47494f`-ish dark metal and accents `#b86c0f`-ish machinery yellow (exact values from `mech4.py` SCHEMES `industrial`, converted from linear). The suit lights carry the player hue `#bfdcff`. The relic's violet `#a77bff` shows only on the chest slit and the power core, and as the flash when the relic guards or counters.
- The suit lights replace today's floating tier rings and body tint (spec 2). Rim light, floor glow and the close-dodge sheen stay.
- Clip names, timings and blends live in `src/content/replica.json`, validated in `src/content/index.ts` like every other content file.
- The model loads before play. A failed load logs `console.error` (so CI's smoke test fails), and the capsule stays as a fallback so the game is still playable.
- Saves are untouched. The debug panel stays behind Ctrl+Shift+D. The version and commit badge stays.
- Story secrets: no UI text names what the relic is.

## Review Focus

1. **Hit-stop and close-dodge holds:** while `frozen`, the replica's pose holds exactly (the mixer isn't advanced). While `holdWorld`, the replica keeps animating (Task 6 test).
2. **Fast combos at Tier 2 and 3:** the next swing arrives `betweenHits / attackSpeed` seconds after the last (as little as about 0.09 s). The new swing cross-fades in from wherever the old one is, each swing's hit frame still lines up with its rule hit, and no clip is left half-played (Task 5 and Task 6 tests).
3. **Moving against the aim:** running backwards or sideways while facing the aim picks the matching run clip, so the legs don't moonwalk. Standing still plays idle (Task 5 test).
4. **Death, restart, victory and debug jumps:** after death the replica holds the death pose. A restart or debug jump resets it to the spawn clip at the new position, with no leftover swing or death pose (Task 6 test).
5. **Pause, tab away and the title screen (`dt = 0`, or a long frame gap):** the mixer doesn't jump. A frame gap above 0.1 s is clamped to 0.1 s (Task 6 test).

---

### Task 1: Replica asset pipeline and model (suit, face, weapon) — **Model: Fable**

**Files:**
- Create: `tools/replica/build.py` (entry: `/opt/bl/bin/python tools/replica/build.py` writes `public/models/replica.glb`)
- Create: `tools/replica/suit.py`, `tools/replica/parts.py`, `tools/replica/body.py`, `tools/replica/README.md`
- Create: `assets-src/quaternius/` (only the files the build reads: `Superhero_Male_FullBody.gltf` with its `.bin` and textures, `Hair_Buzzed`, `Eyebrows_Regular`, `UAL1_Standard.glb`, and the licence texts)
- Create: `public/models/replica.glb`, `CREDITS.md`
- Create: `tests/assets/replica.test.ts`, `tests/assets/glb.ts` (a tiny GLB JSON-chunk reader)

**Interfaces:**
- Produces: `replica.glb` with one `Armature` (Quaternius UE bone names: `root`, `pelvis`, `spine_01..03`, `neck_01`, `Head`, `clavicle_*`, `upperarm_*`, `lowerarm_*`, `hand_*`, finger bones, `thigh_*`, `calf_*`, `foot_*`, `ball_*`).
  - Node names the game relies on:
    - `body` (skinned face, head and eyes, skin texture kept)
    - `undersuit` (skinned)
    - `shell` (skinned plate bands)
    - `hair`, `brows`
    - `helmet`, `visor`
    - meshes whose names start `light_` (seam, actuator and ear lights in the player hue)
    - meshes whose names start `relic_` (chest slit, power core slit)
    - `arc_cutter` with child `arc_edge`, parented to `hand_r`
  - Material names: `plate`, `accent`, `mech`, `rod`, `undersuit`, `visor`, `light`, `relic`, `blade`, plus the body's own.
- Produces: `readGlbJson(path: string): GltfJson` and `triangleCount(json: GltfJson): number` in `tests/assets/glb.ts`.

- [ ] **Step 1: Write the failing test** `tests/assets/replica.test.ts`:
  - `replica.glb exists and is at most 4 MB`
  - `has the Quaternius skeleton` (all bone names listed above are present)
  - `has every named part` (each node name above is present, with at least one `light_` node and one `relic_` node)
  - `stays within 40000 triangles`
  - `arc_cutter is a child of hand_r`
- [ ] **Step 2: Run** `npx vitest run tests/assets/replica.test.ts`. Expected: FAIL (file missing).
- [ ] **Step 3: Port the round 3 concept into `tools/replica/`.** Use `mech.py` load and helpers, the `mech4.py` shell cut into bands with shingle lift, the breastplate, the boots and the helmet, and `mechparts.py` machinery.
  - The build runs in the **rest pose** and doesn't call `pose_ready`.
  - Skinned parts keep their vertex groups.
  - Rigid parts are parented to one bone each. A piston's cylinder goes on one bone and its rod on the next (designed in rest space). The concept's posed-space piston code becomes rest-space: endpoints are computed from rest bone heads and tails.
  - Hair is hidden under the helmet (keep the `hair` mesh but scale it to sit inside, or drop it: builder's call).
  - Hands are the dark undersuit.
  - Add the `arc_cutter`: a human-made tool about 0.5 m long, with a `blade` material and an `arc_edge` strip (material `light`).
  - Apply the modifiers that glTF can't carry (subsurf, solidify, boolean), keeping triangle count within budget. Use a decimate step if needed, keeping silhouettes.
  - Export glTF binary with Draco **off** (no extra decoder needed). Textures are WebP or JPEG at most 1024 px.
  - The build is deterministic: same input, same file.
- [ ] **Step 4: Render a check sheet.** `tools/replica/build.py --preview` renders front, back, visor close-up and in-game iso views of the exported file to `screenshots/replica/`. Compare against `7-mech-suit-round-3.png`. The silhouette, bands, breastplate, machinery and Industrial colours must match, and the visor must show the whole face.
- [ ] **Step 5: Run the tests.** Run `npx vitest run tests/assets/replica.test.ts` and expect PASS. Run `npm run build && npm test` and expect PASS.
- [ ] **Step 6:** Write `CREDITS.md` (Quaternius Universal Base Characters and Universal Animation Library, CC0, with links) and `tools/replica/README.md`, which explains in plain language how to rebuild the model.
- [ ] **Step 7: Commit, open a PR with the check sheet, merge on green.**

### Task 2: Replica in the game (static), toon look and link lights — **Model: Opus**

**Files:**
- Create: `src/render/replica/load.ts`, `src/render/replica/view.ts`, `src/render/replica/outline.ts`
- Modify: `src/render/actors.ts:186-316` (the player replica block) and `:700-731` (the player update)
- Modify: `src/render/materials.ts` (a skinned outline material)
- Modify: `tests/smoke/smoke.spec.ts`
- Test: `tests/render/replicaLights.test.ts`

**Interfaces:**
- Consumes: `replica.glb` node and material names (Task 1).
- Produces:
  - `loadReplica(url: string): Promise<ReplicaAsset>`, where `ReplicaAsset = { scene: THREE.Group; clips: THREE.AnimationClip[] }`.
  - `createReplicaView(asset: ReplicaAsset, kit: MaterialKit, fx: FxContent): ReplicaView`, where `ReplicaView = { root: THREE.Group; skinned: THREE.SkinnedMesh[]; setLights(level: number, relicFlash: number, hurt: number): void; dispose(): void }`.
  - `lightLevel(tier: 0|1|2|3, glowBody: number, breathe: number): number` (pure, in `view.ts`).
  - The actor layer gains `setReplica(asset: ReplicaAsset): void`. While no asset is set, the capsule shows.
  - After a successful load, `document.body.dataset.replica = 'ready'`.

- [ ] **Step 1: Write failing tests.** `tests/render/replicaLights.test.ts`:
  - `lightLevel rises with tier`: strictly increasing for tiers 0 to 3 at `breathe = 1`.
  - `lightLevel is dim but visible at tier 0`: greater than 0 and less than half the tier 3 value.
  - Add to the smoke test: after "Click to start", `expect(await page.evaluate(() => document.body.dataset.replica)).toBe('ready')`.
- [ ] **Step 2: Run them.** Run `npx vitest run tests/render/replicaLights.test.ts` and expect FAIL.
- [ ] **Step 3: Implement.**
  - `loadReplica` uses `GLTFLoader` with the URL from `import url from '/models/replica.glb?url'` (or `import.meta.env.BASE_URL + 'models/replica.glb'`, so it works under the GitHub Pages sub-path).
  - `createReplicaView`:
    - Swap every `MeshStandardMaterial` for a toon material of the same colour and map, using the kit's three-step ramp.
    - `light_*` and `arc_edge` use the kit glow in `fx.player.hue`. `relic_*` use `fx.relic.hue`. The visor stays a transparent, glossy material so the face reads.
    - Outlines on skinned meshes: a back-face clone of each `SkinnedMesh` that shares the skeleton, with an outline material that pushes vertices along normals in the vertex shader (`onBeforeCompile`), at the same thickness as `addOutline`.
  - Scale so the replica is the capsule's height (about 1.45 world units, eye line where the old head sat).
  - In `actors.ts`, the replica root replaces `playerBody`'s children. Keep the blob shadow, floor glow, rim and close-dodge sheen. Remove the tier rings and the body-tint emissive. `setLights` takes the eased `glow.body`, the tier and the breathe value. `relicGuard` and `relicCounter` events set `relicFlash = 1`, fading over `fx.relic.glyph.life`, and the `relic_*` and `light_*` meshes flash violet. `playerHurt` keeps its white flash, on the plate materials.
  - On a load failure, `console.error('replica failed to load', err)` and keep the capsule.
- [ ] **Step 4: Run** `npm run build && npm test && npm run smoke`. Expected: PASS.
- [ ] **Step 5: Screenshots.** Run `npm run shots` and take before and after desktop screenshots of a fight at Tier 0 and Tier 3, plus a relic guard.
- [ ] **Step 6: Commit, open the PR with the screenshots, merge on green.**

### Task 3: Look review (PAUSE for Eric) — **Model: Sonnet**

**Files:**
- Modify: `src/debug/showcase.ts` (adds `?showcase=closer`: the fight camera 15% closer, shots builds only)
- Modify: `tests/shots/shots.spec.ts` (adds the replica shots)

- [ ] **Step 1:** Add the shots-only `?showcase=closer` hook. It scales the camera's orthographic size by `0.85`.
- [ ] **Step 2: Capture desktop shots** to `screenshots/replica-review/`, at the normal camera and at `closer`:
  - the replica alone
  - in a fight at Tier 0 and at Tier 3
  - during a relic counter
- [ ] **Step 3:** Post the shots to Eric. Ask:
  - Does the in-game replica match the approved round 3 look?
  - Should the fight camera move closer?
  
  **Stop here until Eric answers.** Apply his answers: a closer camera goes in `fx.json` as a camera size, not a showcase hook, and look fixes go back to Task 1's scripts. Then continue with Task 4.

### Task 4: Clips: library basics and custom combat moves — **Model: Fable**

**Files:**
- Modify: `tools/replica/build.py`; Create: `tools/replica/clips.py`
- Create: `src/content/replica.json`; Modify: `src/content/index.ts` (`ReplicaContent`, `validateReplica`)
- Modify: `public/models/replica.glb`
- Test: `tests/assets/replicaClips.test.ts`, `tests/content/replica.test.ts` (or next to the existing content tests)

**Interfaces:**
- Produces clips in `replica.glb` with these exact names:
  - `idle`, `run_fwd`, `run_back`, `run_left`, `run_right`
  - `swing_1`, `swing_2`, `swing_3`
  - `dash`, `phase_out`, `phase_in`
  - `hurt`, `death`, `spawn`
- Produces `ReplicaContent` in `replica.json`:
  ```json
  {
    "clips": { "idle": "idle", "run": { "fwd": "run_fwd", "back": "run_back", "left": "run_left", "right": "run_right" },
               "swing": ["swing_1", "swing_2", "swing_3"], "dash": "dash", "phaseOut": "phase_out", "phaseIn": "phase_in",
               "hurt": "hurt", "death": "death", "spawn": "spawn" },
    "hitTime": [0.08, 0.08, 0.12],
    "swingLead": 0.04,
    "runSpeed": 6,
    "fade": { "move": 0.15, "swing": 0.05, "dash": 0.04, "hurt": 0.06, "death": 0.1 },
    "upperBodyRoot": "spine_02"
  }
  ```
  - `hitTime[i]`: the second in clip `swing_i` when the blade crosses the centre line.
  - `runSpeed`: the ground speed in units per second at which the run clips' feet don't slide.
  - The values above are starting numbers, set from the authored clips.

- [ ] **Step 1: Write failing tests.**
  - `replica.glb has every clip named in replica.json`
  - `each swing's hitTime is inside its clip`
  - `swing_3 is the longest swing` (the finisher reads as heavier)
  - Content: `validateReplica throws a readable error naming replica.json when a clip name is missing`
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Library clips.** `idle`, the four run directions, `hurt` and `death` come from `UAL1_Standard.glb`, which uses the same skeleton, so the tracks are copied by bone name. Trim them, loop the idle and runs, and give them an armoured weight (shorter, steadier idle sway).
- [ ] **Step 4: Custom clips,** keyframed in `clips.py` on the rig. Aim for a superhuman fighter: fast starts, a clean follow-through, very little windup.
  - `swing_1`: a right-to-left horizontal cut.
  - `swing_2`: a backhand return cut.
  - `swing_3`: a spinning overhead finisher, longer, ending planted.
  - `dash`: a low forward lunge with the arms swept back, the same length as the dash's 0.15 s.
  - `phase_out` and `phase_in`: a crouch-and-vanish and an arrival landing.
  - `spawn`: waking in the rig, from slumped to combat-ready in about 1 s.
- [ ] **Step 5:** Rebuild `replica.glb`. Run `npm test` and expect PASS. Render a contact sheet of key poses for each clip to `screenshots/replica/clips/`.
- [ ] **Step 6: Commit, open the PR with the contact sheet, merge on green.**

### Task 5: Animation choice (pure functions) — **Model: Opus**

**Files:**
- Create: `src/render/replica/anim.ts`
- Test: `tests/render/replicaAnim.test.ts`

**Interfaces:**
- Consumes: `ReplicaContent` (Task 4).
- Produces:
  - `runWeights(vel: Vec2, facing: Vec2, speed: number): { idle: number; fwd: number; back: number; left: number; right: number }`
    - Weights sum to 1.
    - Below 5% of `speed`, the weights are all idle.
    - The direction weights come from the movement direction in the facing's own frame, blending the two nearest directions.
  - `locomotionRate(speedNow: number, runSpeed: number): number` (playback rate so the feet don't slide; clamped to 0.6 to 1.8)
  - `swingStart(hitTime: number, lead: number): number` = `max(0, hitTime - lead)` (the clip time to start from, so the hit frame shows `lead` seconds after the rule's swing)
  - `swingRate(attackSpeed: number): number` = `attackSpeed`
  - `upperBodyBones(root: string, bones: { name: string; parent: string | null }[]): Set<string>` (the root and every descendant)
  - `splitClip(clip: THREE.AnimationClip, upper: Set<string>): { upper: THREE.AnimationClip; lower: THREE.AnimationClip }`

- [ ] **Step 1: Write failing tests.**
  - `standing still is all idle`
  - `running toward the aim is all fwd`
  - `running away from the aim is all back` (Review Focus 3)
  - `running at 45 degrees blends fwd and right equally`
  - `weights always sum to 1` (for 16 directions)
  - `locomotionRate at runSpeed is 1 and clamps at both ends`
  - `swingStart never goes below 0`
  - `upperBodyBones from spine_02 includes Head and hand_r but not pelvis or thigh_l`
  - `splitClip puts each track on exactly one side`
- [ ] **Step 2: Run** `npx vitest run tests/render/replicaAnim.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the signatures above in `anim.ts`.** It imports only `three` types and `AnimationClip`, no scene code.
- [ ] **Step 4: Run** the tests again and `npm test`. Expected: PASS.
- [ ] **Step 5: Commit, open the PR, merge on green.**

### Task 6: Animating the replica in fights — **Model: Opus**

**Files:**
- Create: `src/render/replica/animator.ts`
- Modify: `src/render/actors.ts` (the player update and `applyEvents`), `src/ui/debug.ts` (a "Replica clip" picker)
- Test: `tests/render/replicaAnimator.test.ts`

**Interfaces:**
- Consumes: `anim.ts` (Task 5), `ReplicaView` (Task 2), `ReplicaContent` (Task 4), and the `GameEvent` types `swing`, `dash`, `phase`, `playerHurt`, `relicGuard`, `relicCounter`, `encounterStart`, `defeat`, `victory`.
- Produces: `createAnimator(root: THREE.Object3D, clips: THREE.AnimationClip[], c: ReplicaContent): Animator`, where `Animator`:
  - `onEvent(ev: GameEvent, attackSpeed: number): void`
  - `update(dt: number, p: { vel: Vec2; facing: Vec2; speed: number; dead: boolean; dashing: boolean }): void`
  - `reset(): void` (back to `spawn`)
  - `play(name: string): void` (debug)
  - `current(): { upper: string; lower: string }`

- [ ] **Step 1: Write failing tests**, using a tiny test skeleton and stub clips built in the test (`THREE.AnimationClip` with `.quaternion` tracks):
  - `a swing event plays swing_n on the upper body from swingStart while the legs keep running`
  - `a second swing 0.09 s later cross-fades to swing_2` (Review Focus 2)
  - `swing timing follows attackSpeed`: the time scale equals the `attackSpeed` passed in
  - `dash plays on the full body, then returns to locomotion`
  - `phase plays phase_out then phase_in`
  - `death holds the last frame of death; reset() returns to spawn` (Review Focus 4)
  - `update(0) changes nothing` (pause)
  - `update(0.5) advances 0.1 s at most` (Review Focus 5)
- [ ] **Step 2: Run** `npx vitest run tests/render/replicaAnimator.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `animator.ts`.**
  - Use two `AnimationMixer` layers via split clips: legs from `run*` and `idle`, upper body from `swing_*`, or from the same locomotion clip when not swinging.
  - Full-body clips (`dash`, `phase_*`, `hurt`, `death`, `spawn`) play on both halves.
  - Use the fades from `replica.json`.
- [ ] **Step 4: Wire it into `actors.ts`.**
  - When `frozen` (hit-stop), don't call `animator.update`. When `holdWorld`, keep updating it (Review Focus 1).
  - Feed `attackSpeed` from the tier mods the rules already expose.
  - Restart, victory and debug jumps call `reset()`.
  - Remove the old capsule tilts (dash lean, death fall, bob) when the model is present.
  - Debug panel: a "Replica clip" select listing every clip name, and a "Play" button.
- [ ] **Step 5: Run** `npm run build && npm test && npm run smoke`. Expected: PASS.
- [ ] **Step 6: Screenshots.** Record a short frame strip (6 frames) of a full combo, a dash and a phase step with `npm run shots`, before and after.
- [ ] **Step 7: Commit, open the PR with the screenshots, merge on green.**

### Task 7: Feel and performance pass, then UI polish — **Model: Fable**

**Files:**
- Modify: `src/content/replica.json`, `src/content/fx.json`, `tools/replica/*` (only if a clip needs re-timing), `DECISIONS.md`
- Test: `tests/smoke/smoke.spec.ts` (a frame-time check)

- [ ] **Step 1: Feel pass.** Play through all four encounters with the debug panel at Tier 0 and Tier 3. Tune `hitTime`, `swingLead`, the fades, `runSpeed`, and the suit light levels in `fx.json` until:
  - each hit's flash and the blade's crossing look like one moment
  - the combo reads 1, 2, finisher
  - the feet don't slide
  - the replica reads clearly against the dark floor at the shipped camera size
- [ ] **Step 2: Performance check.** Add a smoke test, `twelve enemies and the replica hold 50 fps in headless Chromium`. Use `?showcase=encounter4` and measure `requestAnimationFrame` deltas over 3 s. The median must be at most 20 ms. Run `npm run smoke` and expect PASS.
- [ ] **Step 3: UI polish.**
  - The suit lights match the HUD's link colours.
  - The debug clip picker fits the panel without overflow.
  - The relic flash on the suit is distinct from the hurt flash.
  - Before and after screenshots.
- [ ] **Step 4:** Log in `DECISIONS.md` what changed, why, and the known issues.
- [ ] **Step 5: Commit, open the PR with the screenshots, merge on green.**

### Task 8: Playtest (PAUSE for Eric) — **Model: Sonnet**

- [ ] **Step 1:** Confirm the live site shows the new version badge (Eric checks in his browser).
- [ ] **Step 2:** Post Eric a short playtest guide covering what to look at:
  - the suit up close and in fights
  - the combo, dash and phase step
  - suit lights rising with link depth
  - the relic's violet flash
  - the closer camera, if he chose it
  
  Ask what feels wrong. **Stop here.** His answers go in `DECISIONS.md` and feed the next plan.
