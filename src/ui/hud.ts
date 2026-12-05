// In-view HUD: HP bar, link meter (marker at the low-link threshold, "LINK UNSTABLE"
// when low), the wave counter and the phase step indicator. It sits exactly over
// the 16:9 game view and never takes the mouse. Reads state only.
import type { Content, GameState } from '../rules/types';
import { controlModifiers } from '../rules/link';

export interface Hud {
  el: HTMLElement;
  update(s: GameState, c: Content): void;
}

export function createHud(): Hud {
  const el = document.createElement('div');
  el.className = 'hud';
  el.innerHTML = `
    <div class="hud__meters">
      <div class="meter meter--hp" role="meter" aria-label="Health">
        <span class="meter__label">HP</span>
        <span class="meter__bar"><i class="meter__fill"></i></span>
        <span class="meter__num"></span>
      </div>
      <div class="meter meter--link" role="meter" aria-label="Link">
        <span class="meter__label">LINK</span>
        <span class="meter__bar"><i class="meter__fill"></i><u class="meter__mark"></u></span>
        <span class="meter__num"></span>
      </div>
      <div class="hud__warn" hidden>LINK UNSTABLE</div>
    </div>
    <div class="hud__wave"><span class="hud__wave-label">WAVE</span><b class="hud__wave-n"></b></div>
    <div class="hud__phase" data-ready="false"><span class="hud__phase-key">E</span><span class="hud__phase-name">PHASE STEP</span><span class="hud__phase-state"></span></div>`;
  const q = <T extends HTMLElement>(sel: string): T => el.querySelector<T>(sel)!;
  const hpFill = q('.meter--hp .meter__fill');
  const hpNum = q('.meter--hp .meter__num');
  const hpMeter = q('.meter--hp');
  const linkFill = q('.meter--link .meter__fill');
  const linkNum = q('.meter--link .meter__num');
  const linkMeter = q('.meter--link');
  const mark = q('.meter__mark');
  const warn = q('.hud__warn');
  const waveN = q('.hud__wave-n');
  const phase = q('.hud__phase');
  const phaseState = q('.hud__phase-state');

  // only touch the DOM when something changed
  const last = new Map<string, string>();
  const set = (key: string, value: string, apply: () => void): void => {
    if (last.get(key) === value) return;
    last.set(key, value);
    apply();
  };

  return {
    el,
    update(s, c) {
      const hp = Math.max(0, Math.ceil(s.player.hp));
      set('hp', `${hp}/${s.player.maxHp}`, () => {
        hpFill.style.width = `${(100 * hp) / s.player.maxHp}%`;
        hpNum.textContent = `${hp}`;
        hpMeter.setAttribute('aria-valuenow', `${hp}`);
        hpMeter.classList.toggle('meter--danger', hp / s.player.maxHp <= 0.3);
      });
      const link = Math.max(0, Math.round(s.link.value));
      set('link', `${link}/${s.link.max}`, () => {
        linkFill.style.width = `${(100 * link) / s.link.max}%`;
        linkNum.textContent = `${link}`;
        linkMeter.setAttribute('aria-valuenow', `${link}`);
      });
      set('mark', `${c.link.low.threshold}/${s.link.max}`, () => {
        mark.style.left = `${(100 * c.link.low.threshold) / s.link.max}%`;
      });
      set('low', `${s.link.low}`, () => {
        warn.hidden = !s.link.low;
        linkMeter.classList.toggle('meter--low', s.link.low);
      });
      const total = c.encounters.list.length;
      set('wave', `${s.encounter.index}/${total}`, () => {
        waveN.textContent = `${s.encounter.index + 1} / ${total}`;
      });
      // ready = link covers the cost, specials not locked, off cooldown (read, never changed)
      const locked = controlModifiers(s, c).specialsLocked;
      const cost = c.weapons.phaseStep.cost;
      const cooling = s.player.phase.cooldown > 0;
      const ready = !locked && !cooling && s.link.value >= cost;
      const why = ready ? 'READY' : locked ? 'LINK LOW' : s.link.value < cost ? `NEEDS ${cost}` : 'RECHARGING';
      set('phase', why, () => {
        phase.dataset.ready = String(ready);
        phaseState.textContent = why;
      });
    },
  };
}
