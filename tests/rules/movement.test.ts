import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';
import { fixedNumbers } from './fixedNumbers';
import { createState, step } from '../../src/rules/step';
import { movePlayer, hurtPlayer } from '../../src/rules/movement';
import type { GameState, InputFrame, Vec2 } from '../../src/rules/types';

const content = fixedNumbers(loadContent());
const DT = 1 / 60;

function input(move: Vec2 = { x: 0, z: 0 }, extra: Partial<InputFrame> = {}): InputFrame {
  return { move, aim: { x: 8, z: 0 }, attack: false, dash: false, phase: false, ...extra };
}

function run(s: GameState, seconds: number, make: (i: number) => InputFrame): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) movePlayer(s, make(i), DT, content);
}

function clearState(): GameState {
  const s = createState(content);
  s.arena.pillars = []; // keep straight-line tests clear of pillars
  return s;
}

describe('movement', () => {
  it('moves at speed', () => {
    const s = clearState();
    s.player.pos = { x: 8, z: 6 };
    run(s, 1, () => input({ x: 1, z: 0 }));
    expect(s.player.pos.x).toBeCloseTo(14, 5);
    expect(s.player.pos.z).toBeCloseTo(6, 5);
  });

  it('normalises diagonal input so it is not faster', () => {
    const s = clearState();
    s.player.pos = { x: 8, z: 6 };
    run(s, 0.5, () => input({ x: 1, z: 1 }));
    const d = Math.hypot(s.player.pos.x - 8, s.player.pos.z - 6);
    expect(d).toBeCloseTo(3, 5);
  });

  it('clamps to arena', () => {
    const s = createState(content);
    const r = s.player.radius;
    const dirs: Vec2[] = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }, { x: 1, z: 1 }, { x: -1, z: -1 }];
    for (const d of dirs) {
      s.player.pos = { x: 8, z: 6 };
      run(s, 5, (i) => input(d, { dash: i % 40 === 0 }));
      expect(s.player.pos.x).toBeGreaterThanOrEqual(r - 1e-9);
      expect(s.player.pos.x).toBeLessThanOrEqual(16 - r + 1e-9);
      expect(s.player.pos.z).toBeGreaterThanOrEqual(r - 1e-9);
      expect(s.player.pos.z).toBeLessThanOrEqual(12 - r + 1e-9);
    }
  });

  it('pushes out of pillars', () => {
    const s = createState(content);
    expect(s.arena.pillars.length).toBe(2);
    const r = s.player.radius;
    for (const p of s.arena.pillars) {
      // approach each pillar from 8 directions, walking and dashing into it
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const dir = { x: Math.cos(a), z: Math.sin(a) };
        s.player.pos = { x: p.pos.x - dir.x * 3, z: p.pos.z - dir.z * 3 };
        s.player.dash.cooldown = 0;
        for (let i = 0; i < 120; i++) {
          movePlayer(s, input(dir, { dash: i === 10 }), DT, content);
          for (const q of s.arena.pillars) {
            const dist = Math.hypot(s.player.pos.x - q.pos.x, s.player.pos.z - q.pos.z);
            expect(dist).toBeGreaterThanOrEqual(q.r + r - 1e-9);
          }
        }
      }
    }
  });

  it('dash covers 4u and grants invuln', () => {
    const s = clearState();
    s.player.pos = { x: 4, z: 6 };
    const events = movePlayer(s, input({ x: 1, z: 0 }, { dash: true }), DT, content);
    expect(events).toContainEqual({ type: 'dash' });
    expect(s.player.dash.active).toBeGreaterThan(0);
    expect(s.player.invuln).toBeGreaterThan(0);
    // hold no move input for the rest of the dash: it still carries on
    while (s.player.dash.active > 0) {
      expect(s.player.invuln).toBeGreaterThan(0);
      movePlayer(s, input(), DT, content);
    }
    expect(s.player.pos.x).toBeCloseTo(8, 5);
    expect(s.player.pos.z).toBeCloseTo(6, 5);
  });

  it('dashes toward facing when there is no move input', () => {
    const s = clearState();
    s.player.pos = { x: 8, z: 6 };
    const aim = { x: 8, z: 0 }; // straight "up" in z
    movePlayer(s, input({ x: 0, z: 0 }, { aim, dash: true }), DT, content);
    run(s, 0.3, () => input({ x: 0, z: 0 }, { aim }));
    expect(s.player.pos.x).toBeCloseTo(8, 5);
    expect(s.player.pos.z).toBeCloseTo(2, 5);
  });

  it('dash respects cooldown', () => {
    const s = clearState();
    s.player.pos = { x: 2, z: 6 };
    movePlayer(s, input({ x: 1, z: 0 }, { dash: true }), DT, content);
    run(s, 0.3, () => input()); // finish the dash, still inside the 0.6 s cooldown
    const x = s.player.pos.x;
    const events = movePlayer(s, input({ x: 0, z: 0 }, { dash: true }), DT, content);
    expect(events).toEqual([]);
    expect(s.player.dash.active).toBe(0);
    run(s, 0.2, () => input());
    expect(s.player.pos.x).toBeCloseTo(x, 9);
    // after the cooldown has passed a dash works again
    run(s, 0.2, () => input());
    const later = movePlayer(s, input({ x: 1, z: 0 }, { dash: true }), DT, content);
    expect(later).toContainEqual({ type: 'dash' });
  });
});

