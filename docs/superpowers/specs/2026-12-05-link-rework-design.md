# Link rework (Milestone 1.5) — design

Date: 2026-12-05. Source: Eric's Milestone 1 playtest and the brainstorm that followed. `[Eric]` marks Eric's decisions; `[Claude]` marks proposals and builder calls Eric hasn't explicitly made. The main game spec is `2026-12-05-tether-design.md`; this doc replaces its link rules (§6.5) and the Milestone 1 low-link penalty items (§8).

## 1. Why

Milestone 1 playtest [Eric]: combat is fun and the dark look is readable. But the link is "basically just a mana bar that refills on its own unless you get close to an enemy that drains it … just mana/stamina bars with a new name", and none of the three low-link penalty modes landed.

What the link should carry [Eric]: **the borrowed body gives you abilities a normal human wouldn't have**: faster, tougher, quicker to recover, stronger. Going deep is **pure reward for playing well**, with no cost or risk.

## 2. The idea

**The link is how deeply you're in the body** [Eric agreed to Claude's proposal]. You go deeper by fighting well. The deeper you are, the more superhuman the replica becomes. At the deep end, **the relic acts on its own to protect the replica**: it blocks attacks and strikes nearby enemies [Eric]. **The player always knows when it's the relic acting** [Eric].

This is the anti-clone twist. A meter that rises with good play exists elsewhere (style or combo meters). Here, the top of the meter is where something else shows up in the body: the relic's ancient AI (§6). The reward also asks a story question: why is it protecting you?

## 3. Goals, non-goals, anti-goals

**Goals**
- The link reads as "how superhuman am I right now", not as fuel.
- Playing well (landing hits, chaining combos, last-moment dodges) visibly makes you stronger within seconds.
- The relic's interventions are unmistakable (own colour, sound, Ash's comms) and feel like a presence, not a stat.
- Eric can playtest it on the live site, with debug tools to set depth and tune numbers.

**Non-goals (this milestone)**
- New replica model or animations (next project, right after this one).
- Talking to the AI, its personality, the late-game choice (story; recorded in §6 for later milestones).
- Crew assists through the link, the ship phase.

**Anti-goals** (fail even if it works)
- **The relic plays the fight for you.** It never takes the player's controls, movement, aiming or attacks. It only adds blocks and counter-strikes on top. [Claude guardrail, presented to Eric; he didn't object]
- **Going deep has a cost or a risk** (burnout, snap-back damage, a crash at the top). [Eric: pure reward]
- **Low link feels like a punishment.** No input lag, drift, screen fuzz or locked controls. Shallow link is simply "only human". [Eric disliked all three penalty modes]
- **Story secrets leak.** UI and comms show *that* the relic acts, never *what* it is or why (spec §6.1).

## 4. How it works [Claude unless marked]

