import { VERSION, COMMIT } from './version';
import { mountVersionBadge } from './ui/versionBadge';
import { loadContent } from './content/index';
import { createState, step } from './rules/step';
import { applyShowcase } from './debug/showcase';
import type { GameEvent, InputFrame } from './rules/types';
import { startLoop } from './loop';
import { createRenderer } from './render/renderer';

const app = document.getElementById('app');
if (!app) throw new Error('Missing #app element');

mountVersionBadge(app, VERSION, COMMIT);

const content = loadContent();
const state = createState(content);
const view = createRenderer(app, { spawnDuration: content.enemies.spawnDuration });

// `?showcase` URL mode, for screenshots only: honoured by the dev server and
// by `npm run shots` (built with `--mode shots`), never by the shipped build,
// where this branch is constant-false and tree-shaken away.
let frozen = false;
if (import.meta.env.DEV || import.meta.env.MODE === 'shots') {
  frozen = applyShowcase(state, content, location.search);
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
