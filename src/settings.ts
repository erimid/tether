// Player settings that live outside a save. For now just "screen shake on/off".
// Stored in this browser under localStorage key `tether.settings` as JSON
// `{ "shake": boolean }`. Everything is read defensively: a missing, blocked
// or garbled store just means the defaults. Task 11's save system takes this
// over (and migrates the key); Tasks 9/11 add the toggle to the pause and debug
// panels, which call setShakeEnabled().
export interface Settings {
  /** screen shake on hits; off = the view never moves */
  shake: boolean;
}

export const SETTINGS_KEY = 'tether.settings';
export const DEFAULT_SETTINGS: Readonly<Settings> = { shake: true };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage blocked (private mode, sandboxed frame)
  }
}

/** Turns stored text into settings; anything missing or of the wrong type falls back to the default. */
export function parseSettings(text: string | null | undefined): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (!text) return out;
  try {
    const raw: unknown = JSON.parse(text);
    if (raw && typeof raw === 'object' && typeof (raw as { shake?: unknown }).shake === 'boolean') {
      out.shake = (raw as { shake: boolean }).shake;
    }
  } catch {
    // not JSON: keep the defaults
  }
  return out;
}

export function loadSettings(store: Store | null = browserStore()): Settings {
  try {
    return parseSettings(store?.getItem(SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings, store: Store | null = browserStore()): void {
  try {
    store?.setItem(SETTINGS_KEY, JSON.stringify({ shake: settings.shake }));
  } catch {
    // storage full or blocked: the setting still applies for this session
  }
}

let current: Settings | null = null;

/** The live settings (loaded from the browser on first use). */
export function getSettings(): Settings {
  return (current ??= loadSettings());
}

/** Turns screen shake on or off, now and for later visits. */
export function setShakeEnabled(on: boolean): void {
  getSettings().shake = on;
  saveSettings(getSettings());
}
