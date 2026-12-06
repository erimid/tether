// The debug panel (Ctrl+Shift+D, hidden until then, on the live site too).
// Spawn enemies at the cursor, kill all, jump to an encounter, restart, god
// mode, HP and link depth sliders, link tier buttons, a forced relic guard, the ship pulling away,
// a frame time readout, a replica clip player, and live tuning of link.json, weapons.json and
// enemies.json (changes apply at once; "Copy tuning JSON" copies the numbers).
//
// The panel is marked data-ui, so clicks on it never attack, and key presses
// inside it never reach the game (typing "5" in a field must not dash or move).
import type { Content, EnemyKind, GameEvent, GameState, Vec2 } from '../rules/types';
import { ENEMY_KINDS, loadContent } from '../content/index';
import { startPullAway } from '../rules/link';
import { debugForceRelic, debugJumpTo, debugKillAll, debugSetDepth, debugSetHp, debugSpawn, syncTuning } from '../rules/debug';
import { copyText } from './clipboard';

export interface DebugHooks {
  state: GameState;
  /** the live content the game reads every step; tuning edits it in place */
  content: Content;
  /** client px to a floor point (null when there is none) */
  toFloor(clientX: number, clientY: number): Vec2 | null;
  /** hands events the panel caused to render, UI and audio (as if a step made them) */
  emit(events: GameEvent[]): void;
  /** restarts the run the way the menus do */
  restart(): void;
  /** called after any action that changes the fight (not tuning) */
  assisted(): void;
  /** called after a jump to an encounter, so an end screen can be put away */
  jumped(): void;
  /** the replica model's clip names (empty until it loads) */
  replicaClips?(): string[];
  /** plays one of the replica's clips on its whole body */
  playReplicaClip?(name: string): void;
}

export interface DebugPanel {
  readonly el: HTMLElement;
  readonly open: boolean;
  toggle(force?: boolean): void;
  /** one rendered frame took `ms` */
  frame(ms: number): void;
  /** refreshes the readouts (call once per rendered frame; cheap while closed) */
  update(): void;
}

/** The content files the tuning section edits. */
const TUNED = ['link', 'weapons', 'enemies'] as const;
type TunedKey = (typeof TUNED)[number];

/** Values the state copies when something is created: their edits apply from then on. */
function tuningNote(file: TunedKey, path: string): string {
  if (file === 'link' && (path === 'max' || path.startsWith('tiers.'))) return 'applies now';
  if (file === 'enemies' && (path === 'spawnDuration' || /\.(hp|radius)$/.test(path))) return 'next spawn';
  return '';
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** Every number in `obj`, as [dot path, value]. */
function numberLeaves(obj: unknown, prefix = ''): [string, number][] {
  if (typeof obj === 'number') return [[prefix, obj]];
  if (!obj || typeof obj !== 'object') return [];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => numberLeaves(v, prefix ? `${prefix}.${k}` : k));
}

function getPath(root: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], root);
}

function setPath(root: unknown, path: string, v: number): void {
  const keys = path.split('.');
  const last = keys.pop()!;
  const parent = keys.reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], root) as Record<string, unknown>;
  parent[last] = v;
}

