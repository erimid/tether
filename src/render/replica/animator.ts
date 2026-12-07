// Plays the replica's clips in a fight. It only reacts: the rules' events
// (a swing, a dash, a hurt...) start clips and the rule state (velocity,
// facing, dead, dashing) steers the running ones. It never feeds anything back,
// so animation can't delay, cancel or override input; the rules land each hit
// on the step they always did, and the swing clips are timed to it.
//
// Two layers on one mixer, each from the split clips (anim.ts splitClip): the
// lower body (root, pelvis, legs) and the upper body (from replica.json's
// upperBodyRoot up). Locomotion (idle and the four runs, blended by
// runWeights) runs on both all the time. A "shot" (a one-off clip) fades in on
// top of it: swings 1 and 2 on the upper body only, so the legs keep running;
// swing 3 (the spinning finisher, its spin on the root bone) and dash, phase,
// hurt, death and spawn on both. The weights of each layer always add up to 1,
// so the model's ready stance (stance.ts) never bleeds through.
import * as THREE from 'three';
import type { ReplicaContent } from '../../content/index';
import type { GameEvent, Vec2 } from '../../rules/types';
import { locomotionRate, runWeights, splitClip, swingRate, swingStart, upperBodyBones, type RunWeights } from './anim';

export interface AnimInput {
  /** ground velocity (units per second, floor frame) */
  vel: Vec2;
  facing: Vec2;
  /** the player's top run speed now (it rises with the link tier) */
  speed: number;
  dead: boolean;
  /** the rules' dash is still running */
  dashing: boolean;
}

export interface Animator {
  /** `attackSpeed`: the tier's attack speed (link.json tierMods) when the event happened */
  onEvent(ev: GameEvent, attackSpeed: number): void;
  /** Advances the clips by `dt` visual seconds (0 or less: nothing changes; capped at 0.1). */
  update(dt: number, p: AnimInput): void;
  /**
   * For the frames of a hit-stop, in place of update (`dt`: real seconds). Everything
   * holds its frozen pose except a swing that has not reached its hit frame yet: it
   * plays on to that frame and waits there. So the freeze shows the blade on the
   * enemy it just hit, while the hit's flash is still up, instead of the wind-up.
   */
  strike(dt: number): void;
  /** Back to the start of `spawn`, at once: no swing, hurt or death left over. */
  reset(): void;
  /** Debug: plays any clip once on the full body. Unknown names are ignored. */
  play(name: string): void;
  /** The clip each layer is mostly showing now. */
  current(): { upper: string; lower: string };
  /** Every clip half in play (`swing_1:upper`...), with its weight, clip time and rate. For tests and the debug panel. */
  inspect(): Record<string, { weight: number; time: number; timeScale: number }>;
  /** The clip names, for the debug panel's picker. The same list every call. */
  names(): string[];
  dispose(): void;
}

/** A frame gap above this is clamped to it (pause, tab away). */
const MAX_STEP = 0.1;
/** A swing never plays slower than this, whatever the attack speed says. */
const MIN_SWING_RATE = 0.1;
const LOCO: (keyof RunWeights)[] = ['idle', 'fwd', 'back', 'left', 'right'];
type Half = 'upper' | 'lower';

interface Shot {
  name: string;
  action: THREE.AnimationAction;
  w: number;
  /** 1 while it is the clip showing, 0 once it fades out */
  target: 0 | 1;
  /** seconds to fade fully in or out */
  fade: number;
  /** holds its last frame forever (death) */
  hold: boolean;
  /** holds its last frame while the rules' dash runs */
  waitDash: boolean;
  /** when it ends another clip takes over at once (phase_out > phase_in); only the lower half's copy calls it (the legs: no move takes them alone) */
  next?: () => void;
  chained: boolean;
}

interface Layer {
  half: Half;
  shots: Shot[];
  /** locomotion's share of the layer */
  loco: number;
  locoActions: Partial<Record<keyof RunWeights, THREE.AnimationAction>>;
}

const finite = (v: number, or: number) => (Number.isFinite(v) ? v : or);
const EPS = 1e-6;

/**
 * Drops position and scale tracks that never move off the bone's own value:
 * most of the clips' 195 tracks. The mixer then leaves those bones alone, which
 * is the same pose for less work. Rotations stay (the ready stance has turned
 * the bones, so a constant rotation still matters).
 */
