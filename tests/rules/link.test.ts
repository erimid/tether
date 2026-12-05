import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';
import { createState, step } from '../../src/rules/step';
import {
  updateLink,
  trySpendLink,
  jamAt,
  startPullAway,
  controlModifiers,
} from '../../src/rules/link';
import type { GameEvent, GameState, InputFrame } from '../../src/rules/types';

const content = loadContent();
const DT = 1 / 60;

function fresh(value?: number): GameState {
  const s = createState(content);
  if (value !== undefined) s.link.value = value;
  return s;
}

/** Runs updateLink for `seconds` and returns every event, advancing s.time like step() does. */
function run(s: GameState, seconds: number, each?: (s: GameState) => void): GameEvent[] {
  const events: GameEvent[] = [];
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    s.time += DT;
    each?.(s);
    events.push(...updateLink(s, DT, content));
  }
  return events;
}

const count = (events: GameEvent[], type: GameEvent['type']) => events.filter((e) => e.type === type).length;

describe('link content', () => {
  it('link.json has the starting values', () => {
    expect(content.link).toEqual({
      max: 100,
      regen: 6,
      low: { threshold: 25, restoreAt: 35 },
      pullAway: { drainPerSec: 8, duration: 10 },
      penalties: { drift: { inputLag: 0.08, wobble: 0.15, wobbleHz: 0.25 } },
    });
  });

  it('createState starts the link full, from link.json', () => {
    const s = createState(content);
    expect(s.link).toEqual({ value: 100, max: 100, pullAway: 0, low: false });
    const link = { ...JSON.parse(JSON.stringify(content.link)), max: 60 };
    expect(createState(loadContent({ link })).link.max).toBe(60);
  });

  it('loadContent names link.json and the missing field', () => {
    const link = JSON.parse(JSON.stringify(content.link)) as { pullAway: Record<string, unknown> };
    delete link.pullAway.drainPerSec;
    expect(() => loadContent({ link })).toThrow(/link\.json.*pullAway\.drainPerSec/);
  });

  it('loadContent rejects a restore level below the low threshold', () => {
    const link = JSON.parse(JSON.stringify(content.link)) as { low: { restoreAt: number } };
    link.low.restoreAt = 10;
    expect(() => loadContent({ link })).toThrow(/link\.json.*low\.restoreAt/);
  });
});

describe('link meter', () => {
  it('regenerates to max and no further', () => {
    const s = fresh(50);
    run(s, 1);
    expect(s.link.value).toBeCloseTo(56, 6);
    run(s, 20);
    expect(s.link.value).toBe(100);
  });

  it('spend fails without enough link and leaves value unchanged', () => {
    const s = fresh(10);
    expect(trySpendLink(s, 15)).toBe(false);
    expect(s.link.value).toBe(10);
    expect(trySpendLink(s, 10)).toBe(true);
    expect(s.link.value).toBe(0);
    expect(trySpendLink(s, 0.01)).toBe(false);
    expect(s.link.value).toBe(0);
  });

  it('spamming spends never drives link negative', () => {
    const s = fresh(50);
    let ok = 0;
    for (let i = 0; i < 100; i++) if (trySpendLink(s, 20)) ok++;
    expect(ok).toBe(2);
    expect(s.link.value).toBe(10);
  });

  it('never negative under heavy jam', () => {
    const s = fresh(30);
    s.player.pos = { x: 8, z: 6 };
    run(s, 5, (st) => {
      jamAt(st, { x: 8, z: 6 }, 3, 1000, DT);
      jamAt(st, { x: 9, z: 6 }, 3, 1000, DT);
      expect(st.link.value).toBeGreaterThanOrEqual(0);
    });
    expect(s.link.value).toBeGreaterThanOrEqual(0);
    expect(s.link.value).toBeLessThan(1); // regen can't outpace the jam
  });

  it('jam only drains when the player is inside the radius', () => {
    const s = fresh(80);
    s.player.pos = { x: 8, z: 6 };
    jamAt(s, { x: 12, z: 6 }, 3, 10, 1);
    expect(s.link.value).toBe(80);
    jamAt(s, { x: 10, z: 6 }, 3, 10, 0.5);
    expect(s.link.value).toBe(75);
  });

  it('emits linkLow once when crossing 25 and linkRestored at 35', () => {
    const s = fresh(26);
    // drain slowly below 25: linkLow exactly once
    let events = run(s, 2, (st) => jamAt(st, st.player.pos, 1, 10, DT));
    expect(count(events, 'linkLow')).toBe(1);
    expect(s.link.low).toBe(true);
    // regen back up past 25 but not 35: still low, no restore yet
    s.link.value = 30;
    events = run(s, 0.5);
    expect(count(events, 'linkRestored')).toBe(0);
    expect(count(events, 'linkLow')).toBe(0);
    expect(s.link.low).toBe(true);
    // regen past 35: restored exactly once
    events = run(s, 3);
    expect(count(events, 'linkRestored')).toBe(1);
    expect(s.link.low).toBe(false);
    expect(s.link.value).toBeGreaterThanOrEqual(35);
  });

  it('a heavy drop past 25 in one step still emits a single linkLow', () => {
    const s = fresh(100);
    trySpendLink(s, 90);
    const events = run(s, 0.5);
    expect(events).toEqual([{ type: 'linkLow' }]);
  });
});

