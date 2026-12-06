// step(): advances the whole game by one fixed timestep. Mutates the state and
// returns the events that happened, for render, UI and audio to react to.
import type { Content, GameEvent, GameState, InputFrame } from './types';
import { movePlayer } from './movement';
import { depthFromEvents, updateLink } from './link';
import { updateWeapons } from './weapons';
import { updateEnemies, updateProjectiles } from './enemies';
import { updateEncounters } from './encounters';

export { createState } from './state';
export { restart } from './encounters';

// Each takes (state, input, dt, content) and returns the events it produced.
type RuleModule = (s: GameState, input: InputFrame, dt: number, c: Content) => GameEvent[];

/** Order matters: movement, weapons, link, enemies, projectiles, encounters. */
const MODULES: RuleModule[] = [
  movePlayer,
  updateWeapons,
  (s, _input, dt, c) => updateLink(s, dt, c),
  (s, _input, dt, c) => updateEnemies(s, dt, c),
  (s, _input, dt, c) => updateProjectiles(s, dt, c),
  (s, _input, dt, c) => updateEncounters(s, dt, c),
];

/**
 * After the modules, the step's hits and kills take the link deeper
 * (depthFromEvents); its tier events come last.
 *
 * Once the run is over (encounter status 'victory' or 'defeat') the fight is
 * frozen: only `time` advances (for render animations), no rule module runs and
 * no events come out, until restart(s, c).
 */
export function step(s: GameState, input: InputFrame, dt: number, content: Content): GameEvent[] {
  s.time += dt;
  if (s.encounter.status === 'victory' || s.encounter.status === 'defeat') return [];
  const events: GameEvent[] = [];
  for (const m of MODULES) events.push(...m(s, input, dt, content));
  events.push(...depthFromEvents(s, events, content));
  return events;
}