function dropStaticTracks(clip: THREE.AnimationClip, root: THREE.Object3D): THREE.AnimationClip {
  const tracks = clip.tracks.filter((track) => {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
    if (propertyName !== 'position' && propertyName !== 'scale') return true;
    const node = root.getObjectByName(nodeName);
    if (!node) return true;
    const v = node[propertyName as 'position' | 'scale'];
    const own = [v.x, v.y, v.z];
    for (let i = 0; i < track.values.length; i++) if (Math.abs(track.values[i] - own[i % 3]) > 1e-5) return true;
    return false;
  });
  return new THREE.AnimationClip(clip.name, clip.duration, tracks, clip.blendMode);
}

export function createAnimator(root: THREE.Object3D, clips: THREE.AnimationClip[], c: ReplicaContent): Animator {
  const mixer = new THREE.AnimationMixer(root);
  const bones: { name: string; parent: string | null }[] = [];
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.push({ name: o.name, parent: (o.parent as THREE.Bone | null)?.isBone ? o.parent!.name : null });
  });
  const upperSet = upperBodyBones(c.upperBodyRoot, bones);
  const halves = new Map<string, { upper: THREE.AnimationClip; lower: THREE.AnimationClip }>();
  for (const clip of clips) halves.set(clip.name, splitClip(dropStaticTracks(clip, root), upperSet));
  const action = (name: string, half: Half): THREE.AnimationAction | null => {
    const h = halves.get(name);
    return h ? mixer.clipAction(h[half]) : null;
  };

  const layers: Record<Half, Layer> = {
    upper: { half: 'upper', shots: [], loco: 1, locoActions: {} },
    lower: { half: 'lower', shots: [], loco: 1, locoActions: {} },
  };
  /** the two layers, as one fixed list: walked every frame without allocating */
  const LAYERS: readonly Layer[] = [layers.upper, layers.lower];
  const locoName: Record<keyof RunWeights, string> = { idle: c.clips.idle, ...c.clips.run };
  for (const layer of LAYERS) {
    for (const k of LOCO) {
      const a = action(locoName[k], layer.half);
      if (!a) continue;
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.setEffectiveWeight(0);
      a.play();
      layer.locoActions[k] = a;
    }
  }
  /** the locomotion blend now, eased toward runWeights */
  const blend: RunWeights = { idle: 1, fwd: 0, back: 0, left: 0, right: 0 };
  let dead = false;
  /** the replica was moving at the last update (above runWeights' standing-still share) */
  let moving = false;
  // scratch for update(), reused every frame
  const want: RunWeights = { idle: 1, fwd: 0, back: 0, left: 0, right: 0 };
  const vel = { x: 0, z: 0 };
  const nexts: (() => void)[] = [];

  const top = (l: Layer): Shot | undefined => {
    const s = l.shots[l.shots.length - 1];
    return s && s.target === 1 ? s : undefined;
  };

  function startShot(l: Layer, name: string, o: { start?: number; rate?: number; fade: number; hold?: boolean; waitDash?: boolean; next?: () => void; chained?: boolean }): void {
    const a = action(name, l.half);
    if (!a) return;
    // the same clip again (a new combo before the old swing faded): restart it, keeping its weight
    const i = l.shots.findIndex((s) => s.action === a);
    const w = i >= 0 ? l.shots[i].w : 0;
    if (i >= 0) l.shots.splice(i, 1);
    // whatever was showing fades out as this one fades in
    for (const s of l.shots) {
      s.target = 0;
      s.fade = o.fade;
    }
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.timeScale = o.rate ?? 1;
    a.time = Math.min(o.start ?? 0, a.getClip().duration);
    a.setEffectiveWeight(w);
    a.play();
    l.shots.push({ name, action: a, w, target: 1, fade: o.fade, hold: o.hold ?? false, waitDash: o.waitDash ?? false, next: o.next, chained: o.chained ?? false });
  }

  function full(name: string, o: { rate?: number; fade: number; hold?: boolean; waitDash?: boolean; next?: () => void }): void {
    startShot(layers.upper, name, { ...o, next: undefined, chained: !!o.next });
    startShot(layers.lower, name, { ...o, chained: !!o.next });
  }

  const has = (name: string) => halves.has(name);
  const nameList = [...halves.keys()];
  /** phase_out has ended: phase_in takes over, but only on a half still showing phase_out (a swing started meanwhile keeps the arms) */
  const land = (): void => {
    for (const l of LAYERS) {
      if (top(l)?.name === c.clips.phaseOut) startShot(l, c.clips.phaseIn, { fade: c.fade.dash });
    }
  };
  /** a move the player made (swing, dash, phase step) is showing on this layer */
  const inputMove = (l: Layer): boolean => {
    const s = top(l);
    if (!s) return false;
    const n = s.name;
    return c.clips.swing.includes(n) || n === c.clips.dash || n === c.clips.phaseOut || n === c.clips.phaseIn;
  };

  /** Applies the weights: each layer's shares are normalised to add up to 1. */
  function applyWeights(): void {
    for (const l of LAYERS) {
      let total = l.loco;
      for (const s of l.shots) total += s.w;
      if (!(total > 0)) {
        l.loco = 1;
        total = 1;
      }
      l.loco /= total;
      for (const s of l.shots) {
        s.w /= total;
        s.action.setEffectiveWeight(s.w);
      }
      for (const k of LOCO) l.locoActions[k]?.setEffectiveWeight(blend[k] * l.loco);
    }
  }

  /** `show`: pose the bones at once. Off when an event resets it, so a hit-stop's frozen pose still holds. */
  function reset(show = true): void {
    dead = false;
    moving = false;
    for (const l of LAYERS) {
      for (const s of l.shots) s.action.stop();
      l.shots = [];
      l.loco = 0;
    }
    for (const k of LOCO) blend[k] = k === 'idle' ? 1 : 0;
    for (const l of LAYERS) for (const k of LOCO) if (l.locoActions[k]) l.locoActions[k]!.time = 0;
    if (has(c.clips.spawn)) {
      full(c.clips.spawn, { fade: c.fade.move });
      for (const l of LAYERS) for (const s of l.shots) s.w = 1;
    } else {
      for (const l of LAYERS) l.loco = 1;
    }
    applyWeights();
    // show the spawn's first frame now, even while paused
    if (show) mixer.update(0);
  }

  function die(): void {
    if (dead) return;
    dead = true;
    full(c.clips.death, { fade: c.fade.death, hold: true });
  }

  function hurt(upperOnly: boolean): void {
    // a hurt never shows over a move the player made: it would look like the move was cancelled
    if (inputMove(layers.upper) || inputMove(layers.lower)) return;
    // on the move, the legs keep running: a full-body hurt would slide them along the floor
    if (upperOnly || moving) startShot(layers.upper, c.clips.hurt, { fade: c.fade.hurt });
    else full(c.clips.hurt, { fade: c.fade.hurt });
  }

  reset();

  return {
    onEvent(ev, attackSpeed) {
      // The run is won: nothing special. The move in flight (often the swing that made
      // the last kill) plays out and the replica settles into its ready stance. Not the
      // spawn clip: it opens slumped, which after a win would read as a collapse.
      if (ev.type === 'victory') return;
      // events can arrive during a hit-stop: the pose shows on the next update
      if (ev.type === 'encounterStart') {
        if (dead) reset(false);
        return;
      }
      if (ev.type === 'defeat') return die();
      if (dead) return;
      const rate = Math.max(MIN_SWING_RATE, finite(swingRate(attackSpeed), 1));
      switch (ev.type) {
        case 'swing': {
          const name = c.clips.swing[ev.step - 1];
          // the finisher spins the whole body (its spin is on the root bone): full body, from the start
          if (ev.step === 3) full(name, { rate, fade: c.fade.swing });
          else startShot(layers.upper, name, { start: swingStart(c.hitTime[ev.step - 1], c.swingLead), rate, fade: c.fade.swing });
          break;
        }
        case 'dash':
          full(c.clips.dash, { fade: c.fade.dash, waitDash: true });
          break;
        case 'phase':
          full(c.clips.phaseOut, { fade: c.fade.dash, next: land });
          break;
        case 'playerHurt':
          hurt(false);
          break;
        // the relic took the blow: a jolt through the chest, the legs keep going
        case 'relicGuard':
          hurt(true);
          break;
        // the relic strikes on its own; its flash on the suit lights shows it (actors.ts)
        case 'relicCounter':
        default:
          break;
      }
    },
    update(rawDt, p) {
      if (!(rawDt > 0)) return;
      const dt = Math.min(rawDt, MAX_STEP);
      if (p.dead) die();
      else if (dead) reset(false);

      // locomotion: which run clips, and how fast the feet go
      const vx = finite(p.vel.x, 0);
      const vz = finite(p.vel.z, 0);
      const ok = Number.isFinite(p.vel.x) && Number.isFinite(p.vel.z) && p.speed > 0;
      vel.x = ok ? vx : 0;
      vel.z = ok ? vz : 0;
      runWeights(vel, p.facing, ok ? p.speed : 1, want);
      moving = want.idle < 1;
      // the player moved: spawn (slumped, rising) steps aside at once, so the
      // replica runs instead of gliding along in the spawn pose
      if (moving) {
        for (const l of LAYERS) {
          const s = top(l);
          if (s && s.name === c.clips.spawn) {
            s.target = 0;
            s.fade = c.fade.move;
          }
        }
      }
      const k = Math.min(1, dt / Math.max(EPS, c.fade.move));
      for (const key of LOCO) blend[key] += (want[key] - blend[key]) * k;
      const rate = locomotionRate(Math.hypot(vel.x, vel.z), c.runSpeed);
      for (const l of LAYERS) for (const key of LOCO) if (key !== 'idle' && l.locoActions[key]) l.locoActions[key]!.timeScale = rate;

      // shots fade in and out; locomotion takes what is left
      for (const l of LAYERS) {
        const now = top(l);
        for (const s of l.shots) {
          const step = s.fade > 0 ? dt / s.fade : 1;
          s.w = s.target === 1 ? Math.min(1, s.w + step) : Math.max(0, s.w - step);
        }
        const step = now ? (now.fade > 0 ? dt / now.fade : 1) : dt / Math.max(EPS, c.fade.move);
        l.loco = now ? Math.max(0, l.loco - step) : Math.min(1, l.loco + step);
        // drop the shots that have faded out, in place
        let keep = 0;
        for (const s of l.shots) {
          if (s.target === 0 && s.w <= 0) s.action.stop();
          else l.shots[keep++] = s;
        }
        l.shots.length = keep;
      }
      applyWeights();
      mixer.update(dt);

      // a finished shot hands over: to the next clip, or back to locomotion
      nexts.length = 0;
      for (const l of LAYERS) {
        const s = top(l);
        if (!s || s.hold) continue;
        if (s.action.time < s.action.getClip().duration - EPS) continue;
        if (s.waitDash && p.dashing) continue;
        if (s.chained) {
          if (s.next) nexts.push(s.next);
          continue;
        }
        s.target = 0;
        s.fade = c.fade.move;
      }
      for (const n of nexts) n();
      nexts.length = 0;
    },
    strike(rawDt) {
      if (!(rawDt > 0) || dead) return;
      const dt = Math.min(rawDt, MAX_STEP);
      let moved = false;
      for (const l of LAYERS) {
        const s = top(l);
        if (!s) continue;
        const i = c.clips.swing.indexOf(s.name);
        if (i < 0) continue;
        const hit = Math.min(c.hitTime[i], s.action.getClip().duration);
        if (s.action.time >= hit - EPS && s.w >= 1) continue;
        s.action.time = Math.max(s.action.time, Math.min(hit, s.action.time + dt * s.action.timeScale));
        const step = s.fade > 0 ? dt / s.fade : 1;
        for (const o of l.shots) o.w = o === s ? Math.min(1, o.w + step) : Math.max(0, o.w - step);
        l.loco = Math.max(0, l.loco - step);
        moved = true;
      }
      if (!moved) return;
      applyWeights();
      // pose the bones without moving any clip on
      mixer.update(0);
    },
    reset: () => reset(),
    play(name) {
      if (!has(name)) return;
      // Debug only. `death` holds its last frame like the real one, but the animator is
      // not `dead`: the next event or debug clip moves the replica again, which is what
      // a clip preview wants. (A real death comes through `defeat` or the rule state.)
      full(name, { fade: c.fade.move, hold: name === c.clips.death });
    },
    current() {
      const name = (l: Layer): string => {
        const s = top(l);
        if (s) return s.name;
        let best: keyof RunWeights = 'idle';
        for (const k of LOCO) if (blend[k] > blend[best] + EPS) best = k;
        return locoName[best];
      };
      return { upper: name(layers.upper), lower: name(layers.lower) };
    },
    inspect() {
      const out: Record<string, { weight: number; time: number; timeScale: number }> = {};
      for (const l of LAYERS) {
        for (const a of [...Object.values(l.locoActions), ...l.shots.map((s) => s.action)]) {
          if (!a) continue;
          out[a.getClip().name] = { weight: a.getEffectiveWeight(), time: a.time, timeScale: a.timeScale };
        }
      }
      return out;
    },
    names: () => nameList,
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
}
