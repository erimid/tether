// createRenderer: the game view. Owns the WebGL canvas (letterboxed to at most
// 16:9 inside `container`), the cargo-hold scene, the actors and the camera.
// It only reads GameState and GameEvents; it never changes them.
import * as THREE from 'three';
import type { GameEvent, GameState, Vec2 } from '../rules/types';
import { createMaterialKit, PALETTE } from './materials';
import { buildHold, type Hold } from './scene';
import { createActorLayer, type ActorLayer } from './actors';
import { boxCorners, createIsoCamera, fitCamera, fitViewport, ndcToFloor } from './camera';

export interface GameRenderer {
  render(s: GameState, alpha: number, events: GameEvent[]): void;
  /** The game view (canvas) rect in CSS px; UI lays out around it. */
  viewRect(): DOMRect;
  /** Unprojects a screen point (client px) onto the floor (y = 0). Rule coords, or null. */
  screenToFloor(clientX: number, clientY: number): Vec2 | null;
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
  /** Seconds enemies spend spawning (content enemies.spawnDuration), for the rise-in animation. */
  spawnDuration?: number;
}

export function createRenderer(container: HTMLElement, opts: RendererOptions = {}): GameRenderer {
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
      viewRect: () => canvas.getBoundingClientRect(),
      screenToFloor: () => null,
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
  const actors: ActorLayer = createActorLayer(kit, opts.spawnDuration);
  scene.add(actors.group);

  const camera = createIsoCamera(new THREE.Vector3(8, 0, 6));
  let size = { w: 0, h: 0 };
  let framed = false;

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
    framed = false;
  };

  return {
    render(s, alpha) {
      ensureHold(s);
      if (!framed && hold) {
        fitCamera(camera, size.w / size.h, boxCorners(hold.bounds));
        framed = true;
      }
      hold?.update(s.time);
      actors.update(s, alpha);
      renderer.render(scene, camera);
    },
    viewRect: () => canvas.getBoundingClientRect(),
    screenToFloor(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      const nx = ((clientX - r.left) / r.width) * 2 - 1;
      const ny = -(((clientY - r.top) / r.height) * 2 - 1);
      return ndcToFloor(camera, nx, ny);
    },
    dispose() {
      ro.disconnect();
      window.removeEventListener('resize', resize);
      actors.dispose();
      hold?.dispose();
      kit.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
