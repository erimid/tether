// The fixed encounter sequence, victory and defeat, and restarting a run.
import type { Content, GameEvent, GameState, Vec2 } from './types';
import { createState } from './state';
import { spawnEnemy } from './enemies';

/** Timer leftovers below this count as zero. */
const EPS = 1e-9;

/**
 * The `n` spawn points (encounters.json) furthest from the player, furthest
 * first. Ties keep the file order, so the result is deterministic.
 */
export function pickSpawnPoints(s: GameState, n: number, c: Content): Vec2[] {
  const p = s.player.pos;
  return c.encounters.spawnPoints
    .map((pt, i) => ({ pt, i, d: Math.hypot(pt.x - p.x, pt.z - p.z) }))
    .sort((a, b) => b.d - a.d || a.i - b.i)
    .slice(0, n)
    .map(({ pt }) => ({ ...pt }));
}

function spawnEncounter(s: GameState, index: number, c: Content): void {
  const kinds = c.encounters.list[index].enemies.flatMap((g) => Array(g.count).fill(g.kind));
  const points = pickSpawnPoints(s, kinds.length, c);
  kinds.forEach((kind, i) => spawnEnemy(s, kind, points[i], c));
}

/**
 * Runs the encounter sequence for one step. Mutates `s`.
 *
 * `encounter.index` is the current (or upcoming) encounter, `encounter.t` the
 * seconds spent in the current status.
 * - 'intro': lasts `introDuration`; then the encounter's enemies spawn (at the
 *   spawn points furthest from the player, the first listed kind getting the
 *   furthest), the status becomes 'fighting' and `encounterStart` is emitted.
 *   So `encounterStart` marks the moment the enemies appear, not the intro start.
 * - 'fighting': when no live enemy is left, `encounterCleared` is emitted and
 *   leftover projectiles are removed. After the last encounter the status
 *   becomes 'victory' (`victory`); otherwise the next encounter's intro starts.
 * - The player at 0 HP gives 'defeat' (`defeat`), unless `settings.godMode`.
 * - 'victory' and 'defeat' are final until restart(); step() stops running the
 *   fight then, and this function does nothing.
 * - 'cleared' is not used by the sequence; if set from outside, it is treated
 *   like 'intro'.
 */
export function updateEncounters(s: GameState, dt: number, c: Content): GameEvent[] {
  const enc = s.encounter;
  if (enc.status === 'victory' || enc.status === 'defeat') return [];
  if (s.player.hp <= 0 && !s.settings.godMode) {
    enc.status = 'defeat';
    enc.t = 0;
    return [{ type: 'defeat' }];
  }
  enc.t += dt;
  const events: GameEvent[] = [];
  switch (enc.status) {
    case 'intro':
    case 'cleared':
      if (enc.t >= c.encounters.introDuration - EPS) {
        spawnEncounter(s, enc.index, c);
        enc.status = 'fighting';
        enc.t = 0;
        events.push({ type: 'encounterStart', index: enc.index });
      }
      break;
    case 'fighting':
      if (s.enemies.every((e) => e.state === 'dead')) {
        events.push({ type: 'encounterCleared', index: enc.index });
        s.enemies = [];
        s.projectiles = [];
        enc.t = 0;
        if (enc.index + 1 >= c.encounters.list.length) {
          enc.status = 'victory';
          events.push({ type: 'victory' });
        } else {
          enc.index += 1;
          enc.status = 'intro';
        }
      }
      break;
  }
  return events;
}

/**
 * Starts the run again: player (full HP, spawn point, all timers cleared), link
 * (full, no pull-away), enemies, projectiles, arena and encounter (index 0,
 * 'intro') are reset from content. Kept: `settings` (penalty mode, god mode),
 * `time` (so render clocks don't jump back) and `nextId` (ids are never reused).
 */
export function restart(s: GameState, c: Content): void {
  const keep = { settings: s.settings, time: s.time, nextId: s.nextId };
  Object.assign(s, createState(c), keep);
}
