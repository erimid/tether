import { describe, it, expect } from 'vitest';
import {
  SAVE_KEY,
  SAVE_VERSION,
  LEGACY_SETTINGS_KEY,
  defaultSave,
  exportCode,
  importCode,
  importAndStore,
  loadSave,
  migrate,
  recordClear,
  writeSave,
  type SaveData,
  type SaveStore,
} from '../../src/save/save';

/** An in-memory stand-in for localStorage. */
function memoryStore(init: Record<string, string> = {}): SaveStore & { data: Record<string, string> } {
  const data = { ...init };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
  };
}

const throwing: SaveStore = {
  getItem: () => {
    throw new Error('SecurityError: storage blocked');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

const sample = (): SaveData => ({
  saveVersion: 3,
  settings: { volume: 0.35, shake: false, reduceFlashing: true },
  best: { clears: 3, fastestClear: 187.5 },
});

describe('save codes', () => {
  it('round-trips export/import', () => {
    const d = sample();
    const code = exportCode(d);
    expect(typeof code).toBe('string');
    expect(code.length).toBeGreaterThan(10);
    expect(importCode(code)).toEqual(d);
    // pasted with stray spaces and line breaks around and inside it
    const messy = `  ${code.slice(0, 12)}\n${code.slice(12)}  \n`;
    expect(importCode(messy)).toEqual(d);
  });

  it('import rejects garbage with error and does not overwrite', () => {
    const store = memoryStore();
    writeSave(sample(), store);
    const before = store.data[SAVE_KEY];
    const good = exportCode(sample());
    // a code with one character changed in the middle (checksum or JSON breaks)
    const mid = Math.floor(good.length / 2);
    const flipped = good.slice(0, mid) + (good[mid] === 'A' ? 'B' : 'A') + good.slice(mid + 1);
    const garbage = ['', '   ', 'hello', 'not base64 !!!', btoa('{"saveVersion":1}'), btoa('[1,2,3]'), good.slice(0, good.length - 6), flipped, '%%%%'];
    for (const g of garbage) {
      const r = importCode(g);
      expect('error' in r, `code ${JSON.stringify(g)}`).toBe(true);
      if ('error' in r) expect(r.error.length).toBeGreaterThan(5);
      const r2 = importAndStore(g, store);
      expect('error' in r2).toBe(true);
      expect(store.data[SAVE_KEY]).toBe(before);
    }
    // an empty code gets its own friendly message
    const empty = importCode('');
    expect('error' in empty && empty.error).toMatch(/paste/i);
    // a good code is stored
    const other = { ...sample(), best: { clears: 9, fastestClear: 100 } };
    const ok = importAndStore(exportCode(other), store);
    expect(ok).toEqual(other);
    expect(loadSave(store)).toEqual(other);
  });

  it('import rejects a code from a newer save version', () => {
    const future = exportCode({ ...sample(), saveVersion: (SAVE_VERSION + 1) as 3 });
    const r = importCode(future);
    expect('error' in r && r.error).toMatch(/newer/i);
  });
});

describe('migrate', () => {
  it('migrate fills defaults for missing fields', () => {
    const def = defaultSave();
    expect(def.saveVersion).toBe(3);
    expect(SAVE_VERSION).toBe(3);
    expect('penalty' in def.settings).toBe(false);
    expect(def.settings.reduceFlashing).toBe(false);
    expect(migrate(undefined)).toEqual(def);
    expect(migrate(null)).toEqual(def);
    expect(migrate('junk')).toEqual(def);
    expect(migrate({ saveVersion: 1 })).toEqual(def);
    expect(migrate({ saveVersion: 1, settings: { volume: 0.2 } })).toEqual({
      ...def,
      settings: { ...def.settings, volume: 0.2 },
    });
    expect(migrate({ saveVersion: 1, best: { clears: 2 } })).toEqual({ ...def, best: { clears: 2, fastestClear: null } });
    // wrong types and out-of-range values fall back or are clamped
    expect(
      migrate({
        saveVersion: 1,
        settings: { penalty: 'explode', volume: 7, shake: 'yes' },
        best: { clears: -4, fastestClear: 'fast' },
      }),
    ).toEqual({ ...def, settings: { ...def.settings, volume: 1 } });
  });

  it('a version 1 save (before "reduce flashing") loads with everything kept and the new setting off', () => {
    const v1 = { saveVersion: 1, settings: { penalty: 'lockSpecials', volume: 0.25, shake: false }, best: { clears: 4, fastestClear: 201.5 } };
    expect(migrate(v1)).toEqual({
      saveVersion: 3,
      settings: { volume: 0.25, shake: false, reduceFlashing: false },
      best: { clears: 4, fastestClear: 201.5 },
    });
    // a version 1 save in storage, and a version 1 save code, both still load
    expect(loadSave(memoryStore({ [SAVE_KEY]: JSON.stringify(v1) })).best.clears).toBe(4);
    const code = exportCode(v1 as unknown as SaveData);
    const loaded = importCode(code);
    expect('error' in loaded).toBe(false);
    expect((loaded as SaveData).settings).toEqual({ volume: 0.25, shake: false, reduceFlashing: false });
    // the setting itself is kept once set, and a wrong type falls back to off
    expect(migrate({ saveVersion: 2, settings: { reduceFlashing: true } }).settings.reduceFlashing).toBe(true);
    expect(migrate({ saveVersion: 2, settings: { reduceFlashing: 'yes' } }).settings.reduceFlashing).toBe(false);
  });

  it('v2 save with penalty migrates to v3 without it and keeps volume, shake, reduceFlashing, best', () => {
    const v2 = { saveVersion: 2, settings: { penalty: 'fuzz', volume: 0.35, shake: false, reduceFlashing: true }, best: { clears: 7, fastestClear: 333.25 } };
    const want: SaveData = { saveVersion: 3, settings: { volume: 0.35, shake: false, reduceFlashing: true }, best: { clears: 7, fastestClear: 333.25 } };
    expect(migrate(v2)).toEqual(want);
    expect('penalty' in migrate(v2).settings).toBe(false);
    // from storage, and written back as v3 with no penalty field
    const store = memoryStore({ [SAVE_KEY]: JSON.stringify(v2) });
    const loaded = loadSave(store);
    expect(loaded).toEqual(want);
    writeSave(loaded, store);
    const stored = JSON.parse(store.data[SAVE_KEY]);
    expect(stored.saveVersion).toBe(3);
    expect(stored.settings).not.toHaveProperty('penalty');
  });

  it('v2 save code imports as v3', () => {
    const v2 = { saveVersion: 2, settings: { penalty: 'drift', volume: 0.6, shake: true, reduceFlashing: true }, best: { clears: 2, fastestClear: 480 } };
    const r = importCode(exportCode(v2 as unknown as SaveData));
    expect(r).toEqual({ saveVersion: 3, settings: { volume: 0.6, shake: true, reduceFlashing: true }, best: { clears: 2, fastestClear: 480 } });
    // and it is stored as v3
    const store = memoryStore();
    importAndStore(exportCode(v2 as unknown as SaveData), store);
    expect(JSON.parse(store.data[SAVE_KEY])).toEqual(r);
  });

  it('migrate reads the legacy tether.settings object (before saves existed)', () => {
    const def = defaultSave();
    expect(migrate({ shake: false, volume: 0.4 })).toEqual({ ...def, settings: { ...def.settings, shake: false, volume: 0.4 } });
    expect(migrate({ volume: 0.1 })).toEqual({ ...def, settings: { ...def.settings, volume: 0.1 } });
  });
});

describe('loadSave / writeSave', () => {
  it('loadSave survives localStorage throwing', () => {
    expect(loadSave(throwing)).toEqual(defaultSave());
    expect(loadSave(null)).toEqual(defaultSave());
    expect(() => writeSave(sample(), throwing)).not.toThrow();
    expect(writeSave(sample(), throwing)).toBe(false);
  });

  it('loadSave survives a garbled stored save', () => {
    expect(loadSave(memoryStore({ [SAVE_KEY]: '{not json' }))).toEqual(defaultSave());
  });

  it('write then load gives the same save, with the current saveVersion', () => {
    const store = memoryStore();
    expect(writeSave(sample(), store)).toBe(true);
    expect(JSON.parse(store.data[SAVE_KEY]).saveVersion).toBe(SAVE_VERSION);
    expect(loadSave(store)).toEqual(sample());
  });

  it('with no save yet, the legacy tether.settings values become the defaults', () => {
    const store = memoryStore({ [LEGACY_SETTINGS_KEY]: JSON.stringify({ shake: false, volume: 0.25 }) });
    const d = loadSave(store);
    expect(d.settings).toEqual({ ...defaultSave().settings, shake: false, volume: 0.25 });
    // once a save exists it wins over the legacy key
    writeSave({ ...d, settings: { ...d.settings, volume: 0.9 } }, store);
    expect(loadSave(store).settings.volume).toBe(0.9);
  });
});

describe('best results', () => {
  it('a won run counts a clear and keeps the fastest time', () => {
    let d = defaultSave();
    d = recordClear(d, 200);
    expect(d.best).toEqual({ clears: 1, fastestClear: 200 });
    d = recordClear(d, 250);
    expect(d.best).toEqual({ clears: 2, fastestClear: 200 });
    d = recordClear(d, 150);
    expect(d.best).toEqual({ clears: 3, fastestClear: 150 });
  });
});
