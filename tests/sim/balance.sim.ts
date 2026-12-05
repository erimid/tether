// `npm run sim`: plays many seeded runs per bot against the shipped content and
// prints a table per bot, plus an estimate of a first-time player's whole
// session (attempts until the first clear). Set SIM_RUNS to change the sample.
import { test } from 'vitest';
import { loadContent } from '../../src/content/index';
import { PROFILES, runOnce, rng, type BotProfile, type RunResult } from './bot';

const RUNS = Number(process.env.SIM_RUNS ?? 300);
const RESTART_OVERHEAD = 8; // seconds on the defeat screen before the next attempt

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (xs: number[], q: number): number => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const f = (n: number, d = 1): string => (Number.isFinite(n) ? n.toFixed(d) : '-');

function report(c: ReturnType<typeof loadContent>, p: BotProfile): string {
  const runs: RunResult[] = [];
  for (let i = 0; i < RUNS; i++) runs.push(runOnce(c, p, 1000 + i));
  const wins = runs.filter((r) => r.won);
  const lines: string[] = [];
  lines.push(
    `\n== ${p.name}: clears ${f((100 * wins.length) / RUNS, 0)}% of runs; a clear takes ${f(mean(wins.map((r) => r.time)) / 60, 2)} min ` +
      `(mean); timeouts ${runs.filter((r) => r.diedIn === -2).length}; pillar-stuck ${f(mean(runs.map((r) => r.stuckTime)), 2)} s/run`,
  );
  lines.push('enc | reached% | died here% (of all runs) | clear s | dmg taken | from bolts | link low % of time | phase uses/min | denied/min');
  c.encounters.list.forEach((_, i) => {
    const reached = runs.filter((r) => r.encounters[i].reached);
    const st = reached.map((r) => r.encounters[i]);
    const t = st.reduce((a, x) => a + x.time, 0);
    lines.push(
      [
        ` ${i + 1} `,
        f((100 * reached.length) / RUNS, 0).padStart(8),
        f((100 * runs.filter((r) => r.diedIn === i).length) / RUNS, 0).padStart(24),
        f(mean(st.filter((x) => x.cleared).map((x) => x.time))).padStart(7),
        f(mean(st.map((x) => x.damage))).padStart(9),
        f(mean(st.map((x) => x.boltDamage))).padStart(10),
        f((100 * st.reduce((a, x) => a + x.lowTime, 0)) / t, 0).padStart(18),
        f((60 * st.reduce((a, x) => a + x.phases, 0)) / t).padStart(14),
        f((60 * st.reduce((a, x) => a + x.phaseDenied, 0)) / t).padStart(10),
      ].join(' | '),
    );
  });
  return lines.join('\n');
}

/** A first-time player: two novice attempts, then two "improving", then competent, until the first clear. */
function firstClear(c: ReturnType<typeof loadContent>): string {
  const ladder = [PROFILES.novice, PROFILES.novice, PROFILES.improving, PROFILES.improving];
  const totals: number[] = [];
  const attempts: number[] = [];
  const firstDeath = new Array(c.encounters.list.length).fill(0);
  const pick = rng(7);
  for (let i = 0; i < RUNS; i++) {
    let total = 0;
    let n = 0;
    for (;;) {
      const p = ladder[n] ?? PROFILES.competent;
      const r = runOnce(c, p, Math.floor(pick() * 1e9));
      n += 1;
      total += r.time;
      if (r.won || n >= 30) break;
      if (n === 1 && r.diedIn >= 0) firstDeath[r.diedIn] += 1;
      total += RESTART_OVERHEAD;
    }
    totals.push(total);
    attempts.push(n);
  }
  return (
    `\n== first-time player session (novice, novice, improving, improving, then competent; ${RESTART_OVERHEAD} s per restart)\n` +
    `time to first clear: median ${f(pct(totals, 0.5) / 60, 1)} min, middle half ${f(pct(totals, 0.25) / 60, 1)}-${f(pct(totals, 0.75) / 60, 1)} min, ` +
    `mean ${f(mean(totals) / 60, 1)} min; attempts: mean ${f(mean(attempts), 1)}, median ${pct(attempts, 0.5)}\n` +
    `first attempt ends in a death in encounter 1..5: ${firstDeath.map((n) => f((100 * n) / RUNS, 0) + '%').join(' ')}`
  );
}

test('balance simulation', { timeout: 600_000 }, () => {
  const c = loadContent();
  const out: string[] = [`runs per bot: ${RUNS}`];
  for (const name of (process.env.SIM_BOTS ?? 'novice,improving,competent,competentIgnore,expert').split(',')) {
    out.push(report(c, PROFILES[name]));
  }
  out.push(firstClear(c));
  console.log(out.join('\n'));
});
