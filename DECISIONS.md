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
