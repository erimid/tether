// Keyboard and mouse to InputFrame. Not a rule module: it touches the DOM, and
// the rules only ever see the InputFrame it produces.
//
// Controls: WASD or the arrow keys move; the mouse aims (its screen position is
// projected onto the floor every step); left click attacks (held = keep the
// combo going); Space or Shift dashes; E or right click phase-steps.
//
// Button semantics (agreed with the rules, Task 4):
// - `attack` is true on every step the button is held. A click that goes down
//   and up between two steps still counts for one step.
// - `dash` and `phase` are true on exactly one step per press: a press is held
//   until the next sim step consumes it, so it is neither lost when a display
//   frame runs 0 steps nor repeated when it runs several.
//
// Movement is camera-relative: W moves "up the screen", D "right on screen".
// The screen axes are measured through `toWorld` itself (the floor points under
// two screen offsets), so they follow whatever camera the renderer uses. For
// the current isometric camera that gives up = world (-1, -1)/√2 and
// right = world (1, -1)/√2.
//
// Low link (controlModifiers): `inputLag` delays the whole frame (buffered per
// step), and `drift` is added to `move` (then clamped to length 1).
import type { InputFrame, Vec2 } from '../rules/types';
import type { ControlModifiers } from '../rules/link';
import { STEP } from '../loop';

/**
 * Projects a screen point onto the floor. `screen` is in client px with
 * x = clientX and z = clientY (Vec2's second axis is called z). Returns the
 * floor point in rule coordinates, or null if there is none (no WebGL).
 */
export type ToWorld = (screen: Vec2) => Vec2 | null;

export interface InputOptions {
  /** Aim used before the mouse has moved (or when it can't be projected): normally a point ahead of the player. */
  fallbackAim?: () => Vec2;
  /** Seconds per sim step; frame() is called once per step. Default: the loop's STEP (1/60). */
  stepSeconds?: number;
  /** Where keyboard, mouse-up, mouse-move and blur are listened for. Default: window. */
  win?: EventTarget;
  /** Where visibilitychange is listened for, and whose `hidden` is read. Default: document. */
  doc?: EventTarget & { hidden?: boolean };
}

export interface Input {
  /** Builds the InputFrame for the next sim step. Call exactly once per step. */
  frame(mods: ControlModifiers): InputFrame;
  /** Drops presses made while the sim was not running (pause, title) so they don't fire on resume. Held keys stay held. */
  discardPresses(): void;
  dispose(): void;
}

/** One step's raw input, before lag and drift. */
interface Raw {
  move: Vec2;
  aim: Vec2 | null;
  /** attack button held at sample time (a level: fine to deliver again) */
  attackHeld: boolean;
  /** attack button went down since the previous sample (a one-shot, like dash) */
  attackClick: boolean;
  dash: boolean;
  phase: boolean;
}

const MOVE_KEYS: Record<string, [number, number]> = {
  // [screen right, screen up]
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};
const DASH_KEYS = new Set(['Space', 'ShiftLeft', 'ShiftRight']);
const PHASE_KEYS = new Set(['KeyE']);
/** Keys whose browser default (page scroll) we block. */
const NO_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** Fallback screen axes on the floor, for the isometric camera, when toWorld can't measure them. */
const ISO_UP: Vec2 = { x: -Math.SQRT1_2, z: -Math.SQRT1_2 };
const ISO_RIGHT: Vec2 = { x: Math.SQRT1_2, z: -Math.SQRT1_2 };
const IDLE: Raw = { move: { x: 0, z: 0 }, aim: null, attackHeld: false, attackClick: false, dash: false, phase: false };
/** How many steps of history to keep (well over any lag we use). */
const MAX_BUFFER = 120;

function unit(v: Vec2): Vec2 | null {
  const l = Math.hypot(v.x, v.z);
  return l > 1e-9 ? { x: v.x / l, z: v.z / l } : null;
}

/** True when keys typed into this element belong to it (a text field), not the game. */
function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.isContentEditable === true || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

/** True when the key event came from a focused button. */
function isButton(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && typeof el.tagName === 'string' && el.tagName === 'BUTTON';
}

/** True when a click on this element is meant for UI (a button, link, field), not an attack. */
function isUiControl(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return !!el.closest('button, a, input, textarea, select, label, [data-ui]');
}