export function createDebugPanel(host: HTMLElement, h: DebugHooks): DebugPanel {
  const { state: s, content: c } = h;
  const root = el('aside', 'debug');
  root.dataset.ui = '';
  root.hidden = true;
  root.setAttribute('aria-label', 'Debug panel');
  host.append(root);

  const original = JSON.parse(JSON.stringify({ link: c.link, weapons: c.weapons, enemies: c.enemies })) as Pick<Content, TunedKey>;

  const button = (label: string, onClick: () => void, cls = ''): HTMLButtonElement => {
    const b = el('button', `debug__btn ${cls}`, label);
    b.type = 'button';
    b.addEventListener('click', () => {
      onClick();
      b.blur(); // keys go back to the game
    });
    return b;
  };
  const section = (title: string, open = true): HTMLDetailsElement => {
    const d = el('details', 'debug__sec');
    d.open = open;
    d.append(el('summary', '', title));
    root.append(d);
    return d;
  };
  const row = (...kids: Node[]): HTMLDivElement => {
    const r = el('div', 'debug__row');
    r.append(...kids);
    return r;
  };

  // ---- header ----
  const head = el('div', 'debug__head');
  const fpsText = el('span', 'debug__fps', '-- ms');
  fpsText.title = 'Frame time: average and worst of the last 60 frames';
  head.append(el('strong', '', 'Debug'), fpsText, button('×', () => api.toggle(false), 'debug__close'));
  head.lastElementChild!.setAttribute('aria-label', 'Close debug panel');
  const status = el('div', 'debug__status');
  root.append(head, status);

  // ---- enemies ----
  let armed: EnemyKind | null = null;
  const spawnBtns = new Map<EnemyKind, HTMLButtonElement>();
  const hint = el('div', 'debug__hint', 'Pick a kind, then click the floor to spawn it there. Right click or Esc stops.');
  const setArmed = (k: EnemyKind | null): void => {
    armed = k;
    for (const [kind, b] of spawnBtns) b.classList.toggle('debug__btn--on', kind === k);
    host.classList.toggle('debug-spawning', k !== null);
    hint.textContent = k
      ? `Click the floor to spawn a ${k}. Right click or Esc stops.`
      : 'Pick a kind, then click the floor to spawn it there. Right click or Esc stops.';
  };
  const enemies = section('Enemies');
  const kindRow = row();
  for (const k of ENEMY_KINDS) {
    const b = button(k[0].toUpperCase() + k.slice(1), () => setArmed(armed === k ? null : k));
    spawnBtns.set(k, b);
    kindRow.append(b);
  }
  const jumpSel = el('select', 'debug__input');
  jumpSel.setAttribute('aria-label', 'Encounter to jump to');
  c.encounters.list.forEach((enc, i) => {
    // an encounter is several groups: say how many, and the total, before the opening group
    const all = [enc.enemies, ...(enc.reinforcements ?? []).map((r) => r.enemies)];
    const total = all.flat().reduce((n, g) => n + g.count, 0);
    const opening = enc.enemies.map((g) => `${g.count} ${g.kind}`).join(', ');
    const o = el('option', '', `${i + 1}: ${all.length} group${all.length === 1 ? '' : 's'}, ${total} enemies (opens with ${opening})`);
    o.value = String(i);
    jumpSel.append(o);
  });
  enemies.append(
    kindRow,
    hint,
    row(
      button('Kill all', () => {
        h.assisted();
        h.emit(debugKillAll(s));
      }),
      button('Restart run', () => {
        setArmed(null);
        h.restart();
      }),
    ),
    row(
      el('span', 'debug__label', 'Encounter'),
      jumpSel,
      button('Jump', () => {
        h.assisted();
        h.emit(debugJumpTo(s, Number(jumpSel.value), c));
        h.jumped();
      }),
    ),
  );

  // spawning: a click on the game while armed spawns there instead of attacking
  window.addEventListener(
    'mousedown',
    (e) => {
      if (!armed || root.hidden) return;
      const t = e.target as Element | null;
      if (!t || !host.contains(t) || t.closest('[data-ui]')) return;
      e.stopPropagation();
      e.preventDefault();
      if (e.button === 2) {
        setArmed(null);
        return;
      }
      if (e.button !== 0) return;
      const p = h.toFloor(e.clientX, e.clientY);
      if (!p) return;
      h.assisted();
      debugSpawn(s, armed, p, c);
    },
    { capture: true },
  );

  // ---- player ----
  const player = section('Player and link');
  const god = el('input');
  god.type = 'checkbox';
  god.addEventListener('change', () => {
    s.settings.godMode = god.checked;
    h.assisted();
  });
  const godLabel = el('label', 'debug__check');
  godLabel.append(god, document.createTextNode(' God mode (no defeat)'));
  const slider = (label: string, set: (v: number) => void): { wrap: HTMLElement; input: HTMLInputElement; text: HTMLElement } => {
    const wrap = el('label', 'debug__slider');
    const text = el('span', 'debug__label', label);
    const input = el('input');
    input.type = 'range';
    input.min = '0';
    input.step = '1';
    input.setAttribute('aria-label', label);
    input.addEventListener('input', () => {
      h.assisted();
      set(Number(input.value));
    });
    wrap.append(text, input);
    return { wrap, input, text };
  };
  const hp = slider('HP', (v) => debugSetHp(s, v));
  const link = slider('Depth', (v) => h.emit(debugSetDepth(s, v, c)));
  // tier buttons jump the depth to the middle of that tier (Tier 0: the baseline), so it holds for a moment
  const tierBtns = [0, 1, 2, 3].map((t) =>
    button(`Tier ${t}`, () => {
      h.assisted();
      h.emit(debugSetDepth(s, t > 0 ? (c.link.tiers[t - 1] + (c.link.tiers[t] ?? c.link.max)) / 2 : c.link.baseline, c));
    }),
  );
  // the guard toggle shows `s.relic.forced` itself (restarts and jumps clear it), re-read every refresh
  const relic = el('input');
  relic.type = 'checkbox';
  relic.addEventListener('change', () => {
    h.assisted();
    debugForceRelic(s, relic.checked);
  });
  // the replica's clips, filled in once the model has loaded (see update)
  const clipSel = el('select', 'debug__input');
  clipSel.setAttribute('aria-label', 'Replica clip');
  let clipList: string[] | null = null;
  const relicLabel = el('label', 'debug__check');
  relicLabel.append(relic, document.createTextNode(' Force relic guard'));
  player.append(
    godLabel,
    hp.wrap,
    link.wrap,
    row(...tierBtns),
    relicLabel,
    row(
      button('Trigger ship pull-away (10 s)', () => {
        h.assisted();
        h.emit(startPullAway(s, 10));
      }),
    ),
    row(
      el('span', 'debug__label', 'Replica clip'),
      clipSel,
      button('Play', () => {
        if (clipSel.value) h.playReplicaClip?.(clipSel.value);
      }),
    ),
  );

  // ---- tuning ----
  const tuning = section('Live tuning', false);
  tuning.append(
    el(
      'div',
      'debug__hint',
      'Edits apply at once and last until the page reloads. "next spawn" values are copied when an enemy appears.',
    ),
  );
  const msg = el('div', 'debug__msg');
  msg.setAttribute('role', 'status');
  const copyField = el('textarea', 'debug__copy');
  copyField.hidden = true;
  copyField.readOnly = true;
  copyField.setAttribute('aria-label', 'Tuning JSON');
  const fields: { file: TunedKey; path: string; input: HTMLInputElement }[] = [];
  const markChanged = (f: (typeof fields)[number]): void => {
    f.input.classList.toggle('debug__input--changed', getPath(c[f.file], f.path) !== getPath(original[f.file], f.path));
  };
  for (const file of TUNED) {
    const group = el('details', 'debug__sub');
    group.append(el('summary', '', `${file}.json`));
    for (const [path, value] of numberLeaves(c[file])) {
      const input = el('input', 'debug__input debug__num');
      input.type = 'number';
      input.step = 'any';
      input.value = String(value);
      input.setAttribute('aria-label', `${file}.json ${path}`);
      const f = { file, path, input };
      fields.push(f);
      input.addEventListener('input', () => {
        const v = input.valueAsNumber;
        const fail = (why: string): void => {
          input.classList.add('debug__input--bad');
          input.title = why;
          msg.textContent = why;
        };
        if (!Number.isFinite(v)) return fail(`${file}.json ${path}: enter a number`);
        const candidate = JSON.parse(JSON.stringify({ link: c.link, weapons: c.weapons, enemies: c.enemies })) as Pick<Content, TunedKey>;
        setPath(candidate[file], path, v);
        try {
          loadContent(candidate); // the same checks as the shipped files
        } catch (err) {
          return fail(err instanceof Error ? err.message.replace(/^Content error in src\/content\//, '') : String(err));
        }
        input.classList.remove('debug__input--bad');
        input.title = '';
        msg.textContent = '';
        setPath(c[file], path, v);
        h.emit(syncTuning(s, c));
        markChanged(f);
      });
      const note = tuningNote(file, path);
      const label = el('label', 'debug__field');
      label.append(el('span', 'debug__path', path), input);
      if (note) label.append(el('span', 'debug__note', note));
      group.append(label);
    }
    tuning.append(group);
  }
  const tuningJson = (): string =>
    JSON.stringify({ 'link.json': c.link, 'weapons.json': c.weapons, 'enemies.json': c.enemies }, null, 2);
  tuning.append(
    row(
      button('Copy tuning JSON', () => {
        void copyText(tuningJson(), copyField).then((ok) => {
          msg.textContent = ok ? 'Tuning JSON copied.' : 'Copy blocked: select the text below and press Ctrl+C.';
          if (!ok) {
            copyField.value = tuningJson();
            copyField.hidden = false;
          }
        });
      }),
      button('Reset tuning', () => {
        for (const f of fields) {
          const v = getPath(original[f.file], f.path) as number;
          setPath(c[f.file], f.path, v);
          f.input.value = String(v);
          f.input.classList.remove('debug__input--bad');
          markChanged(f);
        }
        h.emit(syncTuning(s, c));
        msg.textContent = 'Tuning back to the shipped values.';
      }),
    ),
    msg,
    copyField,
  );

  // After a mouse change, checkboxes, sliders, selects and section headers give
  // the keyboard straight back to the game (WASD must work at once). Text and
  // number fields keep it while typing, and keyboard users keep their place.
  let byMouse = false;
  root.addEventListener('pointerdown', () => (byMouse = true), { capture: true });
  root.addEventListener('keydown', () => (byMouse = false), { capture: true });
  const handBack = (e: Event): void => {
    if (!byMouse) return;
    const t = e.target as HTMLElement;
    const toggle = (t instanceof HTMLInputElement && t.type === 'checkbox') || t.tagName === 'SUMMARY';
    // sliders and selects only on `change` (the release, or a choice made): a
    // blur on the opening click would shut a select's list
    const settled = e.type === 'change' && (t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type === 'range'));
    if (toggle || settled) t.blur();
  };
  root.addEventListener('change', handBack);
  root.addEventListener('click', handBack);

  // keys typed in the panel stay in the panel (shortcuts with Ctrl/Cmd still work);
  // Esc or Enter hands the keyboard back to the game
  root.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey) return;
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT')) {
      (document.activeElement as HTMLElement | null)?.blur();
      if (e.key === 'Escape') setArmed(null);
    }
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyD') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) api.toggle();
        return;
      }
      // Esc while spawning stops spawning (instead of pausing)
      if (armed && e.code === 'Escape' && !root.hidden) {
        e.stopPropagation();
        setArmed(null);
      }
    },
    { capture: true },
  );

  // ---- readouts ----
  const frames: number[] = [];
  let lastText = 0;
  const lastOf = { hp: '', link: '', status: '' };

  const api: DebugPanel = {
    el: root,
    get open() {
      return !root.hidden;
    },
    toggle(force) {
      const open = force ?? root.hidden;
      root.hidden = !open;
      if (!open) {
        setArmed(null);
        if (root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      } else {
        api.update();
      }
    },
    frame(ms) {
      frames.push(ms);
      if (frames.length > 60) frames.shift();
    },
    update() {
      if (root.hidden) return;
      const now = performance.now();
      if (now - lastText > 250 && frames.length > 0) {
        lastText = now;
        const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
        const worst = Math.max(...frames);
        fpsText.textContent = `${avg.toFixed(1)} ms · max ${worst.toFixed(0)} · ${Math.round(1000 / avg)} fps`;
      }
      const alive = s.enemies.filter((e) => e.state !== 'dead').length;
      const more = c.encounters.list[Math.min(s.encounter.index, c.encounters.list.length - 1)].reinforcements?.length ?? 0;
      const sent = s.encounter.status === 'fighting' ? 1 + Math.min(more, s.encounter.reinforced ?? 0) : 0;
      const st = `Wave ${s.encounter.index + 1}/${c.encounters.list.length} · group ${sent}/${more + 1} · ${s.encounter.status} · Enemies: ${alive}`;
      if (st !== lastOf.status) status.textContent = lastOf.status = st;
      // the animator hands back one list for its whole life: only a new list is read
      const clips = h.replicaClips?.();
      if (clips && clips !== clipList) {
        clipList = clips;
        clipSel.replaceChildren(...clips.map((n) => Object.assign(el('option', '', n), { value: n })));
        clipSel.disabled = clips.length === 0;
      }
      god.checked = s.settings.godMode;
      relic.checked = s.relic.forced;
      tierBtns.forEach((b, t) => b.classList.toggle('debug__btn--on', s.link.tier === t));
      const hpKey = `${Math.round(s.player.hp)}/${s.player.maxHp}`;
      if (hpKey !== lastOf.hp) {
        lastOf.hp = hpKey;
        hp.input.max = String(s.player.maxHp);
        if (document.activeElement !== hp.input) hp.input.value = String(Math.round(s.player.hp));
        hp.text.textContent = `HP ${hpKey}`;
      }
      const linkKey = `${Math.round(s.link.depth)}/${c.link.max} · tier ${s.link.tier}`;
      if (linkKey !== lastOf.link) {
        lastOf.link = linkKey;
        link.input.max = String(c.link.max);
        if (document.activeElement !== link.input) link.input.value = String(Math.round(s.link.depth));
        link.text.textContent = `Depth ${linkKey}`;
      }
    },
  };
  return api;
}
