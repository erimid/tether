# Decisions

A running log of what changed, why, and known issues. Newest entries go at the bottom of each plan's section.

## Stack choices (Milestone 1, Task 1, 2026-12-05)

- **Three.js 0.160.0** draws the 3D game. We lock it to this exact version so an update can't quietly change how things look or break the game.
- **TypeScript** is JavaScript with labels on every piece of data. It catches many mistakes before the game ever runs.
- **Vite** turns the code into a small website. `base: './'` makes the site work from any address, including the `github.io/tether/` link.
- **Vitest** runs the rule tests: small automatic checks that the game rules (damage, the link meter, movement) do what they should.
- **Playwright** opens the built game in a hidden browser on every pull request and fails if the page shows any error, or if the version badge is missing.
- **GitHub Actions** runs those checks on every pull request. When a change is merged to `main`, a second workflow builds the game and publishes it to **GitHub Pages**. Nothing goes live unless the checks pass first.
- **Version badge:** the bottom-right corner shows `v0.1.0 · abc1234`. The first part is the game version. The second is the short code of the exact change that was built, so you can tell which build you're playing. Local test builds show `dev` instead.

### Known issues

- None yet.

## Combat feel and readability (Milestone 1, Task 8, 2026-12-05)

- **Feel numbers live in `src/content/fx.json`** (hit-stop lengths, shake size, slash size, enemy colours, edge-effect strengths), checked on load like the other content files. They are look-and-feel tuning, so they sit with the content rather than in code, and only the drawing code reads them; the rules never do.
- **Hit-stop is visual only.** On a hit the picture holds for 60 ms (110 ms on combo hit 3, phase-step hits and kills) while the rules keep running at full speed. A test checks the rules give the same result with or without it.
- **Screen shake is small and capped** (the view never moves more than 0.13 of a floor unit, under 1% of the arena) and can be switched off. The choice is remembered in this browser under `tether.settings` as `{"shake": true|false}`. There is no button yet: Tasks 9 and 11 add it to the pause and debug panels, and Task 11's save system takes the setting over.
- **Every threat has its own shape and motion, not just its own colour:** a wide arrow that fills up for a lunge, a thin dashed line that narrows and blinks for a shot, a dashed ring with ripples running inward for a jammer. Enemies also show as a coloured outline when a pillar hides them.
- **Low-link fuzz and the pull-away pulse are page layers over the game view,** not an extra 3D pass, so they cost nothing while they are off.

### Known issues

- Rushers pressed right up against the replica are the hardest threat to read without colour: their arrow is short and partly under their own body.
- Frame rate with the new effects has only been checked in the automated (software-rendered) browser, not measured on a real graphics card.
- The lights flicker and the screen edge pulses while the ship pulls away. Both are slow (about one pulse a second) but there is no "reduce flashing" option yet.

## Balance pass (M1) (Milestone 1, Task 12, 2026-12-05)

### How it was done

- **A bot played the real rules thousands of times.** `npm run sim` plays whole runs with scripted players of different skill and prints, for each encounter, how long it took, how much damage the bot took, how often it died there, how much of the time the link was low, and how often it used the phase step. It uses the exact rules and numbers the game ships with, just without the picture. It takes about a minute, so it is kept out of the normal checks. The files are `tests/sim/bot.ts` and `tests/sim/balance.sim.ts`.
- **The bots:** *novice* (slow to decide, reacts to under half the warnings, backs off for a second after every hit, presses phase step at whatever is near, ignores jammers), *improving* (in between, goes for jammers), *competent* (dodges most warnings, saves phase step for a line of enemies or to close a gap, never spends the link into the red, goes for jammers), *competent, ignores jammers*, and *expert*.
- **"First clear" is modelled as a session:** two novice attempts, then two improving, then competent until the room is cleared, with 8 seconds on the defeat screen each time.
- **The real game was checked too.** A scripted browser run of the built game (real keys and mouse, circling and swinging blindly) showed reinforcements arriving, the heal between encounters, and no errors. That blind run died in encounter 1 on the first draft, which is why encounter 1 was cut back to six rushers.
- **Bots are faster and steadier than people.** They never stop to look around for long and never panic. Expect real times to be longer than the table, and expect the playtest to move some of these numbers.

### Results (300 runs per bot)

The "After" column is the final state, re-run after the final review raised the link refill to 8 and stopped phase steps into walls from costing link (see "Final review fixes" below).

| | Before | After |
|---|---|---|
| One full clear, competent bot | 0.8 min | 2.1 min |
| Time to first clear, first-time session (median) | 3.4 min | 7.7 min (middle half 5.9 to 9.3) |
| Attempts to first clear (average) | 4.0 | 3.8 |
| Novice's first attempt ends in encounter 1 / 2 / 3 / 4 / 5 | 0 / 1 / 6 / 79 / 12 % | 0 / 0 / 7 / 89 / 4 % |
| Clears the run: novice / improving / competent / expert | 0 / 45 / 87 / 95 % | 0 / 46 / 96 / 100 % |
| Seconds per encounter 1 to 5, competent | 4 / 6 / 7 / 14 / 9 | 7 / 15 / 21 / 39 / 32 |
| Damage taken per encounter 1 to 5, competent | 3 / 9 / 9 / 36 / 10 | 1 / 16 / 14 / 41 / 36 |
| Damage taken per encounter 1 to 5, novice | 10 / 30 / 21 / 42 / 22 | 15 / 41 / 50 / 72 / (rarely gets there) |
| Phase steps per minute, competent, encounters 2 / 3 / 4 / 5 | 15 / 10 / 4 / 7 | 13 / 8 / 6 / 6 |
| Time an enemy spent stuck on a pillar, per run | 1.1 s in a 50 s run | 0.4 s in a 2 min run |

Against the targets:

