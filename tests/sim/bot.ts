// Balance simulation: scripted bots that play the real rules headlessly.
// Not a rule test and not part of `npm test`; run with `npm run sim`.
//
// A bot sees the game state and produces one InputFrame per 1/60 s step, the
// same way the keyboard and mouse do. Its skill is a handful of numbers (how
// often it re-decides, how fast and how reliably it reacts to a telegraph,
// whether it uses the phase step well, whether it hunts jammers). Input is
// never delayed or nudged (there are no low-link penalties since the link rework).
import { createState, step } from '../../src/rules/step';
import type { Content, Enemy, GameEvent, GameState, InputFrame, Vec2 } from '../../src/rules/types';

export const STEP = 1 / 60;

export interface BotProfile {
  name: string;
  /** seconds between re-decisions (target, movement, aim): slow = stale aim and late turns */
  decide: number;
  /** seconds from a telegraph to starting the dodge (jittered 0.7x to 1.5x) */
  reaction: number;
  /** chance to react at all to a lunge telegraph aimed at the bot */
  dodgeLunge: number;
  /** chance to sidestep a bolt once it is fired */
  dodgeBolt: number;
  /** seconds spent doing nothing after each kill (looking around) */
  pauseAfterKill: number;
  /** seconds spent backing away from the nearest enemy after taking a hit (flinch and reposition) */
  retreatAfterHit: number;
  /** aim error, degrees either way */
  aimErrDeg: number;
  /** never: no phase step; panic: fires it at whatever is near, now and then; smart: lines up 2+ enemies or closes the gap to a target */
  phase: 'never' | 'panic' | 'smart';
  /** chase: kill jammers first; ignore: fight whatever is nearest */
  jammer: 'chase' | 'ignore';
}

export const PROFILES: Record<string, BotProfile> = {
  novice: { name: 'novice', retreatAfterHit: 1.0, decide: 0.3, reaction: 0.38, dodgeLunge: 0.45, dodgeBolt: 0.25, pauseAfterKill: 0.6, aimErrDeg: 25, phase: 'panic', jammer: 'ignore' },
  improving: { name: 'improving', retreatAfterHit: 0.7, decide: 0.2, reaction: 0.3, dodgeLunge: 0.65, dodgeBolt: 0.5, pauseAfterKill: 0.4, aimErrDeg: 15, phase: 'panic', jammer: 'chase' },
  improvingIgnore: { name: 'improvingIgnore', retreatAfterHit: 0.7, decide: 0.2, reaction: 0.3, dodgeLunge: 0.65, dodgeBolt: 0.5, pauseAfterKill: 0.4, aimErrDeg: 15, phase: 'panic', jammer: 'ignore' },
  competent: { name: 'competent', retreatAfterHit: 0.35, decide: 0.12, reaction: 0.24, dodgeLunge: 0.85, dodgeBolt: 0.75, pauseAfterKill: 0.2, aimErrDeg: 8, phase: 'smart', jammer: 'chase' },
  competentNoPhase: { name: 'competentNoPhase', retreatAfterHit: 0.35, decide: 0.12, reaction: 0.24, dodgeLunge: 0.85, dodgeBolt: 0.75, pauseAfterKill: 0.2, aimErrDeg: 8, phase: 'never', jammer: 'chase' },
  competentIgnore: { name: 'competentIgnore', retreatAfterHit: 0.35, decide: 0.12, reaction: 0.24, dodgeLunge: 0.85, dodgeBolt: 0.75, pauseAfterKill: 0.2, aimErrDeg: 8, phase: 'smart', jammer: 'ignore' },
  expert: { name: 'expert', retreatAfterHit: 0.1, decide: 0.06, reaction: 0.18, dodgeLunge: 0.97, dodgeBolt: 0.95, pauseAfterKill: 0.05, aimErrDeg: 3, phase: 'smart', jammer: 'chase' },
};

