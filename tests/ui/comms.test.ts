import { describe, it, expect } from 'vitest';
import { loadContent, COMMS_TRIGGERS } from '../../src/content/index';
import { createCommsDirector, lineDuration } from '../../src/ui/comms';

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
