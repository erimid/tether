// Menus: title (click to start), pause (Esc), victory and defeat. The title
// screen's click is the player's first gesture, which is what unlocks audio:
// register for it with `onFirstGesture`. (Any first click or key press counts,
// so it also fires when a dev mode skips the title.)
import { getSettings, setShakeEnabled } from '../settings';
import { buildControls, buildStats, formatTime, type RunStats, type StatsView } from './sidePanels';

export type MenuState = 'title' | 'playing' | 'paused' | 'ended';

export interface MenuOptions {
  onStart(): void;
  onRestart(): void;
  onPause?(): void;
  onResume?(): void;
  /** The master volume slider moved (0-1). */
  onVolume?(v: number): void;
}

export interface Menus {
  readonly state: MenuState;
  /** True while the sim should not run (title, pause, end screens). */
  readonly blocking: boolean;
  /** Leaves the title screen and starts play (also what clicking the title does). */
  start(): void;
  /** Opens the pause menu (Esc does this too). */
  pause(): void;
  /** Closes the pause menu. */
  resume(): void;
  /** Shows the victory or defeat screen after `delayMs`. */
  end(kind: 'victory' | 'defeat', stats: RunStats, delayMs?: number): void;
  /** Back to play after a restart. */
  playing(): void;
  /** Stats to show inside the pause menu (used when the side panels have no room). */
  setStats(stats: RunStats, narrow: boolean): void;
  /** Fits the scrims over the game view (the title covers the whole window). */
  layout(rect: DOMRect, container: DOMRect): void;
  /** Runs `cb` once, on the player's first click or key press. */
  onFirstGesture(cb: () => void): void;
}

