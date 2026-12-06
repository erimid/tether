// Screen-edge effects laid over the game view as plain page elements (no extra
// WebGL pass, so they cost nothing while they are off):
// - ship pulling away: a slow violet pulse around the edge;
// - the replica is hurt: a short red flash around the edge;
// - a close dodge: a short pale breath around the edge, as if time caught for a moment.
// Every layer is masked to the edges, so the middle of the fight stays clear.
import { PALETTE } from './materials';

export interface EdgeOverlay {
  /** Keeps the overlay exactly over the game view (CSS px inside the container). */
  layout(left: number, top: number, width: number, height: number): void;
  /** `pulse` 0-1: pull-away edge glow right now. `hurt` 0-1: hurt flash. `slow` 0-1: close-dodge breath. */
  update(pulse: number, hurt: number, slow?: number): void;
  dispose(): void;
}

/** `canvas`: the game view; the overlay is inserted right after it, so it sits above the view and below any UI. */
export function createEdgeOverlay(canvas: HTMLElement, dodgeHue = '#cfe0ff'): EdgeOverlay {
  const root = document.createElement('div');
  root.className = 'fx-overlay';
  root.setAttribute('aria-hidden', 'true');
  Object.assign(root.style, { position: 'absolute', pointerEvents: 'none', overflow: 'hidden' } satisfies Partial<CSSStyleDeclaration>);
  const layer = (): HTMLDivElement => {
    const d = document.createElement('div');
    Object.assign(d.style, { position: 'absolute', inset: '0', display: 'none' } satisfies Partial<CSSStyleDeclaration>);
    root.appendChild(d);
    return d;
  };
  const pulseEl = layer();
  const hurtEl = layer();
  const slowEl = layer();
  // pale, not violet: the dodge is the player's own doing, and violet at the edge means the ship is pulling away
  slowEl.style.background = `radial-gradient(ellipse closest-side at center, transparent 66%, ${dodgeHue}40 100%, ${dodgeHue}a0 132%)`;
  // gradients are sized "closest-side": 100% is the middle of each edge, the corners lie beyond
  pulseEl.style.background = `radial-gradient(ellipse closest-side at center, transparent 58%, ${PALETTE.violet}66 92%, #cdb8ffd0 128%)`;
  hurtEl.style.background = 'radial-gradient(ellipse closest-side at center, transparent 60%, #ff2a2a55 95%, #ff5a4acc 130%)';
  canvas.after(root);

  // styles are only written when a value really changes (in 1/50 steps)
  let lastPulse = -1;
  let lastHurt = -1;
  let lastSlow = -1;
  const q = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 50) / 50;

  return {
    layout(left, top, width, height) {
      Object.assign(root.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    },
    update(pulse, hurt, slow = 0) {
      const sl = q(slow);
      if (sl !== lastSlow) {
        lastSlow = sl;
        slowEl.style.display = sl > 0 ? 'block' : 'none';
        slowEl.style.opacity = sl.toFixed(2);
      }
      const p = q(pulse);
      if (p !== lastPulse) {
        lastPulse = p;
        pulseEl.style.display = p > 0 ? 'block' : 'none';
        pulseEl.style.opacity = p.toFixed(2);
      }
      const h = q(hurt);
      if (h !== lastHurt) {
        lastHurt = h;
        hurtEl.style.display = h > 0 ? 'block' : 'none';
        hurtEl.style.opacity = h.toFixed(2);
      }
    },
    dispose() {
      root.remove();
    },
  };
}
