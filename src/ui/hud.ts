// In-view HUD: HP bar, link depth meter (marker where phase step unlocks, a
// flash on each tier change), the wave counter with one pip per enemy group, short notices under it
// (reinforcements arriving, wave cleared and the health given back) and the phase
// step indicator with its charge bar. It sits exactly over the 16:9 game view and
// never takes the mouse. Reads state only.
import type { Content, GameState } from '../rules/types';

export interface Hud {
  el: HTMLElement;
  update(s: GameState, c: Content): void;
  /**
   * An encounter was just cleared (call it when the `encounterCleared` event
   * arrives, before the next update): shows "WAVE CLEARED" with the health
   * that came back.
   */
  waveCleared(s: GameState): void;
}

/** How many enemy groups an encounter has, and how many have arrived so far. */
export function groupProgress(s: GameState, c: Content): { sent: number; total: number } {
  const enc = c.encounters.list[Math.min(s.encounter.index, c.encounters.list.length - 1)];
  const more = enc?.reinforcements?.length ?? 0;
  const st = s.encounter.status;
  if (st === 'victory') return { sent: more + 1, total: more + 1 };
  const sent = st === 'fighting' || st === 'defeat' ? 1 + Math.min(more, s.encounter.reinforced ?? 0) : 0;
  return { sent, total: more + 1 };
}

/** Restarts a CSS animation that is driven by a class. */
function replay(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth; // forces the browser to notice the class went away
  el.classList.add(cls);
}

