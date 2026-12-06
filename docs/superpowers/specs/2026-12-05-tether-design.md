# Tether — Design Doc

*Working title. Date: 2026-12-05. Owner: Eric. Built with Claude Code; Eric does not write code by hand.*

Markers used throughout:
- **[Eric]** — decided by Eric in the design conversation.
- **[Claude]** — proposed by Claude and not rejected; Eric can overrule any of these.
- **[Builder]** — left to whoever builds it.

---

## 1. What this is, and why

A 2.5D isometric, cel-shaded **action roguelite combined with a life sim aboard a small spaceship**, playable in the browser.

You're the captain of a small, worn-out ship with a crew of 6–7 who live and work together, Firefly-style [Eric]. You're the only one who goes into danger: an alien relic aboard lets you pilot a grown replica of your own body. When the replica dies, your mind snaps back to your real body in the rig chair [Eric]. Between runs, the ship is home: a real-time day clock, a garden, cooking, fixing up rooms, upkeep jobs, and relationships with a crew who all have their own opinions of you [Eric].

**Why Eric wants it:** it combines the genres he plays most (action roguelites like Hades, life sims like Stardew Valley, crew-driven sci-fi like Firefly and Star Trek) into something nobody has made yet. Small-crew space life sims usually skip combat, and big-crew space games tend to treat it as an afterthought.

**What success looks like:**
- After a rough run, the player *wants* to go and see the crew and check the garden before opening any upgrade menu.
- An evening's play leaves the player with a story about a specific crew member.
- The relic mystery leaves the player conflicted [Eric].

## 2. Identity: the two pillars [Eric]

1. **Crew with opinions of their own.** No karma meter. Each crew member and each faction judges what you do separately, and the crew sometimes disagree with each other.
2. **The alien relic and its mystery.** It's why runs exist, why the ship has to travel, and where the main story leads.

Every other system has to tie into at least one of these two. That's the defence against the failure below.

## 3. Goals, non-goals, anti-goals

**Goals**
- Tight, responsive real-time combat in the spirit of Hades, with mechanics of its own.
- A ship that feels like a home you've built and a crew you know.
- A story with an ending, roughly 30–40 hours, followed by free play [Eric].
- Built in playable steps, each one tested before the next.

**Non-goals (for now)**
- A big crew or Star Trek-scale ship. That's a separate possible game [Eric].
- Multiplayer.
- A full FTL-style tactical ship combat system [Eric].
- Mobile or touch support. Desktop browser with keyboard and mouse first. Phone and tablet are the lowest priority and may never suit this game, though layouts shouldn't break on small screens [Eric]. Gamepad would be nice later.
- Showing more of the play area on wider screens. The game view is capped at 16:9, and the space on either side is filled with UI [Eric].
- Final art. Placeholder low-poly shapes until the game is proven fun.

**Anti-goals: a failure even if every feature works**
- **Being a clone.** Eric's last attempt (Cold Manifest) was an FTL-style game that copied FTL's UI and ideas and did each one worse. He quit because nothing in it was original [Eric]. **Rule: every borrowed idea needs its own twist, tied to a pillar, or it doesn't go in.** Particular risks are combat turning into "Hades in space", the garden into "Stardew crops in planters", and the star map into "FTL's node map".
- **Building system by system without checking the whole.** Cold Manifest came from one huge brief built in stages and only came together, badly, at the end. This project validates the risky parts first, then joins them into one thin slice (§8).
- **Punishing the player for enjoying life aboard,** for example a clock that runs during runs, or so many deadlines that a quiet day in the garden feels like a mistake.

## 4. Constraints

- **Platform:** browser game first [Eric]. A port can be considered later if it's good.
- **Engine:** Three.js [Eric], with TypeScript and a standard Vite setup [Claude].
- **Look:** low-poly 3D models through a fixed isometric (orthographic) camera with toon shading. This is the "A3 Night shift" mood [Eric]: a dark cabin lit by practical lights (lamps, glowing plants, the violet relic), three-step cel shading and thin dark outlines. Reference mockup: https://claude.ai/artifact/LtDdRciS9p6sdQvVZ2Xxrf
- **Who builds it:** Claude Code, steered by Eric through short specs and playtests. Code and project structure should be easy for an AI to read and change: clear modules, content kept in data files.
- **Budget:** hobby project, free tools, free or CC0 placeholder assets.

