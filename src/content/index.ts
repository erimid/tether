// Typed loader for the game's content files (src/content/*.json).
// Each JSON file is one key on `Content`. To add a file (e.g. weapons.json):
//   1. describe its shape as an interface below and add it to `Content`,
//   2. import the JSON into `defaultSources`,
//   3. add a `validateX` function and call it from `loadContent`.
// Validation throws a readable error that names the file and the missing field.
import playerJson from './player.json';
import linkJson from './link.json';
import weaponsJson from './weapons.json';
import enemiesJson from './enemies.json';
import encountersJson from './encounters.json';
import fxJson from './fx.json';
import commsJson from './comms.json';
import audioJson from './audio.json';
import replicaJson from './replica.json';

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

/** Per-tier multipliers on the base numbers (player.json, weapons.json). Tier 0 is plain human. */
export interface TierModsContent {
  moveSpeed: number;
  attackSpeed: number;
  /** multiplies damage the replica takes (0.7 = 30% less) */
  damageTaken: number;
  /** HP regained per second while fighting */
  regenPerSec: number;
  finisherDamage: number;
}

/**
 * The link: how deeply the captain is in the replica's body, a depth from 0 to
 * `max`. Fighting well (`gain`) takes you deeper; damage and jammers (`loss`)
 * pull you out. Rates are per second. Depth reaches a tier at each of `tiers`
 * (tier = how many thresholds are at or below the depth, 0-3).
 */
export interface LinkContent {
  max: number;
  /** where every run (and restart) starts, and what depth eases toward between waves */
  baseline: number;
  /** depth at which tiers 1, 2 and 3 start, rising, each above 0 and at most `max` */
  tiers: [number, number, number];
  /** depth gained per arc-cutter hit, combo finisher hit, kill, phase-step kill and close dodge */
  gain: { hit: number; finisher: number; kill: number; phaseKill: number; closeDodge: number };
  /** depth lost per point of damage taken, and per second inside a jammer field */
  loss: { perDamage: number; jammerPerSec: number };
  /** between waves (encounter 'intro' or 'cleared'), depth eases toward `baseline` at this rate */
  settleTowardBaselinePerSec: number;
  /** ship pulling away: for `duration` s depth sinks `sinkPerSec` and can't go above `cap` */
  pullAway: { duration: number; sinkPerSec: number; cap: number };
  /** one entry per tier, 0 to 3 */
  tierMods: [TierModsContent, TierModsContent, TierModsContent, TierModsContent];
  /** what each link tier is called on the meter, tiers 0 to 3 (tier 0 is unnamed, so empty) */
  tierNames: [string, string, string, string];
  /** lowest tier at which phase step is available */
  phaseMinTier: number;
  /** a dash or phase step this many seconds before an attack lands counts as a close dodge */
  closeDodgeWindow: number;
  /**
   * The relic at tier 3. Cooldown pairs are [at depth tiers[2], at depth max],
   * interpolated linearly. `counterRange` reaches to the enemy's edge.
   */
  relic: { guardCooldown: [number, number]; counterCooldown: [number, number]; counterDamage: number; counterRange: number };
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
   * A short teleport toward the aim point: `distance` units. It spends no link
   * depth; it needs link.json `phaseMinTier` instead. It
   * deals `damage` to enemies within `pathRadius` of the path (plus their radius),
   * then `invuln` seconds of invulnerability. `cooldown` counts from the step.
   * A step that would travel less than `minTravel` (blocked by a wall or pillar,
   * even after sliding along it) is refused and costs nothing.
   */
  phaseStep: {
    distance: number;
    damage: number;
    pathRadius: number;
    invuln: number;
    cooldown: number;
    minTravel: number;
  };
}

export type EnemyKindName = 'rusher' | 'shooter' | 'jammer' | 'elite';
export const ENEMY_KINDS: readonly EnemyKindName[] = ['rusher', 'shooter', 'jammer', 'elite'];

/**
 * One enemy kind. Behaviour comes from which optional sections it has:
 * - `lunge` (melee): chase the player; once its centre is within `triggerRange`
 *   of the player's centre, wind up for `windup` s (standing still, aim locked at
 *   the start), then dash `distance` units over `duration` s, dealing `damage`
 *   once on contact, then stand still for `recover` s.
 * - `bolt` (ranged, needs `keepAway`): when off cooldown and no further than
 *   `keepAway.max`, wind up `windup` s, then fire a bolt of `radius` at the player
 *   at `speed` u/s for `damage`, which expires after `life` s. The next windup can
 *   start `cooldown` s after the shot.
 * - `keepAway`: walk to stay between `min` and `max` units (centre to centre)
 *   from the player. Without `lunge` or `keepAway` the enemy just walks at the player.
 * - `jam`: pulls the link's depth down (link.json `loss.jammerPerSec`) while the player is within `radius`.
 * `knockbackTaken` scales knockback from the player's weapons (1 = full, 0.3 = 30%).
 */
export interface EnemyKindContent {
  hp: number;
  /** units per second */
  speed: number;
  radius: number;
  knockbackTaken: number;
  lunge?: { triggerRange: number; windup: number; distance: number; duration: number; damage: number; recover: number };
  bolt?: { windup: number; speed: number; damage: number; cooldown: number; radius: number; life: number };
  keepAway?: { min: number; max: number };
  jam?: { radius: number };
}

export interface EnemiesContent {
  /** seconds every new enemy spends in the `spawning` state: no collision, can't act or be hit */
  spawnDuration: number;
  kinds: Record<EnemyKindName, EnemyKindContent>;
}

/**
 * The fixed encounter sequence. Each encounter has an `introDuration` s intro,
 * then its enemies appear at the `spawnPoints` furthest from the player (one
 * point each, so there must be at least as many points as the biggest group).
 * `enemies` is the opening group. Each entry of the optional `reinforcements`
 * is a further group that arrives, in order, as soon as no more than
 * `reinforceWhenLeft` enemies are still alive; the encounter is cleared when
 * every group has arrived and all are dead. Clearing an encounter gives the
 * player `healOnClear` HP back (never above the maximum).
 */
