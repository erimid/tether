// createRenderer: the game view. Owns the WebGL canvas (letterboxed to at most
// 16:9 inside `container`), the cargo-hold scene, the actors and the camera.
// It only reads GameState and GameEvents; it never changes them.
import * as THREE from 'three';
import type { Content, GameEvent, GameState, Vec2 } from '../rules/types';
import { getSettings } from '../settings';
import { createFxLayer, type FxLayer } from './fx';
import { createEdgeOverlay, type EdgeOverlay } from './overlay';
import { feelFromEvents, flickerDip, MAX_VISUAL_FRAME, Shake, STEADY_DIP, STEADY_EDGE, VisualClock } from './feel';
import { createMaterialKit, PALETTE } from './materials';
import { buildHold, type Hold } from './scene';
import { createActorLayer, type ActorLayer, type ReplicaSpeeds } from './actors';
import { loadReplica, REPLICA_LOAD_TIMEOUT_MS, REPLICA_URL, withDeadline } from './replica/load';
import { tierMods } from '../rules/link';
import { boxCorners, createIsoCamera, fitCamera, fitViewport, ndcToFloor } from './camera';

export interface GameRenderer {
  /**
   * Draws one frame. `events`: everything the rules emitted since the last
   * frame; they drive the effects (slash arcs, hit-stop, shake, telegraphs).
   * `opts.holdFxAt`: the effects clock (see fxTime) never runs past this, so
   * a pause menu or a frozen screenshot holds every effect mid-flight.
   */
  render(s: GameState, alpha: number, events: GameEvent[], opts?: { holdFxAt?: number }): void;
  /**
   * Shots-only `?showcase=closer`: scales the view box about its centre. It
   * sticks: every camera re-fit (resize, arena rebuild) applies it again.
   */
  setCameraScale(scale: number): void;
  /**
   * Seconds on the effects clock. It runs in real time except during a
   * hit-stop, which is visual only: rule time never pauses for it.
   */
  fxTime(): number;
  /** The game view (canvas) rect in CSS px; UI lays out around it. */
  viewRect(): DOMRect;
  /** Unprojects a screen point (client px) onto the floor (y = 0). Rule coords, or null. */
  screenToFloor(clientX: number, clientY: number): Vec2 | null;
  /**
   * Settles once the replica model's load is over, whether it loaded or failed
   * (a failure logs console.error and keeps the capsule). It never rejects.
   * The title holds "Click to start" until then.
   */
  readonly replicaReady: Promise<void>;
  /** Restart or debug jump: the replica's clips go back to the spawn clip. */
  resetReplica(): void;
  /** The replica's clip names (empty until the model loads, or if it has none), for the debug panel. */
  replicaClips(): string[];
  /** Debug: plays one of the replica's clips. */
  playReplicaClip(name: string): void;
  dispose(): void;
}

const MAX_DPR = 2;

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export interface RendererOptions {
  /** The game content: effect tuning (fx.json), weapon reach and enemy attacks for the telegraphs. */
  content: Content;
}

