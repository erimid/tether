// The save: settings and best results, kept in this browser under
// localStorage key `tether.save`, plus the copyable save code that moves a
// save between browsers (and backs it up).
//
// Pure TypeScript: no three, no DOM. Storage is passed in (defaults to the
// browser's localStorage when there is one), so the tests can hand in a fake
// one, including one that throws.
//
// Save format history (bump SAVE_VERSION and extend migrate() on any change):
// - version 0: no save yet; only `tether.settings` = { shake, volume } (Tasks 8-10).
// - version 1: { saveVersion: 1, settings: { penalty, volume, shake }, best } (Task 11).
// - version 2: adds settings.reduceFlashing (off by default). SaveData below.
import type { PenaltyMode } from '../rules/types';

export const SAVE_VERSION = 2;
export const SAVE_KEY = 'tether.save';
/** Where settings lived before saves existed. Read once as the defaults when there is no save yet. */
export const LEGACY_SETTINGS_KEY = 'tether.settings';

export const PENALTY_MODES: readonly PenaltyMode[] = ['drift', 'lockSpecials', 'fuzz'];

export interface SaveData {
  saveVersion: 2;
  settings: {
    /** what a low link does to the player (see rules/link.ts controlModifiers) */
    penalty: PenaltyMode;
    /** master volume, 0 (mute) to 1 */
    volume: number;
    /** screen shake on hits */
    shake: boolean;
    /** tames flicker and fast pulses (pull-away lights, wind-up pulse, blinking warnings) */
    reduceFlashing: boolean;
  };
  best: {
    /** runs won */
    clears: number;
    /** fastest winning run, in seconds; null until the first win */
    fastestClear: number | null;
  };
}

export type SaveStore = Pick<Storage, 'getItem' | 'setItem'>;

export function defaultSave(): SaveData {
  return {
    saveVersion: 2,
    settings: { penalty: 'drift', volume: 0.7, shake: true, reduceFlashing: false },
    best: { clears: 0, fastestClear: null },
  };
}

function browserStore(): SaveStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage blocked (private mode, sandboxed frame)
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Settings fields from any object (a `settings` block of any version, or the legacy settings object); missing or bad values keep the default. */
function readSettings(raw: unknown, out: SaveData['settings']): void {
  if (!isObj(raw)) return;
  if (typeof raw.penalty === 'string' && (PENALTY_MODES as readonly string[]).includes(raw.penalty)) out.penalty = raw.penalty as PenaltyMode;
  if (finite(raw.volume)) out.volume = Math.min(1, Math.max(0, raw.volume));
  if (typeof raw.shake === 'boolean') out.shake = raw.shake;
  // new in version 2: older saves don't have it and keep the default (off)
  if (typeof raw.reduceFlashing === 'boolean') out.reduceFlashing = raw.reduceFlashing;
}

/**
 * Turns anything (a stored save of any version, the legacy settings object, or
 * junk) into a complete, current SaveData. Missing or invalid fields get their
 * defaults; nothing throws.
 */
export function migrate(raw: unknown): SaveData {
  const d = defaultSave();
  if (!isObj(raw)) return d;
  if (!('saveVersion' in raw)) {
    // version 0: the `tether.settings` object, { shake, volume }
    readSettings(raw, d.settings);
    return d;
  }
  // version 1 -> 2: `settings.reduceFlashing` is new and starts off; everything else carries over.
  // version 2 (and anything newer we don't know yet: keep what we understand)
  readSettings(raw.settings, d.settings);
  if (isObj(raw.best)) {
    const b = raw.best;
    if (finite(b.clears) && b.clears >= 0) d.best.clears = Math.floor(b.clears);
    if (finite(b.fastestClear) && b.fastestClear > 0) d.best.fastestClear = b.fastestClear;
  }
  return d;
}

/** The save in this browser. Never throws: blocked or broken storage gives the defaults. */
export function loadSave(store: SaveStore | null = browserStore()): SaveData {
  try {
    if (!store) return defaultSave();
    const text = store.getItem(SAVE_KEY);
    if (text !== null) return migrate(JSON.parse(text));
    const legacy = store.getItem(LEGACY_SETTINGS_KEY);
    return migrate(legacy === null ? undefined : JSON.parse(legacy));
  } catch {
    return defaultSave();
  }
}

/** Stores the save. Returns false (and throws nothing) when storage is full or blocked. */
export function writeSave(d: SaveData, store: SaveStore | null = browserStore()): boolean {
  try {
    if (!store) return false;
    store.setItem(SAVE_KEY, JSON.stringify(migrate(d)));
    return true;
  } catch {
    return false;
  }
}

// ---- save codes ----

/** FNV-1a, 32 bit, as 8 hex digits: catches a code that was cut short or mistyped. */
function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function toBase64(text: string): string {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(code: string): string {
  const bin = atob(code);
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** The save as a copyable code: base64 of `{ "data": SaveData, "sum": checksum of data }`. */
export function exportCode(d: SaveData): string {
  const data = JSON.stringify(d);
  return toBase64(`{"data":${data},"sum":"${checksum(data)}"}`);
}

const NOT_A_CODE = "That isn't a Tether save code. Check that you copied all of it and try again.";

/**
 * Reads a save code. Spaces and line breaks (from copying) are ignored. Returns
 * the save, or `{ error }` with a message for the player. Never changes any
 * stored save: the caller decides whether to keep the result.
 */
export function importCode(code: string): SaveData | { error: string } {
  const clean = String(code ?? '').replace(/\s+/g, '');
  if (clean === '') return { error: 'Paste a save code into the box first.' };
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return { error: NOT_A_CODE };
  let outer: unknown;
  try {
    outer = JSON.parse(fromBase64(clean));
  } catch {
    return { error: NOT_A_CODE };
  }
  if (!isObj(outer) || !isObj(outer.data) || typeof outer.sum !== 'string') return { error: NOT_A_CODE };
  if (checksum(JSON.stringify(outer.data)) !== outer.sum) {
    return { error: 'That save code is damaged: part of it is missing or changed. Copy it again and paste the whole code.' };
  }
  const v = outer.data.saveVersion;
  if (!finite(v) || !Number.isInteger(v) || v < 1) return { error: NOT_A_CODE };
  if (v > SAVE_VERSION) {
    return { error: 'That save code comes from a newer version of Tether. Reload the page to update the game, then try again.' };
  }
  return migrate(outer.data);
}

/** importCode, then stores the save only when the code was good. A bad code leaves the stored save untouched. */
export function importAndStore(code: string, store: SaveStore | null = browserStore()): SaveData | { error: string } {
  const r = importCode(code);
  if ('error' in r) return r;
  if (!writeSave(r, store)) {
    return { error: "The code is fine, but this browser won't let the game store it (storage is full or blocked)." };
  }
  return r;
}

/** A won run: one more clear, and the fastest time if it beat the old one. Returns a new SaveData. */
export function recordClear(d: SaveData, seconds: number): SaveData {
  const fastest = d.best.fastestClear;
  return {
    ...d,
    best: {
      clears: d.best.clears + 1,
      fastestClear: finite(seconds) && seconds > 0 && (fastest === null || seconds < fastest) ? seconds : fastest,
    },
  };
}