export interface EncounterGroupContent {
  enemies: { kind: EnemyKindName; count: number }[];
}
export interface EncountersContent {
  introDuration: number;
  reinforceWhenLeft: number;
  healOnClear: number;
  spawnPoints: Vec2Content[];
  list: (EncounterGroupContent & { reinforcements?: EncounterGroupContent[] })[];
}

/**
 * Visual feel tuning (Task 8): read only by src/render, never by the rules.
 * Times in seconds, sizes in arena units unless a name says otherwise.
 */
export interface FxContent {
  /**
   * The colour of the player's own moves: the arc cutter's slash, the phase-step
   * trail, the replica's visor and blade edge. Never the relic's violet: violet
   * in the fight means the relic (or the link to it) and nothing else.
   */
  player: { hue: string };
  /** each enemy kind's own colour (rim light, eyes, telegraphs), as "#rrggbb" */
  enemyHues: Record<EnemyKindName, string>;
  /** visual-only freeze on a hit; `heavy` is used for combo hit 3, phase-step hits and kills */
  hitStop: { hit: number; heavy: number };
  /**
   * Screen shake. Each event adds "trauma" (0-1, capped at 1) which fades at
   * `decayPerSec`; the view moves by at most `maxOffset` units, wobbling at `frequency` Hz.
   */
  shake: { maxOffset: number; decayPerSec: number; frequency: number; hit: number; heavy: number; kill: number; hurt: number };
  /** arc cutter trail: `overreach` past the weapon range; hit 3 is `heavyScale` times bigger; `tilt` in radians */
  slash: { life: number; heavyLife: number; heavyScale: number; height: number; innerRadius: number; overreach: number; tilt: number };
  /** white flash on a struck enemy, the death pop, and the replica's flash when hurt */
  hitFlash: { duration: number; deathDuration: number; hurtDuration: number };
  spark: { life: number; size: number; killSize: number };
  phaseTrail: { life: number; ghosts: number; streakWidth: number };
  /** enemy rim light strength and the pool of their colour on the floor (opacity) */
  rim: { strength: number; floorGlow: number };
  /**
   * shooter aim line narrows from `aimStartWidth` to `aimEndWidth`; telegraphs fade over `linger`;
   * `coverOpacity`: how strongly a lunge lane's outline and arrow tip show through cover (0 = hidden)
   */
  telegraph: { aimStartWidth: number; aimEndWidth: number; linger: number; coverOpacity: number };
  /**
   * Windup pose. `crouch`: body height while winding up (1 = none). Lunging kinds
   * (rusher, elite) also pulse toward white at `pulseHz`: `flare` is the peak
   * (0-1), and the pulse never drops below `flareFloor` x `flare`.
   */
  windup: { crouch: number; flare: number; flareFloor: number; pulseHz: number };
  /** jammer aura ring: base opacity, extra while the replica stands inside, pulse rate */
  aura: { opacity: number; insideBoost: number; pulseHz: number };
  /** ship pulling away: edge pulse rate and strength, and how deep the cabin lights dip (0-1) */
  pullAway: { pulseHz: number; edgeOpacity: number; flickerDepth: number };
  /**
   * The replica model's own lights. One value per tier (0-3) in each list; changes ease
   * in at depthGlow.easePerSec. `lights`: strength of the seam, actuator and ear lights
   * (1 = the player's hue at full strength; above 1 they whiten). `relicSlit`: strength of
   * the violet chest slit and power core. `rim`: the edge light on the suit, in the
   * player's hue: `strength` per tier, `power` how tight to the edge it sits (higher =
   * thinner), `relicFlash` its strength at the peak of a relic guard or counter, when it
   * turns the relic's violet.
   */
  suit: {
    lights: TierValues;
    relicSlit: TierValues;
    rim: { strength: TierValues; power: number; relicFlash: number };
  };
  /**
   * How the replica shows link depth. Each list has one value per tier (0-3):
   * `rim` edge-light strength, `floor` the pool of light under it (opacity) and
   * `floorSize` its size (x), `body` violet glow in the body itself (0-1), `bleed`
   * the seams of light crawling up it (0-1; this is the Tier 3 look). Changes ease in at
   * `easePerSec`; the Tier 3 light breathes at `breatheHz` by `breatheDepth` (0-1).
   */
  depthGlow: {
    rim: TierValues;
    floor: TierValues;
    floorSize: TierValues;
    body: TierValues;
    bleed: TierValues;
    /** thin rings on the deck round the replica, one per tier reached (at these radii), so the tiers can be counted */
    rings: { radius: [number, number, number]; width: number; opacity: number };
    easePerSec: number;
    breatheHz: number;
    breatheDepth: number;
    veinSpeed: number;
  };
  /**
   * The beat on a tier change: rings on the deck round the replica (as many as the
   * new tier, `stagger` seconds apart, out to `radius` for tiers 1-3) and a `kick`
   * of extra rim light lasting `kickLife`. Tier-down: one dimmer ring closing in.
   * `denyLife`: the small "no" ring when phase step is refused. `calmScale`:
   * brightness with "reduce flashing" on (0-1).
   */
  tierPulse: {
    upLife: number;
    downLife: number;
    denyLife: number;
    radius: [number, number, number];
    stagger: number;
    upOpacity: number;
    downOpacity: number;
    kick: number;
    kickLife: number;
    /** tier-up: how much the replica swells with the kick (0.07 = 7%) and how much brighter its floor pool gets */
    swell: number;
    floorBoost: number;
    /** tier-down: how far the rim light dips for a moment (0-1) */
    dip: number;
    /** the "no" ring when phase step is refused: shrinks from `from` to `to` (radius), at this opacity */
    deny: { from: number; to: number; opacity: number };
    calmScale: number;
  };
  /**
   * Close dodge: the enemies and bolts hold still for `hold` seconds while the
   * replica keeps moving (visual only: the rules never stop, and the player's own
   * response is never frozen). `echoes` pale after-images of the last `echoSpan`
   * seconds hang behind the replica for `life`; `sheen` is the pale glow on the
   * replica, `edgeOpacity` the pale breath round the screen edge, `ring` the pale
   * ring spreading on the deck. `hue` is not the relic's colour on purpose.
   * `calmScale`: brightness of all of it with "reduce flashing" on (0-1).
   */
  closeDodge: {
    hue: string;
    hold: number;
    life: number;
    echoes: number;
    echoSpan: number;
    echoOpacity: number;
    sheen: number;
    edgeOpacity: number;
    ring: { life: number; from: number; to: number; opacity: number };
    calmScale: number;
  };
  /**
   * Everything the relic does is drawn in `hue` and nothing else uses these shapes.
   * `glyph`: the marker above the replica (`life` seconds, the last `fade` fading).
   * `guard`: the shield shard, `distance` from the replica toward the attacker,
   * spanning `arcDeg` round it; `coverOpacity` is how strongly it shows through
   * whatever stands in front. `counter`: the lash, reaching its target after
   * `extend` (a fraction of `life`). `spark`: the diamond burst where the lash lands.
   * `shake` values are trauma (0-1). `calmScale`: brightness with "reduce flashing" on.
   */
  relic: {
    hue: string;
    /** `pop`: how far it overshoots its size as it lands, over `popTime` seconds; `glowScale`, `glowOpacity`: the soft glow behind it */
    glyph: { life: number; fade: number; size: number; height: number; pop: number; popTime: number; glowScale: number; glowOpacity: number };
    guard: { life: number; distance: number; arcDeg: number; height: number; coverOpacity: number; shake: number };
    counter: { life: number; extend: number; width: number; height: number; shake: number };
    spark: { life: number; size: number; killSize: number };
    calmScale: number;
  };
}
/** One value per link tier, 0 to 3. */
export type TierValues = [number, number, number, number];

