import { describe, expect, it } from 'vitest';
import { feelFromEvents, flickerDip, rayLength, Shake, VisualClock } from '../../src/render/feel';
import { loadContent } from '../../src/content/index';
import { createState, step } from '../../src/rules/step';
import { LEGACY_SETTINGS_KEY, loadSave, SAVE_KEY, writeSave, defaultSave } from '../../src/save/save';
import type { GameEvent } from '../../src/rules/types';

const c = loadContent();
const fx = c.fx;

describe('hit-stop (VisualClock)', () => {
  it('stands still for the hit-stop, then passes on the rest of the frame', () => {
    const clock = new VisualClock();
    clock.hitStop(0.06);
    expect(clock.tick(0.016)).toBe(0);
    expect(clock.frozen).toBe(true);
    expect(clock.tick(0.016)).toBe(0);
    expect(clock.tick(0.016)).toBe(0);
    // 0.048 served, 0.012 left: this frame runs for the other 0.004
    expect(clock.tick(0.016)).toBeCloseTo(0.004, 6);
    expect(clock.frozen).toBe(false);
    expect(clock.tick(0.016)).toBeCloseTo(0.016, 6);
  });

  it("freezes don't add up: the longer one wins", () => {
    const clock = new VisualClock();
    clock.hitStop(0.06);
    clock.hitStop(0.11);
    clock.hitStop(0.06);
    expect(clock.stop).toBeCloseTo(0.11, 6);
  });

  it('never runs past holdAt, and clamps a long frame', () => {
    const clock = new VisualClock();
    expect(clock.tick(5)).toBeCloseTo(0.05, 6);
    expect(clock.tick(0.03, 0.06)).toBeCloseTo(0.01, 6);
    expect(clock.tick(0.03, 0.06)).toBe(0);
    expect(clock.time).toBeCloseTo(0.06, 6);
  });

  it('is visual only: the rules advance the same with or without a hit-stop running', () => {
    const run = (withStop: boolean) => {
      const s = createState(c);
      const clock = new VisualClock();
      const input = { move: { x: 1, z: 0 }, aim: { x: 9, z: 6 }, attack: false, dash: false, phase: false };
      for (let i = 0; i < 30; i++) {
        if (withStop) clock.hitStop(fx.hitStop.heavy);
        step(s, input, 1 / 60, c);
        clock.tick(1 / 60);
      }
      return s;
    };
    expect(run(true)).toEqual(run(false));
  });
});

