// Shared rule types. Rules (src/rules/**) are pure TypeScript: they never
// import three, src/render, src/ui or src/audio.
export type { Content } from '../content/index';

/** A point or direction on the arena floor (x across, z down the screen). */
export type Vec2 = { x: number; z: number };

/** One fixed step's input. `aim` is a world point; buttons are "pressed this frame". */
export interface InputFrame {
  move: Vec2;
  aim: Vec2;
  attack: boolean;
  dash: boolean;
  phase: boolean;
}

export interface Player {
  pos: Vec2;
  facing: Vec2;
  hp: number;
  maxHp: number;
  radius: number;
  /** active: seconds of dash left; cooldown: seconds until the next dash; dir: unit direction */
  dash: { active: number; cooldown: number; dir: Vec2 };
  /** seconds of invulnerability left */
  invuln: number;
  /**
   * Arc cutter combo. step: the last hit landed (0 = none); window: seconds left to
   * chain the next hit; cooldown: seconds until the next swing may start (the
   * between-hits gap, or the recovery after hit 3); queued: an attack pressed
   * during the between-hits gap, swung as soon as the gap ends.
   */
  combo: { step: 0 | 1 | 2 | 3; window: number; cooldown: number; queued: boolean };
  /** phase step: seconds until it can be used again */
  phase: { cooldown: number };
  /**
   * Close dodges waiting to be confirmed: ids of attacks (a lunging enemy, a
   * shooter winding up, or a bolt in flight) that were about to hit when a dash
   * or phase step started. Each pays out `closeDodge` once, when that attack
   * misses; it is dropped if the attack hits or goes away.
   */
  dodging: number[];
}

export type EnemyKind = 'rusher' | 'shooter' | 'jammer' | 'elite';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  pos: Vec2;
  hp: number;
  maxHp: number;
  radius: number;
  state: 'spawning' | 'chase' | 'windup' | 'attack' | 'recover' | 'dead';
  t: number;
  aimDir: Vec2;
}

export interface Projectile {
  id: number;
  pos: Vec2;
  vel: Vec2;
  damage: number;
  /** seconds left before it fizzles */
  life: number;
  radius: number;
}

/** 0 = only human, 1 Synced, 2 Deep, 3 Resonant. */
export type Tier = 0 | 1 | 2 | 3;

/**
 * The link: how deeply the captain is in the replica's body. `depth` runs from
 * 0 to link.json `max`; `tier` always equals tierOf(depth) after any link
 * change; `pullAway` is the seconds left of the ship pulling away (0 = none).
 */
export interface LinkState {
  depth: number;
  tier: Tier;
  pullAway: number;
}

/** Where a hit on the player came from: the attacker (or bolt) position, and the attacker's id when known. */
export interface HitSource {
  pos: Vec2;
  enemyId?: number;
}

/**
 * The relic (Tier 3, or `forced` from the debug panel). `guardCd`, `counterCd`:
 * seconds until it can block a hit / counter-strike again (0 = ready).
 * `held`: only inside one step() while hits are landing, the hits from in front
 * of the player waiting to see whether a hit from outside the facing claims the
 * guard first (see relic.ts). Never present between steps.
 */
export interface RelicState {
  guardCd: number;
  counterCd: number;
  forced: boolean;
  held?: { damage: number; source?: HitSource }[];
}

export interface GameState {
  time: number;
  player: Player;
  enemies: Enemy[];
  projectiles: Projectile[];
  link: LinkState;
  relic: RelicState;
  /** `reinforced`: reinforcement groups already sent in the current encounter (absent = none yet). */
  encounter: { index: number; status: 'intro' | 'fighting' | 'cleared' | 'victory' | 'defeat'; t: number; reinforced?: number };
  arena: { w: number; d: number; pillars: { pos: Vec2; r: number }[] };
  nextId: number;
  settings: { godMode: boolean };
}

export type GameEvent =
  | { type: 'swing'; step: 1 | 2 | 3 }
  /** `finisher`: the arc cutter's combo hit 3; `relic`: the relic's counter-strike, not the player */
  | { type: 'hit'; targetId: number; damage: number; pos: Vec2; finisher?: true; relic?: true }
  | { type: 'playerHurt'; damage: number }
  /** `phase`: killed by the phase step; `relic`: killed by the relic's counter-strike */
  | { type: 'enemyDied'; id: number; kind: EnemyKind; pos: Vec2; phase?: true; relic?: true }
  | { type: 'telegraph'; id: number; kind: EnemyKind; duration: number }
  | { type: 'dash' }
  | { type: 'phase'; from: Vec2; to: Vec2 }
  /** `blocked`: a wall or pillar is in the way (otherwise the link isn't deep enough yet). */
  | { type: 'phaseDenied'; blocked?: true }
  /** a dash or phase step got the player out of an attack in its last moments; `pos`: where the player is */
  | { type: 'closeDodge'; pos: Vec2 }
  /** the link reached a new tier; one event per threshold crossed, in order */
  | { type: 'tierUp'; tier: 1 | 2 | 3 }
  | { type: 'tierDown'; tier: 0 | 1 | 2 }
  /** the relic blocked a hit: `pos` the player, `from` where the hit came from */
  | { type: 'relicGuard'; pos: Vec2; from: Vec2 }
  /** the relic struck enemy `targetId` (its `hit` / `enemyDied` follow, marked `relic`) */
  | { type: 'relicCounter'; targetId: number; from: Vec2; to: Vec2 }
  | { type: 'pullAwayStart' }
  | { type: 'pullAwayEnd' }
  | { type: 'encounterStart'; index: number }
  | { type: 'encounterCleared'; index: number }
  | { type: 'victory' }
  | { type: 'defeat' }
  | { type: 'shot'; id: number };
