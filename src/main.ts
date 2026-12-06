import { VERSION, COMMIT } from './version';
import { mountVersionBadge } from './ui/versionBadge';
import { loadContent } from './content/index';
import { createState, step } from './rules/step';
import { applyShowcase, type Showcase } from './debug/showcase';
import type { GameEvent } from './rules/types';
import { startLoop } from './loop';
import { createRenderer } from './render/renderer';
import { createInput } from './input/input';
import './ui/ui.css';
import { createHud, groupProgress } from './ui/hud';
import { createSidePanels, type RunStats } from './ui/sidePanels';
import { createCommsDirector, createCommsFeed } from './ui/comms';
import { createMenus } from './ui/menus';
import { restart } from './rules/step';
import { createSfx } from './audio/sfx';
import { getSave, getSettings, onSaveChange, recordWin, setVolume } from './settings';
import { createDebugPanel } from './ui/debug';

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
// the closer shot's camera scale is set once here; the renderer keeps it through every re-fit
if (showcase) view.setCameraScale(showcase.cameraScale);

// Keyboard and mouse. Screen points are client px (x = clientX, z = clientY);
// the renderer projects them onto the floor. Until the mouse moves, the player
// keeps aiming the way they face.
const input = createInput(app, (p) => view.screenToFloor(p.x, p.z), {
  fallbackAim: () => ({ x: state.player.pos.x + state.player.facing.x, z: state.player.pos.z + state.player.facing.z }),
});

// ---- UI: HUD over the view, side panels beside it, comms, menus ----
const left = document.getElementById('side-left');
const right = document.getElementById('side-right');
if (!left || !right) throw new Error('Missing side panel elements');
const hud = createHud();
app.append(hud.el);
const panels = createSidePanels(left, right);
const directors = createCommsDirector(content.comms);
const feed = createCommsFeed(content.comms);
const overlayHost = document.createElement('div');
overlayHost.className = 'comms-overlay';
app.append(overlayHost);
const sfx = createSfx(content.audio, getSettings().volume);
const say = (t: Parameters<typeof directors.fire>[0]): void => feed.say(directors.fire(t));

/** Run stats. The clock only runs while the sim does (not on the title or while paused). */
const run = { time: 0, kills: 0, assisted: false };
const stats = (): RunStats => ({
  group: groupProgress(state, content).sent,
  groups: groupProgress(state, content).total,
  time: run.time,
  kills: run.kills,
  wave: Math.min(state.encounter.index + 1, content.encounters.list.length),
  waves: content.encounters.list.length,
});

let holdFxAt: number | undefined;
let freezeHits = 0;
let said = { move: false, jammer: false, pulled: false };

function restartRun(): void {
  restart(state, content);
  view.resetReplica();
  run.time = 0;
  run.kills = 0;
  run.assisted = state.settings.godMode;
  pending = [];
  sfx.stopLoops();
  input.discardPresses();
  menus.playing();
}

const menus = createMenus(app, {
  onStart: () => {
    input.discardPresses();
    say('intro');
  },
  onRestart: restartRun,
  onResume: () => input.discardPresses(),
  onVolume: (v) => setVolume(v),
  // play waits for the replica model's load (it opens on a failure too)
  ready: view.replicaReady,
});
// settings changed (pause menu, debug panel, or a loaded save code): apply them now
const applyCalm = (): void => {
  // "reduce flashing": the stylesheet stops the blinking warnings (see ui.css)
  app.dataset.calm = String(getSettings().reduceFlashing);
};
applyCalm();
onSaveChange((d) => {
  sfx.setVolume(d.settings.volume);
  applyCalm();
});

// Debug panel: Ctrl+Shift+D (hidden until then, on the live site too).
const debug = createDebugPanel(app, {
  state,
  content,
  toFloor: (x, y) => view.screenToFloor(x, y),
  emit: (events) => {
    pending.push(...events);
    watchEvents(events);
  },
  restart: restartRun,
  replicaClips: () => view.replicaClips(),
  playReplicaClip: (name) => view.playReplicaClip(name),
  assisted: () => {
    run.assisted = true;
  },
  jumped: () => {
    view.resetReplica();
    // a jump out of a won or lost run puts the end screen away (pause stays paused)
    if (menus.state === 'ended' || menus.state === 'playing') menus.playing();
  },
});
// Switching to another window or hiding the tab pauses a running fight, so the
// replica isn't left standing in it and the warning loops go quiet. Not on the
// title or end screens (nothing to pause), nor once the fight has been won or
// lost, nor in a dev/shots showcase.
function autoPause(): void {
  if (showcase || menus.state !== 'playing') return;
  if (state.encounter.status === 'victory' || state.encounter.status === 'defeat') return;
  menus.pause();
  // a hidden tab draws no frames, so hold sound and comms here rather than in the next frame
  sfx.setPaused(true);
  feed.setPaused(true);
}
window.addEventListener('blur', autoPause);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) autoPause();
});
// Audio only starts on the player's first click or key press (no AudioContext before it).
menus.onFirstGesture(() => sfx.unlock());
// The sim does not run behind the title screen; a dev/shots showcase skips the title,
// once the replica model's load is over.
if (showcase) void view.replicaReady.then(() => menus.start());