- **First clear in 8 to 12 minutes:** the bot session lands at 7.7 minutes, just under the low end, on purpose, because people are slower than the bots.
- **Encounter 4 is the first likely to kill you:** yes. Nobody dies in 1 or 2, about one novice in fourteen dies in 3, and nearly nine in ten novice first attempts end in 4. Encounter 5 (the elite) is then the wall for the next skill level: it ends about half of the improving bot's runs (47%).
- **The jammer forces a decision:** it now jams from further away than it stands, so it always matters. Hunting it and ignoring it come out about even for the competent bot: hunting keeps the link out of the red more (25% of encounter 4 spent low, against 32%) and gives about a fifth more phase steps (6.0 a minute against 5.0); ignoring it clears a little faster. For the novice, who ignores jammers, the link is low for 58% of encounter 3 and 82% of encounter 4, and the low-link control lag is why it gets hit more there. Neither choice is simply correct, which is the aim. How bad low link *feels* is something only the playtest can judge.
- **Phase step about once every 6 to 8 seconds in a heavy fight:** with no jammer about, the link refills one phase step every 5.0 seconds. In practice the competent bot uses it about every 4.5 seconds in encounter 2, every 7.7 in encounter 3 and every 10 in encounters 4 and 5, where jammers eat the link; the improving bot about every 6 seconds in encounter 3 and every 8 in encounter 4. With the refill at 7 it was every 12.5 to 13.6 seconds in encounters 4 and 5, which is why the final review raised it. The careful player in encounter 4 still sits at about 10 seconds: that is the jammers doing their job, and it is accepted rather than tuned further before the playtest.
- **Is it strong?** It now kills any basic enemy it passes through. For the bot, having it at all makes a clear about 9% faster; the bot never uses it to escape, so it is worth more than that to a person.

### What changed, and why

Encounters (`encounters.json`):

- **Each encounter now comes in groups.** New rule: when only one enemy is left alive (`reinforceWhenLeft: 1`), the next group arrives. Before, each encounter was a single group that the bot cleared in 4 to 16 seconds, and the whole run took under a minute. Groups make a fight last longer without filling the room with enemies all at once or turning enemies into damage sponges.
- **Encounter 1:** 3 rushers, then 3 more (was 3). A gentle warm-up while the pilot explains the controls.
- **Encounter 2:** 2 rushers + 1 shooter, then 3 + 1, then 3 + 2 (was 2 + 2 at once). Shooters are introduced one at a time; bolts were the main source of damage for every bot.
- **Encounter 3:** jammer + 2 rushers; then 3 rushers + 1 shooter; then jammer + 3 rushers + 1 shooter; then 3 rushers + 1 shooter (was jammer + 2 rushers + 1 shooter). The first jammer arrives with little else going on, so there is room to learn it.
- **Encounter 4:** five groups, 32 enemies in all, including four jammers (two of them together) and eight shooters (was 7 enemies). This is the step up.
- **Encounter 5:** the elite + 2 rushers, then four more groups while the elite is still alive (was the elite + 2 rushers, over in 9 seconds).
- **Health comes back between encounters: 30** (`healOnClear`, new rule, was nothing). Without it, longer fights would have meant making every hit tiny. With it, the early encounters can cost something and encounter 4 can still be the first real danger.

Enemies (`enemies.json`):

- **Rusher lunge damage 12 → 8.** There are about three times as many rushers in a run now.
- **Rusher warning time 0.45 s → 0.5 s.** A little more time to read the arrow; the novice bot was being hit by about one lunge in four.
- **Shooter bolt damage 8 → 5.** Same reason as the rusher: many more bolts in a run.
- **Shooter pause after a shot 1.6 s → 2.2 s** (so one shot every 2.8 s, was 2.2 s). Bolts were two thirds of the competent bot's damage; this gives time to close in on a shooter between shots.
- **Jammer range 4 → 6.5.** The jammer stands 4 to 6 away from you, so with a range of 4 it only jammed when you walked up to it. It did nothing unless you chased it. Now it jams whenever it is in position.
- **Jammer drain 15 → 14 per second.** Together with the faster refill below, an ignored jammer takes a full link to the red in about 11 seconds.
- **Jammer health 40 → 30.** One full combo (38 damage) used to leave it on 2 health. Now one combo or one phase step kills it. The cost of a jammer is getting to it, not chewing through it.
- **Elite health 160 → 300.** At 160 it died in about four seconds of swinging.
- **Elite jam range 3 → 3.5 and drain 10 → 13 per second.** Standing toe to toe with the elite now slowly costs link (about 6 a second after refill), so you choose between spending the link early or losing it.
- Elite lunge damage stays at 20 and its 30% knockback stays: it still gets pushed a little, which reads well.

Link and phase step (`link.json`, `weapons.json`):

- **Link refill 6 → 8 per second** (7 in this pass, 8 after the final review). Jammers now take a real share of the link, so the base refill went up to keep phase step in use. At 7 the careful bot only got a phase step every 12 to 14 seconds in encounters 4 and 5.
- **Phase step cost 35 → 40.** With the refill at 8 this allows one every 5.0 seconds at best. From a full link you still get two in a row, but the second one drops the link into the red (below 25), which locks specials until it climbs back to 35.
- **Phase step damage 25 → 30.** It now kills a rusher, shooter or jammer outright. A special that costs 40% of the meter should finish what it passes through.
- **Phase step cooldown 1 s → 2 s.** Stops a double-tap from a full link.

Rules (code, with tests):

- **Enemies walk around pillars.** Before, an enemy in line with a pillar pressed against it and slid round slowly, or stood still if it was exactly behind it. Now walking enemies steer past. Lunges and bolts are still stopped by pillars, so a pillar is still cover.
- **Reinforcement groups and the heal between encounters,** as described above. Both are set in `encounters.json`.
- **Debug panel "Kill all"** also cancels the groups still to come, so it still ends the encounter in one press.

Not changed: player health (100), speed, dash, the arc cutter, the low-link threshold (25) and the low-link penalties.

### Known issues

