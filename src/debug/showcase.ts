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
// - `&freezeOn=<event>` (e.g. swing, phase): freezes the sim on the step that
//   produced that event, so a screenshot catches the moment. `&freezeSkip=<n>`
//   lets the first n such events pass (swing + freezeSkip=2 = the combo's hit 3).
// - `&freezeAt=<seconds>`: freezes the sim once its clock reaches that time.
// - `&fxHold=<seconds>`: after a freeze the effects play on this long (0.07 by
//   default) and then hold too, so the shot catches them mid-flight.
// - `?showcase=encounter4`: instead of one of each kind, the real encounter 4
//   (its opening group) spawns through the encounter rules, for
//   the fight-readability screenshots (Task 8).
// - `?showcase=closer`: like `?showcase`, with the fight camera 15% closer (the
//   orthographic size times 0.85), for the replica look review. Also `&closer`
//   on any showcase, e.g. `?showcase=encounter4&closer`.
// - `&alone`: no enemies at all (the replica alone in the arena).
// - `&empty`: no enemies and the fight still running (an endless intro), so the
//   replica can still move, swing, dash and phase step (`&alone` ends the run).
// - `&mortal`: god mode off, so enemy hits hurt (for the hurt-flash shots).
// - `?showcase=pullaway`: the ship starts pulling away at once.
// - `&hp=<n>&link=<n>`: start with that HP and link depth (a representative mid-fight HUD).
//   `&holdLink` keeps the depth there (jammers and hits can't move it).
// - `window.__tether` exposes the live state, an event log, and the settings
//   (`settings.shake`, `setShakeEnabled(on)`) to the shot tests.
import { spawnEnemy } from '../rules/enemies';
import { addDepth, startPullAway } from '../rules/link';
import { getSettings, setShakeEnabled } from '../settings';
import type { GameEvent, GameState } from '../rules/types';
import type { loadContent } from '../content/index';

/** `?showcase=closer`: the camera's orthographic size is scaled by this. */
const CLOSER_SCALE = 0.85;

type Content = ReturnType<typeof loadContent>;

export interface Showcase {
  /** orthographic size multiplier for the view (`closer`: 0.85); 1 = the normal fit */
  cameraScale: number;
  /** the sim starts frozen */
  frozen: boolean;
  /** freeze the sim on the step that emits an event of this type */
  freezeOn: string | null;
  /** let this many `freezeOn` events pass first (`&freezeSkip=2` on swing = freeze on combo hit 3) */
  freezeSkip: number;
  /** freeze the sim once state.time reaches this (seconds) */
  freezeAt: number | null;
  /** after a freeze, effects play on this many seconds before they hold too (`&fxHold=`) */
  fxHold: number;
  /** events made while setting up, to hand to render with the first step's */
  initialEvents: GameEvent[];
  /** runs after every step (logs events for the shot tests, holds the link with `&holdLink`) */
  afterStep(state: GameState, events: readonly GameEvent[]): void;
}

/** Applies the `?showcase` URL mode to `state`. Returns null when the URL asks for none. */
export function applyShowcase(state: GameState, content: Content, search: string): Showcase | null {
  const params = new URLSearchParams(search);
  const showcase = params.get('showcase');
  if (showcase === null) return null;
  const frozen = showcase === 'spawning';
  const encounter4 = showcase === 'encounter4';
  const initialEvents: GameEvent[] = [];
  state.settings.godMode = !params.has('mortal');
  state.encounter.status = 'fighting';
  if (showcase === 'pullaway') initialEvents.push(...startPullAway(state, content.link.pullAway.duration));
  const spots: [Parameters<typeof spawnEnemy>[1], number, number][] = [
    ['rusher', 5.5, 7.5],
    ['shooter', 13, 3],
    ['jammer', 10.5, 4.5],
    ['elite', 3.5, 9.5],
  ];
  // `&alone`: the encounter rules are over, so nothing spawns and nothing ends the run
  if (params.has('alone')) state.encounter.status = 'victory';
  const empty = params.has('empty');
  if (empty) {
    state.encounter.status = 'intro';
    state.encounter.t = -1e6;
  }
  if (encounter4) {
    // the intro has just ended: the next step spawns encounter 4 by the real rules
    state.encounter.index = Math.min(3, content.encounters.list.length - 1);
    state.encounter.status = 'intro';
    state.encounter.t = content.encounters.introDuration;
  }
  for (const [kind, x, z] of encounter4 || empty || params.has('alone') ? [] : spots) {
    const e = spawnEnemy(state, kind, { x, z }, content);
    if (frozen) e.t = content.enemies.spawnDuration * 0.5;
  }
  if (frozen) {
    // a bolt in flight, to show how projectiles look
    state.projectiles.push({ id: state.nextId++, pos: { x: 10.5, z: 4.6 }, vel: { x: -8, z: 4.5 }, damage: 0, life: 1, radius: 0.15 });
  }
  // `&hp=<n>` / `&link=<n>`: start with the HP and link partly used, for UI shots
  // that should look like a normal mid-fight frame (god mode keeps the HP there).
  if (params.has('hp')) state.player.hp = Number(params.get('hp'));
  if (params.has('link')) initialEvents.push(...addDepth(state, Number(params.get('link')) - state.link.depth, content));
  const holdLink = params.has('link') && params.has('holdLink') ? state.link.depth : null;
  const log: { time: number; type: string }[] = [];
  (window as unknown as { __tether: unknown }).__tether = { state, log, settings: getSettings(), setShakeEnabled };
  return {
    cameraScale: showcase === 'closer' || params.has('closer') ? CLOSER_SCALE : 1,
    frozen,
    freezeOn: params.get('freezeOn'),
    freezeSkip: Math.max(0, Math.floor(Number(params.get('freezeSkip') ?? 0)) || 0),
    freezeAt: params.has('freezeAt') ? Number(params.get('freezeAt')) : null,
    fxHold: params.has('fxHold') ? Number(params.get('fxHold')) : 0.07,
    initialEvents,
    afterStep(s, events) {
      for (const e of events) log.push({ time: s.time, type: e.type });
      if (log.length > 500) log.splice(0, log.length - 500);
      if (holdLink !== null) addDepth(s, holdLink - s.link.depth, content);
    },
  };
}