/** Small seeded random number generator (mulberry32), so every run can be repeated. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });
const len = (v: Vec2): number => Math.hypot(v.x, v.z);
const unit = (v: Vec2): Vec2 => {
  const l = len(v);
  return l > 1e-6 ? { x: v.x / l, z: v.z / l } : { x: 1, z: 0 };
};
const rot = (v: Vec2, rad: number): Vec2 => ({
  x: v.x * Math.cos(rad) - v.z * Math.sin(rad),
  z: v.x * Math.sin(rad) + v.z * Math.cos(rad),
});
function segDist(q: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const l2 = ab.x * ab.x + ab.z * ab.z;
  const u = l2 > 0 ? Math.min(1, Math.max(0, ((q.x - a.x) * ab.x + (q.z - a.z) * ab.z) / l2)) : 0;
  return Math.hypot(q.x - (a.x + ab.x * u), q.z - (a.z + ab.z * u));
}

export interface EncounterStats {
  /** seconds from the enemies appearing to the last one dying (or to the bot dying) */
  time: number;
  damage: number;
  /** the part of `damage` that came from bolts */
  boltDamage: number;
  /** seconds of the fight spent in each link tier (0 only human, 1 Synced, 2 Deep, 3 Resonant) */
  tierTime: [number, number, number, number];
  /** the deepest tier reached during the fight */
  topTier: number;
  phases: number;
  phaseDenied: number;
  /** close dodges paid out, relic guards (blocked hits), relic counter-strikes and the kills those made */
  closeDodges: number;
  guards: number;
  counters: number;
  relicKills: number;
  /** every enemy killed in the fight, the relic's kills included */
  kills: number;
  reached: boolean;
  cleared: boolean;
}

export interface RunResult {
  won: boolean;
  /** encounter (0-based) the bot died in, -1 if it won, -2 if the run timed out */
  diedIn: number;
  /** seconds from the start of the run to victory or defeat, intros included */
  time: number;
  encounters: EncounterStats[];
  /** seconds an enemy spent pushing against a pillar without getting closer */
  stuckTime: number;
}

class Bot {
  private nextDecide = 0;
  private pauseUntil = 0;
  private move: Vec2 = { x: 0, z: 0 };
  private aim: Vec2;
  private attack = false;
  private wantPhase: Vec2 | null = null;
  private evadeUntil = 0;
  private evadeDir: Vec2 = { x: 0, z: 0 };
  private pending: { at: number; until: number; dir: Vec2; dash: boolean }[] = [];
  private nextPanicPhase = 0;
  private retreatUntil = 0;

  constructor(
    private p: BotProfile,
    private c: Content,
    private rand: () => number,
  ) {
    this.aim = { x: c.player.spawn.x + 1, z: c.player.spawn.z };
  }

  /** React to what just happened (telegraphs, shots, kills). */
  observe(s: GameState, events: GameEvent[]): void {
    const pl = s.player;
    for (const ev of events) {
      if (ev.type === 'playerHurt') this.retreatUntil = s.time + this.p.retreatAfterHit;
      if (ev.type === 'enemyDied') this.pauseUntil = Math.max(this.pauseUntil, s.time + this.p.pauseAfterKill);
      if (ev.type === 'telegraph') {
        const e = s.enemies.find((x) => x.id === ev.id);
        const k = e && this.c.enemies.kinds[e.kind];
        if (!e || !k?.lunge) continue;
        if (this.rand() > this.p.dodgeLunge) continue;
        const away = unit(sub(pl.pos, e.pos));
        this.pending.push({
          at: s.time + this.p.reaction * (0.7 + 0.8 * this.rand()),
          until: s.time + k.lunge.windup + k.lunge.duration,
          dir: this.sideways(s, away),
          dash: true,
        });
      }
      if (ev.type === 'shot') {
        const e = s.enemies.find((x) => x.id === ev.id);
        if (!e || this.rand() > this.p.dodgeBolt) continue;
        const d = len(sub(pl.pos, e.pos));
        const speed = this.c.enemies.kinds[e.kind].bolt?.speed ?? 9;
        this.pending.push({
          at: s.time + this.p.reaction * (0.7 + 0.8 * this.rand()),
          until: s.time + d / speed + 0.05,
          dir: this.sideways(s, unit(sub(pl.pos, e.pos))),
          dash: false,
        });
      }
    }
  }

