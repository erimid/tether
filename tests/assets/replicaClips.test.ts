import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { loadContent } from '../../src/content/index';
import { clipDuration, readGlbJson, type GltfAnimation, type GltfJson } from './glb';

// The replica's animation clips are authored by tools/replica/clips.py and live in replica.glb.
// src/content/replica.json names them and holds the timings measured from them. These checks keep
// the two in step.
const FILE = fileURLToPath(new URL('../../public/models/replica.glb', import.meta.url));
const json: GltfJson = readGlbJson(FILE);
const replica = loadContent().replica;

const clips = new Map<string, GltfAnimation>((json.animations ?? []).map((a) => [a.name ?? '', a]));
const duration = (name: string): number => {
  const clip = clips.get(name);
  if (!clip) throw new Error(`replica.glb has no clip "${name}"`);
  return clipDuration(json, clip);
};
const named = (): string[] => {
  const c = replica.clips;
  return [c.idle, c.run.fwd, c.run.back, c.run.left, c.run.right, ...c.swing, c.dash, c.phaseOut, c.phaseIn, c.hurt, c.death, c.spawn];
};

describe('replica.glb clips', () => {
  it('replica.glb has every clip named in replica.json', () => {
    for (const name of named()) expect([...clips.keys()], `clip ${name}`).toContain(name);
  });

  it('has no clips replica.json does not name', () => {
    expect([...clips.keys()].sort()).toEqual([...named()].sort());
  });

  it("each swing's hitTime is inside its clip", () => {
    replica.clips.swing.forEach((name, i) => {
      expect(replica.hitTime[i], `${name} hitTime`).toBeGreaterThan(0);
      expect(replica.hitTime[i], `${name} hitTime`).toBeLessThan(duration(name));
    });
  });

  it('swing_3 is the longest swing', () => {
    const [a, b, c] = replica.clips.swing.map(duration);
    expect(c).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  it('the swings are short, with an early hit: the rules land the hit the instant the swing starts', () => {
    replica.clips.swing.forEach((name, i) => {
      expect(duration(name), `${name} length`).toBeLessThanOrEqual(0.5);
      expect(replica.hitTime[i], `${name} hitTime`).toBeLessThanOrEqual(0.15);
    });
  });

  it("the dash clip lasts as long as the dash (player.json's dash.duration)", () => {
    expect(duration(replica.clips.dash)).toBeCloseTo(loadContent().player.dash.duration, 2);
  });

  it('every clip moves bones only: no part and no piston is animated', () => {
    const joints = new Set(json.skins![0].joints);
    for (const [name, clip] of clips) {
      for (const ch of clip.channels) expect(joints.has(ch.target.node!), `${name} animates only bones`).toBe(true);
    }
  });

  it('the upper body root is a bone in the skeleton', () => {
    const bones = json.skins![0].joints.map((i) => json.nodes![i].name);
    expect(bones).toContain(replica.upperBodyRoot);
  });
});
