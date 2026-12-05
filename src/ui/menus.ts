// Menus: title (click to start), pause (Esc), victory and defeat. The title
// screen's click is the player's first gesture, which is what unlocks audio:
// register for it with `onFirstGesture`. (Any first click or key press counts,
// so it also fires when a dev mode skips the title.)
import { getSave, getSettings, importSaveCode, setPenalty, setReduceFlashing, setShakeEnabled } from '../settings';
import { exportCode, PENALTY_MODES } from '../save/save';
import type { PenaltyMode } from '../rules/types';
import { buildControls, buildStats, formatTime, type RunStats, type StatsView } from './sidePanels';
import { copyText } from './clipboard';

/** Short names for the pause menu's low-link penalty button, with what each does. */
const PENALTY_NAMES: Record<PenaltyMode, [string, string]> = {
  drift: ['Drift', 'Low link: your controls lag and wobble'],
  lockSpecials: ['Lock specials', 'Low link: only the phase step is locked'],
  fuzz: ['Fuzz', 'Low link: static creeps in from the screen edges'],
};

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
  /** the pause menu's page: settings, or the save code page */
  let pauseView: 'main' | 'save' = 'main';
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
    pauseView = 'main';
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
    // the logo's letters arrive one by one; under it, the link itself: ship at one
    // end, replica at the other, a signal running between them
    const logo = heading('h1', 'menu__logo', '');
    logo.setAttribute('aria-label', 'Tether');
    [...'TETHER'].forEach((ch, i) => {
      const s = document.createElement('span');
      s.textContent = ch;
      s.setAttribute('aria-hidden', 'true');
      s.style.setProperty('--i', String(i));
      logo.append(s);
    });
    const link = document.createElement('div');
    link.className = 'title__link';
    link.setAttribute('aria-hidden', 'true');
    link.innerHTML =
      '<span class="title__end">SHIP</span><i class="title__node title__node--ship"></i><span class="title__line"><i class="title__signal"></i></span><i class="title__node title__node--replica"></i><span class="title__end">REPLICA</span>';
    card.append(logo, link, heading('p', 'menu__tag', 'Hold the line. Hold the link.'), start);
    const b = getSave().best;
    if (b.clears > 0) {
      card.append(heading('p', 'menu__best', `Best clear ${formatTime(b.fastestClear ?? 0)} · ${b.clears} clear${b.clears === 1 ? '' : 's'}`));
    }
    show('title', card);
    root.onclick = () => api.start();
    start.focus({ preventScroll: true });
  };

  const showPause = (): void => {
    if (pauseView === 'save') {
      showSaveCode();
      return;
    }
    const shake = button('', 'btn--toggle', () => {
      setShakeEnabled(!getSettings().shake);
      sync();
    });
    const penalty = button('', 'btn--toggle', () => {
      const i = PENALTY_MODES.indexOf(getSettings().penalty);
      setPenalty(PENALTY_MODES[(i + 1) % PENALTY_MODES.length]);
      sync();
    });
    const flashing = button('', 'btn--toggle', () => {
      setReduceFlashing(!getSettings().reduceFlashing);
      sync();
    });
    flashing.title = 'Steadies the flickering lights, pulsing glows and blinking warnings';
    const penaltyHint = heading('p', 'menu__hint', '');
    const sync = (): void => {
      const calm = getSettings().reduceFlashing;
      flashing.textContent = `Reduce flashing: ${calm ? 'On' : 'Off'}`;
      flashing.setAttribute('aria-pressed', String(calm));
      const on = getSettings().shake;
      shake.textContent = `Screen shake: ${on ? 'On' : 'Off'}`;
      shake.setAttribute('aria-pressed', String(on));
      const [name, what] = PENALTY_NAMES[getSettings().penalty];
      penalty.textContent = `Penalty: ${name}`;
      penalty.setAttribute('aria-label', `Low-link penalty: ${name}`);
      penaltyHint.textContent = what;
    };
    sync();
    const card = document.createElement('div');
    card.className = 'menu__card menu__card--pause';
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
    const penaltyBox = document.createElement('div');
    penaltyBox.className = 'menu__group';
    penaltyBox.append(penalty, penaltyHint);
    const saveBtn = button('Export / import save', '', () => {
      pauseView = 'save';
      showPause();
    });
    const body: Node[] = [resume, shake, flashing, vol, penaltyBox, saveBtn, button('Restart run', '', () => opts.onRestart())];
    const cols = document.createElement('div');
    cols.className = 'menu__cols';
    if (narrow) {
      pauseStats = buildStats();
      const info = document.createElement('div');
      info.className = 'menu__info';
      info.append(heading('h3', 'menu__sub', 'Run'), pauseStats.el, heading('h3', 'menu__sub', 'Controls'), buildControls());
      cols.append(info);
    }
    const row = document.createElement('div');
    row.className = 'menu__buttons';
    row.append(...body);
    cols.append(row);
    card.append(cols);
    show('pause', card);
    root.onclick = null;
    resume.focus({ preventScroll: true });
  };

  /** The pause menu's save code page: copy this save's code, or load one. */
  const showSaveCode = (): void => {
    const card = document.createElement('div');
    card.className = 'menu__card menu__card--save';
    const bestLine = heading('p', 'menu__hint', '');
    const syncBest = (): void => {
      const b = getSave().best;
      bestLine.textContent =
        b.clears === 0 ? 'This save: no clears yet.' : `This save: ${b.clears} clear${b.clears === 1 ? '' : 's'}, fastest ${formatTime(b.fastestClear ?? 0)}.`;
    };
    syncBest();

    const out = document.createElement('textarea');
    out.className = 'menu__code';
    out.readOnly = true;
    out.rows = 3;
    out.spellcheck = false;
    out.value = exportCode(getSave());
    out.setAttribute('aria-label', 'Your save code');
    out.addEventListener('focus', () => out.select());
    const copyMsg = heading('p', 'menu__hint', '');
    copyMsg.setAttribute('role', 'status');
    const copy = button('Copy code', 'btn--primary', () => {
      void copyText(out.value, out).then((ok) => {
        copyMsg.textContent = ok ? 'Copied. Keep it somewhere safe.' : 'Copy blocked: the code is selected, press Ctrl+C.';
        if (!ok) out.select();
      });
    });

    const inp = document.createElement('textarea');
    inp.className = 'menu__code';
    inp.rows = 3;
    inp.spellcheck = false;
    inp.placeholder = 'Paste a save code here';
    inp.setAttribute('aria-label', 'Save code to load');
    const loadMsg = heading('p', 'menu__hint', '');
    loadMsg.setAttribute('role', 'alert');
    const load = button('Load code', '', () => {
      const r = importSaveCode(inp.value);
      if ('error' in r) {
        loadMsg.textContent = `${r.error} Your current save has not changed.`;
        loadMsg.classList.add('menu__hint--error');
        return;
      }
      loadMsg.textContent = 'Save loaded. Your settings and best results now come from it.';
      loadMsg.classList.remove('menu__hint--error');
      inp.value = '';
      out.value = exportCode(getSave());
      syncBest();
    });
    const back = button('Back', '', () => {
      pauseView = 'main';
      showPause();
    });

    const col = (...kids: Node[]): HTMLDivElement => {
      const d = document.createElement('div');
      d.className = 'menu__codecol';
      d.append(...kids);
      return d;
    };
    const cols = document.createElement('div');
    cols.className = 'menu__cols';
    cols.append(
      col(heading('h3', 'menu__sub', 'Your save code'), heading('p', 'menu__hint', 'Back up your save, or move it to another browser.'), out, copy, copyMsg, bestLine),
      col(heading('h3', 'menu__sub', 'Load a save code'), heading('p', 'menu__hint', 'This replaces the save in this browser.'), inp, load, loadMsg),
    );
    card.append(heading('h2', 'menu__head', 'Save code'), cols, back);
    show('pause', card);
    root.onclick = null;
    copy.focus({ preventScroll: true });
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
    if (state === 'paused' && pauseView === 'save') {
      pauseView = 'main';
      showPause();
      return;
    }
    if (state === 'playing') api.pause();
    else if (state === 'paused') api.resume();
  });

  return api;
}