- **The times are bot times.** A competent bot clears in about 2 minutes; a person will likely take 3 to 4. If the playtest runs long, the simplest fix is to remove one group from encounter 4 or 5; if short, add one.
- **The jammer choice is close to even for the bots.** The cost of fighting on low link is mostly lost phase steps and sloppy controls, which a bot barely feels. If ignoring jammers feels free in the playtest, raise the jammer drain (14) before anything else.
- **Phase step in jammer-heavy fights is a little slower than the target** (about every 10 seconds in encounters 4 and 5 for a careful player, even with the refill at 8). Accepted: it is the jammers' job. The playtest decides whether it feels starved.
- **The HUD still says "Wave 1 / 5"** and gives no sign that another group is coming or that health was given back. That belongs to the UI polish pass.
- **The debug panel's "jump to encounter" list** shows only the first group of each encounter.
- **The pilot has no line for the heal.** The design's idea of the medic pushing a stim through the link would fit here later.
- **Shooters still fire at a pillar you are hiding behind,** and enemies do not path around each other, only around pillars.

## UI polish pass (M1) (Milestone 1, Task 12, 2026-12-05)

Before and after pictures are in `screenshots/`, named `polish-before-…` and `polish-after-…`, at 1280×720, 2560×1080, 3440×1440 and 1024×600 (title screen and a mid-fight frame at each size, plus the low-link, save code, pause and debug panel views).

### What changed, and why

HUD:

- **The top row is one family now.** HP and link sit on the same dark plate as the wave counter and the phase step box, all with the same margin. Before, the two bars floated bare over the picture and were hard to read against bright floor.
- **Bigger numbers.** The HP and link numbers, the wave number and the phase step text are all a size up. At 1280×720 the old labels were about 10 px tall.
- **HP bar shows what you just lost.** A pale strip stays where the health was for a moment, then drains away, and the number gives a small jolt. A hit is easier to notice out of the corner of your eye.
- **Low link switches in one sharp beat.** The moment the link drops below the line: the edge of the view flashes orange once, the link bar flips to orange with a white snap, "LINK UNSTABLE" slides in, and a thin orange frame stays round the view for as long as the link is low. Coming back is the same beat in teal. Before, the only instant change was the bar colour; the screen static faded in over a third of a second, so the switch felt soft. The static still fades in as before.
- **The warning no longer blinks as a whole.** Only a small dot on it pulses. The text stays readable.
- **Wave counter shows the groups.** Under "WAVE 4 / 5" there is one small pip per enemy group in that wave, lit as each group arrives. When a new group walks in, a short notice appears under the counter: "REINFORCEMENTS · GROUP 2 / 5" (or "LAST GROUP").
- **Clearing a wave shows the health you got back.** "WAVE CLEARED · +30 HP" appears under the counter, the HP bar glows teal and a "+30" lifts off it. The pilot's first wave-cleared line now says he is patching the replica up, so the reason comes from a crew member. (The number shown is what you actually gained, so it is smaller if you were nearly full.)
- **Phase step box has a charge bar** along its bottom edge that fills as the link climbs toward the cost or the cooldown runs out, and the box gives a small pop when it becomes ready.

Title screen:

- The letters of TETHER arrive one after another. Under the logo is the link itself: a line from SHIP to REPLICA with a signal running along it. Faint scan lines drift down the screen, there is a violet glow behind the logo, and once you have won a run the title shows your best time and number of clears.

Side panels (wide screens):

- The right panel gained a **Group** row in the run stats and a **Best** section (clears, fastest time), which also fills some of the empty space below the stats.

Settings and save:

- **New setting: "Reduce flashing"** in the pause menu, off by default. When on: the cabin lights dim steadily instead of flickering while the ship pulls away; the edge glow holds at one level instead of pulsing; enemies winding up glow steadily instead of pulsing six times a second; a shooter's aim line goes solid instead of blinking before the shot; the red hurt flash is less than half as strong; the low-link static stops jumping; and nothing in the HUD blinks or flashes. Every warning still shows by shape, colour and motion, so no information is lost.
- **The save format went from version 1 to version 2** to hold that setting. Old saves and old save codes still load: everything in them is kept and the new setting starts off. A test covers this.

Fixes carried over from earlier reviews:

- **Debug panel no longer swallows the keyboard.** After you change a checkbox, slider, drop-down or section header with the mouse, WASD works at once. Number fields keep the keyboard while you type, and if you drive the panel with the keyboard it keeps your place.
- **Debug panel sits below the phase step box and stops above the version badge,** so both stay visible while it is open.
- **Debug panel shows groups.** The status line reads "Wave 4/5 · group 2/5", and the "jump to encounter" list now says how many groups and enemies each encounter has (it used to list only the opening group).
- **The spawn time tuning value now applies to the picture as well as the rules** from the next enemy that appears. Before, the picture kept the value it read at start-up.
- **Crew messages wait while the game is paused.** Before, a line could run out unread behind the pause menu.
- **Save code page and pause menu checked at 1024×600:** both fit with nothing cut off (now an automatic check).

Sound levels (by reasoning from the numbers; nobody has listened to these changes):

- **Player hurt 0.28 → 0.34.** It was no louder than hitting an enemy, and up to three enemy hits can sound at once. Taking damage is the more important thing to hear.
- **Wave cleared chime 0.14 → 0.19.** It plays on top of the last kill's burst, which is twice as loud, and it now also marks the health coming back.
- **Low-link drone filter 260 → 420 Hz.** The drone's base note is 55 Hz, which small laptop speakers cannot play; with the filter at 260 almost nothing they can play got through. Its loudness setting is unchanged.
- Everything else was left alone. The numbers look reasonable against each other, and anything finer needs ears.

### Known issues

