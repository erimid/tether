// Screen-edge effects laid over the game view as plain page elements (no extra
// WebGL pass, so they cost nothing while they are off):
// - low link: the edges lose their colour, blur a little and fill with static;
// - ship pulling away: a slow violet pulse around the edge;
// - the replica is hurt: a short red flash around the edge.
// Every layer is masked to the edges, so the middle of the fight stays clear.
import type { FxContent } from '../content/index';
import { PALETTE } from './materials';

export interface EdgeOverlay {
  /** Keeps the overlay exactly over the game view (CSS px inside the container). */
  layout(left: number, top: number, width: number, height: number): void;
  /**
   * `fuzz` 0-1: low-link strength. `pulse` 0-1: pull-away edge glow right now.
   * `hurt` 0-1: hurt flash. `time`: seconds, for the moving static.
   */
  update(fuzz: number, pulse: number, hurt: number, time: number): void;
  dispose(): void;
}

/** A small tile of grey static, as a data URL. */
function noiseTile(size = 96): string {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(size, size);
  // fixed seed: the same static every run (screenshots stay comparable)
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < size * size; i++) {
    // dark and light specks in equal measure, most of them faint, so the static
    // grains the picture without washing it out
    const v = rnd() < 0.5 ? Math.round(rnd() * 50) : Math.round(170 + rnd() * 85);
    const a = rnd();
    img.data.set([v, v, Math.min(255, v + 14), Math.round(a * a * a * 255)], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL();
}

/** `canvas`: the game view; the overlay is inserted right after it, so it sits above the view and below any UI. */
export function createEdgeOverlay(canvas: HTMLElement, fx: FxContent): EdgeOverlay {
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
  const desat = layer();
  const noise = layer();
  const pulseEl = layer();
  const hurtEl = layer();
  noise.style.backgroundImage = `url(${noiseTile()})`;
  noise.style.backgroundSize = '192px 192px';
  noise.style.imageRendering = 'pixelated';
  // gradients are sized "closest-side": 100% is the middle of each edge, the corners lie beyond
  pulseEl.style.background = `radial-gradient(ellipse closest-side at center, transparent 58%, ${PALETTE.violet}66 92%, #cdb8ffd0 128%)`;
  hurtEl.style.background = 'radial-gradient(ellipse closest-side at center, transparent 60%, #ff2a2a55 95%, #ff5a4acc 130%)';
  canvas.after(root);

  const setMask = (el: HTMLElement, inner: number): void => {
    const m = `radial-gradient(ellipse closest-side at center, transparent ${inner.toFixed(0)}%, #000 ${(inner + 55).toFixed(0)}%)`;
    el.style.maskImage = m;
    el.style.setProperty('-webkit-mask-image', m);
  };

  // styles are only written when a value really changes (in 1/50 steps)
  let lastFuzz = -1;
  let lastPulse = -1;
  let lastHurt = -1;
  let lastJitter = -1;
  const q = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 50) / 50;

  return {
    layout(left, top, width, height) {
      Object.assign(root.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    },
    update(fuzz, pulse, hurt, time) {
      const f = q(fuzz);
      if (f !== lastFuzz) {
        lastFuzz = f;
        const on = f > 0;
        desat.style.display = noise.style.display = on ? 'block' : 'none';
        if (on) {
          // at full strength the clear middle shrinks to (1 - reach) of the view
          const inner = 100 - 100 * fx.linkFuzz.reach * f;
          setMask(desat, inner);
          setMask(noise, inner + 6);
          const filter = `saturate(${(1 - fx.linkFuzz.desaturate * (0.5 + 0.5 * f)).toFixed(2)}) blur(${(fx.linkFuzz.blurPx * f).toFixed(1)}px)`;
          desat.style.backdropFilter = filter;
          desat.style.setProperty('-webkit-backdrop-filter', filter);
          noise.style.opacity = (fx.linkFuzz.noiseOpacity * (0.4 + 0.6 * f)).toFixed(2);
        }
      }
      if (f > 0) {
        // the static jumps about 20 times a second
        const j = Math.floor(time * 20);
        if (j !== lastJitter) {
          lastJitter = j;
          noise.style.backgroundPosition = `${(j * 73) % 192}px ${(j * 151) % 192}px`;
        }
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