  /** The perpendicular of `dir` that points more towards the middle of the arena. */
  private sideways(s: GameState, dir: Vec2): Vec2 {
    const a = { x: -dir.z, z: dir.x };
    const toMid = sub({ x: s.arena.w / 2, z: s.arena.d / 2 }, s.player.pos);
    return a.x * toMid.x + a.z * toMid.z >= 0 ? a : { x: -a.x, z: -a.z };
  }

  private pickTarget(s: GameState): Enemy | null {
    const live = s.enemies.filter((e) => e.state !== 'dead');
    if (live.length === 0) return null;
    const pl = s.player.pos;
    const by = (list: Enemy[]) => list.reduce((a, b) => (len(sub(a.pos, pl)) <= len(sub(b.pos, pl)) ? a : b));
    if (this.p.jammer === 'chase') {
      // go for a jammer, but deal with a rusher that is already on top of you first
      const jam = live.filter((e) => e.kind === 'jammer');
      const crowded = live.some((e) => e.kind !== 'jammer' && e.state !== 'spawning' && len(sub(e.pos, pl)) < 2.2);
      if (jam.length > 0 && !crowded) return by(jam);
    }
    return by(live);
  }

  private decide(s: GameState): void {
    const pl = s.player;
    const w = this.c.weapons;
    const target = this.pickTarget(s);
    this.wantPhase = null;
    if (!target || s.time < this.pauseUntil) {
      this.move = { x: 0, z: 0 };
      this.attack = false;
      return;
    }
    const to = sub(target.pos, pl.pos);
    const d = len(to);
    const reach = w.arcCutter.range + target.radius;
    const err = ((this.rand() * 2 - 1) * this.p.aimErrDeg * Math.PI) / 180;
    const aimDir = rot(unit(to), err);
    this.aim = { x: pl.pos.x + aimDir.x * Math.max(d, 1), z: pl.pos.z + aimDir.z * Math.max(d, 1) };
    this.move = d > reach - 0.3 ? unit(to) : { x: 0, z: 0 };
    this.attack = d <= reach + 0.2 && target.state !== 'spawning';

    // phase step
    const ps = w.phaseStep;
    const ready = pl.phase.cooldown === 0 && s.link.tier >= this.c.link.phaseMinTier;
    if (!ready || this.p.phase === 'never') return;
    const hittable = s.enemies.filter((e) => e.state !== 'dead' && e.state !== 'spawning');
    const hitsAlong = (dir: Vec2): number => {
      const end = { x: pl.pos.x + dir.x * ps.distance, z: pl.pos.z + dir.z * ps.distance };
      return hittable.filter((e) => segDist(e.pos, pl.pos, end) - e.radius <= ps.pathRadius).length;
    };
    if (this.p.phase === 'smart') {
      let best: { dir: Vec2; n: number } | null = null;
      for (const e of hittable) {
        const dir = unit(sub(e.pos, pl.pos));
        const n = hitsAlong(dir);
        if (!best || n > best.n) best = { dir, n };
      }
      const far = target.state !== 'spawning' && d > 2.5 && d < ps.distance + 1; // close the gap and hit on the way
      if (best && best.n >= 2) this.wantPhase = best.dir;
      else if (far) this.wantPhase = unit(to);
    } else if (s.time >= this.nextPanicPhase && target.state !== 'spawning' && d < ps.distance + 1) {
      // a new player presses it when something is close-ish, roughly every few seconds
      this.wantPhase = aimDir;
      this.nextPanicPhase = s.time + 3 + 5 * this.rand();
    }
  }