- **Sound levels are untested by ear,** including the three changes above.
- **"Reduce flashing" does not follow the computer's own "reduce motion" setting.** It has to be switched on in the pause menu. (The HUD and title animations do follow the computer's setting.)
- **With "Reduce flashing" on,** enemy hit flashes and the slash and spark effects are unchanged. They are single short flashes, not repeating ones.
- **The reinforcement notice and pips appear when the group arrives,** not before. There is no advance warning that another group is coming, other than unlit pips.
- **Notices keep counting down while paused.** A "WAVE CLEARED" notice can finish behind the pause menu. Crew messages do wait.
- **Ultrawide: the right panel still has empty space** below the Best section, and the title screen logo stops growing above 1170 px of window height.
- **The frame rate has still only been checked in the automated, software-rendered browser.**

## Final review fixes (Milestone 1, 2026-12-05)

The final whole-game review found four things to fix before the playtest. All four are done, with tests.

- **A phase step into a wall or pillar no longer eats your link.** Before, if the replica was touching a wall or a pillar and you aimed even slightly into it, the step went nowhere but still cost 40 link and started the 2-second cooldown. Now the game works out where the step will land before taking anything. If you are up against a surface, the step slides along it, keeping only the part of your aim that runs along it: aim almost along a wall and you get nearly the full step, aim nearly straight into it and you get very little. If the step would still move less than 1 unit (new setting `phaseStep.minTravel` in `weapons.json`), it is refused: you hear the "no" sound, nothing is spent and there is no cooldown. The pilot's "not enough link" line is kept for when the link really is short. The bots show how often this happened: in encounter 1 about half of the novice's phase steps went into a wall for nothing.
- **The game pauses when you switch away.** Clicking into another window or hiding the tab now opens the pause menu, so the replica is not left standing in a fight, and the low-link drone and pull-away alarm go quiet at once. It only does this during a fight: not on the title screen, the victory or defeat screen, or in the moment between the last kill and the end screen. Coming back leaves the pause menu up until you resume. An automatic check covers it.
- **Link refill 7 → 8 per second.** The careful bot was getting a phase step only every 12 to 14 seconds in encounters 4 and 5, against a target of every 6 to 8. It is now about every 10 seconds there. Everything else held: first clear about 7.7 minutes for the bot session, encounter 4 still ends nearly nine in ten novice first attempts, the elite still ends about half of the improving bot's runs, and hunting or ignoring jammers still come out about even. Full numbers are in the balance table above.
- **The jammer lines only play when there is a jammer.** Before, the first time the link went low for any reason (three quick phase steps, or the ship pulling away) the pilot said "That drum's jamming the link... Kill the drum", even with no drum in the room, and the real explanation was then used up before the first jammer arrived in encounter 3. Now the lines, and the phase step hint after them, play when the first jammer appears.

Small fixes from the same review:

- **The first jammer line is true in every low-link mode.** It said "Controls go sloppy", which only happens in one of the three modes. It now says "Specials lock out while it's low."
- **Two sound test files now run with the other tests** (they had been left out of `npm test` and the PR checks by mistake; both pass).
- **The load check reads the version from `package.json`,** so changing the version number no longer breaks it.

### Known issues

- **A rusher lunging from against a wall stops at once.** Same cause as the phase step problem, but it favours the player, so it was left.
- **A phase step that slides along a pillar goes in a straight line** along the pillar's side, not round its curve, so it travels a little less than a full step.
- **Still open from the review, left for later:** Space can press Restart on the end screen if you are mashing dash as it appears; a run with live tuning changed in the debug panel (without god mode) can still be saved as a clear; a save from a newer version is quietly written back as the older one after a rollback; the frame rate with the low-link blur is unmeasured on a real graphics card; reinforcements have no sound; a few look-and-feel numbers are still in code.

## Milestone 1: known issues at the end of the plan (2026-12-05)

Everything still open across the milestone, in one place for the playtest.

Balance (details in "Balance pass (M1)"):

- Clear times come from bots, which are faster and steadier than people. Expect 3 to 4 minutes for a clean run by a person, against 2 for the bot.
- Hunting jammers and ignoring them come out about even for the bots. If ignoring them feels free, raise the jammer drain first.
- Phase step is a little slower than the target in jammer-heavy fights (about every 10 seconds in encounters 4 and 5, with the link refill now 8).
- Shooters still fire at a pillar you are hiding behind. Enemies steer round pillars but not round each other.

Look and feel:

- Rushers pressed right against the replica are the hardest threat to read without colour.
- Frame rate has not been measured on a real graphics card.
- Sound levels have never been checked by ear.

UI:

- No advance warning of reinforcements; notices do not wait while paused; empty space remains in the right panel on ultrawide (see the list above).
- Space can still press Restart on the end screen if you are mashing dash when it appears.
- A run with live tuning changed in the debug panel (without god mode) can still be saved as a clear.
- The pilot explains the health top-up only once, in his first wave-cleared line.

Not in this milestone by design: touch controls, phone layouts, music, more than one room.

## Milestone 1 playtest (Eric, 2026-12-05)

- **Is it fun for 10 minutes?** "It's a good start. The combat is pretty fun."
- **Can you read the fight in the dark?** "Yes, the light levels are fine right now."
- **Does the link add something Hades doesn't have?** Not yet. "It's basically just a mana bar that refills on its own unless you get close to an enemy that drains it. There's no real twist here, just mana/stamina bars with a new name."
- **Which penalty mode wins?** None: "Not a big fan of any of the penalty modes so far."
- **Other:** "The main character model needs a significant improvement in quality and better combat animations."

Feeds Milestone 2 planning: the link needs a real twist (being redesigned with Eric), and the replica needs a proper model and combat animations.

## Link rework (M1.5) (2026-12-06)

The link is now a depth meter (spec: `docs/superpowers/specs/2026-12-05-link-rework-design.md`). This section covers the last task of the plan: the balance pass and the UI polish pass.

### Balance pass: how it was done

- **The bots now report on the link.** `npm run sim` prints, for each bot and encounter: the share of fight time in each tier, how often each tier was reached, phase steps, close dodges, relic guards and relic counter-strikes per minute, and the share of kills the relic made. A line under each bot gives the whole-run tier shares and in how many of the five waves Tier 3 was reached.
- **Numbers can be tried without editing files:** `SIM_TUNE='{"link.loss.perDamage":4}' npm run sim`. Over a hundred combinations were tried this way.
- **Rule tests now carry their own numbers** (`tests/rules/fixedNumbers.ts`), so tuning the shipped numbers no longer breaks them. One test per content file still checks the shipped values.

