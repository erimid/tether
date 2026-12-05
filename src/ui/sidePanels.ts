// The two side panels (#side-left, #side-right): the space beside the 16:9 view on
// wide screens. Left holds the comms feed; right holds the controls reference and
// the run stats. On narrower windows the comms feed moves to a corner overlay and
// the stats move into the pause menu (see menus.ts), using the same builders here.
export interface RunStats {
  /** seconds of play (the clock stops while paused or on the title screen) */
  time: number;
  kills: number;
  wave: number;
  waves: number;
  /** enemy groups of the current wave that have arrived, and how many it has */
  group: number;
  groups: number;
}

/** Best results from the save, for the right panel. */
export interface BestStats {
  clears: number;
  fastestClear: number | null;
}

export const CONTROLS: { action: string; keys: string[] }[] = [
  { action: 'Move', keys: ['W', 'A', 'S', 'D'] },
  { action: 'Aim', keys: ['Mouse'] },
  { action: 'Arc cutter', keys: ['Left click'] },
  { action: 'Dash', keys: ['Space'] },
  { action: 'Phase step', keys: ['E', 'Right click'] },
  { action: 'Pause', keys: ['Esc'] },
];

export function formatTime(seconds: number): string {
  const t = Math.max(0, Math.floor(seconds));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** A controls reference list, as a <dl>. */
export function buildControls(): HTMLElement {
  const dl = document.createElement('dl');
  dl.className = 'controls';
  for (const row of CONTROLS) {
    const dt = document.createElement('dt');
    dt.textContent = row.action;
    const dd = document.createElement('dd');
    row.keys.forEach((k, i) => {
      if (i > 0) dd.append(' ');
      const kbd = document.createElement('kbd');
      kbd.textContent = k;
      dd.append(kbd);
    });
    dl.append(dt, dd);
  }
  return dl;
}

export interface StatsView {
  el: HTMLElement;
  update(stats: RunStats): void;
}

/** Run stats: time, kills, wave, group. Cheap to call every frame (only changed text is written). */
export function buildStats(): StatsView {
  const dl = document.createElement('dl');
  dl.className = 'stats';
  const cells: Record<string, HTMLElement> = {};
  for (const [key, label] of [['time', 'Time'], ['kills', 'Kills'], ['wave', 'Wave'], ['group', 'Group']] as const) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    cells[key] = dd;
    dl.append(dt, dd);
  }
  const text = new Map<string, string>();
  const put = (k: string, v: string): void => {
    if (text.get(k) !== v) {
      text.set(k, v);
      cells[k].textContent = v;
    }
  };
  return {
    el: dl,
    update(st) {
      put('time', formatTime(st.time));
      put('kills', String(st.kills));
      put('wave', `${st.wave} / ${st.waves}`);
      put('group', st.group > 0 ? `${st.group} / ${st.groups}` : `– / ${st.groups}`);
    },
  };
}

export interface SidePanels {
  /** Where the comms feed goes when there is room beside the view. */
  commsHost: HTMLElement;
  /** Updates the run stats and best results shown in the right panel. */
  update(stats: RunStats, best: BestStats): void;
}

export function createSidePanels(left: HTMLElement, right: HTMLElement): SidePanels {
  left.dataset.ui = '';
  right.dataset.ui = '';
  const commsHost = document.createElement('div');
  commsHost.className = 'side__inner side__inner--comms';
  left.append(commsHost);

  const inner = document.createElement('div');
  inner.className = 'side__inner side__inner--info';
  const h1 = document.createElement('h2');
  h1.className = 'side__title';
  h1.textContent = 'Controls';
  const h2 = document.createElement('h2');
  h2.className = 'side__title';
  h2.textContent = 'Run';
  const stats = buildStats();
  // best results (from the save): fills the panel and gives a time to beat
  const h3 = document.createElement('h2');
  h3.className = 'side__title';
  h3.textContent = 'Best';
  const best = document.createElement('dl');
  best.className = 'stats';
  const bestCell = (label: string): HTMLElement => {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    best.append(dt, dd);
    return dd;
  };
  const clears = bestCell('Clears');
  const fastest = bestCell('Fastest');
  let bestKey = '';
  inner.append(h1, buildControls(), h2, stats.el, h3, best);
  right.append(inner);
  return {
    commsHost,
    update(s, b) {
      stats.update(s);
      const key = `${b.clears}/${b.fastestClear}`;
      if (key === bestKey) return;
      bestKey = key;
      clears.textContent = String(b.clears);
      fastest.textContent = b.fastestClear === null ? '–:––' : formatTime(b.fastestClear);
    },
  };
}