describe('feelFromEvents', () => {
  const hit: GameEvent = { type: 'hit', targetId: 1, damage: 10, pos: { x: 0, z: 0 } };
  it('normal hits stop for hitStop.hit, combo hit 3 for hitStop.heavy', () => {
    const carry = { heavy: false };
    expect(feelFromEvents([{ type: 'swing', step: 1 }, hit], carry, fx).hitStop).toBe(fx.hitStop.hit);
    expect(feelFromEvents([{ type: 'swing', step: 3 }, hit, hit], carry, fx).hitStop).toBe(fx.hitStop.heavy);
    expect(feelFromEvents([{ type: 'swing', step: 1 }], carry, fx).hitStop).toBe(0);
  });
  it('the shipped values are 60 ms and 110 ms', () => {
    expect(fx.hitStop.hit).toBeCloseTo(0.06);
    expect(fx.hitStop.heavy).toBeCloseTo(0.11);
  });
  it('kills and phase-step hits are heavy', () => {
    const died: GameEvent = { type: 'enemyDied', id: 1, kind: 'rusher', pos: { x: 0, z: 0 } };
    expect(feelFromEvents([{ type: 'swing', step: 1 }, hit, died], { heavy: false }, fx).hitStop).toBe(fx.hitStop.heavy);
    expect(feelFromEvents([{ type: 'phase', from: { x: 0, z: 0 }, to: { x: 1, z: 0 } }, hit], { heavy: false }, fx).hitStop).toBe(fx.hitStop.heavy);
  });
  it('remembers the swing across frames, and several hits do not add up', () => {
    const carry = { heavy: false };
    feelFromEvents([{ type: 'swing', step: 3 }], carry, fx);
    const f = feelFromEvents([hit, hit, hit], carry, fx);
    expect(f.hitStop).toBe(fx.hitStop.heavy);
    expect(f.trauma).toBe(fx.shake.heavy);
  });
  it('being hurt shakes but does not stop', () => {
    const f = feelFromEvents([{ type: 'playerHurt', damage: 5 }], { heavy: false }, fx);
    expect(f).toEqual({ hitStop: 0, trauma: fx.shake.hurt, hurt: true, dodge: false, worldHold: 0 });
  });
  it("the relic's counter-strike never borrows the player's hit-stop or shake", () => {
    const relicHit: GameEvent = { ...hit, relic: true };
    const relicKill: GameEvent = { type: 'enemyDied', id: 1, kind: 'rusher', pos: { x: 0, z: 0 }, relic: true };
    const counter: GameEvent = { type: 'relicCounter', targetId: 1, from: { x: 0, z: 0 }, to: { x: 1, z: 0 } };
    // even right after the player's heavy swing
    const carry = { heavy: true };
    expect(feelFromEvents([relicHit, relicKill], carry, fx)).toEqual({ hitStop: 0, trauma: 0, hurt: false, dodge: false, worldHold: 0 });
    const f = feelFromEvents([counter, relicHit, relicKill], carry, fx);
    expect(f.hitStop).toBe(0);
    expect(f.trauma).toBe(fx.relic.counter.shake);
    expect(carry.heavy).toBe(true);
    // the player's own hit in the same frame still gets its stop
    expect(feelFromEvents([counter, relicHit, hit], { heavy: false }, fx).hitStop).toBe(fx.hitStop.hit);
  });
  it('a relic guard knocks the view a little, with no stop and no hurt flash', () => {
    const f = feelFromEvents([{ type: 'relicGuard', pos: { x: 0, z: 0 }, from: { x: 1, z: 0 } }], { heavy: false }, fx);
    expect(f).toEqual({ hitStop: 0, trauma: fx.relic.guard.shake, hurt: false, dodge: false, worldHold: 0 });
  });
  it('a close dodge holds the world for a blink, with no hit-stop (the replica is never frozen) and no shake', () => {
    const f = feelFromEvents([{ type: 'closeDodge', pos: { x: 0, z: 0 } }], { heavy: false }, fx);
    expect(f).toEqual({ hitStop: 0, trauma: 0, hurt: false, dodge: true, worldHold: fx.closeDodge.hold });
    expect(fx.closeDodge.hold).toBeLessThanOrEqual(0.12);
  });
});

describe('screen shake', () => {
  it('never moves the view further than maxOffset, however much is piled on', () => {
    const shake = new Shake(fx.shake);
    for (let i = 0; i < 50; i++) shake.add(1);
    expect(shake.trauma).toBe(1);
    let max = 0;
    for (let i = 0; i < 2000; i++) {
      shake.add(1);
      shake.update(0.0007);
      const o = shake.offset();
      max = Math.max(max, Math.hypot(o.x, o.y));
    }
    expect(max).toBeGreaterThan(fx.shake.maxOffset * 0.3);
    expect(max).toBeLessThanOrEqual(fx.shake.maxOffset + 1e-9);
  });
  it('is small: at most 1% of the 16-unit arena', () => {
    expect(fx.shake.maxOffset).toBeLessThanOrEqual(0.16);
  });
  it('fades out and stops', () => {
    const shake = new Shake(fx.shake);
    shake.add(0.5);
    shake.update(1);
    expect(shake.trauma).toBe(0);
    expect(shake.offset()).toEqual({ x: 0, y: 0 });
  });
  it('off means no movement at all', () => {
    const shake = new Shake(fx.shake);
    shake.add(1);
    shake.update(0.01);
    expect(shake.offset(false)).toEqual({ x: 0, y: 0 });
  });
});

// Settings now live in the save (src/save/save.ts, Task 11); the old
// `tether.settings` key is read as the defaults when there is no save yet.
// These keep the Task 8/10 guarantees for shake and volume through that path.
function legacyStore(text: string | null) {
  const data = new Map<string, string>();
  if (text !== null) data.set(LEGACY_SETTINGS_KEY, text);
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}
const shakeVol = (store: ReturnType<typeof legacyStore>) => {
  const st = loadSave(store).settings;
  return { shake: st.shake, volume: st.volume };
};

