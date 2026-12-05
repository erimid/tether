import { VERSION, COMMIT } from './version';
import { mountVersionBadge } from './ui/versionBadge';
import { loadContent } from './content/index';
import { createState, step } from './rules/step';
import { spawnEnemy } from './rules/enemies';
import type { GameEvent, InputFrame } from './rules/types';
import { startLoop } from './loop';
import { createRenderer } from './render/renderer';

const app = document.getElementById('app');
if (!app) throw new Error('Missing #app element');

mountVersionBadge(app, VERSION, COMMIT);

const content = loadContent();
const state = createState(content);
const view = createRenderer(app, { spawnDuration: content.enemies.spawnDuration });

// `?showcase` (screenshots only): one of each enemy kind next to the replica,
// god mode on, so `npm run shots` can show every silhouette. `?showcase=spawning`
// also freezes the sim with the enemies half-way through rising in. Replaced by
// the debug panel's spawn tools later.
const showcase = new URLSearchParams(location.search).get('showcase');
const frozen = showcase === 'spawning';
if (showcase !== null) {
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
}

// Input is idle until the input task: stand still, aim right, press nothing.
const idle: InputFrame = { move: { x: 0, z: 0 }, aim: { x: state.player.pos.x + 1, z: state.player.pos.z }, attack: false, dash: false, phase: false };

// Events from every step since the last frame, handed to render once.
let pending: GameEvent[] = [];
startLoop(
  (dt) => {
    if (frozen) return;
    idle.aim = { x: state.player.pos.x + 1, z: state.player.pos.z };
    pending.push(...step(state, idle, dt, content));
  },
  (alpha) => {
    const events = pending;
    pending = [];
    view.render(state, alpha, events);
  },
);
