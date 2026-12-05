// step(): advances the whole game by one fixed timestep. Mutates the state and
// returns the events that happened, for render, UI and audio to react to.
import type { Content, GameEvent, GameState, InputFrame } from './types';
import { movePlayer } from './movement';

/**
 * Link defaults used until link.json exists (Task 3 replaces this with
 * values from content).
 */
const DEFAULT_LINK_MAX = 100;

export function createState(content: Content): GameState {
  const pc = content.player;
  return {
    time: 0,
    player: {
      pos: { ...pc.spawn },
      facing: { x: 1, z: 0 },
      hp: pc.maxHp,
      maxHp: pc.maxHp,
      radius: pc.radius,
      dash: { active: 0, cooldown: 0, dir: { x: 1, z: 0 } },
      invuln: 0,
      combo: { step: 0, window: 0, cooldown: 0 },
    },
    enemies: [],
    projectiles: [],
    link: { value: DEFAULT_LINK_MAX, max: DEFAULT_LINK_MAX, pullAway: 0, low: false },
    encounter: { index: 0, status: 'intro', t: 0 },
    arena: {
      w: pc.arena.w,
      d: pc.arena.d,
      pillars: pc.arena.pillars.map((p) => ({ pos: { ...p.pos }, r: p.r })),
    },
    nextId: 1,
    settings: { penalty: 'drift', godMode: false },
  };
}

// ---- STUBS: replaced by later tasks ---------------------------------------
// Each takes (state, input, dt, content) and returns the events it produced.
type RuleModule = (s: GameState, input: InputFrame, dt: number, c: Content) => GameEvent[];
/** STUB (Task 4, weapons.ts): arc cutter combo and phase step. */
const updateWeapons: RuleModule = () => [];
/** STUB (Task 3, link.ts): link meter, jam, pull-away, penalties. */
const updateLink: RuleModule = () => [];
/** STUB (Task 5, enemies.ts): enemy behaviour. */
const updateEnemies: RuleModule = () => [];
/** STUB (Task 5): projectile flight and hits. */
const updateProjectiles: RuleModule = () => [];
/** STUB (Task 5, encounters.ts): encounter sequence, victory and defeat. */
const updateEncounters: RuleModule = () => [];
// ---------------------------------------------------------------------------

/** Order matters: movement, weapons, link, enemies, projectiles, encounters. */
const MODULES: RuleModule[] = [
  movePlayer,
  updateWeapons,
  updateLink,
  updateEnemies,
  updateProjectiles,
  updateEncounters,
];

export function step(s: GameState, input: InputFrame, dt: number, content: Content): GameEvent[] {
  s.time += dt;
  const events: GameEvent[] = [];
  for (const m of MODULES) events.push(...m(s, input, dt, content));
  return events;
}