describe('health', () => {
  it('takes damage and reports it', () => {
    const s = createState(content);
    expect(s.player.hp).toBe(100);
    expect(s.player.maxHp).toBe(100);
    expect(hurtPlayer(s, 30, undefined, content)).toEqual([{ type: 'playerHurt', damage: 30 }]);
    expect(s.player.hp).toBe(70);
    expect(s.link.depth).toBeCloseTo(20 - 0.6 * 30); // damage pulls the link out
  });

  it('never drops below zero', () => {
    const s = createState(content);
    hurtPlayer(s, 500, undefined, content);
    expect(s.player.hp).toBe(0);
  });

  it('ignores damage while invulnerable or in god mode', () => {
    const s = createState(content);
    s.player.invuln = 0.1;
    expect(hurtPlayer(s, 10, undefined, content)).toEqual([]);
    s.player.invuln = 0;
    s.settings.godMode = true;
    expect(hurtPlayer(s, 10, undefined, content)).toEqual([]);
    expect(s.player.hp).toBe(100);
    expect(s.link.depth).toBe(20); // no damage taken, no depth lost
  });
});

describe('state and step', () => {
  it('createState starts a valid game', () => {
    const s = createState(content);
    expect(s.time).toBe(0);
    expect(s.player.pos).toEqual({ x: 8, z: 6 });
    expect(s.player.radius).toBeCloseTo(0.4);
    expect(s.arena.w).toBe(16);
    expect(s.arena.d).toBe(12);
    expect(s.arena.pillars).toEqual([
      { pos: { x: 5, z: 4 }, r: 0.8 },
      { pos: { x: 11, z: 8 }, r: 0.8 },
    ]);
    expect(s.enemies).toEqual([]);
    expect(s.projectiles).toEqual([]);
    expect(s.link).toEqual({ depth: 20, tier: 0, pullAway: 0 });
    expect(s.settings).toEqual({ godMode: false });
    expect(s.encounter).toEqual({ index: 0, status: 'intro', t: 0 });
  });

  it('createState does not share arrays with content', () => {
    const a = createState(content);
    a.arena.pillars[0].pos.x = 99;
    const b = createState(content);
    expect(b.arena.pillars[0].pos.x).toBe(5);
  });

  it('step advances time and moves the player', () => {
    const s = createState(content);
    s.player.pos = { x: 8, z: 1 };
    const events = step(s, input({ x: 1, z: 0 }, { dash: true }), DT, content);
    expect(s.time).toBeCloseTo(DT);
    expect(s.player.pos.x).toBeGreaterThan(8);
    expect(events).toContainEqual({ type: 'dash' });
  });
});

describe('content', () => {
  it('loadContent names the file and field when one is missing', () => {
    const player = JSON.parse(JSON.stringify(content.player)) as Record<string, unknown>;
    delete player.speed;
    expect(() => loadContent({ player })).toThrow(/player\.json.*speed/);
  });

  it('loadContent names nested fields', () => {
    const player = JSON.parse(JSON.stringify(content.player)) as { dash: Record<string, unknown> };
    delete player.dash.cooldown;
    expect(() => loadContent({ player })).toThrow(/player\.json.*dash\.cooldown/);
  });
});

describe('dash end', () => {
  it('invulnerability ends exactly when the dash does', () => {
    const s = clearState();
    movePlayer(s, input({ x: 1, z: 0 }, { dash: true }), DT, content);
    while (s.player.dash.active > 0) movePlayer(s, input(), DT, content);
    expect(s.player.invuln).toBe(0);
    expect(hurtPlayer(s, 5, undefined, content)).toEqual([{ type: 'playerHurt', damage: 5 }]);
  });
});
