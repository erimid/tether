// Screenshot-only scene setup. Never part of the shipped build: main.ts only
// calls this when `import.meta.env.DEV` (vite dev server) or when the build was
// made with `--mode shots` (`npm run shots`), so the production bundle drops it.
//
// `?showcase`: one of each enemy kind next to the replica, god mode on, so the
// screenshots show every silhouette. `?showcase=spawning` also freezes the sim
// with the enemies half-way through rising in. Replaced by the debug panel's
// spawn tools later.
//
// Extra hooks for the input screenshots (Task 7), all on top of `?showcase`:
// - `?showcase=lowlink`: the link is held low (drift penalty) so drift, input
//   lag and the specials lock can be seen and checked.
// - `&freezeOn=<event>` (e.g. swing, phase): freezes the sim on the step that
//   produced that event, so a screenshot catches the moment.
// - `window.__tether` exposes the live state and an event log to the shot tests.
import { spawnEnemy } from '../rules/enemies';
import type { GameEvent, GameState } from '../rules/types';
import type { loadContent } from '../content/index';

type Content = ReturnType<typeof loadContent>;

export interface Showcase {
  /** the sim starts frozen */
  frozen: boolean;
  /** freeze the sim on the step that emits an event of this type */
  freezeOn: string | null;
  /** runs after every step (keeps the lowlink mode low) */
  afterStep(state: GameState, events: readonly GameEvent[]): void;
}

const LOW_LINK = 12;

/** Applies the `?showcase` URL mode to `state`. Returns null when the URL asks for none. */
export function applyShowcase(state: GameState, content: Content, search: string): Showcase | null {
  const params = new URLSearchParams(search);
  const showcase = params.get('showcase');
  if (showcase === null) return null;
  const frozen = showcase === 'spawning';
  const lowLink = showcase === 'lowlink';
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
  if (lowLink) {
    state.settings.penalty = 'drift';
    state.link.value = LOW_LINK;
    state.link.low = true;
  }
  const log: { time: number; type: string }[] = [];
  (window as unknown as { __tether: unknown }).__tether = { state, log };
  return {
    frozen,
    freezeOn: params.get('freezeOn'),
    afterStep(s, events) {
      for (const e of events) log.push({ time: s.time, type: e.type });
      if (log.length > 500) log.splice(0, log.length - 500);
      if (lowLink) {
        s.link.value = Math.min(s.link.value, LOW_LINK);
        s.link.low = true;
      }
    },
  };
}
