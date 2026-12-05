// Player settings (screen shake, volume, low-link penalty mode, reduce flashing) and the save
// they live in. One source of truth: the save system (src/save/save.ts),
// stored under localStorage `tether.save`. The old `tether.settings` key
// (Tasks 8-10) is read once, as the defaults, when no save exists yet.
//
// fx, audio and the menus use getSettings() / setShakeEnabled() / setVolume();
// main.ts listens with onSaveChange() to push changes into the game state and
// the sound mixer (penalty mode, volume), including after a save code import.
import type { PenaltyMode } from './rules/types';
import { defaultSave, importAndStore, loadSave, recordClear, writeSave, type SaveData } from './save/save';

export interface Settings {
  /** screen shake on hits; off = the view never moves */
  shake: boolean;
  /** master volume, 0 (mute) to 1 */
  volume: number;
  /** what a low link does to the player */
  penalty: PenaltyMode;
  /** tames flicker and fast pulses: pull-away lights and edge pulse, wind-up pulse, blinking warnings */
  reduceFlashing: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = defaultSave().settings;

let save: SaveData | null = null;
const listeners: ((d: SaveData) => void)[] = [];

/** The live save (loaded from the browser on first use). */
export function getSave(): SaveData {
  return (save ??= loadSave());
}

/** The live settings. The object stays the same across changes and imports, so it is safe to hold on to. */
export function getSettings(): Settings {
  return getSave().settings;
}

function commit(): void {
  const d = getSave();
  writeSave(d); // storage full or blocked: the change still applies for this session
  for (const cb of listeners) cb(d);
}

/** Runs `cb` after every settings or save change (not on first load). */
export function onSaveChange(cb: (d: SaveData) => void): void {
  listeners.push(cb);
}

/** Turns screen shake on or off, now and for later visits. */
export function setShakeEnabled(on: boolean): void {
  getSettings().shake = on;
  commit();
}

/** Turns "reduce flashing" on or off, now and for later visits. */
export function setReduceFlashing(on: boolean): void {
  getSettings().reduceFlashing = on;
  commit();
}

/** Sets the master volume (clamped to 0-1), now and for later visits. */
export function setVolume(v: number): void {
  getSettings().volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_SETTINGS.volume;
  commit();
}

/** Sets the low-link penalty mode, now and for later visits. */
export function setPenalty(p: PenaltyMode): void {
  getSettings().penalty = p;
  commit();
}

/** A won run, `seconds` long: counts it in the save's best results. */
export function recordWin(seconds: number): void {
  const d = getSave();
  d.best = recordClear(d, seconds).best;
  commit();
}

/**
 * Loads a save code over the current save. A bad code returns `{ error }` and
 * changes nothing. A good one replaces the save in place (getSettings() keeps
 * returning the same object) and notifies the listeners.
 */
export function importSaveCode(code: string): SaveData | { error: string } {
  const r = importAndStore(code);
  if ('error' in r) return r;
  const d = getSave();
  Object.assign(d.settings, r.settings);
  d.best = { ...r.best };
  for (const cb of listeners) cb(d);
  return d;
}