### Balance pass: results (300 runs per bot)

| | Before this pass | After |
|---|---|---|
| Competent bot, share of fight time in Tier 3 (target about 20%) | 88% | 23% |
| Competent bot, waves in which it reaches Tier 3 (target 4 of 5) | 4.6 | 4.0 (4 or more in 77% of clears) |
| Competent bot, fight time in tier 0 / 1 / 2 / 3 | 3 / 4 / 4 / 88 % | 32 / 28 / 16 / 23 % |
| Novice bot, fight time in tier 0 / 1 / 2 / 3 | 3 / 8 / 15 / 74 % | 73 / 18 / 6 / 3 % |
| Novice bot reaches Tier 1 in a wave | always | 82 to 100% of waves 1 to 4 |
| Improving bot, fight time in Tier 3 | 86% | 11% |
| Clears the run: novice / improving / competent / expert | 99 / 100 / 100 / 100 % | 0 / 38 / 93 / 98 % |
| Time to first clear, first-time session (median; target near 8 min) | 1.9 min | 7.8 min (middle half 6.1 to 9.4) |
| Attempts to first clear (average) | 1.0 | 3.9 |
| Novice's first attempt ends in encounter 1 / 2 / 3 / 4 / 5 | nobody died | 0 / 3 / 10 / 83 / 4 % |
| One full clear, competent bot | 1.3 min | 2.0 min |
| Phase steps per minute, competent, encounters 2 to 5 | 26 to 27 | 5 to 7 |
| Relic guards per minute, competent, encounters 2 to 5 | 4 to 6 | 1.3 to 2.1 |
| Relic counter-strikes per minute, competent, encounters 2 to 5 | 23 to 25 | 4 to 6 |
| Share of kills made by the relic, competent | 5 to 8% | 3 to 4% |
| Close dodges per minute: novice / competent | about 5 / 1.3 | about 5.5 / 1.8 |

Before this pass the new link made the game far too easy: every bot sat at the top tier nearly all the time, the phase step was free every 2 seconds, and nobody died. Milestone 1's numbers for comparison: first clear 7.7 minutes, clears 0 / 46 / 96 / 100 %, novice first attempt ending in encounter 4 in 89% of cases.

Against the targets:

- **Tier 3 about a fifth of fight time, reached in at least 4 of 5 waves (competent):** 23% and 4.0. Wave 1 is six rushers and over in six seconds, so Tier 3 there is a coin flip (49%); waves 2 to 5 reach it 82 to 88% of the time.
- **Novice reaches Tier 1 regularly and Tier 3 rarely:** Tier 1 in nearly every wave, Tier 3 for 3% of fight time.
- **First clear near 8 minutes:** 7.8.
- **Encounter 4 is the first likely killer:** 83% of novice first attempts end there. 13% now end in encounter 2 or 3 (it was 7% in Milestone 1).

### Balance pass: what changed, and why

How the meter behaves now, in one line each: **a clean kill is worth about 13 depth; a hit costs about one tier; the elite's hit knocks you right out; the link settles most of the way back between waves.**

Link (`link.json`):

- **Depth lost per point of damage 0.6 → 5.** At 0.6 a hit cost 5 depth and one kill gave 13, so the meter only ever went up. Now a rusher's hit costs 28 to 40 depth (less the deeper you are, because the body takes less damage), a bolt 18 to 25, and the elite's hit 84 or more. "Get hit and you drop a tier" is easy to read, and it is the only thing that separates a careful player from a careless one on this meter.
- **Between waves the link settles toward the baseline at 32 per second, was 3.** A wave break is 2 seconds, so depth falls by up to 64: from a full meter you start the next wave at 36 (still Synced); from anything under 84 you start at the baseline of 20. From below the baseline it comes back up to 20 just as fast. This is what makes Tier 3 a peak you climb to in each wave, not a place you live. At 3 per second the competent bot spent 50 to 70% of the fight in Tier 3 whatever else was tried. **This is faster than the design's wording ("eases slowly… you start each wave from roughly where you were").** The design marks the rate as tuning, and Eric's target (a regular peak, about a fifth of the fight) could not be met without it. If the drop between waves feels like losing a reward, this is the number to lower first, and Tier 3 time will go up.
- **Tier thresholds 33 / 66 / 90 → 30 / 60 / 90.** Evenly spaced, and Synced is now one clean kill from the baseline, so the first tier-up comes within seconds of a wave starting.
- **Jammer pull 10 → 12 per second.** Kills add depth quickly in a busy fight, so at 10 a jammer barely held the meter back.
- **Relic guard cooldown 6 to 3 seconds → 8 to 5** (at depth 90 to 100). At 6 to 3 the guard blocked most hits at Tier 3, and because hits are what drop you out of Tier 3, it kept itself switched on.
- **Relic counter-strike cooldown 4 to 2 seconds → 5 to 3.** Its damage (20) is unchanged. See "Decisions on parked items".
- **Unchanged:** depth gains (hit 2, finisher 4, kill 5, phase kill 6, close dodge 10), the baseline (20), the tier bonuses (speed, damage taken, regeneration, finisher), the pull-away numbers and the close-dodge window. Slower gains were tried: they make Tier 3 rarer but also stop the bot reaching it in most waves.

Phase step (`weapons.json`):

- **Cooldown 2 → 5 seconds.** It no longer costs link, so the cooldown is its only limit. At 2 seconds the competent bot used it 27 times a minute and it did most of the killing. 5 seconds is what Milestone 1 allowed at best.

Enemies (`encounters.json`, `enemies.json`): the replica is stronger at depth, so the later fights got a matching nudge. Encounters 1 to 3 are untouched.

