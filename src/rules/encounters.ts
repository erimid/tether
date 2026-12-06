// The fixed encounter sequence, victory and defeat, and restarting a run.
import type { Content, EnemyKind, GameEvent, GameState, Vec2 } from './types';
import { createState } from './state';
import { spawnEnemy } from './enemies';
import { resetRelic } from './relic';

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

type Group = { kind: EnemyKind; count: number }[];

function spawnGroup(s: GameState, group: Group, c: Content): void {
  const kinds = group.flatMap((g) => Array<EnemyKind>(g.count).fill(g.kind));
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
 * - 'fighting': while the encounter still has `reinforcements` to send, the next
 *   group spawns (same spawn rule, no event) as soon as no more than
 *   `reinforceWhenLeft` enemies are alive, so the fight never empties out
 *   between groups. When every group has been sent and no live enemy is left,
 *   `encounterCleared` is emitted, leftover projectiles are removed and the
 *   player regains `healOnClear` HP (never above the maximum). After the last
 *   encounter the status becomes 'victory' (`victory`); otherwise the next
 *   encounter's intro starts.
 * - The player at 0 HP gives 'defeat' (`defeat`), unless `settings.godMode`.
 * - Reaching 'victory' or 'defeat' clears the relic's cooldowns and `forced`.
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
    resetRelic(s);
    return [{ type: 'defeat' }];
  }
  enc.t += dt;
  const events: GameEvent[] = [];
  switch (enc.status) {
    case 'intro':
    case 'cleared':
      if (enc.t >= c.encounters.introDuration - EPS) {
        spawnGroup(s, c.encounters.list[enc.index].enemies, c);
        delete enc.reinforced;
        enc.status = 'fighting';
        enc.t = 0;
        events.push({ type: 'encounterStart', index: enc.index });
      }
      break;
    case 'fighting': {
      const left = s.enemies.filter((e) => e.state !== 'dead').length;
      const more = c.encounters.list[enc.index].reinforcements ?? [];
      const sent = enc.reinforced ?? 0;
      if (sent < more.length) {
        if (left <= c.encounters.reinforceWhenLeft) {
          spawnGroup(s, more[sent].enemies, c);
          enc.reinforced = sent + 1;
        }
      } else if (left === 0) {
        events.push({ type: 'encounterCleared', index: enc.index });
        s.enemies = [];
        s.projectiles = [];
        s.player.hp = Math.min(s.player.maxHp, s.player.hp + c.encounters.healOnClear);
        delete enc.reinforced;
        enc.t = 0;
        if (enc.index + 1 >= c.encounters.list.length) {
          enc.status = 'victory';
          resetRelic(s);
          events.push({ type: 'victory' });
        } else {
          enc.index += 1;
          enc.status = 'intro';
        }
      }
      break;
    }
  }
  return events;
}

/**
 * Starts the run again: player (full HP, spawn point, all timers cleared), link
 * (depth at the baseline, tier 0, no pull-away), relic (cooldowns clear, not
 * forced), enemies, projectiles, arena and
 * encounter (index 0, 'intro') are reset from content. Kept: `settings` (god mode),
 * `time` (so render clocks don't jump back) and `nextId` (ids are never reused).
 */
export function restart(s: GameState, c: Content): void {
  const keep = { settings: s.settings, time: s.time, nextId: s.nextId };
  Object.assign(s, createState(c), keep);
}
