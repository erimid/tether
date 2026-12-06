import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { lightLevel, suitRimColor } from '../../src/render/replica/view';
import { loadContent } from '../../src/content/index';

// The suit lights carry the link: dim at a shallow link, bright at Resonant.
// The level per tier is fx.json's suit.lights (the game eases between them).
const fx = loadContent().fx;
const at = (tier: 0 | 1 | 2 | 3, breathe = 1) => lightLevel(tier, fx.suit.lights[tier], breathe);

describe('replica suit lights', () => {
  it('lightLevel rises with tier', () => {
    expect(at(1)).toBeGreaterThan(at(0));
    expect(at(2)).toBeGreaterThan(at(1));
    expect(at(3)).toBeGreaterThan(at(2));
  });

  it('lightLevel is dim but visible at tier 0', () => {
    expect(at(0)).toBeGreaterThan(0);
    expect(at(0)).toBeLessThan(at(3) / 2);
  });

  it('the breathe only dims the light, and never below the tier 0 level', () => {
    expect(at(3, 0.78)).toBeLessThan(at(3));
    expect(at(3, 0.78)).toBeGreaterThan(at(0));
    // the shallow link holds steady: no breathing at tier 0
    expect(at(0, 0.78)).toBeCloseTo(at(0));
  });

  it('a negative or NaN level counts as dark', () => {
    expect(lightLevel(2, -1, 1)).toBe(0);
    expect(lightLevel(2, NaN, 1)).toBe(0);
  });
});

describe('replica rim light', () => {
  const hue = new THREE.Color(fx.player.hue);
  const relic = new THREE.Color(fx.relic.hue);
  const dodge = new THREE.Color(fx.closeDodge.hue);
  const rim = (relicFlash: number, shimmer = 0) => suitRimColor(new THREE.Color(), hue, relic, dodge, relicFlash, shimmer);
  const close = (a: THREE.Color, b: THREE.Color) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) < 1e-6;

  it("is the player's hue, the same as the suit lights (not the HUD's violet link meter): never violet at rest", () => {
    expect(close(rim(0), hue)).toBe(true);
    expect(fx.player.hue.toLowerCase()).toBe('#bfdcff');
  });

  it("turns the relic's violet for a guard or counter flash, and back as the flash fades", () => {
    expect(close(rim(1), relic)).toBe(true);
    const half = rim(0.5);
    expect(half.r).toBeLessThan(hue.r);
    expect(half.r).toBeGreaterThan(relic.r);
    // out-of-range flashes are clamped
    expect(close(rim(3), relic)).toBe(true);
    expect(close(rim(-1), hue)).toBe(true);
  });

  it('a close dodge washes it pale', () => {
    expect(close(rim(0, 1), dodge)).toBe(true);
  });

  it('fx.json gives the rim one strength per tier, rising, and a boost for the relic flash', () => {
    const s = fx.suit.rim.strength;
    expect(s).toHaveLength(4);
    for (let t = 1; t < 4; t++) expect(s[t]).toBeGreaterThan(s[t - 1]);
    expect(fx.suit.rim.relicFlash).toBeGreaterThan(s[3]);
    expect(fx.suit.rim.power).toBeGreaterThan(0);
  });
});

describe('fx.json suit block', () => {
  const copy = () => JSON.parse(JSON.stringify(fx)) as Record<string, any>;
  it('rejects a light list that is not one per tier, and a missing rim', () => {
    const a = copy();
    a.suit.lights = [0.5, 1, 1.3];
    expect(() => loadContent({ fx: a })).toThrow(/fx\.json.*suit\.lights/);
    const b = copy();
    delete b.suit.rim.power;
    expect(() => loadContent({ fx: b })).toThrow(/fx\.json.*suit\.rim\.power/);
  });
});