- **Encounter 4: one more shooter in every group** (3, 3, 2, 3, 2; was 2, 2, 1, 2, 1), five more enemies in all.
- **Encounter 5: one more shooter in the second and last groups** (2 and 2; was 1 and 1).
- **Elite health 300 → 340 and lunge damage 20 → 24.** The faster attacks and stronger finisher at depth were ending it early.
- Shooters were chosen because adding rushers backfired: more rushers are more kills, more depth and an easier fight. Raising rusher and bolt damage everywhere was also tried; it made encounters 2 and 3 kill a third of novice first attempts.

### Decisions on parked items (balance)

- **A dash on the spot inside the close-dodge window still counts as a close dodge.** The dash makes you untouchable for 0.15 seconds, the same length as the window, so the lunge passes through you. That is a dodge by timing, which the design allows ("dashing through or out of an attack"), and it is harder than stepping aside. Kept.
- **The relic's counter-strike does not trivialise fights.** After this pass it fires 4 to 6 times a minute for the competent bot and makes 3 to 4% of the kills. It cannot kill any enemy from full health in one strike (20 damage; the weakest enemy has 25).
- **A phase-step kill gives 6 depth instead of the normal 5, not both.** Kept: the phase step already kills several enemies at once, so stacking would make it the fastest way up by far.
- **Tiers speed up walking, not the dash.** Kept: the dash is the dodge, and a dodge that changes length with the meter would make close dodges harder to learn.
- **A hit from in front waits until the end of its step when the relic's guard is ready.** This is so that a hit from behind in the same step gets the guard first. The wait is one sixtieth of a second and always works out the same way.
- **New rule test:** the ship pulls away at Tier 3 with a jammer nearby. Depth drops to the cap at once, sinks to 0 and stops there, the relic guards nothing below Tier 3, and when the pull-away ends and the jammer is dead the link climbs back to Tier 3 and the relic guards again.

### UI polish pass: what changed, and why

Before and after screenshots: `screenshots/link-polish-before-*.png` and `link-polish-after-*.png` (a busy fight at Tier 3, a relic guard, and the debug panel at 1280×720, 2560×1080, 3440×1440 and 1024×600; the four tiers on the replica at 1280×720).

- **Violet now means the relic, and only the relic.** The player's own slash, phase-step trail, visor and blade edge were the same violet as the relic's guard and counter-strike. They are now a pale ice blue (`fx.json` `player.hue`), in the same family as the pale close-dodge effect and the white flash on an enemy you hit. Still violet, on purpose: the link meter, the glow and rings on the replica that show link depth, the tier-change rings, and everything the relic does.
- **Each tier looks different on the replica, and can be counted.** Tiers 0, 1 and 2 looked almost the same. Now a thin ring sits on the deck round the replica for each tier reached: one for Synced, two for Deep, three for Resonant. The seams of light on the body start at Deep (they were Resonant only) and are brightest at Resonant. At Tier 0 the rim light and floor glow are a little dimmer than before, so the first tier-up shows.
- **A close dodge no longer freezes the replica.** The whole picture used to stop for 0.07 seconds, which in the middle of a dodge can read as the game not responding. Now only the enemies and bolts hold still, for 0.1 seconds, while the replica keeps moving. The rules never stop either way.
- **"Reduce flashing" now covers three effects it missed:** the pale sheen on the replica after a close dodge, the white core of the relic's lash, and the ring of the relic's diamond burst. Shapes and colours stay; the bright peaks drop.
- **Debug panel no longer covers the right-hand panel on wide screens.** At 2560×1080 and 3440×1440 it sat on top of the Controls, Run and Best lists. It now sits inside the game view's right edge, as it does on a normal screen. An automatic check confirms it covers no other panel, the meters, the wave counter, the phase-step box or the version badge at all four sizes.
- **Link meter:** a pale ghost bar now trails behind the fill, showing what a hit or a jammer just took (the health bar already did this). A hit now costs about a tier, so this is the main thing to read after being hit.
- **Tier changes on the HUD:** going up keeps the sharp beat on the bar (now violet-white, was pure white) and the name popping in, a little quicker (0.38 s, was 0.45). Going down no longer flashes: the bar dims for a moment and the new name settles in. Tiers change often now, and a white flash for losing one sent the wrong message.
- **Relic readability in a busy fight:** the marker above the replica stays 0.8 seconds (was 0.6) and the lash 0.32 seconds (was 0.28), so there is more time to notice them among the other effects.
- **Effect numbers moved out of code into `fx.json`:** the refused-phase-step ring, the close-dodge ring, the replica's swell and dip on a tier change, and the relic marker's pop and glow.
- **Smoke test:** the debug check now waits for the next wave before pressing the tier buttons, because the link settles quickly between waves, and has a longer time limit.

### Known issues (M1.5)

Balance:

- **The two Tier 3 targets pull against each other.** Anything that makes Tier 3 easier to reach in every wave also makes it easier to stay in. The numbers meet both for the competent bot (23% of fight time, 4.0 of 5 waves), but only with the fast settle between waves. People are less steady than the bots, so expect less Tier 3 time than the table for the same skill.
- **The link drops fast between waves** (up to 64 depth in the 2-second break). It may read as losing a reward. Lowering `settleTowardBaselinePerSec` fixes that and raises Tier 3 time.
- **Tier 3 is a coin flip in wave 1** (six rushers, six seconds), so "4 of 5 waves" really means waves 2 to 5.
- **Any hit at Tier 0 empties the link**, and a hit usually drops you out of Tier 3. One result: the relic's counter-strike "when you are hit" now rarely fires, because the hit has already taken you below Tier 3. It still fires when an enemy comes close and after a guard.
- **Late dodgers get more close dodges.** The novice bot reacts late and so lands about three times as many close dodges as the competent bot, which dodges early. The bots never dodge late on purpose, as a person chasing the bonus would.
- **Ignoring jammers is still no worse than hunting them for the bots** (25% of the fight in Tier 3 against 23%, and a slightly faster clear). If that holds in the playtest, raise the jammer pull (12) first.
- **Encounters 2 and 3 now end 13% of novice first attempts** (7% in Milestone 1).
- **Debug tier buttons between waves:** the link settles away from the chosen tier within a second or two. In a fight it stays put.
- **Sound is unchanged and untested by ear.** A tier change now happens every few seconds, and up to two falling tones play in each wave break.

