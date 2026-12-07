import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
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

  // tools/replica/build.py measures the hit frames and the run's ground speed from the clips it
  // has just made and writes them to tools/replica/measured.json. replica.json carries rounded
  // copies for the game. If a clip is re-timed and replica.json is not updated, this fails.
  describe('replica.json against the numbers the build measured', () => {
    const measured = JSON.parse(readFileSync(fileURLToPath(new URL('../../tools/replica/measured.json', import.meta.url)), 'utf8')) as {
      hitTime: number[];
      runSpeed: number;
      duration: Record<string, number>;
    };
    const FRAME = 1 / 60;

    it('measured.json belongs to this replica.glb: same clips, same lengths', () => {
      expect(Object.keys(measured.duration).sort()).toEqual([...clips.keys()].sort());
      for (const [name, seconds] of Object.entries(measured.duration)) expect(duration(name), name).toBeCloseTo(seconds, 2);
    });

    it("each hitTime is within one frame of the swing's measured hit", () => {
      expect(measured.hitTime).toHaveLength(3);
      replica.hitTime.forEach((t, i) => expect(Math.abs(t - measured.hitTime[i]), `hitTime[${i}]`).toBeLessThanOrEqual(FRAME + 1e-9));
    });

    it("runSpeed is within 5% of the run clips' measured ground speed, so the feet don't slide", () => {
      expect(Math.abs(replica.runSpeed - measured.runSpeed) / measured.runSpeed).toBeLessThanOrEqual(0.05);
    });

    it('the run clips are made for the walking speed in player.json (tiers scale both alike)', () => {
      expect(replica.runSpeed).toBeCloseTo(loadContent().player.speed, 5);
    });
  });
});
