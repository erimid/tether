import { describe, it, expect } from 'vitest';
import { loadContent } from '../src/content/index';
import audioJson from '../src/content/audio.json';

describe('audio content', () => {
  it('loads with a 3-step swing rising in pitch and a windup per kind', () => {
    const a = loadContent().audio;
    const tops = a.swing.map((s) => s[0].freqEnd);
    expect(tops[0]).toBeLessThan(tops[1]);
    expect(tops[1]).toBeLessThan(tops[2]);
    expect(Object.keys(a.windup).sort()).toEqual(['elite', 'jammer', 'rusher', 'shooter']);
  });
  it('rejects bad values with a readable error', () => {
    const bad = JSON.parse(JSON.stringify(audioJson));
    bad.sounds.hit[0].wave = 'banjo';
    expect(() => loadContent({ audio: bad })).toThrow(/audio\.json.*sounds\.hit\.0\.wave/);
    const bad2 = JSON.parse(JSON.stringify(audioJson));
    bad2.swing.pop();
    expect(() => loadContent({ audio: bad2 })).toThrow(/swing/);
    const bad3 = JSON.parse(JSON.stringify(audioJson));
    delete bad3.master.maxVoices;
    expect(() => loadContent({ audio: bad3 })).toThrow(/maxVoices/);
  });
});
