import { VERSION, COMMIT } from './version';
import { mountVersionBadge } from './ui/versionBadge';
import { loadContent } from './content/index';
import { createState, step } from './rules/step';
import { controlModifiers } from './rules/link';
import { applyShowcase, type Showcase } from './debug/showcase';
import type { GameEvent } from './rules/types';
import { startLoop } from './loop';
import { createRenderer } from './render/renderer';
import { createInput } from './input/input';

const app = document.getElementById('app');
if (!app) throw new Error('Missing #app element');

mountVersionBadge(app, VERSION, COMMIT);

const content = loadContent();
const state = createState(content);
const view = createRenderer(app, { content });

// `?showcase` URL mode, for screenshots only: honoured by the dev server and
// by `npm run shots` (built with `--mode shots`), never by the shipped build,
// where this branch is constant-false and tree-shaken away.
let showcase: Showcase | null = null;
if (import.meta.env.DEV || import.meta.env.MODE === 'shots') {
  showcase = applyShowcase(state, content, location.search);
}
let frozen = showcase?.frozen ?? false;

// Keyboard and mouse. Screen points are client px (x = clientX, z = clientY);
// the renderer projects them onto the floor. Until the mouse moves, the player
// keeps aiming the way they face.
const input = createInput(app, (p) => view.screenToFloor(p.x, p.z), {
  fallbackAim: () => ({ x: state.player.pos.x + state.player.facing.x, z: state.player.pos.z + state.player.facing.z }),
});

let holdFxAt: number | undefined;
let freezeHits = 0;

// Events from every step since the last frame, handed to render once.
let pending: GameEvent[] = showcase ? [...showcase.initialEvents] : [];
startLoop(
  (dt) => {
    if (frozen) return;
    // input.frame() is called exactly once per sim step, so each press is used once
    const events = step(state, input.frame(controlModifiers(state, content)), dt, content);
    pending.push(...events);
    if (showcase) {
      showcase.afterStep(state, events);
      if (showcase.freezeOn) {
        freezeHits += events.filter((e) => e.type === showcase!.freezeOn).length;
        if (freezeHits > showcase.freezeSkip) frozen = true;
      }
      if (showcase.freezeAt !== null && state.time >= showcase.freezeAt - 1e-9) frozen = true;
    }
  },
  (alpha) => {
    const events = pending;
    pending = [];
    if (frozen) {
      // showcase freeze: the effects run on for `fxHold` seconds, then hold, so
      // a screenshot catches a slash or a flash mid-flight
      holdFxAt ??= view.fxTime() + (showcase?.fxHold ?? 0);
      view.render(state, 0.999999, events, { holdFxAt });
    } else {
      view.render(state, alpha, events);
    }
  },
);