export function createMenus(app: HTMLElement, opts: MenuOptions): Menus {
  const root = document.createElement('div');
  root.className = 'menu';
  root.dataset.ui = '';
  app.append(root);
  let state: MenuState = 'title';
  let endTimer = 0;
  let narrow = false;
  let pauseStats: StatsView | null = null;
  const gestureHooks: (() => void)[] = [];
  let gestured = false;

  const gesture = (): void => {
    if (gestured) return;
    gestured = true;
    for (const cb of gestureHooks.splice(0)) cb();
  };
  window.addEventListener('pointerdown', gesture, { capture: true });
  window.addEventListener('keydown', gesture, { capture: true });

  const button = (label: string, cls: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn ${cls}`;
    b.textContent = label;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  };

  let lastRect: { rect: DOMRect; container: DOMRect } | null = null;
  // The scrim follows the 16:9 view (the title covers the whole window), so the
  // side panels stay lit. Re-run on every show(), not only when the view moves.
  const applyLayout = (): void => {
    if (!lastRect) return;
    const { rect, container } = lastRect;
    const full = root.classList.contains('menu--title');
    Object.assign(root.style, full
      ? { left: '0', top: '0', width: '100%', height: '100%' }
      : {
          left: `${rect.left - container.left}px`,
          top: `${rect.top - container.top}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
        });
  };

  const show = (kind: string, ...children: Node[]): void => {
    root.className = `menu menu--${kind}`;
    root.hidden = false;
    root.replaceChildren(...children);
    applyLayout();
  };
  const hide = (): void => {
    root.hidden = true;
    root.replaceChildren();
    pauseStats = null;
  };
  const heading = (tag: string, cls: string, text: string): HTMLElement => {
    const h = document.createElement(tag);
    h.className = cls;
    h.textContent = text;
    return h;
  };

  const showTitle = (): void => {
    const start = button('Click to start', 'btn--primary btn--pulse', () => api.start());
    const card = document.createElement('div');
    card.className = 'menu__card menu__card--title';
    card.append(heading('h1', 'menu__logo', 'TETHER'), heading('p', 'menu__tag', 'Hold the line. Hold the link.'), start);
    show('title', card);
    root.onclick = () => api.start();
    start.focus({ preventScroll: true });
  };

  const showPause = (): void => {
    const shake = button('', 'btn--toggle', () => {
      setShakeEnabled(!getSettings().shake);
      sync();
    });
    const sync = (): void => {
      const on = getSettings().shake;
      shake.textContent = `Screen shake: ${on ? 'On' : 'Off'}`;
      shake.setAttribute('aria-pressed', String(on));
    };
    sync();
    const card = document.createElement('div');
    card.className = 'menu__card';
    card.append(heading('h2', 'menu__head', 'Paused'));
    const resume = button('Resume', 'btn--primary', () => api.resume());
    const vol = document.createElement('label');
    vol.className = 'menu__slider';
    const volText = document.createElement('span');
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.step = '1';
    slider.value = String(Math.round(getSettings().volume * 100));
    slider.setAttribute('aria-label', 'Master volume');
    const syncVol = (): void => {
      volText.textContent = `Volume: ${slider.value}%`;
    };
    syncVol();
    slider.addEventListener('input', () => {
      syncVol();
      opts.onVolume?.(Number(slider.value) / 100);
    });
    vol.append(volText, slider);
    const body: Node[] = [resume, shake, vol, button('Restart run', '', () => opts.onRestart())];
    if (narrow) {
      pauseStats = buildStats();
      const info = document.createElement('div');
      info.className = 'menu__info';
      info.append(heading('h3', 'menu__sub', 'Run'), pauseStats.el, heading('h3', 'menu__sub', 'Controls'), buildControls());
      card.append(info);
    }
    const row = document.createElement('div');
    row.className = 'menu__buttons';
    row.append(...body);
    card.append(row);
    show('pause', card);
    root.onclick = null;
    resume.focus({ preventScroll: true });
  };

  const showEnd = (kind: 'victory' | 'defeat', st: RunStats): void => {
    const win = kind === 'victory';
    const card = document.createElement('div');
    card.className = 'menu__card';
    const stats = document.createElement('dl');
    stats.className = 'stats stats--big';
    for (const [label, value] of [['Time', formatTime(st.time)], ['Kills', String(st.kills)]]) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      stats.append(dt, dd);
    }
    const restart = button('Restart', 'btn--primary', () => opts.onRestart());
    card.append(
      heading('h2', `menu__head menu__head--${kind}`, win ? 'Hold cleared' : 'Replica down'),
      heading('p', 'menu__tag', win ? 'Every wave down. The link held.' : 'The link snapped. Try it again.'),
      stats,
      restart,
    );
    show(kind, card);
    root.onclick = null;
    restart.focus({ preventScroll: true });
  };

  const api: Menus = {
    get state() {
      return state;
    },
    get blocking() {
      return state !== 'playing';
    },
    pause() {
      if (state !== 'playing') return;
      state = 'paused';
      showPause();
      opts.onPause?.();
    },
    resume() {
      if (state !== 'paused') return;
      state = 'playing';
      hide();
      opts.onResume?.();
    },
    start() {
      if (state !== 'title') return;
      state = 'playing';
      hide();
      root.onclick = null;
      gesture();
      opts.onStart();
    },
    end(kind, stats, delayMs = 1100) {
      clearTimeout(endTimer);
      endTimer = window.setTimeout(() => {
        state = 'ended';
        showEnd(kind, stats);
      }, delayMs);
    },
    playing() {
      clearTimeout(endTimer);
      state = 'playing';
      hide();
    },
    setStats(stats, isNarrow) {
      const changed = isNarrow !== narrow;
      narrow = isNarrow;
      // the pause content depends on the layout mode: rebuild it when that flips
      if (changed && state === 'paused') showPause();
      pauseStats?.update(stats);
    },
    layout(rect, container) {
      lastRect = { rect, container };
      applyLayout();
    },
    onFirstGesture(cb) {
      if (gestured) cb();
      else gestureHooks.push(cb);
    },
  };

  showTitle();
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || e.repeat) return;
    if (state === 'playing') api.pause();
    else if (state === 'paused') api.resume();
  });

  return api;
}