## 5. Approaches considered

**Engine (chosen: A)**
- **A. Three.js with 3D models and an isometric camera (chosen) [Eric].** The cel-shaded look comes from shaders and lighting, and every model works from any angle. The look can be changed later without redoing art. It costs more setup at the start (collision, camera).
- **B. Phaser with 2D isometric sprites.** Fast to start, but every character and object needs drawn art from several angles for every animation. That's an art bottleneck that would hit the crew hardest. Rejected.
- Raw canvas or a custom engine: more work with no benefit. Dropped.

**Build order (chosen: C)**
- A. Straight in, system by system from a big spec. This is how Cold Manifest failed. Rejected.
- B. A full vertical slice first: every system at finished quality. That risks polishing systems on top of combat that isn't fun. Rejected.
- **C. Prototype the two biggest risks, then build one thin day connecting every system, then add content (chosen) [Eric].**

**Scale (chosen: small crew)**
- A small Firefly crew of 6–7 on one ship (chosen) [Eric], versus a large Star Trek-style ship with an away team. The large version would drop the roguelike layer and need squad tactics plus a management sim. It's kept as a possible separate game.

## 6. The game

### 6.1 Premise and story
- You buy a worn-out ship at a salvage auction. It comes with the **rig**, an alien relic in a back room [Eric].
- A company had been studying the relic but did not build it, and somehow lost it [Eric]. It wants it back.
- The rig grows **replicas of you** that you pilot temporarily. If a replica dies, your mind returns to your real body [Eric].
- **The rig only works within a certain range,** so the ship has to go close to the danger. That's why you travel [Eric].
- **The twist:** the relic has been sending a signal home all along. By the time you find out, it's too late to stop it. Its makers are coming, and you have to keep using it [Eric].
- **Pacing:** the makers' arrival is triggered by story progress, not a countdown. Signs build up along the way: odd sensor readings, ports going quiet, the relic getting restless [Eric].
- **Target feeling:** conflicted about the relic [Eric].
- **The relic's AI** [Eric, 2026-12-05]: humanity's own AI is deliberately limited after past near-extinction events, and research into anything smarter is illegal. The relic holds an ancient alien AI, unlike anything humans built. Activating it bonds it to the captain alone (DNA, brainwaves or similar; undecided), which is why only he can pilot replicas. It protects him for reasons of its own, slowly makes its presence known, and becomes a character shaped by your actions and conversations with it and the crew. **The signal home is a byproduct of the AI being online** after activation, and the AI doesn't know at first. **Late-game choice:** neuter the AI so it submits entirely to your will, destroying a unique ancient mind; good or bad depending on your history with it. Afterwards it is either itself or robotic and subservient.
- [Claude] The makers' intentions stay unclear until the end, with clues pointing both ways (rescue or retribution). The crew take sides based on the clues they've seen. The company moves from hunter to rival: it has known about the signal longer and wants to be the one standing at the door. **The ending is a crew decision:** how you meet the makers (return the relic, bargain, side with the company, or a crew-specific option) depends on who's still on your side and how strongly. Someone inside the company knows how the relic was lost, either a crew member or a recurring contact.
- **Tone:** Firefly. Warm and funny, with real dark moments [Eric].

### 6.2 Structure
- A story with an ending, roughly 30–40 hours, then free play [Eric].
- **The galaxy is mixed** [Eric]: hand-built hubs and story locations make a map you get to know, about 15–25 places [Claude]. Run interiors and random encounters along the way are procedurally generated, the way Hades works: fixed places, shuffled rooms.
- [Claude] Star map twists: each destination shows **how the crew feel about going there** ("the pilot's itching for this one; the engineer says absolutely not"). Sometimes **the relic pulls toward a place** (a signal, a dream, the replica keeps turning that way). Following it moves the mystery forward, but the crew may object.

