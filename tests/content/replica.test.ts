import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';

const shipped = loadContent().replica;
const copy = () => JSON.parse(JSON.stringify(shipped)) as Record<string, any>;

describe('replica.json', () => {
  it('names a clip for every move', () => {
    expect(shipped.clips).toEqual({
      idle: 'idle',
      run: { fwd: 'run_fwd', back: 'run_back', left: 'run_left', right: 'run_right' },
      swing: ['swing_1', 'swing_2', 'swing_3'],
      dash: 'dash',
      phaseOut: 'phase_out',
      phaseIn: 'phase_in',
      hurt: 'hurt',
      death: 'death',
      spawn: 'spawn',
    });
    expect(shipped.upperBodyRoot).toBe('spine_02');
  });

  it('has one hit time per swing, a run speed and the fades', () => {
    expect(shipped.hitTime).toHaveLength(3);
    for (const t of shipped.hitTime) expect(t).toBeGreaterThan(0);
    expect(shipped.swingLead).toBeGreaterThanOrEqual(0);
    expect(shipped.runSpeed).toBeGreaterThan(0);
    expect(Object.keys(shipped.fade).sort()).toEqual(['dash', 'death', 'hurt', 'move', 'swing']);
  });

  it('validateReplica throws a readable error naming replica.json when a clip name is missing', () => {
    const a = copy();
    delete a.clips.run.left;
    expect(() => loadContent({ replica: a })).toThrow(/replica\.json.*clips\.run\.left/);
    const b = copy();
    b.clips.swing = ['swing_1', 'swing_2'];
    expect(() => loadContent({ replica: b })).toThrow(/replica\.json.*clips\.swing/);
    const c = copy();
    c.clips.idle = '';
    expect(() => loadContent({ replica: c })).toThrow(/replica\.json.*clips\.idle/);
  });

  it('rejects a hit time list that is not one per swing, and a run speed of zero', () => {
    const a = copy();
    a.hitTime = [0.08, 0.08];
    expect(() => loadContent({ replica: a })).toThrow(/replica\.json.*hitTime/);
    const b = copy();
    b.runSpeed = 0;
    expect(() => loadContent({ replica: b })).toThrow(/replica\.json.*runSpeed/);
  });

  it('rejects a swing lead that is not shorter than every hit time (the swing would start past its hit)', () => {
    const a = copy();
    a.swingLead = 0.09;
    expect(() => loadContent({ replica: a })).toThrow(/replica\.json.*swingLead.*hitTime/);
    const b = copy();
    b.swingLead = b.hitTime[0];
    expect(() => loadContent({ replica: b })).toThrow(/replica\.json.*swingLead/);
    const ok = copy();
    ok.swingLead = Math.min(...ok.hitTime) - 0.001;
    expect(() => loadContent({ replica: ok })).not.toThrow();
  });
});
