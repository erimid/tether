import { describe, it, expect } from 'vitest';
import { lightLevel } from '../../src/render/replica/view';
import { loadContent } from '../../src/content/index';

// The suit lights carry the link: dim at a shallow link, bright at Resonant.
// `glowBody` is the eased depthGlow.body value for the tier (fx.json).
const fx = loadContent().fx;
const at = (tier: 0 | 1 | 2 | 3, breathe = 1) => lightLevel(tier, fx.depthGlow.body[tier], breathe);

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
});
