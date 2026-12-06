// step(): advances the whole game by one fixed timestep. Mutates the state and
// returns the events that happened, for render, UI and audio to react to.
import type { Content, GameEvent, GameState, InputFrame } from './types';
import { movePlayer } from './movement';
import { depthFromEvents, updateLink } from './link';
import { updateWeapons } from './weapons';
import { startDodges, threatsTo, updateEnemies, updateProjectiles } from './enemies';
import { closeGuardWindow, openGuardWindow, updateRelic } from './relic';
import { hurtPlayer } from './movement';
import { updateEncounters } from './encounters';

export { createState } from './state';
export { restart } from './encounters';

// Each takes (state, input, dt, content) and returns the events it produced.
type RuleModule = (s: GameState, input: InputFrame, dt: number, c: Content) => GameEvent[];

/** The player acts first (close dodges are checked right after). */
const PLAYER: RuleModule[] = [movePlayer, updateWeapons];

/** Then, in order: link, relic, enemies, projectiles, encounters. */
const MODULES: RuleModule[] = [
  (s, _input, dt, c) => updateLink(s, dt, c),
  (s, _input, dt, c) => updateRelic(s, dt, c),
  // the hits on the player land here: the relic's guard window is open
  // around them, so a hit from in front can wait for one from behind
  (s) => {
    openGuardWindow(s);
    return [];
  },
  (s, _input, dt, c) => updateEnemies(s, dt, c),
  (s, _input, dt, c) => updateProjectiles(s, dt, c),
  (s, _input, _dt, c) => closeGuardWindow(s).flatMap((h) => hurtPlayer(s, h.damage, h.source, c)),
  (s, _input, dt, c) => updateEncounters(s, dt, c),
];

/**
 * Close dodges: the attacks aimed at the player are noted before the player
 * moves; if a dash or phase step starts this step, the ones about to land wait
 * for their miss (startDodges).
 * The relic (Tier 3) acts after the link and before the enemies; its guard
 * window spans the enemies' and projectiles' hits (relic.ts), and the hits it
 * held land or are blocked before encounters check for defeat.
 * After the modules, the step's hits, kills and close dodges take the link deeper
 * (depthFromEvents; the relic's own hits and kills don't count); its tier events come last.
 *
 * Once the run is over (encounter status 'victory' or 'defeat') the fight is
 * frozen: only `time` advances (for render animations), no rule module runs and
 * no events come out, until restart(s, c).
 */
export function step(s: GameState, input: InputFrame, dt: number, content: Content): GameEvent[] {
  s.time += dt;
  if (s.encounter.status === 'victory' || s.encounter.status === 'defeat') return [];
  const events: GameEvent[] = [];
  const threats = threatsTo(s, content);
  for (const m of PLAYER) events.push(...m(s, input, dt, content));
  startDodges(s, threats, events, content);
  for (const m of MODULES) events.push(...m(s, input, dt, content));
  events.push(...depthFromEvents(s, events, content));
  return events;
}
