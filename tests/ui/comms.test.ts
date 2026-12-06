import { describe, it, expect, vi, afterEach } from 'vitest';
import { loadContent, COMMS_TRIGGERS } from '../../src/content/index';
import { createCommsDirector, createHoldTimer, lineDuration } from '../../src/ui/comms';

const content = loadContent();

describe('comms content', () => {
  it('has at least one line for every trigger', () => {
    for (const t of COMMS_TRIGGERS) expect(content.comms.lines.some((l) => l.trigger === t)).toBe(true);
  });
  it('names the file and field when a line is broken', () => {
    const raw = JSON.parse(JSON.stringify(content.comms)) as { lines: { trigger: string }[] };
    raw.lines[0].trigger = 'nope';
    expect(() => loadContent({ comms: raw })).toThrow(/comms\.json.*lines\.0\.trigger/);
  });
});

describe('comms director', () => {
  it('says every line of a trigger once, then nothing', () => {
    const d = createCommsDirector(content.comms);
    const first = d.fire('firstTelegraph');
    expect(first.length).toBe(content.comms.lines.filter((l) => l.trigger === 'firstTelegraph').length);
    expect(d.fire('firstTelegraph')).toEqual([]);
  });
  it('waveCleared uses the lines one at a time, in order, until used up', () => {
    const d = createCommsDirector(content.comms);
    const all = content.comms.lines.filter((l) => l.trigger === 'waveCleared');
    for (const l of all) expect(d.fire('waveCleared').map((x) => x.id)).toEqual([l.id]);
    expect(d.fire('waveCleared')).toEqual([]);
  });
  it('lines wait less when others are queued behind', () => {
    expect(lineDuration('x'.repeat(60), 2)).toBeLessThan(lineDuration('x'.repeat(60), 0));
  });
});

describe('hold timer (comms lines wait while the game is paused)', () => {
  afterEach(() => vi.useRealTimers());

  it('fires once after its time when never held', () => {
    vi.useFakeTimers();
    const t = createHoldTimer();
    const fn = vi.fn();
    t.start(1000, fn);
    expect(t.pending).toBe(true);
    vi.advanceTimersByTime(999);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(t.pending).toBe(false);
  });

  it('does not count down while held, and carries on with the time left', () => {
    vi.useFakeTimers();
    const t = createHoldTimer();
    const fn = vi.fn();
    t.start(1000, fn);
    vi.advanceTimersByTime(400);
    t.setHeld(true);
    vi.advanceTimersByTime(60_000); // a long pause
    expect(fn).not.toHaveBeenCalled();
    expect(t.pending).toBe(true);
    t.setHeld(false);
    vi.advanceTimersByTime(599);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('a timer started while held waits for the release; cancel stops it for good', () => {
    vi.useFakeTimers();
    const t = createHoldTimer();
    const fn = vi.fn();
    t.setHeld(true);
    t.start(300, fn);
    vi.advanceTimersByTime(5000);
    expect(fn).not.toHaveBeenCalled();
    t.setHeld(false);
    vi.advanceTimersByTime(300);
    expect(fn).toHaveBeenCalledTimes(1);
    t.start(300, fn);
    t.cancel();
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(t.pending).toBe(false);
  });
});

describe('link lines', () => {
  it('say each new link trigger once, and never talk about locked specials or sloppy controls', () => {
    const d = createCommsDirector(content.comms);
    for (const t of ['firstTierUp', 'firstDeep', 'firstResonant', 'firstCloseDodge', 'firstRelicGuard', 'firstRelicCounter', 'jammerPullingOut'] as const) {
      expect(d.fire(t).length).toBeGreaterThan(0);
      expect(d.fire(t)).toEqual([]);
    }
    for (const l of content.comms.lines) expect(l.text).not.toMatch(/lock|sloppy|fuzz|drift/i);
  });
});
