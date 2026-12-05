import { describe, it, expect, beforeEach } from 'vitest';
import { createInput, type Input } from '../../src/input/input';
import type { ControlModifiers } from '../../src/rules/link';
import type { Vec2 } from '../../src/rules/types';

// Fake window/document/element: plain EventTargets, events are plain Events
// with the KeyboardEvent / MouseEvent fields the input reads.
const NONE: ControlModifiers = { inputLag: 0, drift: { x: 0, z: 0 }, specialsLocked: false, fuzz: 0 };
const STEP = 1 / 60;

/** An isometric-ish projection: screen right -> world (1,-1), screen down -> world (1,1). */
const toWorld = (p: Vec2): Vec2 => ({ x: (p.x + p.z) / 100, z: (p.z - p.x) / 100 });

let win: EventTarget;
let doc: EventTarget & { hidden?: boolean };
let el: EventTarget & { getBoundingClientRect(): DOMRect };
let input: Input;

const key = (type: 'keydown' | 'keyup', code: string, extra: Record<string, unknown> = {}): void => {
  win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...extra }));
};
const mouse = (target: EventTarget, type: string, button: number, x = 0, y = 0): Event => {
  const e = Object.assign(new Event(type, { cancelable: true }), { button, clientX: x, clientY: y });
  target.dispatchEvent(e);
  return e;
};

beforeEach(() => {
  win = new EventTarget();
  doc = Object.assign(new EventTarget(), { hidden: false });
  el = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 450 }) as DOMRect });
  input?.dispose();
  input = createInput(el as unknown as HTMLElement, toWorld, { win, doc, stepSeconds: STEP, fallbackAim: () => ({ x: 7, z: 7 }) });
});

describe('input', () => {
  it('W moves up the screen, camera-relative, at unit length', () => {
    key('keydown', 'KeyW');
    const m = input.frame(NONE).move;
    // screen up is world (-1,-1)/√2 for this projection
    expect(m.x).toBeCloseTo(-Math.SQRT1_2);
    expect(m.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('diagonals are normalised and opposite keys cancel', () => {
    key('keydown', 'KeyW');
    key('keydown', 'KeyD');
    const m = input.frame(NONE).move;
    expect(Math.hypot(m.x, m.z)).toBeCloseTo(1);
    // up + right on screen = world -z
    expect(m.x).toBeCloseTo(0);
    expect(m.z).toBeCloseTo(-1);
    key('keydown', 'KeyS');
    key('keydown', 'KeyA');
    expect(input.frame(NONE).move).toEqual({ x: 0, z: 0 });
  });

  it('dash and phase are true on exactly one step per press', () => {
    key('keydown', 'Space');
    key('keydown', 'KeyE');
    const a = input.frame(NONE);
    expect(a.dash).toBe(true);
    expect(a.phase).toBe(true);
    const b = input.frame(NONE);
    expect(b.dash).toBe(false);
    expect(b.phase).toBe(false);
    // auto-repeat while held is not a new press
    key('keydown', 'Space', { repeat: true });
    expect(input.frame(NONE).dash).toBe(false);
  });

  it('a press waits for the next step when a display frame runs no steps', () => {
    key('keydown', 'ShiftLeft');
    key('keyup', 'ShiftLeft');
    // (no frame() here: zero steps this display frame)
    expect(input.frame(NONE).dash).toBe(true);
    expect(input.frame(NONE).dash).toBe(false);
  });

  it('right click phases; left click held attacks every step; a quick click still counts once', () => {
    expect(mouse(el, 'mousedown', 2).defaultPrevented).toBe(false);
    expect(input.frame(NONE).phase).toBe(true);
    mouse(el, 'mousedown', 0);
    expect(input.frame(NONE).attack).toBe(true);
    expect(input.frame(NONE).attack).toBe(true);
    mouse(win, 'mouseup', 0);
    expect(input.frame(NONE).attack).toBe(false);
    mouse(el, 'mousedown', 0);
    mouse(win, 'mouseup', 0);
    expect(input.frame(NONE).attack).toBe(true);
    expect(input.frame(NONE).attack).toBe(false);
  });

  it('suppresses the context menu on the game element', () => {
    const e = new Event('contextmenu', { cancelable: true });
    el.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });

  it('aims at the mouse projected onto the floor, or the fallback before any mouse move', () => {
    expect(input.frame(NONE).aim).toEqual({ x: 7, z: 7 });
    mouse(win, 'mousemove', 0, 300, 100);
    expect(input.frame(NONE).aim).toEqual(toWorld({ x: 300, z: 100 }));
  });

  it('clears everything on window blur and when the tab is hidden', () => {
    key('keydown', 'KeyW');
    mouse(el, 'mousedown', 0);
    key('keydown', 'Space');
    win.dispatchEvent(new Event('blur'));
    let f = input.frame(NONE);
    expect(f.move).toEqual({ x: 0, z: 0 });
    expect(f.attack || f.dash).toBe(false);

    key('keydown', 'KeyD');
    key('keydown', 'KeyE');
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    f = input.frame(NONE);
    expect(f.move).toEqual({ x: 0, z: 0 });
    expect(f.phase).toBe(false);
  });

  it('ignores shortcuts with Ctrl/Meta/Alt (Ctrl+Shift+D is the debug toggle)', () => {
    key('keydown', 'ShiftLeft', { ctrlKey: true });
    key('keydown', 'KeyD', { ctrlKey: true, shiftKey: true });
    const f = input.frame(NONE);
    expect(f.dash).toBe(false);
    expect(f.move).toEqual({ x: 0, z: 0 });
  });

  it('input lag delivers the frame from inputLag seconds ago, each press once', () => {
    const lag: ControlModifiers = { ...NONE, inputLag: 5 * STEP };
    key('keydown', 'Space');
    key('keydown', 'KeyW');
    const out = Array.from({ length: 8 }, () => input.frame(lag));
    // nothing for 5 steps, then the press on the 6th step, then held move only
    expect(out.map((f) => f.dash)).toEqual([false, false, false, false, false, true, false, false]);
    expect(out.map((f) => f.move.x !== 0)).toEqual([false, false, false, false, false, true, true, true]);
  });

  it('lag switching on does not repeat a delivered press; switching off does not lose one', () => {
    const lag: ControlModifiers = { ...NONE, inputLag: 5 * STEP };
    key('keydown', 'KeyE');
    expect(input.frame(NONE).phase).toBe(true);
    for (let i = 0; i < 8; i++) expect(input.frame(lag).phase).toBe(false);

    key('keydown', 'Space');
    expect(input.frame(lag).dash).toBe(false); // still in the lag
    expect(input.frame(NONE).dash).toBe(true); // lag gone: delivered now, not dropped
    expect(input.frame(NONE).dash).toBe(false);
  });

  it('adds drift to move and clamps the result to length 1', () => {
    const drift: ControlModifiers = { ...NONE, drift: { x: 0.15, z: 0 } };
    expect(input.frame(drift).move).toEqual({ x: 0.15, z: 0 });
    key('keydown', 'KeyD'); // screen right = world (1,-1)/√2
    const m = input.frame(drift).move;
    expect(Math.hypot(m.x, m.z)).toBeCloseTo(1);
    expect(m.x).toBeGreaterThan(Math.SQRT1_2);
  });

  it('stops listening after dispose', () => {
    input.dispose();
    key('keydown', 'Space');
    expect(input.frame(NONE).dash).toBe(false);
  });
});