/** When a crew line may be spoken. The UI (src/ui/comms.ts) decides when each trigger fires. */
export const COMMS_TRIGGERS = [
  'intro',
  'firstMove',
  'firstTelegraph',
  'firstJammer',
  'phaseHint',
  'firstPhaseDenied',
  'pullAwayStart',
  'firstTierUp',
  'firstDeep',
  'firstResonant',
  'firstCloseDodge',
  'firstRelicGuard',
  'firstRelicCounter',
  'jammerPullingOut',
  'waveCleared',
  'victory',
  'defeat',
] as const;
export type CommsTrigger = (typeof COMMS_TRIGGERS)[number];

/** Tutorial lines spoken over comms by one crew member. Each line shows once per session. */
export interface CommsContent {
  speaker: { name: string; role: string };
  lines: { id: string; trigger: CommsTrigger; text: string }[];
}

export const WAVES = ['sine', 'square', 'sawtooth', 'triangle', 'noise'] as const;
export type WaveName = (typeof WAVES)[number];
export const FILTER_TYPES = ['lowpass', 'bandpass', 'highpass'] as const;
export type FilterTypeName = (typeof FILTER_TYPES)[number];
/** One synthesized sound part. `delay`, `dur`, `attack` in seconds; `freq` slides to `freqEnd` (Hz). */
export interface AudioLayer {
  wave: WaveName;
  freq: number;
  freqEnd: number;
  dur: number;
  gain: number;
  /** seconds of fade-in; the rest of `dur` fades out (so a long attack is a reverse swell) */
  attack: number;
  delay: number;
  /** windups: the layer lasts as long as the telegraph (`dur` is the fallback), its attack scaled to match */
  stretch: boolean;
  filter?: { type: FilterTypeName; freq?: number; freqEnd?: number; q: number };
}
export const SOUND_NAMES = [
  'hit',
  'kill',
  'dash',
  'phase',
  'phaseDenied',
  'hurt',
  'shot',
  'cleared',
  'victory',
  'defeat',
  'closeDodge',
  'relicGuard',
  'relicCounter',
  'relicKill',
] as const;
/** The relic's own sounds: played only when the relic acts, never for anything the player or an enemy does. */
export const RELIC_SOUNDS = ['relicGuard', 'relicCounter', 'relicKill'] as const satisfies readonly (typeof SOUND_NAMES)[number][];
export type SoundName = (typeof SOUND_NAMES)[number];
/** Synthesized sound set (Task 10), read only by src/audio. Gains are 0-1 of full scale before the master limiter. */
export interface AudioContent {
  master: {
    compressor: { threshold: number; knee: number; ratio: number; attack: number; release: number };
    busGain: number;
    /** layers playing at once; new non-sting sounds are dropped past this */
    maxVoices: number;
    /** per frame batch of events: at most this many of each sound start */
    maxPerBatch: { hit: number; kill: number; windup: number; swing: number; shot: number };
    /** random pitch variation, +-fraction */
    pitchJitter: number;
    rampSec: number;
    /** slider 0-1 is raised to this power for loudness */
    volumeCurve: number;
  };
  /** the three combo swings, pitch rising 1 -> 3 */
  swing: AudioLayer[][];
  sounds: Record<SoundName, AudioLayer[]>;
  /** the tone on reaching tier 1, 2, 3: one pitch per tier, rising */
  tierUp: AudioLayer[][];
  /** the gentler falling tone on dropping to tier 0, 1, 2 */
  tierDown: AudioLayer[][];
  windup: Record<EnemyKindName, AudioLayer[]>;
  /** pull-away alarm loop */
  alarm: { freq: number; freqHigh: number; pulseHz: number; cutoff: number; gain: number; fadeIn: number; fadeOut: number };
}

/**
 * The replica model's animation clips (public/models/replica.glb, authored by
 * tools/replica/clips.py) and the timings measured from them. Read only by
 * src/render, never by the rules. Times in seconds.
 */