### 6.3 Life aboard [Eric]
- **Crew:** 6–7 people. A few are romanceable.
- **Activities:** crew hangouts and scenes, the garden and cooking, fixing up and decorating rooms, ship upkeep jobs.
- **Time:** a real-time day clock like Stardew. Crew keep schedules and go to bed.
- [Claude] **Shape of a day:** wake up, morning rounds (garden, upkeep, breakfast with whoever's up), the main event of the day (a run, a port visit or a job), then evening crew time and cooking, then sleep.
- [Claude] **The clock pauses during runs.** A run uses a fixed chunk of the day (the afternoon), however long it takes in real time.
- [Claude] **Jumps take days.** Long jumps are the quiet days: crops ripen, relationships move along.
- [Claude] **Crew schedules show character,** like the engineer in the engine room at 2 a.m. Learning where people will be is part of getting to know them.
- [Claude] Each crew member has a **job aboard** that affects the ship, a **combat assist** (§6.5), a **room they want built or fixed up**, and a **personal arc** that ends in a special run. At least two of them start out unable to stand each other.

### 6.4 Garden and cooking [Claude]
- Crops come from crew members' homeworlds and from places you visit. **Cooking is cooking for someone:** comfort food, dishes from their culture. Meals are relationship moments as well as buffs.
- Meals give the **replica a buff for the next run,** which connects the garden to combat.
- The relic reacts to some alien plants in unexpected ways, a quiet thread of the mystery.

### 6.5 Runs and combat
- Real-time, isometric, tight and responsive like Hades [Eric]. **Solo,** with crew help you can summon [Eric].
- **Weapons:** tools and basic weapons at first, with better tools and weapons later [Eric].
- **Death:** the replica and whatever it was carrying are lost, and you wake in the rig chair [Eric]. [Claude] Experience and skill progress come home with you.
- **Upgrades:** you learn to upgrade the replica as you play [Eric]. That's the persistent skill tree [Claude].
- **The link is how deeply you're in the borrowed body** [Eric, after the Milestone 1 playtest]. You go deeper by fighting well, and the deeper you are, the more superhuman the replica is (faster, tougher, heals, stronger). Pure reward, no cost. At the deep end the relic's AI guards you on its own (blocks and counter-strikes), always clearly. Details: `2026-12-05-link-rework-design.md`. This replaces the original mana-style link and its low-link penalties.
- [Claude] **Crew assists come from the ship,** which is still in range: the pilot makes a strafing run, the engineer opens a sealed door remotely, the medic pushes a stim through the link. **How well they help depends on how they feel about this job.** If the medic objects, her stim arrives late or not at all. If the pilot loves what you're doing, he takes riskier passes.
- [Claude] Run length is about 15–25 minutes. Places to board: ships, stations, derelicts, planet sites.

### 6.6 Ship phase (before boarding)
- A short phase that sets up the boarding. **Not FTL** [Eric]. **You fly the ship yourself** in a short top-down real-time engagement, and **crew abilities work as special moves** [Eric].
- [Claude] The goal is to **cripple, not destroy.** Hit the engines and the target can't flee. Hit the turrets and there are fewer defenders inside. Hit the comms and no reinforcements arrive. Then match its spin and dock at a breach point you choose. The result shapes the run.
- [Claude] Controls are close to the on-foot controls, so the two phases share most of their input handling.

### 6.7 Economy, ship and judgment
- **Debt** with payments due on a schedule [Eric]. [Claude] The lender is a character with a face and a voice, so payment day is a scene.
- **Ship:** a fixed hull you repair and decorate, plus a few expansions you can buy and bolt on [Eric]. [Claude] Each expansion opens something new: a bigger greenhouse, a passenger cabin for fares, a smuggler's hold that scanners can't see.
- **Judgment:** factions and crew each form their own opinions, with no karma meter [Eric]. [Claude] Some choices split the crew.
- Ways to make money include honest jobs, smuggling, bribery and piracy (from Eric's original list).

### 6.8 From Eric's original idea list, not yet designed
Trading, space and surface mining, hacking, many alien species, a skill tree. §11 has defaults for these.

## 7. Look and feel
- Isometric orthographic camera with toon materials (three-step gradient) and inverted-hull outlines, in the **A3 Night shift** mood: low cool ambient light, warm lamp pools, teal grow-lights, violet relic glow [Eric].
- **Combat readability is a known risk** of the dark style. Milestone 1 must test it. Likely fixes include rim lights or outlines on enemies, bright warning colors for attacks, and a slight lift in the lighting during combat [Claude].
- Placeholder art: primitive shapes or free CC0 low-poly packs. Real models come once the game is proven.

## 8. Build order [Eric approved the approach; milestone contents are Claude's]

Every milestone ends with something playable, a playtest by Eric, and a short decision note.

**Milestone 1: Combat room (prototype).** One A3-lit room, one replica, movement and a dash, plus:
- **Weapon: the arc cutter** [Eric]. A short-range melee torch with quick slashes. Its glow helps readability in the dark.
- **Link special: phase step** [Eric]. Your mind briefly lets go of the body. You blink a short distance through enemies and damage anything you pass. It costs link.
- **Three enemy types:** rusher, shooter and jammer.
- **The link meter,** with low-link penalties.
- **Death and restart,** and a debug panel.
- [Claude] **Play loop:** a fixed sequence of 4–5 escalating encounters in the room, ending with one elite. Clear it or die, then restart. The debug panel can also spawn anything at any time for sandbox testing.
- [Claude] **Low-link penalties are switchable in the debug panel:** control drift or lag (as originally proposed), locked specials only, or a visual fuzz only. Input lag works against "tight and responsive", so Eric picks by feel.
- [Claude] **"Ship pulls away" is included as a debug-triggered event,** with the link draining over time. It's the most distinctive link rule and needs a fair test.
- [Claude] **The code is kept as the foundation, not thrown away.** Milestone 3 builds on it. Keep it lean but modular: shared input handling (the ship phase reuses it), data-driven enemies and weapons.

*Questions it answers:* Is it fun for 10 minutes? Can you read the fight in the dark style? Does the link add something Hades doesn't have?

**Milestone 2: Ship phase (prototype).** Fly your ship around a target, cripple engines, turrets or comms, use one crew special move, then dock at a breach point. The result passes into the Milestone 1 room (for example, crippled turrets mean fewer enemies).
*Question it answers:* Is it a quick, satisfying setup, or a chore?

**Milestone 3: One day (thin vertical slice).** Wake up aboard, tend one plant, cook one meal, talk to two crew members (one approves of the job, one doesn't), jump, ship phase, a 6–8 room run, losing the link or getting out, then an evening scene where the two crew react. Every system is connected at minimal content.
*Question it answers:* Do the parts make one game?

**Milestone 4 onward: content and depth.** The rest of the crew, hubs, crops, enemies, the skill tree, expansions, story beats. Order to be set after Milestone 3.

## 9. Working practices
Project-wide rules (workflow, model choice, hosting, saves and UI) are in `CLAUDE.md` [Eric]. Additional practices [Claude]:
- **One short spec per milestone,** written before it starts. This doc is the reference; the milestone spec is the work order.
- **Debug panel from day one:** spawn enemies, refill or drain the link, invincibility, skip to a scene, set relationship values, change the time of day.
- **Content in data files** (JSON or similar): crew, dialogue, enemies, crops and items live outside the code.
- **A git commit at every playable step.** A `DECISIONS.md` log records what changed and why.
- **Playtesting happens on GitHub Pages** [Eric]. Every playable build is published to a github.io link so Eric can play from any device. Setup includes a GitHub repo and an automatic deploy on push (GitHub Actions) [Claude].
- **Playtest notes** after each milestone, in Eric's own words, feed the next spec.

## 10. Left to the builder
Project structure, module boundaries, collision approach, state management, the tuning numbers in the link rules, enemy behaviour details, placeholder asset sources, and debug panel layout, within the constraints above.

## 11. Open questions for later milestones (defaults proposed) [Claude]
- **Alien species:** about three, each with a culture, a faction and a crew member, in depth rather than numerous.
- **Hacking:** in-run actions such as turning a turret, opening a vault or jamming the jammer, rather than a separate minigame at first.
- **Mining and trading:** short optional ship activities and port markets. Designed after Milestone 3.
- **Names:** the game, the ship, the crew, the company and the relic's makers are all still to be named.