export function createInput(el: HTMLElement, toWorld: ToWorld, opts: InputOptions = {}): Input {
  const win: EventTarget = opts.win ?? window;
  const doc: EventTarget & { hidden?: boolean } = opts.doc ?? document;
  const stepSeconds = opts.stepSeconds ?? STEP;

  // live device state
  const held = new Set<string>(); // movement key codes held down
  let attackHeld = false;
  let attackClicked = false; // went down since the last step (catches quick clicks)
  let dashPressed = false; // pressed since the last step, not yet consumed
  let phasePressed = false;
  let mouse: { x: number; y: number } | null = null; // last client position

  // lag buffer: raw frames of past steps, newest last; `stepIndex` counts steps
  let buffer: Raw[] = [];
  let stepIndex = 0;
  let lastDelivered = -1; // step index of the raw frame last delivered

  const clearAll = (): void => {
    held.clear();
    attackHeld = false;
    attackClicked = false;
    dashPressed = false;
    phasePressed = false;
    // drop the history too, so a lagged held key doesn't keep walking after a blur
    buffer = [];
    lastDelivered = stepIndex - 1;
  };

  const onKeyDown = (ev: Event): void => {
    const e = ev as KeyboardEvent;
    if (isTyping(e.target)) return;
    // Space on a focused button presses that button (Restart, Resume...), it must not also dash
    if (isButton(e.target) && (e.code === 'Space' || e.code === 'Enter')) return;
    // leave browser and debug shortcuts (Ctrl+Shift+D, Ctrl+R, ...) alone
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (NO_DEFAULT.has(e.code)) e.preventDefault();
    if (e.code in MOVE_KEYS) held.add(e.code);
    if (e.repeat) return; // auto-repeat is not a new press
    if (DASH_KEYS.has(e.code)) dashPressed = true;
    if (PHASE_KEYS.has(e.code)) phasePressed = true;
  };
  const onKeyUp = (ev: Event): void => {
    held.delete((ev as KeyboardEvent).code);
  };
  const onMouseMove = (ev: Event): void => {
    const e = ev as MouseEvent;
    mouse = { x: e.clientX, y: e.clientY };
  };
  const onMouseDown = (ev: Event): void => {
    const e = ev as MouseEvent;
    if (isUiControl(e.target)) return;
    mouse = { x: e.clientX, y: e.clientY };
    if (e.button === 0) {
      attackHeld = true;
      attackClicked = true;
    } else if (e.button === 2) {
      phasePressed = true;
    }
  };
  const onMouseUp = (ev: Event): void => {
    if ((ev as MouseEvent).button === 0) attackHeld = false;
  };
  const onContextMenu = (ev: Event): void => {
    ev.preventDefault();
  };
  const onVisibility = (): void => {
    if (doc.hidden) clearAll();
  };

  win.addEventListener('keydown', onKeyDown);
  win.addEventListener('keyup', onKeyUp);
  win.addEventListener('mousemove', onMouseMove);
  win.addEventListener('mouseup', onMouseUp);
  win.addEventListener('blur', clearAll);
  el.addEventListener('mousedown', onMouseDown);
  el.addEventListener('contextmenu', onContextMenu);
  doc.addEventListener('visibilitychange', onVisibility);

  /** Floor directions of "up the screen" and "right on screen", measured through toWorld. */
  const screenAxes = (): { up: Vec2; right: Vec2 } => {
    const r = el.getBoundingClientRect();
    const c = { x: r.left + r.width / 2, z: r.top + r.height / 2 };
    const o = toWorld(c);
    const u = toWorld({ x: c.x, z: c.z - 100 });
    const ri = toWorld({ x: c.x + 100, z: c.z });
    const up = o && u ? unit({ x: u.x - o.x, z: u.z - o.z }) : null;
    const right = o && ri ? unit({ x: ri.x - o.x, z: ri.z - o.z }) : null;
    return { up: up ?? ISO_UP, right: right ?? ISO_RIGHT };
  };

  /** Samples the devices into one raw frame and consumes the one-shot presses. */
  const sample = (): Raw => {
    let sx = 0;
    let sy = 0;
    for (const code of held) {
      sx += MOVE_KEYS[code][0];
      sy += MOVE_KEYS[code][1];
    }
    // the same direction from WASD and an arrow key must not add up
    sx = Math.sign(sx);
    sy = Math.sign(sy);
    let move: Vec2 = { x: 0, z: 0 };
    if (sx !== 0 || sy !== 0) {
      const { up, right } = screenAxes();
      move = unit({ x: sx * right.x + sy * up.x, z: sx * right.z + sy * up.z }) ?? move;
    }
    const raw: Raw = {
      move,
      aim: mouse ? toWorld({ x: mouse.x, z: mouse.y }) : null,
      attackHeld,
      attackClick: attackClicked,
      dash: dashPressed,
      phase: phasePressed,
    };
    attackClicked = false;
    dashPressed = false;
    phasePressed = false;
    return raw;
  };

  const fallback = (): Vec2 => opts.fallbackAim?.() ?? { x: 0, z: 0 };

  return {
    frame(mods) {
      buffer.push(sample());
      if (buffer.length > MAX_BUFFER) buffer.shift();
      const now = stepIndex++;
      const oldest = now - buffer.length + 1;

      const lagSteps = Math.min(MAX_BUFFER - 1, Math.max(0, Math.round(mods.inputLag / stepSeconds)));
      const target = now - lagSteps;
      // no history that far back yet (start, or just after a blur): stand still
      const raw = target >= oldest ? buffer[target - oldest] : IDLE;

      // One-shot presses (dash, phase, attack clicks) from every step not yet delivered,
      // up to the target, are delivered now: when the lag shrinks, steps are
      // skipped but their presses are not lost; when it grows, the target falls
      // behind what was already delivered and nothing is repeated.
      let dash = false;
      let phase = false;
      let attack = raw.attackHeld;
      for (let i = Math.max(lastDelivered + 1, oldest); i <= target; i++) {
        const r = buffer[i - oldest];
        dash ||= r.dash;
        phase ||= r.phase;
        attack ||= r.attackClick;
      }
      lastDelivered = Math.max(lastDelivered, target);

      let move = { x: raw.move.x + mods.drift.x, z: raw.move.z + mods.drift.z };
      const l = Math.hypot(move.x, move.z);
      if (l > 1) move = { x: move.x / l, z: move.z / l };

      return { move, aim: raw.aim ?? fallback(), attack, dash, phase };
    },
    discardPresses() {
      attackClicked = false;
      dashPressed = false;
      phasePressed = false;
    },
    dispose() {
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('mousemove', onMouseMove);
      win.removeEventListener('mouseup', onMouseUp);
      win.removeEventListener('blur', clearAll);
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('contextmenu', onContextMenu);
      doc.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