Look and feel:

- **The HUD and menus still use violet as their accent colour** (panel titles, the phase-step box, borders). Only the fight view was retinted. The replica's see-through outline behind a pillar is also still violet.
- **The close-dodge hold has only been checked in still frames.** Whether 0.1 seconds of the world holding feels good needs hands on the game (`fx.json` `closeDodge.hold`; 0 turns it off).
- **The tier rings sit on the deck under the replica**, so a jammer's field or a lunge lane over the same spot makes them harder to pick out. The seams and rim light carry the tier then.
- **The debug panel still covers part of the game view,** and its text is small at 3440×1440.
- **A few effect numbers are still in code** (the guard's floor arc and flash, the phase trail's fade).

Code, left for the final review: the same small distance helper exists in two rule files, and the movement, relic and weapons rules import each other in a loop.

### Link rework playtest (Eric, 2026-12-06)
- "Seems ok so far." Eric asked for a slightly slower between-wave drain: `settleTowardBaselinePerSec` 32 → 20 (about 40 depth lost in a 2 s break instead of 64). Sim (300 runs): competent bot now at Resonant ~39% of fight time (was 23%), reaching it in 4.2 of 5 waves; novice still mostly tier 0-1 (5% at Resonant).
- Going over the old ~20% Resonant target is accepted: Eric plans more link powers that unlock and can be used at high link later.

## Replica look: feel, performance and UI polish (replica plan, Task 7, 2026-12-06)

The replica now has its model, suit and animations (spec: `docs/superpowers/specs/2026-12-06-replica-look-design.md`). This section covers the tuning pass that followed. Nobody played it by hand for this pass: the game was driven by scripts in a headless browser, frame by frame, and the model was measured in the same code the game runs. Before and after screenshots are in `screenshots/replica-polish/` (`before-*.png`, `after-*.png`).

### What changed, and why

- **A hit and the blade now land in the same moment.** The rules land a hit the instant you click, and the picture then freezes for a blink (0.06 s, or 0.11 s for the finisher) while the enemy flashes white. The replica used to freeze too, with the cutter still wound back, and only cut through after the freeze, when the flash was already fading. Now the swing keeps moving during the freeze until the blade reaches the enemy, and waits there. Measured: the blade crosses the aim line 0.045 s after the click for hits 1 and 2, inside the 0.06 s freeze. The finisher's blade comes level at 0.115 s, as its 0.11 s freeze ends (sooner at higher tiers, where swings are faster). A swing that hits nothing is unchanged. Input is never delayed: the animation only ever follows the rules.
- **The combo reads 1, 2, finisher.** Measured in the game: hit 1 sweeps the blade from his right to his left (about 120 degrees), hit 2 comes back the other way (about 200 degrees), and the finisher spins and comes down from overhead. No clip was re-timed. `hitTime` and `swingLead` in `replica.json` are unchanged (0.08, 0.08, 0.12 and 0.04).
- **The feet don't slide, and `runSpeed` stays 6.** An earlier rough check suggested the run clips' feet only covered about 4 units a second. Measured properly, in the game's own code: while a foot is on the ground it travels 5.7 to 6.4 units a second in all four run directions, against a body speed of 6. The earlier figure assumed the foot was down for half of each step. It's a sprint, so it's down for about a third. The clips speed up with the tiers in step with the walking speed, so this holds at every tier.
- **The replica reads against the dark floor.** The dark plates were close to the floor's brown, and the suit lights are only a pixel or two wide at the shipped camera size. The suit now has a proper edge light in the player's pale blue. It picks out every plate, and it gets stronger with each tier, so the tiers show on the suit itself. The numbers are in `fx.json` under `suit`: light strength, edge-light strength and relic-slit strength, one value per tier.
- **Violet on the suit is the relic's alone.** The edge light used to be violet. It's now the player's pale blue, like the suit lights. Violet shows only on the chest slit, the power core, and in the flash when the relic guards or counters. The chest slit and power core use the HUD link meter's violet and brighten with the tier, as the meter does.
- **The relic's flash and the hurt flash can't be mixed up.** Being hurt fills the whole suit white. A relic guard or counter leaves the plates dark and lights the suit's edges, lights and slits violet. Before, the relic's flash on the suit was close to invisible at game size.
- **Winning no longer replays the "waking up" move.** That clip starts slumped, so after the last kill it looked like a collapse. Now the last swing plays out and he stands ready. The run animation is also stopped once the run is over, so he can't be left running on the spot behind the end screen.
- **A swing started during a phase step is no longer wiped.** The landing move used to take over the whole body and cancel the swing. Now the legs land and the arms keep cutting.
- **The model build checks its own numbers.** The swing hit times and the run speed in `replica.json` were copied by hand from the build's printout. The build now saves them (`tools/replica/measured.json`), and both the build and the automatic checks fail if `replica.json` is more than one frame, or 5% of run speed, off. `replica.json` is also refused if `swingLead` isn't shorter than every hit time.
- **Death pose:** he lay with the power core sunk into the deck (about 0.07 of a floor square). He now lies higher, which leaves the core about 0.03 in and his heels about 0.05 up. Both are under two pixels at game size.
- **Debug panel:** the clip picker already fitted. The "Encounter" and "Replica clip" pickers now line up and their rows can't wrap. The clip list is no longer rebuilt every frame.

### Performance

