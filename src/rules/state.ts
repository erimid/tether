// A fresh game state built from content. Kept apart from step.ts so that rule
// modules (encounters.ts restart) can use it without an import cycle.
import type { Content, GameState } from './types';
import { freshLink } from './link';
import { freshRelic } from './relic';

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
      combo: { step: 0, window: 0, cooldown: 0, queued: false },
      phase: { cooldown: 0 },
      dodging: [],
    },
    enemies: [],
    projectiles: [],
    link: freshLink(content),
    relic: freshRelic(),
    encounter: { index: 0, status: 'intro', t: 0 },
    arena: {
      w: pc.arena.w,
      d: pc.arena.d,
      pillars: pc.arena.pillars.map((p) => ({ pos: { ...p.pos }, r: p.r })),
    },
    nextId: 1,
    settings: { godMode: false },
  };
}
