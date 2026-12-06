import { describe, it, expect } from 'vitest';
import { loadContent, RELIC_SOUNDS, SOUND_NAMES } from '../src/content/index';
import audioJson from '../src/content/audio.json';

describe('audio content', () => {
  it('loads with a 3-step swing rising in pitch and a windup per kind', () => {
    const a = loadContent().audio;
    const tops = a.swing.map((s) => s[0].freqEnd);
    expect(tops[0]).toBeLessThan(tops[1]);
    expect(tops[1]).toBeLessThan(tops[2]);
    expect(Object.keys(a.windup).sort()).toEqual(['elite', 'jammer', 'rusher', 'shooter']);
  });
  it('tier tones: one pitch per tier, rising; tier-down is the quieter, falling version', () => {
    const a = loadContent().audio;
    const ups = a.tierUp.map((t) => t[0]);
    expect(ups.map((l) => l.freqEnd)).toEqual([...ups.map((l) => l.freqEnd)].sort((x, y) => x - y));
    expect(new Set(ups.map((l) => l.freqEnd)).size).toBe(3);
    for (const l of ups) expect(l.freqEnd).toBeGreaterThan(l.freq);
    a.tierDown.forEach((t, i) => {
      expect(t[0].freqEnd).toBeLessThan(t[0].freq);
      expect(t[0].gain).toBeLessThan(ups[i].gain);
    });
  });
  it("the relic's sounds are built unlike any other: pure tones in beating pairs, no noise", () => {
    const a = loadContent().audio;
    for (const n of RELIC_SOUNDS) {
      expect(a.sounds[n].every((l) => l.wave === 'sine')).toBe(true);
      const [first, second] = a.sounds[n];
      // the two lowest partials sit a few Hz apart, so the sound throbs
      expect(Math.abs(first.freq - second.freq)).toBeGreaterThan(1);
      expect(Math.abs(first.freq - second.freq) / first.freq).toBeLessThan(0.08);
    }
    // the guard is the deepest sound in the game
    const lowest = (ls: { freq: number; freqEnd: number; wave: string }[]) => Math.min(...ls.filter((l) => l.wave !== 'noise').map((l) => Math.min(l.freq, l.freqEnd)));
    const others = SOUND_NAMES.filter((n) => !(RELIC_SOUNDS as readonly string[]).includes(n));
    for (const n of others) {
      const tones = a.sounds[n].filter((l) => l.wave !== 'noise');
      if (tones.length) expect(lowest(a.sounds.relicGuard)).toBeLessThan(lowest(tones));
    }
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