export interface ReplicaContent {
  /** the name of each move's clip in replica.glb */
  clips: {
    idle: string;
    /** running while facing the aim: one clip per direction of travel, relative to the facing */
    run: { fwd: string; back: string; left: string; right: string };
    /** one clip per combo hit, in order */
    swing: [string, string, string];
    dash: string;
    /** phase step: the vanish where it starts and the landing where it ends */
    phaseOut: string;
    phaseIn: string;
    hurt: string;
    death: string;
    spawn: string;
  };
  /** `hitTime[i]`: the second in swing clip `i` when the blade crosses the centre line (straight ahead) */
  hitTime: [number, number, number];
  /** how far into a swing clip playback starts, so the blade is already moving when the rules land the hit */
  swingLead: number;
  /** the ground speed (units per second) at which the run clips' feet don't slide, at playback rate 1 */
  runSpeed: number;
  /** cross-fade into each kind of clip */
  fade: { move: number; swing: number; dash: number; hurt: number; death: number };
  /** the bone where the upper body starts: it and everything above it twist to the aim and play the swings */
  upperBodyRoot: string;
}

export interface Content {
  audio: AudioContent;
  fx: FxContent;
  comms: CommsContent;
  player: PlayerContent;
  link: LinkContent;
  weapons: WeaponsContent;
  enemies: EnemiesContent;
  encounters: EncountersContent;
  replica: ReplicaContent;
}

/** Raw, unvalidated file contents, keyed like `Content`. */
export type ContentSources = { [K in keyof Content]: unknown };