  frame(s: GameState): InputFrame {
    const pl = s.player;
    if (s.time >= this.nextDecide) {
      this.decide(s);
      this.nextDecide = s.time + this.p.decide;
    }
    let move = this.move;
    let dash = false;
    this.pending = this.pending.filter((q) => {
      if (s.time < q.at) return true;
      if (s.time < q.until) {
        this.evadeUntil = Math.max(this.evadeUntil, q.until);
        this.evadeDir = q.dir;
        if (q.dash && pl.dash.cooldown === 0) dash = true;
      }
      return false;
    });
    if (s.time < this.retreatUntil) {
      const near = s.enemies
        .filter((e) => e.state !== 'dead' && e.state !== 'spawning')
        .sort((a, b) => len(sub(a.pos, pl.pos)) - len(sub(b.pos, pl.pos)))[0];
      if (near) {
        // back off, sliding along a wall rather than stopping in a corner
        const away = unit(sub(pl.pos, near.pos));
        const side = this.sideways(s, away);
        const edge = Math.min(pl.pos.x, pl.pos.z, s.arena.w - pl.pos.x, s.arena.d - pl.pos.z);
        move = edge < 1.5 ? unit({ x: away.x + 2 * side.x, z: away.z + 2 * side.z }) : away;
      }
    }
    if (s.time < this.evadeUntil) move = this.evadeDir;

    let aim = this.aim;
    let phase = false;
    if (this.wantPhase) {
      aim = { x: pl.pos.x + this.wantPhase.x * 3, z: pl.pos.z + this.wantPhase.z * 3 };
      phase = true;
      this.wantPhase = null;
    }

    return { move, aim, attack: this.attack, dash, phase };
  }
}

const emptyStats = (): EncounterStats => ({
  time: 0,
  damage: 0,
  boltDamage: 0,
  tierTime: [0, 0, 0, 0],
  topTier: 0,
  phases: 0,
  phaseDenied: 0,
  closeDodges: 0,
  guards: 0,
  counters: 0,
  relicKills: 0,
  kills: 0,
  reached: false,
  cleared: false,
});

/** Plays one whole run (all encounters, or until the bot dies). `maxSeconds` guards against a stalemate. */
export function runOnce(c: Content, profile: BotProfile, seed: number, maxSeconds = 900): RunResult {
  const s = createState(c);
  const rand = rng(seed);
  const bot = new Bot(profile, c, rand);
  const stats = c.encounters.list.map(emptyStats);
  let stuckTime = 0;
  const lastDist = new Map<number, number>();

  while (s.time < maxSeconds) {
    const idx = s.encounter.index;
    const fighting = s.encounter.status === 'fighting';
    const hadBolts = s.projectiles.length;
    const events = step(s, bot.frame(s), STEP, c);
    bot.observe(s, events);
    const st = stats[idx];
    if (fighting) {
      st.reached = true;
      st.time += STEP;
      st.tierTime[s.link.tier] += STEP;
      st.topTier = Math.max(st.topTier, s.link.tier);
    }
    for (const ev of events) {
      if (ev.type === 'playerHurt') {
        st.damage += ev.damage;
        if (hadBolts > s.projectiles.length) st.boltDamage += ev.damage;
      }
      if (ev.type === 'phase') st.phases += 1;
      if (ev.type === 'phaseDenied') st.phaseDenied += 1;
      if (ev.type === 'closeDodge') st.closeDodges += 1;
      if (ev.type === 'relicGuard') st.guards += 1;
      if (ev.type === 'relicCounter') st.counters += 1;
      if (ev.type === 'tierUp') st.topTier = Math.max(st.topTier, ev.tier);
      if (ev.type === 'enemyDied') {
        st.kills += 1;
        if (ev.relic) st.relicKills += 1;
      }
      if (ev.type === 'encounterCleared') stats[ev.index].cleared = true;
      if (ev.type === 'victory') return { won: true, diedIn: -1, time: s.time, encounters: stats, stuckTime };
      if (ev.type === 'defeat') return { won: false, diedIn: idx, time: s.time, encounters: stats, stuckTime };
    }
    // enemies that are trying to close in but are held against a pillar
    for (const e of s.enemies) {
      if (e.state !== 'chase') continue;
      const d = len(sub(e.pos, s.player.pos));
      const prev = lastDist.get(e.id);
      lastDist.set(e.id, d);
      const k = c.enemies.kinds[e.kind];
      const wantsCloser = k.lunge ? d > k.lunge.triggerRange : k.keepAway ? d > k.keepAway.max : true;
      const atPillar = s.arena.pillars.some((pl) => len(sub(e.pos, pl.pos)) <= pl.r + e.radius + 0.02);
      if (wantsCloser && atPillar && prev !== undefined && prev - d < k.speed * STEP * 0.25) stuckTime += STEP;
    }
  }
  return { won: false, diedIn: -2, time: s.time, encounters: stats, stuckTime };
}
