// Crew comms: the tutorial. Lines from one crew member react to what the player
// does; each line is shown once per session (restarting a run does not repeat them).
// Lines queue, fade after a few seconds, can be dismissed with a click, and never
// block input (the feed ignores the mouse everywhere except on the line itself).
//
// Two parts: `createCommsDirector` (pure: which lines to say, no DOM) and
// `createCommsFeed` (the DOM). The feed lives in the left side panel on wide
// screens and as a small overlay in the corner of the game view otherwise.
import type { CommsContent, CommsTrigger } from '../content/index';

export interface CommsLine {
  id: string;
  text: string;
}

/** Triggers that may fire again and again: each fire says only the next unused line. */
const ONE_AT_A_TIME: ReadonlySet<CommsTrigger> = new Set(['waveCleared']);

export interface CommsDirector {
  /** The lines to say for this trigger (never one already said); empty once used up. */
  fire(trigger: CommsTrigger): CommsLine[];
}

export function createCommsDirector(comms: CommsContent): CommsDirector {
  const said = new Set<string>();
  return {
    fire(trigger) {
      const fresh = comms.lines.filter((l) => l.trigger === trigger && !said.has(l.id));
      const out = ONE_AT_A_TIME.has(trigger) ? fresh.slice(0, 1) : fresh;
      for (const l of out) said.add(l.id);
      return out.map(({ id, text }) => ({ id, text }));
    },
  };
}

/** How long a line stays up (ms): shorter when more lines are waiting behind it. */
export function lineDuration(text: string, waiting: number): number {
  const base = 2600 + text.length * 35;
  return waiting > 0 ? Math.max(2800, base * 0.7) : base;
}

/**
 * A one-shot timer that can be held: while held it does not count down, and it
 * carries on with the time it had left when released. Used so comms lines don't
 * run out (or queue up and vanish) behind the pause menu.
 */
export interface HoldTimer {
  /** Starts (or restarts) the countdown; `fn` runs once when it ends. */
  start(ms: number, fn: () => void): void;
  /** Stops it without running `fn`. */
  cancel(): void;
  setHeld(held: boolean): void;
  /** True from start() until it has fired or been cancelled (held or not). */
  readonly pending: boolean;
}

export function createHoldTimer(now: () => number = () => Date.now()): HoldTimer {
  let id: ReturnType<typeof setTimeout> | null = null;
  let fn: (() => void) | null = null;
  let left = 0;
  let startedAt = 0;
  let held = false;
  const arm = (): void => {
    startedAt = now();
    id = setTimeout(() => {
      id = null;
      const f = fn;
      fn = null;
      f?.();
    }, left);
  };
  return {
    start(ms, f) {
      if (id !== null) clearTimeout(id);
      id = null;
      fn = f;
      left = ms;
      if (!held) arm();
    },
    cancel() {
      if (id !== null) clearTimeout(id);
      id = null;
      fn = null;
    },
    setHeld(h) {
      if (h === held) return;
      held = h;
      if (!fn) return;
      if (held) {
        if (id !== null) clearTimeout(id);
        id = null;
        left = Math.max(0, left - (now() - startedAt));
      } else {
        arm();
      }
    },
    get pending() {
      return fn !== null;
    },
  };
}

export interface CommsFeed {
  /** The element to place in a host (side panel or overlay). */
  el: HTMLElement;
  say(lines: CommsLine[]): void;
  /** Panel: header, and dimmed history stays. Overlay: only the live line shows. */
  setMode(mode: 'panel' | 'overlay'): void;
  /** While paused, the line on screen stays and the queue waits (the pause menu calls this). */
  setPaused(paused: boolean): void;
  dispose(): void;
}

const MAX_HISTORY = 7;
const GAP_MS = 350;

export function createCommsFeed(comms: CommsContent): CommsFeed {
  const el = document.createElement('section');
  el.className = 'comms comms--panel';
  el.setAttribute('aria-label', 'Crew comms');
  const initial = comms.speaker.name.charAt(0).toUpperCase();
  el.innerHTML = `
    <header class="comms__head">
      <span class="comms__avatar" aria-hidden="true"></span>
      <span class="comms__who"><b class="comms__name"></b><span class="comms__role"></span></span>
      <span class="comms__tag">COMMS</span>
    </header>
    <ul class="comms__feed" aria-live="polite"></ul>
    <p class="comms__idle">Channel open. Standing by.</p>`;
  el.querySelector('.comms__avatar')!.textContent = initial;
  el.querySelector('.comms__name')!.textContent = comms.speaker.name;
  el.querySelector('.comms__role')!.textContent = comms.speaker.role;
  const feed = el.querySelector<HTMLUListElement>('.comms__feed')!;

  const queue: CommsLine[] = [];
  let active: HTMLLIElement | null = null;
  const lineTimer = createHoldTimer();
  const gapTimer = createHoldTimer();

  const retire = (): void => {
    if (!active) return;
    lineTimer.cancel();
    active.classList.remove('comms__line--live');
    active.classList.add('comms__line--old');
    active = null;
    while (feed.children.length > MAX_HISTORY) feed.firstElementChild?.remove();
    el.classList.toggle('comms--talking', false);
    gapTimer.start(GAP_MS, next);
  };

  const next = (): void => {
    if (active) return;
    const line = queue.shift();
    if (!line) return;
    const li = document.createElement('li');
    li.className = 'comms__line comms__line--live';
    li.dataset.line = line.id;
    li.title = 'Click to dismiss';
    const who = document.createElement('b');
    who.textContent = comms.speaker.name;
    const text = document.createElement('span');
    text.textContent = line.text;
    li.append(who, text);
    li.addEventListener('click', retire);
    feed.appendChild(li);
    el.classList.add('comms--talking');
    el.classList.add('comms--has-lines');
    active = li;
    lineTimer.start(lineDuration(line.text, queue.length), retire);
  };

  return {
    el,
    say(lines) {
      queue.push(...lines);
      if (!active && !gapTimer.pending) next();
    },
    setMode(mode) {
      el.classList.toggle('comms--panel', mode === 'panel');
      el.classList.toggle('comms--overlay', mode === 'overlay');
    },
    setPaused(paused) {
      lineTimer.setHeld(paused);
      gapTimer.setHeld(paused);
    },
    dispose() {
      gapTimer.cancel();
      lineTimer.cancel();
      el.remove();
    },
  };
}