const defaultSources: ContentSources = {
  audio: audioJson,
  fx: fxJson,
  comms: commsJson,
  player: playerJson,
  link: linkJson,
  weapons: weaponsJson,
  enemies: enemiesJson,
  encounters: encountersJson,
  replica: replicaJson,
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

  has(path: string): boolean {
    try {
      this.get(path);
      return true;
    } catch {
      return false;
    }
  }

  bool(path: string): boolean {
    const v = this.get(path);
    if (typeof v !== 'boolean') throw new ContentError(this.file, `field "${path}" must be true or false (got ${JSON.stringify(v)})`);
    return v;
  }

  str(path: string): string {
    const v = this.get(path);
    if (typeof v !== 'string') throw new ContentError(this.file, `field "${path}" must be text (got ${JSON.stringify(v)})`);
    return v;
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
  const file = 'link.json';
  const r = new Reader(file, raw);
  const max = r.num('max', { positive: true });
  const atMostMax = (p: string, opts: { min?: number; positive?: boolean } = { min: 0 }): number => {
    const v = r.num(p, opts);
    if (v > max) throw new ContentError(file, `field "${p}" must be at most max (${max}) (got ${v})`);
    return v;
  };
  const tierList = r.arr('tiers');
  if (tierList.length !== 3) throw new ContentError(file, `field "tiers" must list exactly 3 thresholds (got ${tierList.length})`);
  const tiers = tierList.map((_, i) => atMostMax(`tiers.${i}`, { positive: true })) as [number, number, number];
  for (let i = 1; i < 3; i++) {
    if (tiers[i] <= tiers[i - 1]) {
      throw new ContentError(file, `field "tiers.${i}" must be greater than tiers.${i - 1} (${tiers[i - 1]}) (got ${tiers[i]})`);
    }
  }
  const modList = r.arr('tierMods');
  if (modList.length !== 4) throw new ContentError(file, `field "tierMods" must list exactly 4 tiers, 0 to 3 (got ${modList.length})`);
  const tierMods = modList.map((_, i) => {
    const q = `tierMods.${i}`;
    return {
      moveSpeed: r.num(`${q}.moveSpeed`, { positive: true }),
      attackSpeed: r.num(`${q}.attackSpeed`, { positive: true }),
      damageTaken: r.num(`${q}.damageTaken`, { min: 0 }),
      regenPerSec: r.num(`${q}.regenPerSec`, { min: 0 }),
      finisherDamage: r.num(`${q}.finisherDamage`, { min: 0 }),
    };
  }) as LinkContent['tierMods'];
  const nameList = r.arr('tierNames');
  if (nameList.length !== 4) throw new ContentError(file, `field "tierNames" must list exactly 4 names, tiers 0 to 3 (got ${nameList.length})`);
  const tierNames = nameList.map((_, i) => r.str(`tierNames.${i}`)) as LinkContent['tierNames'];
  const phaseMinTier = r.num('phaseMinTier', { min: 0 });
  if (!Number.isInteger(phaseMinTier) || phaseMinTier > 3) {
    throw new ContentError(file, `field "phaseMinTier" must be a whole number from 0 to 3 (got ${phaseMinTier})`);
  }
  const pair = (p: string): [number, number] => {
    const list = r.arr(p);
    if (list.length !== 2) throw new ContentError(file, `field "${p}" must list exactly 2 values (got ${list.length})`);
    return [r.num(`${p}.0`, { min: 0 }), r.num(`${p}.1`, { min: 0 })];
  };
  return {
    max,
    baseline: atMostMax('baseline'),
    tiers,
    gain: {
      hit: r.num('gain.hit', { min: 0 }),
      finisher: r.num('gain.finisher', { min: 0 }),
      kill: r.num('gain.kill', { min: 0 }),
      phaseKill: r.num('gain.phaseKill', { min: 0 }),
      closeDodge: r.num('gain.closeDodge', { min: 0 }),
    },
    loss: { perDamage: r.num('loss.perDamage', { min: 0 }), jammerPerSec: r.num('loss.jammerPerSec', { min: 0 }) },
    settleTowardBaselinePerSec: r.num('settleTowardBaselinePerSec', { min: 0 }),
    pullAway: {
      duration: r.num('pullAway.duration', { min: 0 }),
      sinkPerSec: r.num('pullAway.sinkPerSec', { min: 0 }),
      cap: atMostMax('pullAway.cap'),
    },
    tierMods,
    tierNames,
    phaseMinTier,
    closeDodgeWindow: r.num('closeDodgeWindow', { min: 0 }),
    relic: {
      guardCooldown: pair('relic.guardCooldown'),
      counterCooldown: pair('relic.counterCooldown'),
      counterDamage: r.num('relic.counterDamage', { min: 0 }),
      counterRange: r.num('relic.counterRange', { min: 0 }),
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
      damage: r.num('phaseStep.damage', { min: 0 }),
      pathRadius: r.num('phaseStep.pathRadius', { min: 0 }),
      invuln: r.num('phaseStep.invuln', { min: 0 }),
      cooldown: r.num('phaseStep.cooldown', { min: 0 }),
      minTravel: r.num('phaseStep.minTravel', { min: 0 }),
    },
  };
}

function validateEnemies(raw: unknown): EnemiesContent {
  const file = 'enemies.json';
  const r = new Reader(file, raw);
  const kind = (k: EnemyKindName): EnemyKindContent => {
    const p = `kinds.${k}`;
    const out: EnemyKindContent = {
      hp: r.num(`${p}.hp`, { positive: true }),
      speed: r.num(`${p}.speed`, { min: 0 }),
      radius: r.num(`${p}.radius`, { positive: true }),
      knockbackTaken: r.num(`${p}.knockbackTaken`, { min: 0 }),
    };
    if (r.has(`${p}.lunge`)) {
      const q = `${p}.lunge`;
      out.lunge = {
        triggerRange: r.num(`${q}.triggerRange`, { min: 0 }),
        windup: r.num(`${q}.windup`, { min: 0 }),
        distance: r.num(`${q}.distance`, { min: 0 }),
        duration: r.num(`${q}.duration`, { positive: true }),
        damage: r.num(`${q}.damage`, { min: 0 }),
        recover: r.num(`${q}.recover`, { min: 0 }),
      };
    }
    if (r.has(`${p}.bolt`)) {
      const q = `${p}.bolt`;
      out.bolt = {
        windup: r.num(`${q}.windup`, { min: 0 }),
        speed: r.num(`${q}.speed`, { positive: true }),
        damage: r.num(`${q}.damage`, { min: 0 }),
        cooldown: r.num(`${q}.cooldown`, { min: 0 }),
        radius: r.num(`${q}.radius`, { positive: true }),
        life: r.num(`${q}.life`, { positive: true }),
      };
    }
    if (r.has(`${p}.keepAway`)) {
      const min = r.num(`${p}.keepAway.min`, { min: 0 });
      const max = r.num(`${p}.keepAway.max`, { min: 0 });
      if (min > max) {
        throw new ContentError(file, `field "${p}.keepAway.min" must be at most keepAway.max (${max}) (got ${min})`);
      }
      out.keepAway = { min, max };
    }
    if (r.has(`${p}.jam`)) {
      out.jam = { radius: r.num(`${p}.jam.radius`, { min: 0 }) };
    }
    if (out.lunge && out.bolt) throw new ContentError(file, `kind "${k}" can have "lunge" or "bolt", not both`);
    if (out.bolt && !out.keepAway) throw new ContentError(file, `field "${p}.keepAway" is needed by "bolt"`);
    return out;
  };
  const kinds = {} as Record<EnemyKindName, EnemyKindContent>;
  for (const k of ENEMY_KINDS) kinds[k] = kind(k);
  return { spawnDuration: r.num('spawnDuration', { min: 0 }), kinds };
}

/** Needs the validated player (arena) and enemies (radii) to check spawn points. */
function validateEncounters(raw: unknown, player: PlayerContent, enemies: EnemiesContent): EncountersContent {
  const file = 'encounters.json';
  const r = new Reader(file, raw);
  const maxR = Math.max(...ENEMY_KINDS.map((k) => enemies.kinds[k].radius));
  const spawnPoints = r.arr('spawnPoints').map((_, i) => {
    const p = r.vec(`spawnPoints.${i}`);
    const { w, d, pillars } = player.arena;
    if (p.x < maxR || p.x > w - maxR || p.z < maxR || p.z > d - maxR) {
      throw new ContentError(file, `field "spawnPoints.${i}" must be at least ${maxR} inside the ${w} x ${d} arena`);
    }
    for (const pl of pillars) {
      if (Math.hypot(p.x - pl.pos.x, p.z - pl.pos.z) < pl.r + maxR) {
        throw new ContentError(file, `field "spawnPoints.${i}" is too close to the pillar at (${pl.pos.x}, ${pl.pos.z})`);
      }
    }
    return p;
  });
  const group = (at: string): EncounterGroupContent => {
    const enemies = r.arr(`${at}.enemies`).map((__, j) => {
      const q = `${at}.enemies.${j}`;
      const kind = r.str(`${q}.kind`);
      if (!(ENEMY_KINDS as readonly string[]).includes(kind)) {
        throw new ContentError(file, `field "${q}.kind" must be one of ${ENEMY_KINDS.join(', ')} (got "${kind}")`);
      }
      const count = r.num(`${q}.count`, { min: 1 });
      if (!Number.isInteger(count)) throw new ContentError(file, `field "${q}.count" must be a whole number (got ${count})`);
      return { kind: kind as EnemyKindName, count };
    });
    const n = enemies.reduce((a, g) => a + g.count, 0);
    if (n === 0) throw new ContentError(file, `field "${at}.enemies" must have at least one enemy`);
    if (n > spawnPoints.length) {
      throw new ContentError(file, `field "${at}.enemies" has ${n} enemies but there are only ${spawnPoints.length} spawnPoints`);
    }
    return { enemies };
  };
  const list = r.arr('list').map((_, i) => {
    const enc: EncountersContent['list'][number] = group(`list.${i}`);
    if (r.has(`list.${i}.reinforcements`)) {
      enc.reinforcements = r.arr(`list.${i}.reinforcements`).map((__, w) => group(`list.${i}.reinforcements.${w}`));
    }
    return enc;
  });
  if (list.length === 0) throw new ContentError(file, 'field "list" must have at least one encounter');
  const reinforceWhenLeft = r.num('reinforceWhenLeft', { min: 0 });
  if (!Number.isInteger(reinforceWhenLeft)) {
    throw new ContentError(file, `field "reinforceWhenLeft" must be a whole number (got ${reinforceWhenLeft})`);
  }
  const healOnClear = r.num('healOnClear', { min: 0 });
  return { introDuration: r.num('introDuration', { min: 0 }), reinforceWhenLeft, healOnClear, spawnPoints, list };
}

function validateComms(raw: unknown): CommsContent {
  const file = 'comms.json';
  const r = new Reader(file, raw);
  const seen = new Set<string>();
  const lines = r.arr('lines').map((_, i) => {
    const q = `lines.${i}`;
    const id = r.str(`${q}.id`);
    if (seen.has(id)) throw new ContentError(file, `field "${q}.id" is used twice ("${id}")`);
    seen.add(id);
    const trigger = r.str(`${q}.trigger`);
    if (!(COMMS_TRIGGERS as readonly string[]).includes(trigger)) {
      throw new ContentError(file, `field "${q}.trigger" must be one of ${COMMS_TRIGGERS.join(', ')} (got "${trigger}")`);
    }
    const text = r.str(`${q}.text`);
    if (text.trim() === '') throw new ContentError(file, `field "${q}.text" must not be empty`);
    return { id, trigger: trigger as CommsTrigger, text };
  });
  return { speaker: { name: r.str('speaker.name'), role: r.str('speaker.role') }, lines };
}

function validateFx(raw: unknown): FxContent {
  const file = 'fx.json';
  const r = new Reader(file, raw);
  const time = (p: string) => r.num(p, { positive: true });
  const size = (p: string) => r.num(p, { min: 0 });
  const unit = (p: string) => {
    const v = r.num(p, { min: 0 });
    if (v > 1) throw new ContentError(file, `field "${p}" must be at most 1 (got ${v})`);
    return v;
  };
  const hue = (p: string) => {
    const v = r.str(p);
    if (!/^#[0-9a-fA-F]{6}$/.test(v)) throw new ContentError(file, `field "${p}" must be a colour like "#ff5a2e" (got "${v}")`);
    return v;
  };
  const enemyHues = {} as Record<EnemyKindName, string>;
  for (const k of ENEMY_KINDS) enemyHues[k] = hue(`enemyHues.${k}`);
  const ghosts = r.num('phaseTrail.ghosts', { min: 1 });
  if (!Number.isInteger(ghosts) || ghosts > 12) {
    throw new ContentError(file, `field "phaseTrail.ghosts" must be a whole number from 1 to 12 (got ${ghosts})`);
  }
  const list = (p: string, n: number, each: (q: string) => number): number[] => {
    const got = r.arr(p);
    if (got.length !== n) throw new ContentError(file, `field "${p}" must list exactly ${n} values (got ${got.length})`);
    return got.map((_, i) => each(`${p}.${i}`));
  };
  const perTier = (p: string, each: (q: string) => number) => list(p, 4, each) as TierValues;
  const echoes = r.num('closeDodge.echoes', { min: 1 });
  if (!Number.isInteger(echoes) || echoes > 8) {
    throw new ContentError(file, `field "closeDodge.echoes" must be a whole number from 1 to 8 (got ${echoes})`);
  }
  const arcDeg = r.num('relic.guard.arcDeg', { min: 20 });
  if (arcDeg > 180) throw new ContentError(file, `field "relic.guard.arcDeg" must be at most 180 (got ${arcDeg})`);
  return {
    player: { hue: hue('player.hue') },
    enemyHues,
    hitStop: { hit: size('hitStop.hit'), heavy: size('hitStop.heavy') },
    shake: {
      maxOffset: size('shake.maxOffset'),
      decayPerSec: time('shake.decayPerSec'),
      frequency: time('shake.frequency'),
      hit: unit('shake.hit'),
      heavy: unit('shake.heavy'),
      kill: unit('shake.kill'),
      hurt: unit('shake.hurt'),
    },
    slash: {
      life: time('slash.life'),
      heavyLife: time('slash.heavyLife'),
      heavyScale: time('slash.heavyScale'),
      height: size('slash.height'),
      innerRadius: size('slash.innerRadius'),
      overreach: size('slash.overreach'),
      tilt: r.num('slash.tilt'),
    },
    hitFlash: {
      duration: time('hitFlash.duration'),
      deathDuration: time('hitFlash.deathDuration'),
      hurtDuration: time('hitFlash.hurtDuration'),
    },
    spark: { life: time('spark.life'), size: time('spark.size'), killSize: time('spark.killSize') },
    phaseTrail: { life: time('phaseTrail.life'), ghosts, streakWidth: time('phaseTrail.streakWidth') },
    rim: { strength: size('rim.strength'), floorGlow: unit('rim.floorGlow') },
    telegraph: {
      aimStartWidth: time('telegraph.aimStartWidth'),
      aimEndWidth: time('telegraph.aimEndWidth'),
      linger: time('telegraph.linger'),
      coverOpacity: unit('telegraph.coverOpacity'),
    },
    windup: {
      crouch: time('windup.crouch'),
      flare: unit('windup.flare'),
      flareFloor: unit('windup.flareFloor'),
      pulseHz: size('windup.pulseHz'),
    },
    aura: { opacity: unit('aura.opacity'), insideBoost: size('aura.insideBoost'), pulseHz: size('aura.pulseHz') },
    pullAway: {
      pulseHz: size('pullAway.pulseHz'),
      edgeOpacity: unit('pullAway.edgeOpacity'),
      flickerDepth: unit('pullAway.flickerDepth'),
    },
    suit: {
      lights: perTier('suit.lights', size),
      relicSlit: perTier('suit.relicSlit', size),
      rim: { strength: perTier('suit.rim.strength', size), power: time('suit.rim.power'), relicFlash: size('suit.rim.relicFlash') },
    },
    depthGlow: {
      rim: perTier('depthGlow.rim', size),
      floor: perTier('depthGlow.floor', unit),
      floorSize: perTier('depthGlow.floorSize', time),
      body: perTier('depthGlow.body', unit),
      bleed: perTier('depthGlow.bleed', unit),
      rings: {
        radius: list('depthGlow.rings.radius', 3, time) as [number, number, number],
        width: time('depthGlow.rings.width'),
        opacity: unit('depthGlow.rings.opacity'),
      },
      easePerSec: time('depthGlow.easePerSec'),
      breatheHz: size('depthGlow.breatheHz'),
      breatheDepth: unit('depthGlow.breatheDepth'),
      veinSpeed: size('depthGlow.veinSpeed'),
    },
    tierPulse: {
      upLife: time('tierPulse.upLife'),
      downLife: time('tierPulse.downLife'),
      denyLife: time('tierPulse.denyLife'),
      radius: list('tierPulse.radius', 3, time) as [number, number, number],
      stagger: size('tierPulse.stagger'),
      upOpacity: unit('tierPulse.upOpacity'),
      downOpacity: unit('tierPulse.downOpacity'),
      kick: size('tierPulse.kick'),
      kickLife: time('tierPulse.kickLife'),
      swell: size('tierPulse.swell'),
      floorBoost: size('tierPulse.floorBoost'),
      dip: unit('tierPulse.dip'),
      deny: { from: time('tierPulse.deny.from'), to: time('tierPulse.deny.to'), opacity: unit('tierPulse.deny.opacity') },
      calmScale: unit('tierPulse.calmScale'),
    },
    closeDodge: {
      hue: hue('closeDodge.hue'),
      hold: size('closeDodge.hold'),
      life: time('closeDodge.life'),
      echoes,
      echoSpan: time('closeDodge.echoSpan'),
      echoOpacity: unit('closeDodge.echoOpacity'),
      sheen: unit('closeDodge.sheen'),
      edgeOpacity: unit('closeDodge.edgeOpacity'),
      ring: {
        life: time('closeDodge.ring.life'),
        from: time('closeDodge.ring.from'),
        to: time('closeDodge.ring.to'),
        opacity: unit('closeDodge.ring.opacity'),
      },
      calmScale: unit('closeDodge.calmScale'),
    },
    relic: {
      hue: hue('relic.hue'),
      glyph: {
        life: time('relic.glyph.life'),
        fade: size('relic.glyph.fade'),
        size: time('relic.glyph.size'),
        height: size('relic.glyph.height'),
        pop: size('relic.glyph.pop'),
        popTime: time('relic.glyph.popTime'),
        glowScale: time('relic.glyph.glowScale'),
        glowOpacity: unit('relic.glyph.glowOpacity'),
      },
      guard: {
        life: time('relic.guard.life'),
        distance: time('relic.guard.distance'),
        arcDeg,
        height: time('relic.guard.height'),
        coverOpacity: unit('relic.guard.coverOpacity'),
        shake: unit('relic.guard.shake'),
      },
      counter: {
        life: time('relic.counter.life'),
        extend: unit('relic.counter.extend'),
        width: time('relic.counter.width'),
        height: size('relic.counter.height'),
        shake: unit('relic.counter.shake'),
      },
      spark: { life: time('relic.spark.life'), size: time('relic.spark.size'), killSize: time('relic.spark.killSize') },
      calmScale: unit('relic.calmScale'),
    },
  };
}

function validateAudio(raw: unknown): AudioContent {
  const file = 'audio.json';
  const r = new Reader(file, raw);
  const layer = (p: string): AudioLayer => {
    const wave = r.str(`${p}.wave`);
    if (!(WAVES as readonly string[]).includes(wave)) {
      throw new ContentError(file, `field "${p}.wave" must be one of ${WAVES.join(', ')} (got "${wave}")`);
    }
    const dur = r.num(`${p}.dur`, { positive: true });
    const attack = r.has(`${p}.attack`) ? r.num(`${p}.attack`, { min: 0 }) : 0.005;
    if (attack > dur) throw new ContentError(file, `field "${p}.attack" must be at most dur (${dur}) (got ${attack})`);
    const freq = r.num(`${p}.freq`, { positive: true });
    const out: AudioLayer = {
      wave: wave as WaveName,
      freq,
      freqEnd: r.has(`${p}.freqEnd`) ? r.num(`${p}.freqEnd`, { positive: true }) : freq,
      dur,
      gain: r.num(`${p}.gain`, { min: 0 }),
      attack,
      delay: r.has(`${p}.delay`) ? r.num(`${p}.delay`, { min: 0 }) : 0,
      stretch: r.has(`${p}.stretch`) ? r.bool(`${p}.stretch`) : false,
    };
    if (out.gain > 1) throw new ContentError(file, `field "${p}.gain" must be at most 1 (got ${out.gain})`);
    if (r.has(`${p}.filter`)) {
      const type = r.str(`${p}.filter.type`);
      if (!(FILTER_TYPES as readonly string[]).includes(type)) {
        throw new ContentError(file, `field "${p}.filter.type" must be one of ${FILTER_TYPES.join(', ')} (got "${type}")`);
      }
      const f: NonNullable<AudioLayer['filter']> = { type: type as FilterTypeName, q: r.num(`${p}.filter.q`, { positive: true }) };
      if (r.has(`${p}.filter.freq`)) f.freq = r.num(`${p}.filter.freq`, { positive: true });
      if (r.has(`${p}.filter.freqEnd`)) f.freqEnd = r.num(`${p}.filter.freqEnd`, { positive: true });
      out.filter = f;
    }
    return out;
  };
  const layers = (p: string): AudioLayer[] => {
    const list = r.arr(p).map((_, i) => layer(`${p}.${i}`));
    if (list.length === 0) throw new ContentError(file, `field "${p}" must have at least one layer`);
    return list;
  };
  const swingSteps = r.arr('swing');
  if (swingSteps.length !== 3) throw new ContentError(file, `field "swing" must list exactly 3 combo steps (got ${swingSteps.length})`);
  const tierTones = (p: string): AudioLayer[][] => {
    const steps = r.arr(p);
    if (steps.length !== 3) throw new ContentError(file, `field "${p}" must list exactly 3 tiers (got ${steps.length})`);
    return steps.map((_, i) => layers(`${p}.${i}`));
  };
  const sounds = {} as Record<SoundName, AudioLayer[]>;
  for (const n of SOUND_NAMES) sounds[n] = layers(`sounds.${n}`);
  const windup = {} as Record<EnemyKindName, AudioLayer[]>;
  for (const k of ENEMY_KINDS) windup[k] = layers(`windup.${k}`);
  const loop = (p: string, keys: string[]): Record<string, number> => {
    const o: Record<string, number> = {};
    for (const k of keys) o[k] = r.num(`${p}.${k}`, { min: 0 });
    for (const k of ['freq', 'cutoff', 'gain']) if (o[k] <= 0) throw new ContentError(file, `field "${p}.${k}" must be greater than 0 (got ${o[k]})`);
    return o;
  };
  const maxVoices = r.num('master.maxVoices', { min: 1 });
  const batch = (k: string): number => r.num(`master.maxPerBatch.${k}`, { min: 1 });
  return {
    master: {
      compressor: {
        threshold: r.num('master.compressor.threshold'),
        knee: r.num('master.compressor.knee', { min: 0 }),
        ratio: r.num('master.compressor.ratio', { min: 1 }),
        attack: r.num('master.compressor.attack', { min: 0 }),
        release: r.num('master.compressor.release', { min: 0 }),
      },
      busGain: r.num('master.busGain', { positive: true }),
      maxVoices,
      maxPerBatch: { hit: batch('hit'), kill: batch('kill'), windup: batch('windup'), swing: batch('swing'), shot: batch('shot') },
      pitchJitter: r.num('master.pitchJitter', { min: 0 }),
      rampSec: r.num('master.rampSec', { positive: true }),
      volumeCurve: r.num('master.volumeCurve', { positive: true }),
    },
    swing: swingSteps.map((_, i) => layers(`swing.${i}`)),
    sounds,
    tierUp: tierTones('tierUp'),
    tierDown: tierTones('tierDown'),
    windup,
    alarm: loop('alarm', ['freq', 'freqHigh', 'pulseHz', 'cutoff', 'gain', 'fadeIn', 'fadeOut']) as AudioContent['alarm'],
  };
}

function validateReplica(raw: unknown): ReplicaContent {
  const file = 'replica.json';
  const r = new Reader(file, raw);
  const clip = (path: string): string => {
    const name = r.str(path);
    if (!name) throw new ContentError(file, `field "${path}" must name a clip (got "")`);
    return name;
  };
  const three = (path: string): void => {
    const n = r.arr(path).length;
    if (n !== 3) throw new ContentError(file, `field "${path}" must list exactly 3 entries, one per combo hit (got ${n})`);
  };
  three('clips.swing');
  three('hitTime');
  const upperBodyRoot = r.str('upperBodyRoot');
  if (!upperBodyRoot) throw new ContentError(file, 'field "upperBodyRoot" must name a bone (got "")');
  const hitTime: [number, number, number] = [r.num('hitTime.0', { positive: true }), r.num('hitTime.1', { positive: true }), r.num('hitTime.2', { positive: true })];
  const swingLead = r.num('swingLead', { min: 0 });
  // a swing starts `swingLead` before its hit frame: a lead as long as a hit time would start it at or past the hit
  const soonest = Math.min(...hitTime);
  if (!(swingLead < soonest)) {
    throw new ContentError(file, `field "swingLead" must be shorter than every hitTime (got ${swingLead}, the shortest hitTime is ${soonest})`);
  }
  return {
    clips: {
      idle: clip('clips.idle'),
      run: { fwd: clip('clips.run.fwd'), back: clip('clips.run.back'), left: clip('clips.run.left'), right: clip('clips.run.right') },
      swing: [clip('clips.swing.0'), clip('clips.swing.1'), clip('clips.swing.2')],
      dash: clip('clips.dash'),
      phaseOut: clip('clips.phaseOut'),
      phaseIn: clip('clips.phaseIn'),
      hurt: clip('clips.hurt'),
      death: clip('clips.death'),
      spawn: clip('clips.spawn'),
    },
    hitTime,
    swingLead,
    runSpeed: r.num('runSpeed', { positive: true }),
    fade: {
      move: r.num('fade.move', { min: 0 }),
      swing: r.num('fade.swing', { min: 0 }),
      dash: r.num('fade.dash', { min: 0 }),
      hurt: r.num('fade.hurt', { min: 0 }),
      death: r.num('fade.death', { min: 0 }),
    },
    upperBodyRoot,
  };
}

/**
 * Validates and returns all game content. Pass `overrides` to replace one or
 * more files (used by tests and, later, the debug tuning panel).
 */
export function loadContent(overrides: Partial<ContentSources> = {}): Content {
  const src: ContentSources = { ...defaultSources, ...overrides };
  const player = validatePlayer(src.player);
  const enemies = validateEnemies(src.enemies);
  return {
    audio: validateAudio(src.audio),
    fx: validateFx(src.fx),
    comms: validateComms(src.comms),
    player,
    link: validateLink(src.link),
    weapons: validateWeapons(src.weapons),
    enemies,
    encounters: validateEncounters(src.encounters, player, enemies),
    replica: validateReplica(src.replica),
  };
}
