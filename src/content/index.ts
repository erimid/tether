// Typed loader for the game's content files (src/content/*.json).
// Each JSON file is one key on `Content`. To add a file (e.g. weapons.json):
//   1. describe its shape as an interface below and add it to `Content`,
//   2. import the JSON into `defaultSources`,
//   3. add a `validateX` function and call it from `loadContent`.
// Validation throws a readable error that names the file and the missing field.
import playerJson from './player.json';
import linkJson from './link.json';
import weaponsJson from './weapons.json';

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

/** The link meter, a combat resource. All rates are per second. */
export interface LinkContent {
  max: number;
  /** link regained per second (paused during a pull-away) */
  regen: number;
  /** link counts as "low" below `threshold`, and stops being low at `restoreAt` or above */
  low: { threshold: number; restoreAt: number };
  /** ship pulling away: drains `drainPerSec` for `duration` seconds, regen paused */
  pullAway: { drainPerSec: number; duration: number };
  /**
   * Low-link penalties for the "drift" mode: `inputLag` seconds of extra input lag
   * and a slow wobble of up to `wobble` (move-input units) cycling at `wobbleHz`.
   * "lockSpecials" only locks specials; "fuzz" scales a 0-1 visual fuzz by how low
   * the link is. Specials are locked whenever the link is low, in every mode.
   */
  penalties: { drift: { inputLag: number; wobble: number; wobbleHz: number } };
}

/** Player weapons. Distances in units, times in seconds. */
export interface WeaponsContent {
  /**
   * Melee combo. `damage` has one entry per hit (exactly 3). `arcDeg` is the full
   * width of the swing, centred on the aim direction; `range` reaches to the
   * enemy's edge. `betweenHits` is the minimum gap between hits; `chainWindow`
   * (from a swing) is how long the next press still continues the combo;
   * `recovery` follows the last hit, which knocks enemies back `finisherKnockback`.
   */
  arcCutter: {
    damage: number[];
    arcDeg: number;
    range: number;
    betweenHits: number;
    chainWindow: number;
    recovery: number;
    finisherKnockback: number;
  };
  /**
   * A short teleport toward the aim point: `distance` units, costs `cost` link,
   * deals `damage` to enemies within `pathRadius` of the path (plus their radius),
   * then `invuln` seconds of invulnerability. `cooldown` counts from the step.
   */
  phaseStep: { distance: number; cost: number; damage: number; pathRadius: number; invuln: number; cooldown: number };
}

export interface Content {
  player: PlayerContent;
  link: LinkContent;
  weapons: WeaponsContent;
}

/** Raw, unvalidated file contents, keyed like `Content`. */
export type ContentSources = { [K in keyof Content]: unknown };

const defaultSources: ContentSources = {
  player: playerJson,
  link: linkJson,
  weapons: weaponsJson,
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

function validateLink(raw: unknown): LinkContent {
  const r = new Reader('link.json', raw);
  const max = r.num('max', { positive: true });
  const threshold = r.num('low.threshold', { min: 0 });
  const restoreAt = r.num('low.restoreAt', { min: 0 });
  if (threshold > max) {
    throw new ContentError('link.json', `field "low.threshold" must be at most max (${max}) (got ${threshold})`);
  }
  if (restoreAt < threshold || restoreAt > max) {
    throw new ContentError(
      'link.json',
      `field "low.restoreAt" must be between low.threshold (${threshold}) and max (${max}) (got ${restoreAt})`,
    );
  }
  return {
    max,
    regen: r.num('regen', { min: 0 }),
    low: { threshold, restoreAt },
    pullAway: {
      drainPerSec: r.num('pullAway.drainPerSec', { min: 0 }),
      duration: r.num('pullAway.duration', { min: 0 }),
    },
    penalties: {
      drift: {
        inputLag: r.num('penalties.drift.inputLag', { min: 0 }),
        wobble: r.num('penalties.drift.wobble', { min: 0 }),
        wobbleHz: r.num('penalties.drift.wobbleHz', { min: 0 }),
      },
    },
  };
}

function validateWeapons(raw: unknown): WeaponsContent {
  const r = new Reader('weapons.json', raw);
  const hits = r.arr('arcCutter.damage');
  if (hits.length !== 3) {
    throw new ContentError('weapons.json', `field "arcCutter.damage" must list exactly 3 hits (got ${hits.length})`);
  }
  const arcDeg = r.num('arcCutter.arcDeg', { positive: true });
  if (arcDeg > 360) throw new ContentError('weapons.json', `field "arcCutter.arcDeg" must be at most 360 (got ${arcDeg})`);
  return {
    arcCutter: {
      damage: hits.map((_, i) => r.num(`arcCutter.damage.${i}`, { min: 0 })),
      arcDeg,
      range: r.num('arcCutter.range', { positive: true }),
      betweenHits: r.num('arcCutter.betweenHits', { min: 0 }),
      chainWindow: r.num('arcCutter.chainWindow', { min: 0 }),
      recovery: r.num('arcCutter.recovery', { min: 0 }),
      finisherKnockback: r.num('arcCutter.finisherKnockback', { min: 0 }),
    },
    phaseStep: {
      distance: r.num('phaseStep.distance', { min: 0 }),
      cost: r.num('phaseStep.cost', { min: 0 }),
      damage: r.num('phaseStep.damage', { min: 0 }),
      pathRadius: r.num('phaseStep.pathRadius', { min: 0 }),
      invuln: r.num('phaseStep.invuln', { min: 0 }),
      cooldown: r.num('phaseStep.cooldown', { min: 0 }),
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
    link: validateLink(src.link),
    weapons: validateWeapons(src.weapons),
  };
}