- New automatic check: encounter 4's opening group topped up with extra rushers to twelve enemies, at 1280×720, measuring the time between frames.
- **The 50 fps target can't be tested on the check machines.** They have no graphics card, so the browser draws on the processor, and there the old capsule alone takes about 200 to 240 ms a frame. So the check compares instead, as ruled before this task: if the capsule is slower than 20 ms a frame, the replica must be within 1.3 times the capsule. (On a machine where the capsule is faster than that, the replica must manage 20 ms itself.)
- **How it measures (reworked after review, because the first version could fail by chance):** the replica and the capsule are opened side by side and measured in turns, four turns each, 12 frames a turn, 48 frames each in all. While one is measured, the other is paused completely, so they never fight over the processor, and a slow moment on the check machine hits both. It compares averages with the slowest and fastest tenth of frames left out, not middle values, which jump in whole screen-refresh steps. The check takes about 85 seconds.
- **Measured here (seven runs):** ratios 1.09, 1.18, 1.14, 1.08, 1.12, 1.11 and 1.19, against the 1.3 limit. Replica 247 to 276 ms a frame, capsule 213 to 241 ms.
- Turning off the replica's shadows, its outlines or its see-through silhouette each made no difference that could be told from noise, and neither did dropping the outlines on the small machinery. So the model's roughly 150 draw calls were left alone.
- **Real frame rate on a real graphics card is not measured by anything automatic.** The debug panel's frame-time readout shows it. Worth a look in the playtest on an ordinary laptop.

### Rulings on smaller findings from the task reviews

- **Kept:** the white hurt flash covers every part of the suit, including the machinery. It's the one flash that should swallow the whole figure.
- **Kept:** a hurt flinch never plays over a swing, dash or phase step. It would look like the move was cancelled. The white flash still shows.
- **Kept:** the faint violet pool on the floor under the replica and the violet see-through silhouette behind pillars. They're around the suit, not on it, and they predate the model.
- **Left as it is:** the ready stance is written down in three places (the idle clip, the build's preview pose, and the game's fallback pose for a model with no clips), and the model's game height (1.45) in two. The build's new drift check doesn't cover these. Unifying them means the game reading a pose file, which is more than this pass should change.
- **Left as it is:** the attack speed the animation uses is one frame behind when a tier changes on the very frame of a swing. The difference is at most 12% of one swing's speed for one swing.
- **Debug only:** playing `death` from the debug panel holds the last frame but doesn't count as dead, so the next move plays normally. That's what a clip preview wants.
- **Not fixed, model:** a few stray plate slivers at the shoulders and collar, plates that are a little soft and lumpy up close, a shallow dent on the helmet crown, and the plates' shading normals. None show at game size. They'd matter if the camera moved much closer or the model were used in a cutscene.
- **Not fixed, floor contact:** in the dash the back foot dips about 1 cm under the deck, and the phase-step landing about 2 cm for a few frames.

### Whole-branch review fixes (2026-12-07)

- **Moving during the "waking up" move no longer glides him along slumped.** Every fight opens on that move, about a second long, and the legs used to stay in it even if you ran straight away. Now the moment you move, it fades out over 0.15 s (the same blend as starting to run) and the run takes the whole body. A swing, dash or phase step already cut it short as before. Standing still lets it play out.
- **Getting hit while running no longer slides the legs.** The flinch used to take the whole body, so the legs froze mid-stride while he kept moving. Now, while he's moving, the flinch plays on the upper body only and the legs keep running, like a relic guard. Standing still, it still takes the whole body.
- **The title can't wait forever for the model.** If the model's download stalls, the game gives up after 25 seconds, logs an error and plays with the capsule. A download that turns up after that is ignored.
- Smaller clean-ups with no visible change: the animation no longer creates throwaway objects every frame, the tier's speeds are read once a frame instead of twice, the model's skeleton is freed with the model, and a model that fails to set up can't leave the replica half-swapped.

### Known issues

- **Nothing here has been felt by hand.** Timings were measured and frames were looked at, but whether the hit freeze with the blade on the enemy feels right needs the playtest. If it feels sticky, `fx.json` `hitStop` is the dial. If swings feel late or early, `replica.json` `swingLead`.
- **The suit lights and the HUD link meter are different colours on purpose,** and that's a call for Eric. The plan asked for the suit lights to match the HUD's link colours. The meter is violet, and the rule for this model is that violet on the suit belongs to the relic. So the lights stay pale blue and the violet parts of the suit (chest slit, power core) match the meter instead. If Eric would rather the meter went pale blue, or the lights violet, it's a colour change in one file either way.
- **The edge light makes the dark plates read more as steel than as near-black.** It's the price of being readable on the dark floor. `fx.json` `suit.rim.strength` turns it down.
- **The frame-time check is a comparison, not a frame rate.** Over seven runs the ratio stayed between 1.08 and 1.19, under the 1.3 limit. It's much steadier than the first version, but it is still a timing check on a shared machine.
- **A swing that misses can jump ahead to its hit pose** if a different hit-stop (for example a relic kill) starts during the swing's first 0.04 s. It's only how it looks, and only for a frame or so.
- **The smoke check "title, HUD, comms line and pause menu" fails often on a slow machine,** and did before this task (5 of 6 runs on the starting commit here, with nothing else running). The click on the comms line never lands, and the page at the moment of failure shows health at 0. The likely cause, not confirmed: on a machine this slow the fight is lost before the check gets its click in, and the end screen covers the line. It has been passing on the check machines, which are faster. It needs a look of its own: a follow-up, not part of this pass.
- **The dash and phase-step picture strips freeze the rules at the start of the move,** so they show the pose, not the travel.
- **Camera size is still open.** Everything was tuned at the shipped size and checked at 15% closer (`after-fight-tier3-closer.png`): nothing breaks there.

### Replica look playtest (Eric, 2026-12-07)

- Eric played the live build (v0.1.0 · 5768f3e): "Looks good, let's continue." The suit, moves, pale-blue suit lights, full-body finisher and the victory change stand as shipped.
- Camera size: no change asked for, so the fight camera stays at the shipped size. The 15% closer option is still a one-line change in `fx.json` if he asks for it.