### 4.1 Depth
- A single value **depth, 0–100**. A run (and every restart) starts at a low baseline (proposed 20), so the replica begins only a little better than human.
- **Gains:** each arc-cutter hit, more for a finisher (hit 3), more for a kill; a **close dodge** (dashing through or out of an attack in its final moments, i.e. while an enemy's attack would have hit) gives a large gain; a kill with phase step also gains.
- **Losses:** taking damage drops depth in proportion to the damage. **Jammers** pull depth down while you're inside their field (they now "pull you out of the body" instead of draining mana). A **ship pull-away** (debug event, kept) makes depth slowly sink over its duration and caps how deep you can go until it ends.
- **No passive refill.** Out of combat (between waves) depth settles toward the baseline from either side between waves, so you don't keep a full meter forever. As shipped, the settle is fast (`settleTowardBaselinePerSec` 32 in `link.json`), so you start each wave close to the baseline rather than where you left off.
  - **OPEN for Eric's ruling at the playtest:** the fast between-wave settle. The balance sim showed slower settles (3-12 per second) put a competent player in Tier 3 for 57-68% of fight time, against roughly 20% with the shipped fast settle. Eric decides at the playtest whether to keep it fast or slow it down.
- Shown as the existing link meter, restyled: it fills with the violet relic colour as you go deeper, with the tier marks (below) on it. "LINK UNSTABLE" goes.

### 4.2 Tiers (what you get)
Depth is shown as a smooth meter but rewards come in **three tiers**, so changes are noticeable rather than a fraction of a percent at a time.

| Tier | Depth | Name on HUD (proposed) | What the body gains |
|---|---|---|---|
| 0 | 0–29 | (none) | Baseline: today's numbers |
| 1 | 30–59 | Synced | Faster movement and attacks; damage taken reduced |
| 2 | 60–89 | Deep | Above, plus health regenerates while you fight; stronger finisher; **phase step available** |
| 3 | 90–100 | Resonant | Above, plus **the relic guards you** (§4.3) |

- **Phase step changes:** it no longer spends link. It needs Tier 2 or higher and has its own cooldown. Using it doesn't drop you a tier (pure reward). Below Tier 2 it is refused with the existing "no" cue.
- Each tier-up has a crisp feedback beat: a short pulse on the replica, a rising tone, and the HUD tier name flashing. Each tier-down has a gentler, falling version.
- Numbers (speed, damage reduction, regen rate, finisher bonus, thresholds) live in `link.json` / `weapons.json` and are tuned by sim + Eric.

### 4.3 The relic guards you (Tier 3)
- **Guard (block):** when an attack is about to hit the replica that the player didn't avoid — a melee lunge, a shooter bolt — the relic may block it. The hit is cancelled with a violet flash shaped like a shield shard between the attacker and the replica. Priority: attacks from outside the player's facing (behind, off-screen) first.
- **Counter-strike:** when an enemy hits you, or comes within close range, the relic may lash out at it: a short violet strike from the replica's body that deals moderate damage.
- **How often** [Eric]: Tier 3 is a **regular peak**. A player fighting well reaches it in most waves and spends roughly a fifth of a fight there. The balance pass tunes gains and losses to this target (the sim bot measures time per tier).
- **Not every time:** each action has a short cooldown, so it reads as a presence that steps in, not invulnerability. The deeper within Tier 3, the shorter the cooldowns.
- **Always readable** [Eric]: its own violet colour (the relic accent, `#a77bff`), a distinct sound that's never used by the player's moves, and a small "relic" marker over the event. **Ash comments** over comms the first few times ("…that wasn't you, was it?"), using the existing comms system, once per session per line. Lines say what happened, never what the relic is.
- **Never takes control:** the player's input is never overridden, delayed or redirected.

### 4.4 Removed
- Passive link regeneration; link as a cost for phase step.
- The three low-link penalty modes (drift, lockSpecials, fuzz), their settings in the pause menu and debug panel, and their effects (input lag buffer, drift, edge fuzz/desaturation, "LINK UNSTABLE").
- Saves: removing the `penalty` setting is a save-format change → bump `saveVersion` and migrate (drop the field). Old saves keep loading.

### 4.5 Kept and adapted
- Jammers (new role: pull depth down in their field). Ship pull-away (sinks and caps depth). Debug panel: depth slider and tier jump buttons replace the link slider and penalty switch; live tuning covers the new numbers; a "force relic guard" toggle for testing.
- Comms tutorial (Ash) gets new lines for: first tier-up, first time phase step unlocks, first relic guard, first relic counter, jammer pulling you out. Written in the existing warm, wry voice; no story secrets.

## 5. Approaches considered [Eric picked A]

- **A. Short link-rework milestone in the existing combat room (chosen).** Rebuild the link in place, update the spec, playtest just this. Fastest answer to the question Eric is unsure about.
- **B. Link rework together with the new replica model and animations.** Relic blocks get proper animations from day one, but it's a much bigger milestone and link feedback waits for all of it.
- **C. Fold into Milestone 2 (ship phase).** Rejected: link feedback would be buried under a whole new mode.

Next after this: the replica model and combat animations as their own project, once the move set is settled.

## 6. Story decisions recorded for the main spec [Eric]

These go into the main spec (§6.1) now so later milestones build on them. None of it appears in game text yet.
- Humanity's own AI is deliberately limited after past near-extinction events; research into anything smarter (AGI/ASI) is illegal.
- The relic holds an **ancient alien AI**, unlike anything humans have built. Possessing it is quietly a crime.
- The captain has a **unique bond** with it after activating ("bonding with") it: it's locked to him (DNA, brainwaves or similar; exact mechanism undecided). That's why only he can pilot replicas.
- It **protects the captain for reasons of its own.**
- It **slowly makes its presence known and becomes a character** in its own right, shaped by your actions and conversations with it and with others.
- The **signal home** is a byproduct of the AI being online after the captain activates it. The AI isn't initially aware it's happening.
- **Late-game choice:** you can neuter the AI so it submits entirely to your will, destroying a unique and ancient mind. Good or bad depending on your history with it. Afterwards it continues either as itself or as a robotic, subservient tool.

## 7. Constraints
- All project rules in `CLAUDE.md` apply: rules separate from content and UI with tests; numbers and text in JSON; saves migrate; debug panel behind Ctrl+Shift+D; before/after screenshots for UI changes; checks on every PR; plan ends with a balance pass and a UI polish pass.
- Builds on the Milestone 1 code (rules in `src/rules/`, link in `link.ts`, weapons in `weapons.ts`, fx, audio, comms, HUD, debug, saves, sim bot).

## 7a. Builder calls [Claude]
- **Relic guard and counter are rules, not presentation:** they run in the fixed-step rules (`src/rules/`), emit events (`relicGuard`, `relicCounter`) for fx/audio/comms, and any chance roll uses a seeded random number from game state so tests and the sim bot are deterministic.
- **Guard and counter have separate cooldowns**, both shortening as depth rises within Tier 3. A guard **can** stop a hit that would have been lethal (it's protecting you); its cooldown keeps that from becoming invulnerability.
- **Close dodge** = a dash or phase step that starts while an enemy attack aimed at you is in its last ~0.15 s of windup or its active hit window, and that attack then misses. Ordinary walking out of range doesn't count.
- **Tier effects are multipliers** on the base numbers in `player.json` / `weapons.json`, kept in `link.json`. The debug panel can force a tier; the sim bot reports time per tier and relic interventions per minute.

## 8. Left to the builder
All numbers (gains, losses, thresholds, bonuses, cooldowns, guard chance), exactly how "close dodge" is detected from the rules' attack timing, tier names, visual design of the guard shard and counter-strike within the A3 look, the sound design, comms wording, and updating the sim bot to measure time spent per tier and relic interventions per minute.

## 9. Playtest questions
1. Does the link now feel like being superhuman, rather than a mana bar?
2. Do you notice and enjoy climbing tiers, and does dropping out feel fair?
3. Is it always clear when the relic acted, and does it feel like a presence rather than autopilot?
