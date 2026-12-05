// Screenshot-only scene setup. Never part of the shipped build: main.ts only
// calls this when `import.meta.env.DEV` (vite dev server) or when the build was
// made with `--mode shots` (`npm run shots`), so the production bundle drops it.
//
// `?showcase`: one of each enemy kind next to the replica, god mode on, so the
// screenshots show every silhouette. `?showcase=spawning` also freezes the sim
// with the enemies half-way through rising in. Replaced by the debug panel's
// spawn tools later.
import { spawnEnemy } from '../rules/enemies';
import type { GameState } from '../rules/types';
import type { loadContent } from '../content/index';

type Content = ReturnType<typeof loadContent>;

/** Applies the `?showcase` URL mode to `state`. Returns true when the sim should stay frozen. */
export function applyShowcase(state: GameState, content: Content, search: string): boolean {
  const showcase = new URLSearchParams(search).get('showcase');
  if (showcase === null) return false;
  const frozen = showcase === 'spawning';
  state.settings.godMode = true;
  state.encounter.status = 'fighting';
  const spots: [Parameters<typeof spawnEnemy>[1], number, number][] = [
    ['rusher', 5.5, 7.5],
    ['shooter', 13, 3],
    ['jammer', 10.5, 4.5],
    ['elite', 3.5, 9.5],
  ];
  for (const [kind, x, z] of spots) {
    const e = spawnEnemy(state, kind, { x, z }, content);
    if (frozen) e.t = content.enemies.spawnDuration * 0.5;
  }
  if (frozen) {
    // a bolt in flight, to show how projectiles look
    state.projectiles.push({ id: state.nextId++, pos: { x: 10.5, z: 4.6 }, vel: { x: -8, z: 4.5 }, damage: 0, life: 1, radius: 0.15 });
  }
  return frozen;
}