// Layout of the UI around the view. Wide screens (room beside the 16:9 view) get the
// comms feed in the left panel; otherwise it is a corner overlay and the stats go
// into the pause menu.
const WIDE_SIDE_PX = 230;
let lastLayout = '';
let wideNow = true;
function layoutUi(): void {
  const r = view.viewRect();
  const c = app!.getBoundingClientRect();
  const key = [r.left, r.top, r.width, r.height, c.left, c.top].join();
  if (key === lastLayout) return;
  lastLayout = key;
  const wide = r.left - c.left >= WIDE_SIDE_PX;
  wideNow = wide;
  const ui = Math.min(1.3, Math.max(0.85, r.height / 900));
  app!.style.setProperty('--ui', String(ui));
  // where the view starts, so the debug panel can sit clear of the HUD's top row
  app!.style.setProperty('--view-top', `${r.top - c.top}px`);
  // wide screens: the debug panel keeps clear of the right-hand side panel (which shows its content then)
  app!.style.setProperty('--debug-right', `${wide ? Math.max(0, c.right - r.right) : 0}px`);
  Object.assign(hud.el.style, { left: `${r.left - c.left}px`, top: `${r.top - c.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  left!.dataset.wide = String(wide);
  right!.dataset.wide = String(wide);
  if (wide) {
    feed.setMode('panel');
    panels.commsHost.append(feed.el);
  } else {
    feed.setMode('overlay');
    overlayHost.append(feed.el);
    const m = 14 * ui;
    Object.assign(overlayHost.style, {
      left: `${r.left - c.left + m}px`,
      bottom: `${c.bottom - r.bottom + m}px`,
      width: `${Math.min(380 * ui, r.width * 0.46)}px`,
      maxHeight: `${r.height * 0.4}px`,
    });
  }
  menus.setStats(stats(), !wide);
  menus.layout(r, c);
}

// Events from every step since the last frame, handed to render once.
let pending: GameEvent[] = showcase ? [...showcase.initialEvents] : [];
let lastFrameAt = performance.now();
startLoop(
  (dt) => {
    if (frozen || menus.blocking) return;
    // input.frame() is called exactly once per sim step, so each press is used once
    const frame = input.frame();
    const events = step(state, frame, dt, content);
    pending.push(...events);
    if (state.encounter.status !== 'victory' && state.encounter.status !== 'defeat') run.time += 1 / 60;
    if (!said.move && (frame.move.x !== 0 || frame.move.z !== 0)) {
      said.move = true;
      say('firstMove');
    }
    watchEvents(events);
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
    const now = performance.now();
    debug.frame(now - lastFrameAt);
    lastFrameAt = now;
    debug.update();
    const events = pending;
    pending = [];
    // the pause menu suspends sound (loops included); the end screens keep their sting
    sfx.setPaused(menus.state === 'paused');
    // comms lines wait too, so a line never runs out unread behind the pause menu
    feed.setPaused(menus.state === 'paused');
    // the between-wave settle drops tiers quietly (the HUD still updates)
    sfx.handle(events, state.encounter.status === 'intro' || state.encounter.status === 'cleared');
    layoutUi();
    hud.update(state, content);
    panels.update(stats(), getSave().best);
    if (menus.blocking) {
      // title or pause: the scene holds still, effects included
      holdFxAt ??= view.fxTime();
      view.render(state, 0.999999, [], { holdFxAt });
      if (menus.state === 'paused') menus.setStats(stats(), !wideNow);
      return;
    }
    if (!frozen) holdFxAt = undefined;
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

/**
 * Turns what just happened (a step's events, or the debug panel's) into crew
 * lines, and keeps the run stats, best results and end screens in step.
 */
function watchEvents(events: GameEvent[]): void {
  // first jammer on the floor: its lines, then the phase step hint right behind them
  // (encounter 3 brings the first jammer).
  const jammerSeen = state.enemies.some((e) => e.kind === 'jammer' && e.state !== 'dead');
  const cleared = events.some((e) => e.type === 'victory');
  for (const e of events) {
    switch (e.type) {
      case 'enemyDied':
        run.kills += 1;
        break;
      case 'telegraph':
        say('firstTelegraph');
        break;
      case 'phaseDenied':
        // the line is about the link not being deep enough; a wall in the way gets only the "no" cue
        if (!e.blocked) say('firstPhaseDenied');
        break;
      case 'pullAwayStart':
        say('pullAwayStart');
        break;
      // the link crew lines: each says its lines once per session (the director remembers)
      case 'tierUp':
        say(e.tier === 1 ? 'firstTierUp' : e.tier === 2 ? 'firstDeep' : 'firstResonant');
        break;
      case 'closeDodge':
        say('firstCloseDodge');
        break;
      case 'relicGuard':
        say('firstRelicGuard');
        break;
      case 'relicCounter':
        say('firstRelicCounter');
        break;
      case 'encounterCleared':
        hud.waveCleared(state);
        if (!cleared) say('waveCleared');
        break;
      case 'victory':
        say('victory');
        // runs helped by the debug panel (god mode, spawns, jumps...) don't count as clears
        if (!run.assisted && !showcase) recordWin(run.time);
        menus.end('victory', stats());
        break;
      case 'defeat':
        say('defeat');
        menus.end('defeat', stats());
        break;
      default:
        break;
    }
  }
  if (jammerSeen && !said.jammer) jammerLines();
  // a jammer's field is hauling you out of Deep (once)
  if (!said.pulled && state.link.tier >= 2) {
    const jam = content.enemies.kinds.jammer.jam;
    const p = state.player.pos;
    if (jam && state.enemies.some((j) => j.kind === 'jammer' && j.state !== 'dead' && j.state !== 'spawning' && Math.hypot(p.x - j.pos.x, p.z - j.pos.z) <= jam.radius)) {
      said.pulled = true;
      say('jammerPullingOut');
    }
  }
}

function jammerLines(): void {
  said.jammer = true;
  say('firstJammer');
  say('phaseHint');
}