describe('settings (shake, kept in the save)', () => {
  it('defaults to shake on for missing, garbled or wrong-typed data', () => {
    for (const text of [null, '', 'not json', '[]', '{"shake":"no"}', 'null', '42']) {
      expect(shakeVol(legacyStore(text))).toEqual({ shake: true, volume: 0.7 });
    }
  });
  it('reads a stored choice and round-trips through a store', () => {
    expect(shakeVol(legacyStore('{"shake":false}'))).toEqual({ shake: false, volume: 0.7 });
    const store = legacyStore(null);
    writeSave({ ...defaultSave(), settings: { ...defaultSave().settings, shake: false, volume: 0.3 } }, store);
    expect(JSON.parse(store.data.get(SAVE_KEY)!).settings).toMatchObject({ shake: false, volume: 0.3 });
    expect(shakeVol(store)).toEqual({ shake: false, volume: 0.3 });
  });
  it('survives a store that throws or is missing', () => {
    const broken = {
      getItem: (): string => {
        throw new Error('blocked');
      },
      setItem: (): void => {
        throw new Error('full');
      },
    };
    expect(loadSave(broken).settings.shake).toBe(true);
    expect(() => writeSave(defaultSave(), broken)).not.toThrow();
    expect(loadSave(null).settings.shake).toBe(true);
  });
});

describe('volume setting', () => {
  it('clamps and defaults', () => {
    expect(shakeVol(legacyStore('{"volume":5}')).volume).toBe(1);
    expect(shakeVol(legacyStore('{"volume":-1}')).volume).toBe(0);
    expect(shakeVol(legacyStore('{"volume":"loud"}')).volume).toBe(0.7);
    expect(shakeVol(legacyStore('{"shake":false}')).volume).toBe(0.7);
  });
});

describe('telegraph and edge helpers', () => {
  const arena = { w: 16, d: 12, pillars: [{ pos: { x: 5, z: 4 }, r: 0.8 }] };
  it('rayLength stops at the wall', () => {
    expect(rayLength({ x: 2, z: 6 }, { x: 1, z: 0 }, arena)).toBeCloseTo(14);
    expect(rayLength({ x: 2, z: 6 }, { x: 0, z: -1 }, arena)).toBeCloseTo(6);
  });
  it('rayLength stops at a pillar in the way', () => {
    expect(rayLength({ x: 1, z: 4 }, { x: 1, z: 0 }, arena)).toBeCloseTo(3.2);
  });
  it('flickerDip stays within 0..1', () => {
    for (let t = 0; t < 30; t += 0.013) {
      const d = flickerDip(t);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(1);
    }
  });
});

describe('fx.json', () => {
  it('names the file and field when a value is missing or wrong', () => {
    const raw = JSON.parse(JSON.stringify(fx));
    delete raw.hitStop.heavy;
    expect(() => loadContent({ fx: raw })).toThrow(/fx\.json.*hitStop\.heavy/);
    const raw2 = JSON.parse(JSON.stringify(fx));
    raw2.enemyHues.jammer = 'teal';
    expect(() => loadContent({ fx: raw2 })).toThrow(/fx\.json.*enemyHues\.jammer/);
    const raw3 = JSON.parse(JSON.stringify(fx));
    raw3.shake.hurt = 3;
    expect(() => loadContent({ fx: raw3 })).toThrow(/fx\.json.*shake\.hurt/);
    const raw4 = JSON.parse(JSON.stringify(fx));
    raw4.windup.flare = 2;
    expect(() => loadContent({ fx: raw4 })).toThrow(/fx\.json.*windup\.flare/);
    const raw5 = JSON.parse(JSON.stringify(fx));
    delete raw5.telegraph.coverOpacity;
    expect(() => loadContent({ fx: raw5 })).toThrow(/fx\.json.*telegraph\.coverOpacity/);
  });
  it('gives each enemy kind its own hue', () => {
    expect(new Set(Object.values(fx.enemyHues)).size).toBe(4);
  });
});
