# Project rules: Tether (working title)

The design reference is `docs/superpowers/specs/2026-12-05-tether-design.md`. Read it before planning any feature.

## How we work

- **Eric doesn't write code.** Explain everything in plain language. Eric tests on the live site, not locally.
- **Big work starts with a written plan that Eric approves.** Each plan has numbered steps, and each step names the model to use:
  - **Haiku or Sonnet:** content, text and small UI fixes.
  - **Opus:** systems and features.
  - **Fable:** balance, polish that needs design judgment, and hard problems.
- **Pick the right model for every job,** one-off requests included.
- **Once Eric approves a plan, run every step without stopping.** Merge each step's PR automatically once its checks pass. Only pause for a playtest when the plan says so.
- **Every milestone plan ends with a balance pass and a UI polish pass.** Small plans don't need them.
- **Post before and after screenshots for UI changes,** on desktop. Add phone screenshots only once phone support is in scope.
- **Log decisions in `DECISIONS.md`:** what changed, why, and known issues, at the end of each plan.

## Tech and hosting

- **Stack:** Three.js, TypeScript, Vite.
- **Hosting:** GitHub Pages, deployed by GitHub Actions on every merge to `main`. The game must be playable from a github.io link. The repo is public for now, and Eric accepts that design docs and story can be read there. Moving off github.io comes later if the game does well.
- **Checks on every PR must include:** a build, the rule tests, and a smoke test that loads the game in a headless browser and fails on any console error. Nothing merges, and so nothing goes live, without passing them.
- **Show the version and commit** somewhere in the game so Eric can tell which build he's on.
- **Keep game rules separate from content and UI,** and put tests on the rules.
- **Content lives in data files** (JSON or similar), not in code: crew, dialogue, enemies, weapons, crops, items.
- **Saves:** old saves must keep loading between versions. The only exceptions are when a major game change makes that impossible, or Eric gives permission to retire them. When the save format changes, bump the save version and add a migration.
- **Save export and import:** a copyable save code. Saves live in one browser, so this is how they move between devices and how they get backed up. Accounts with cloud saves may come later.
- **Debug panel from day one:** spawn enemies, change meters, invincibility, skip to scenes, set relationships, change the time of day. It's hidden on the live site behind a key combo.
- **Never commit API keys, passwords or tokens.**

## Design rules

- **Desktop first, including ultrawide.** Phone and tablet are the lowest priority and may never suit this game. Layouts should still not break on small screens, but touch controls are out of scope until Eric says otherwise.
- **The game view is capped at 16:9.** On wider screens, fill the extra space on the sides sensibly with UI such as the crew comms feed, meters or the map. Never use plain black bars, and never use the extra width to show more of the play area.
- **Windows and panels must never go past the screen edges.** When the screen shrinks, they shrink and re-fit.
- **No empty or wasted space.** Fill windows sensibly on wide screens.
- **Tutorials come from an in-game character's messages,** for example a crew member over comms, not pop-up walls. The tour must never open on its own.
- **Flair matters:** animation, sound and satisfying feedback. Audio starts after the player's first click or key press, because browsers block sound before that.
- **Keep story secrets hidden until the story reveals them,** in the UI, menus and titles too.
- **Every borrowed idea needs its own twist, or it doesn't go in.** It should tie to one of the two pillars: crew with opinions of their own, or the alien relic and its mystery. Don't recreate another game's UI or systems as they are. That's what sank Cold Manifest.