export function createRenderer(container: HTMLElement, opts: RendererOptions): GameRenderer {
  const content = opts.content;
  const fxc = content.fx;
  let overlay: EdgeOverlay | null = null;
  const canvas = document.createElement('canvas');
  canvas.className = 'game-view';
  Object.assign(canvas.style, { position: 'absolute', display: 'block', outline: 'none' } satisfies Partial<CSSStyleDeclaration>);
  container.prepend(canvas);

  const layout = (): { w: number; h: number } => {
    const vb = fitViewport(container.clientWidth, container.clientHeight);
    canvas.style.left = `${vb.left}px`;
    canvas.style.top = `${vb.top}px`;
    canvas.style.width = `${vb.width}px`;
    canvas.style.height = `${vb.height}px`;
    overlay?.layout(vb.left, vb.top, vb.width, vb.height);
    return { w: vb.width, h: vb.height };
  };

  if (!webglAvailable()) {
    // No WebGL (very old GPU or disabled): show a plain note instead of throwing.
    layout();
    const note = document.createElement('div');
    note.textContent = 'This game needs WebGL, which is not available in this browser.';
    Object.assign(note.style, {
      position: 'absolute',
      inset: '0',
      display: 'grid',
      placeItems: 'center',
      color: '#c8d2e1',
      font: '16px system-ui, sans-serif',
    } satisfies Partial<CSSStyleDeclaration>);
    container.appendChild(note);
    return {
      render() {},
      setCameraScale() {},
      fxTime: () => 0,
      viewRect: () => canvas.getBoundingClientRect(),
      screenToFloor: () => null,
      replicaReady: Promise.resolve(),
      resetReplica() {},
      replicaClips: () => [],
      playReplicaClip() {},
      dispose() {
        canvas.remove();
        note.remove();
      },
    };
  }

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setClearColor(PALETTE.background);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.background);
  const kit = createMaterialKit();
  let hold: Hold | null = null;
  let holdKey = '';
  const replicaSpeeds: ReplicaSpeeds = { attackSpeed: 1, runSpeed: 0 };
  const actors: ActorLayer = createActorLayer(kit, fxc, () => content.enemies.spawnDuration, {
    content: content.replica,
    // the tier mods, read once a frame into one reused object
    speeds: (s) => {
      const m = tierMods(s, content);
      replicaSpeeds.attackSpeed = m.attackSpeed;
      replicaSpeeds.runSpeed = content.player.speed * m.moveSpeed;
      return replicaSpeeds;
    },
  });
  const fx: FxLayer = createFxLayer(kit, content);
  scene.add(actors.group, fx.group);
  // the replica model loads while the title shows; play waits for it (replicaReady).
  // On a failure the capsule stays, so the game is still playable.
  let disposed = false;
  // a stalled request gives up after REPLICA_LOAD_TIMEOUT_MS, so the title never waits forever
  const replicaReady: Promise<void> = withDeadline(loadReplica(REPLICA_URL), REPLICA_LOAD_TIMEOUT_MS)
    .then((asset) => {
      if (disposed) return;
      actors.setReplica(asset);
      document.body.dataset.replica = 'ready';
    })
    .catch((err: unknown) => {
      // keeps the capsule, so the game stays playable; the smoke test fails on this
      console.error('replica failed to load', err);
    });
  // screen-edge effects sit right above the canvas, under any UI added later
  overlay = createEdgeOverlay(canvas, fxc.closeDodge.hue);

  // ---- feel: the visual clock (hit-stop), shake, and eased screen-edge levels ----
  const clock = new VisualClock();
  const shake = new Shake(fxc.shake);
  const carry = { heavy: false };
  let lastNow = NaN;
  let pull = 0;
  let hurt = 0;
  /** close dodge: 1 right after it, fading (the pale breath round the screen edge) */
  let slow = 0;
  /** close dodge: seconds the enemies and bolts still hold their pose */
  let worldHold = 0;
  const basePos = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();

  const camera = createIsoCamera(new THREE.Vector3(8, 0, 6));
  let size = { w: 0, h: 0 };
  let framed = false;
  /** shots-only closer view: the view box scale about its centre (1 = normal) */
  let cameraScale = 1;

  const resize = (): void => {
    size = layout();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
    renderer.setSize(size.w, size.h, false);
    framed = false;
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  window.addEventListener('resize', resize);

  /** Builds (or rebuilds, if the arena changed) the hold and re-aims the camera at it. */
  const ensureHold = (s: GameState): void => {
    const key = JSON.stringify(s.arena);
    if (hold && key === holdKey) return;
    if (hold) {
      scene.remove(hold.group);
      hold.dispose();
    }
    hold = buildHold(s.arena.w, s.arena.d, s.arena.pillars, kit);
    holdKey = key;
    scene.add(hold.group);
    const target = new THREE.Vector3(s.arena.w / 2, 0, s.arena.d / 2);
    camera.position.copy(createIsoCamera(target).position);
    camera.lookAt(target);
    basePos.copy(camera.position);
    camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    framed = false;
  };

  return {
    replicaReady,
    setCameraScale(scale) {
      cameraScale = scale;
      // re-fit on the next frame so the new scale applies even after framing
      framed = false;
    },
    render(s, alpha, events, ropts) {
      ensureHold(s);
      if (!framed && hold) {
        fitCamera(camera, size.w / size.h, boxCorners(hold.bounds));
        // shots-only `?showcase=closer`: the view box scaled about its centre
        if (cameraScale !== 1) {
          const cx = (camera.left + camera.right) / 2;
          const cy = (camera.top + camera.bottom) / 2;
          const hw = ((camera.right - camera.left) / 2) * cameraScale;
          const hh = ((camera.top - camera.bottom) / 2) * cameraScale;
          camera.left = cx - hw;
          camera.right = cx + hw;
          camera.top = cy + hh;
          camera.bottom = cy - hh;
          camera.updateProjectionMatrix();
        }
        framed = true;
      }
      const now = performance.now();
      const realDt = Number.isNaN(lastNow) ? 0 : (now - lastNow) / 1000;
      lastNow = now;
      const holdAt = ropts?.holdFxAt ?? Infinity;

      // this frame's events: hit-stop, shake, flashes, new effects
      const feel = feelFromEvents(events, carry, fxc);
      if (feel.hitStop > 0) clock.hitStop(feel.hitStop);
      shake.add(feel.trauma);
      if (feel.hurt) hurt = 1;
      if (feel.dodge) slow = 1;
      worldHold = Math.max(worldHold, feel.worldHold);
      actors.applyEvents(events);
      fx.handle(events, s);

      // the visual clock: stands still during a hit-stop (the rules never do)
      const dt = clock.tick(realDt, holdAt);
      const frozen = clock.frozen;
      const held = clock.time >= holdAt;
      const t = clock.time;

      // screen shake: small, capped, and off entirely if the player says so
      shake.update(held ? 0 : Math.min(realDt, 0.05));
      const off = shake.offset(getSettings().shake);
      camera.position.copy(basePos).addScaledVector(camRight, off.x).addScaledVector(camUp, off.y);

      // ship pulling away: the cabin lights sag and flicker, the screen edge pulses
      // "reduce flashing" (pause menu): the lights sag without flickering, the edge glows without pulsing
      const calm = getSettings().reduceFlashing;
      const pulling = s.link.pullAway > 0;
      const ease = Math.min(1, dt * 5);
      pull += ((pulling ? 1 : 0) - pull) * ease;
      if (pull < 0.01 && !pulling) pull = 0;
      hold?.update(s.time, pull * fxc.pullAway.flickerDepth * (calm ? STEADY_DIP : flickerDip(t)));

      // close dodge: enemies and bolts hold for a blink while the replica moves on
      // (real time, not the visual clock: a hit-stop in the same moment must not stretch it)
      const holdWorld = worldHold > 0 && !held;
      if (!held) worldHold = Math.max(0, worldHold - Math.min(realDt, 0.05));
      // a hit-stop's frames: the replica's swing still gets the real time, to land its cut (see actors.update)
      actors.update(s, alpha, dt, frozen, calm, holdWorld, frozen && !held ? Math.min(realDt, MAX_VISUAL_FRAME) : 0);
      // event effects hold with the clock (dt = 0); telegraphs keep following the rules
      fx.update(s, dt, actors.enemyPosition, actors.playerPosition(), calm);
      renderer.render(scene, camera);

      hurt = Math.max(0, hurt - dt / fxc.hitFlash.hurtDuration);
      const beat = calm ? STEADY_EDGE : 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(2 * Math.PI * fxc.pullAway.pulseHz * t));
      slow = Math.max(0, slow - dt / fxc.closeDodge.life);
      // calm: a softer hurt flash and a fainter dodge breath
      overlay?.update(pull * fxc.pullAway.edgeOpacity * beat, hurt * (calm ? 0.35 : 0.8), slow * slow * fxc.closeDodge.edgeOpacity * (calm ? fxc.closeDodge.calmScale : 1));
    },
    resetReplica: () => actors.resetReplica(),
    replicaClips: () => actors.replicaClips(),
    playReplicaClip: (name) => actors.playReplicaClip(name),
    fxTime: () => clock.time,
    viewRect: () => canvas.getBoundingClientRect(),
    screenToFloor(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      const nx = ((clientX - r.left) / r.width) * 2 - 1;
      const ny = -(((clientY - r.top) / r.height) * 2 - 1);
      return ndcToFloor(camera, nx, ny);
    },
    dispose() {
      disposed = true;
      ro.disconnect();
      window.removeEventListener('resize', resize);
      actors.dispose();
      fx.dispose();
      overlay?.dispose();
      hold?.dispose();
      kit.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
