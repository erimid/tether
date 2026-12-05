// Typed loader for the game's content files (src/content/*.json).
// Each JSON file is one key on `Content`. To add a file (e.g. link.json):
//   1. describe its shape as an interface below and add it to `Content`,
//   2. import the JSON into `defaultSources`,
//   3. add a `validateX` function and call it from `loadContent`.
// Validation throws a readable error that names the file and the missing field.
import playerJson from './player.json';

export interface Vec2Content { x: number; z: number }
export interface PillarContent { pos: Vec2Content; r: number }

export interface PlayerContent {
  maxHp: number;
  radius: number;
  /** units per second */
  speed: number;
  spawn: Vec2Content;
  /** dash: `distance` units over `duration` seconds; `cooldown` counts from dash start. Invulnerable during the dash. */
  dash: { distance: number; duration: number; cooldown: number };
  /** arena floor is w (x) by d (z), origin at one corner */
  arena: { w: number; d: number; pillars: PillarContent[] };
}

export interface Content {
  player: PlayerContent;
}

/** Raw, unvalidated file contents, keyed like `Content`. */
export type ContentSources = { [K in keyof Content]: unknown };

const defaultSources: ContentSources = {
  player: playerJson,
};

export class ContentError extends Error {
  constructor(file: string, message: string) {
    super(`Content error in src/content/${file}: ${message}`);
    this.name = 'ContentError';
  }
}

/** Reads `path` (dot separated) inside `root`, checking every step exists. */
class Reader {
  constructor(private file: string, private root: unknown) {}

  private get(path: string): unknown {
    let cur: unknown = this.root;
    for (const key of path.split('.')) {
      if (cur === null || typeof cur !== 'object' || !(key in cur)) {
        throw new ContentError(this.file, `missing field "${path}"`);
      }
      cur = (cur as Record<string, unknown>)[key];
    }
    return cur;
  }

  num(path: string, opts: { min?: number; positive?: boolean } = {}): number {
    const v = this.get(path);
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new ContentError(this.file, `field "${path}" must be a number (got ${JSON.stringify(v)})`);
    }
    if (opts.positive && v <= 0) throw new ContentError(this.file, `field "${path}" must be greater than 0 (got ${v})`);
    if (opts.min !== undefined && v < opts.min) {
      throw new ContentError(this.file, `field "${path}" must be at least ${opts.min} (got ${v})`);
    }
    return v;
  }

  vec(path: string): Vec2Content {
    return { x: this.num(`${path}.x`), z: this.num(`${path}.z`) };
  }

  arr(path: string): unknown[] {
    const v = this.get(path);
    if (!Array.isArray(v)) throw new ContentError(this.file, `field "${path}" must be a list`);
    return v;
  }
}

function validatePlayer(raw: unknown): PlayerContent {
  const r = new Reader('player.json', raw);
  const pillars = r.arr('arena.pillars').map((_, i) => ({
    pos: r.vec(`arena.pillars.${i}.pos`),
    r: r.num(`arena.pillars.${i}.r`, { positive: true }),
  }));
  return {
    maxHp: r.num('maxHp', { positive: true }),
    radius: r.num('radius', { positive: true }),
    speed: r.num('speed', { min: 0 }),
    spawn: r.vec('spawn'),
    dash: {
      distance: r.num('dash.distance', { min: 0 }),
      duration: r.num('dash.duration', { positive: true }),
      cooldown: r.num('dash.cooldown', { min: 0 }),
    },
    arena: {
      w: r.num('arena.w', { positive: true }),
      d: r.num('arena.d', { positive: true }),
      pillars,
    },
  };
}

/**
 * Validates and returns all game content. Pass `overrides` to replace one or
 * more files (used by tests and, later, the debug tuning panel).
 */
export function loadContent(overrides: Partial<ContentSources> = {}): Content {
  const src: ContentSources = { ...defaultSources, ...overrides };
  return {
    player: validatePlayer(src.player),
  };
}
