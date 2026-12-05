import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { boxCorners, createIsoCamera, fitCamera, fitViewport, ndcToFloor, MAX_ASPECT } from '../../src/render/camera';

describe('fitViewport', () => {
  it('caps wide windows at 16:9, full height, centred', () => {
    const v = fitViewport(3440, 1440);
    expect(v.height).toBe(1440);
    expect(v.width / v.height).toBeLessThanOrEqual(MAX_ASPECT + 1e-3);
    expect(v.left).toBe(Math.floor((3440 - v.width) / 2));
  });
  it('fills windows that are 16:9 or narrower', () => {
    expect(fitViewport(1280, 720)).toEqual({ left: 0, top: 0, width: 1280, height: 720 });
    expect(fitViewport(1024, 600)).toEqual({ left: 0, top: 0, width: 1024, height: 600 });
    expect(fitViewport(800, 1000)).toEqual({ left: 0, top: 0, width: 800, height: 1000 });
  });
});

describe('fitCamera', () => {
  const hold = new THREE.Box3(new THREE.Vector3(-1.5, -0.45, -1.5), new THREE.Vector3(16.1, 3.3, 12.1));
  for (const aspect of [16 / 9, 1024 / 600, 4 / 3, 0.6]) {
    it(`keeps the whole hold in view at aspect ${aspect.toFixed(2)}`, () => {
      const cam = createIsoCamera(new THREE.Vector3(8, 0, 6));
      fitCamera(cam, aspect, boxCorners(hold));
      expect((cam.right - cam.left) / (cam.top - cam.bottom)).toBeCloseTo(aspect, 6);
      for (const p of boxCorners(hold)) {
        const n = p.clone().project(cam);
        expect(Math.abs(n.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(n.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(n.z)).toBeLessThanOrEqual(1);
      }
    });
  }
  it('unprojects a screen point back onto the same floor point', () => {
    const cam = createIsoCamera(new THREE.Vector3(8, 0, 6));
    fitCamera(cam, 16 / 9, boxCorners(hold));
    for (const [x, z] of [[0, 0], [16, 12], [8, 6], [3.5, 10]]) {
      const n = new THREE.Vector3(x, 0, z).project(cam);
      const f = ndcToFloor(cam, n.x, n.y)!;
      expect(f.x).toBeCloseTo(x, 4);
      expect(f.z).toBeCloseTo(z, 4);
    }
  });
});