describe('pull-away', () => {
  it('pull-away drains 8/s, pauses regen, ends after 10s with pullAwayEnd', () => {
    const s = fresh(100);
    const start = startPullAway(s, content.link.pullAway.duration);
    expect(start).toEqual([{ type: 'pullAwayStart' }]);
    expect(s.link.pullAway).toBe(10);

    let events = run(s, 5);
    expect(s.link.value).toBeCloseTo(60, 6); // 8/s, no regen
    expect(count(events, 'pullAwayEnd')).toBe(0);

    events = run(s, 5);
    expect(s.link.value).toBeCloseTo(20, 6);
    expect(s.link.pullAway).toBe(0);
    expect(count(events, 'pullAwayEnd')).toBe(1);
    expect(count(events, 'linkLow')).toBe(1); // dropped under 25 near the end

    events = run(s, 1); // regen is back
    expect(s.link.value).toBeCloseTo(26, 6);
    expect(count(events, 'pullAwayEnd')).toBe(0);
  });

  it('pull-away never drives link negative', () => {
    const s = fresh(5);
    startPullAway(s, 10);
    run(s, 10, (st) => expect(st.link.value).toBeGreaterThanOrEqual(0));
    expect(s.link.value).toBe(0);
  });

  it('starting a pull-away while one is running restarts the timer without a second start event', () => {
    const s = fresh(100);
    startPullAway(s, 10);
    run(s, 4);
    expect(startPullAway(s, 10)).toEqual([]);
    expect(s.link.pullAway).toBe(10);
  });

  it('runs through step()', () => {
    const s = fresh(100);
    startPullAway(s, 1);
    const input: InputFrame = { move: { x: 0, z: 0 }, aim: { x: 9, z: 6 }, attack: false, dash: false, phase: false };
    const events: GameEvent[] = [];
    for (let i = 0; i < 60; i++) events.push(...step(s, input, DT, content));
    expect(s.link.value).toBeCloseTo(92, 6);
    expect(count(events, 'pullAwayEnd')).toBe(1);
  });
});

describe('controlModifiers per mode', () => {
  function lowState(mode: GameState['settings']['penalty'], value = 10): GameState {
    const s = fresh(value);
    s.settings.penalty = mode;
    run(s, DT); // let updateLink notice the low link
    return s;
  }

  it('no penalties when the link is not low, in every mode', () => {
    for (const mode of ['drift', 'lockSpecials', 'fuzz'] as const) {
      const s = fresh(80);
      s.settings.penalty = mode;
      s.time = 3.7;
      expect(controlModifiers(s)).toEqual({ inputLag: 0, drift: { x: 0, z: 0 }, specialsLocked: false, fuzz: 0 });
    }
  });

  it('specials are locked whenever the link is low, in all three modes', () => {
    for (const mode of ['drift', 'lockSpecials', 'fuzz'] as const) {
      expect(controlModifiers(lowState(mode)).specialsLocked).toBe(true);
    }
  });

  it('lockSpecials mode gives inputLag 0, drift zero and fuzz 0', () => {
    const s = lowState('lockSpecials');
    for (const t of [0.3, 1.1, 2.9]) {
      s.time = t;
      expect(controlModifiers(s)).toEqual({ inputLag: 0, drift: { x: 0, z: 0 }, specialsLocked: true, fuzz: 0 });
    }
  });

  it('drift mode gives inputLag 0.08 when low and 0 when not low', () => {
    const s = lowState('drift');
    expect(controlModifiers(s).inputLag).toBe(0.08);
    expect(controlModifiers(s).fuzz).toBe(0);
    s.link.value = 100;
    run(s, DT);
    expect(controlModifiers(s).inputLag).toBe(0);
  });

  it('drift mode wobble is slow, bounded by 0.15 and deterministic in time', () => {
    const s = lowState('drift');
    const seen: { x: number; z: number }[] = [];
    for (let i = 0; i < 400; i++) {
      s.time = i * 0.05;
      const d = controlModifiers(s).drift;
      expect(Math.hypot(d.x, d.z)).toBeLessThanOrEqual(0.15 + 1e-9);
      seen.push(d);
    }
    // it actually moves
    expect(seen.some((d) => Math.hypot(d.x, d.z) > 0.05)).toBe(true);
    expect(new Set(seen.map((d) => d.x.toFixed(4))).size).toBeGreaterThan(10);
    // same time, same wobble
    s.time = 1.234;
    const a = controlModifiers(s).drift;
    const b = controlModifiers(s).drift;
    expect(a).toEqual(b);
    // slow: barely changes within one 60 Hz step
    s.time = 1.234 + DT;
    const c2 = controlModifiers(s).drift;
    expect(Math.hypot(c2.x - a.x, c2.z - a.z)).toBeLessThan(0.01);
  });

  it('fuzz mode sets fuzz 0-1, larger the lower the link, with no lag or drift', () => {
    const at = (v: number) => {
      const s = lowState('fuzz', v);
      return controlModifiers(s);
    };
    const m20 = at(20);
    const m5 = at(5);
    const m0 = at(0);
    expect(m20.inputLag).toBe(0);
    expect(m20.drift).toEqual({ x: 0, z: 0 });
    expect(m20.fuzz).toBeGreaterThan(0);
    expect(m5.fuzz).toBeGreaterThan(m20.fuzz);
    expect(m0.fuzz).toBeGreaterThan(m5.fuzz);
    expect(m0.fuzz).toBeLessThanOrEqual(1);
    for (const m of [m20, m5, m0]) expect(m.fuzz).toBeGreaterThanOrEqual(0);
  });

  it('fuzz stays within 0-1 while recovering between 25 and 35', () => {
    const s = lowState('fuzz', 10);
    s.link.value = 34;
    const m = controlModifiers(s);
    expect(s.link.low).toBe(true);
    expect(m.fuzz).toBeGreaterThanOrEqual(0);
    expect(m.fuzz).toBeLessThanOrEqual(1);
  });
});