export function createHud(): Hud {
  const el = document.createElement('div');
  el.className = 'hud';
  el.innerHTML = `
    <div class="hud__meters">
      <div class="meter meter--hp" role="meter" aria-label="Health">
        <span class="meter__label">HP</span>
        <span class="meter__bar"><i class="meter__ghost"></i><i class="meter__fill"></i></span>
        <span class="meter__num"></span>
        <span class="meter__delta" aria-hidden="true"></span>
      </div>
      <div class="meter meter--link" role="meter" aria-label="Link">
        <span class="meter__label">LINK</span>
        <span class="meter__bar"><i class="meter__ghost"></i><i class="meter__fill"></i></span>
        <span class="meter__num"></span>
        <span class="meter__tier" aria-live="off"></span>
      </div>
    </div>
    <div class="hud__top">
      <div class="hud__wave">
        <span class="hud__wave-label">WAVE</span><b class="hud__wave-n"></b>
        <span class="hud__groups" role="img"></span>
      </div>
      <div class="hud__toast" role="status"></div>
    </div>
    <div class="hud__phase" data-ready="false"><span class="hud__phase-key">E</span><span class="hud__phase-name">PHASE STEP</span><span class="hud__phase-state"></span><i class="hud__phase-charge"></i></div>`;
  const q = <T extends HTMLElement>(sel: string): T => el.querySelector<T>(sel)!;
  const hpFill = q('.meter--hp .meter__fill');
  const hpGhost = q('.meter__ghost');
  const hpNum = q('.meter--hp .meter__num');
  const hpDelta = q('.meter__delta');
  const hpMeter = q('.meter--hp');
  const linkFill = q('.meter--link .meter__fill');
  const linkGhost = q('.meter--link .meter__ghost');
  const linkNum = q('.meter--link .meter__num');
  const linkMeter = q('.meter--link');
  const linkBar = q('.meter--link .meter__bar');
  const tierName = q('.meter__tier');
  const waveN = q('.hud__wave-n');
  const wave = q('.hud__wave');
  const groups = q('.hud__groups');
  const toast = q('.hud__toast');
  const phase = q('.hud__phase');
  const phaseState = q('.hud__phase-state');
  const phaseCharge = q('.hud__phase-charge');

  // only touch the DOM when something changed
  const last = new Map<string, string>();
  const set = (key: string, value: string, apply: () => void): void => {
    if (last.get(key) === value) return;
    last.set(key, value);
    apply();
  };
  /** false until the first update: nothing animates for the state the game starts in */
  let primed = false;
  let shownHp = -1;
  let shownTier = 0;
  let seenWave = -1;
  let seenSent = 0;

  const say = (kind: 'reinforce' | 'clear', text: string): void => {
    toast.textContent = text;
    toast.dataset.kind = kind;
    replay(toast, 'hud__toast--show');
  };

  return {
    el,
    update(s, c) {
      const hp = Math.max(0, Math.ceil(s.player.hp));
      set('hp', `${hp}/${s.player.maxHp}`, () => {
        const pct = `${(100 * hp) / s.player.maxHp}%`;
        hpFill.style.width = pct;
        hpGhost.style.width = pct; // trails behind the fill (see ui.css), showing what was just lost
        hpNum.textContent = `${hp}`;
        hpMeter.setAttribute('aria-valuenow', `${hp}`);
        hpMeter.classList.toggle('meter--danger', hp / s.player.maxHp <= 0.3);
        if (primed && shownHp >= 0 && hp < shownHp) replay(hpMeter, 'meter--hit');
        shownHp = hp;
      });
      const max = c.link.max;
      const depth = Math.max(0, Math.round(s.link.depth));
      set('link', `${depth}/${max}`, () => {
        linkFill.style.width = `${(100 * depth) / max}%`;
        linkGhost.style.width = `${(100 * depth) / max}%`; // trails behind the fill: what a hit or a jammer just took
        linkBar.style.setProperty('--depth', String(depth / max));
        linkNum.textContent = `${depth}`;
        linkMeter.setAttribute('aria-valuenow', `${depth}`);
      });
      // a mark on the bar at each tier threshold; the one where phase step unlocks is brighter
      const unlockAt = c.link.phaseMinTier > 0 ? c.link.tiers[c.link.phaseMinTier - 1] : 0;
      set('marks', `${c.link.tiers.join()}/${max}/${c.link.phaseMinTier}`, () => {
        linkBar.querySelectorAll('.meter__mark').forEach((m) => m.remove());
        c.link.tiers.forEach((at, i) => {
          const m = document.createElement('u');
          m.className = i + 1 === c.link.phaseMinTier ? 'meter__mark meter__mark--phase' : 'meter__mark';
          m.style.left = `${(100 * at) / max}%`;
          linkBar.append(m);
        });
      });
      set('tier', `${s.link.tier}`, () => {
        linkMeter.dataset.tier = String(s.link.tier);
        // nothing is named at Tier 0
        tierName.textContent = c.link.tierNames[s.link.tier] ?? '';
        // going deeper: one sharp beat on the bar and the name pops in. Dropping a
        // tier: no flash, the bar dims for a moment and the new name settles in.
        const up = s.link.tier > shownTier;
        linkMeter.classList.remove('meter--snap', 'meter--drop');
        tierName.classList.remove('meter__tier--pop', 'meter__tier--fall');
        if (primed) replay(linkMeter, up ? 'meter--snap' : 'meter--drop');
        if (primed && s.link.tier > 0) replay(tierName, up ? 'meter__tier--pop' : 'meter__tier--fall');
        shownTier = s.link.tier;
      });
      const total = c.encounters.list.length;
      set('wave', `${s.encounter.index}/${total}`, () => {
        waveN.textContent = `${s.encounter.index + 1} / ${total}`;
        if (primed) replay(wave, 'hud__wave--tick');
      });
      // one pip per enemy group in this wave; lit = arrived
      const g = groupProgress(s, c);
      set('groups', `${g.sent}/${g.total}`, () => {
        groups.replaceChildren(
          ...Array.from({ length: g.total }, (_, i) => {
            const pip = document.createElement('i');
            pip.className = i < g.sent ? 'hud__pip hud__pip--on' : 'hud__pip';
            if (i === g.sent - 1) pip.classList.add('hud__pip--now');
            return pip;
          }),
        );
        groups.hidden = g.total < 2;
        groups.setAttribute('aria-label', `Enemy group ${g.sent} of ${g.total}`);
      });
      // a new group walked in mid-fight (the first group of a wave is not news)
      if (s.encounter.index === seenWave && g.sent > seenSent && g.sent > 1 && s.encounter.status === 'fighting' && primed) {
        say('reinforce', g.sent === g.total ? 'REINFORCEMENTS · LAST GROUP' : `REINFORCEMENTS · GROUP ${g.sent} / ${g.total}`);
      }
      seenWave = s.encounter.index;
      seenSent = g.sent;

      // ready = the link is deep enough and phase step is off cooldown (read, never changed)
      const deep = s.link.tier >= c.link.phaseMinTier;
      const cooling = s.player.phase.cooldown > 0;
      const ready = deep && !cooling;
      const why = ready ? 'READY' : !deep ? `needs ${c.link.tierNames[c.link.phaseMinTier] ?? 'depth'}` : 'RECHARGING';
      set('phase', why, () => {
        phase.dataset.ready = String(ready);
        phaseState.textContent = why;
        if (ready && primed) replay(phase, 'hud__phase--pop');
      });
      // charge bar: how close the next phase step is (depth toward the unlock, then the cooldown)
      const cd = c.weapons.phaseStep.cooldown;
      const charge = ready ? 1 : !deep ? (unlockAt > 0 ? s.link.depth / unlockAt : 1) : cd > 0 ? 1 - s.player.phase.cooldown / cd : 1;
      set('charge', `${Math.round(Math.min(1, Math.max(0, charge)) * 50)}`, () => {
        phaseCharge.style.width = `${Math.round(Math.min(1, Math.max(0, charge)) * 50) * 2}%`;
      });
      primed = true;
    },
    waveCleared(s) {
      const hp = Math.max(0, Math.ceil(s.player.hp));
      const healed = shownHp >= 0 ? hp - shownHp : 0;
      if (healed > 0) {
        hpDelta.textContent = `+${healed}`;
        replay(hpMeter, 'meter--healed');
        say('clear', `WAVE CLEARED · +${healed} HP`);
      } else {
        say('clear', 'WAVE CLEARED');
      }
    },
  };
}
