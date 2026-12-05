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
