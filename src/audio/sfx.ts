// Synthesized combat sounds (no asset files), driven by the GameEvents the rules
// emit. Every number lives in src/content/audio.json.
//
// Rules for being pleasant: everything goes through one compressor, every sound
// fades in and out by ramping its gain (no clicks), and a cap on simultaneous
// voices plus a per-frame cap on hits/kills keeps a big fight from clipping.
//
// Nothing here touches WebAudio until `unlock()`, which main.ts calls from the
// player's first click or key press, so browsers never warn about autoplay.
import type { AudioContent, AudioLayer, SoundName } from '../content/index';
import type { GameEvent } from '../rules/types';

export interface Sfx {
  /** Creates the AudioContext (first click or key press only). Safe to call twice. */
  unlock(): void;
  /** Plays the sounds for one frame's worth of events, and starts or stops the loops. */
  handle(events: readonly GameEvent[]): void;
  /** While paused the whole sound engine is suspended (loops included). */
  setPaused(paused: boolean): void;
  /** Master volume 0-1 (the slider value). */
  setVolume(v: number): void;
  /** Fades out both warning loops (restart, victory, defeat). */
  stopLoops(): void;
  /** True once the context exists (tests). */
  readonly unlocked: boolean;
}

export interface LoopState {
  drone: boolean;
  alarm: boolean;
}

/** Which warning loops should be running after these events (pure; order matters). */
export function nextLoopState(prev: LoopState, events: readonly GameEvent[]): LoopState {
  let { drone, alarm } = prev;
  for (const e of events) {
    switch (e.type) {
      case 'linkLow':
        drone = true;
        break;
      case 'linkRestored':
        drone = false;
        break;
      case 'pullAwayStart':
        alarm = true;
        break;
      case 'pullAwayEnd':
        alarm = false;
        break;
      case 'victory':
      case 'defeat':
        drone = alarm = false;
        break;
      default:
        break;
    }
  }
  return { drone, alarm };
}

interface Loop {
  stop(): void;
}

export function createSfx(cfg: AudioContent, initialVolume: number): Sfx {
  let ctx: AudioContext | null = null;
  let bus: GainNode | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let volume = initialVolume;
  let paused = false;
  let voices = 0;
  let drone: Loop | null = null;
  let alarm: Loop | null = null;
  const m = cfg.master;

  const level = (v: number): number => Math.pow(Math.min(1, Math.max(0, v)), m.volumeCurve);
  const applyVolume = (): void => {
    if (ctx && master) master.gain.setTargetAtTime(level(volume), ctx.currentTime, 0.03);
  };

  function build(): void {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = m.compressor.threshold;
    comp.knee.value = m.compressor.knee;
    comp.ratio.value = m.compressor.ratio;
    comp.attack.value = m.compressor.attack;
    comp.release.value = m.compressor.release;
    master = ctx.createGain();
    master.gain.value = level(volume);
    bus = ctx.createGain();
    bus.gain.value = m.busGain;
    bus.connect(comp).connect(master).connect(ctx.destination);
    // one second of white noise, reused by every noise layer
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  function resumeIfNeeded(): void {
    if (ctx && !paused && ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  }

  /** Plays one layer. `span` overrides the length of `stretch` layers. */
  function layer(l: AudioLayer, jitter: number, span?: number): void {
    if (!ctx || !bus) return;
    const c = ctx;
    const dur = l.stretch && span ? span : l.dur;
    const attack = Math.min(dur, l.stretch && span ? l.attack * (span / l.dur) : l.attack);
    const t0 = c.currentTime + l.delay + 0.005;
    const src = l.wave === 'noise' ? c.createBufferSource() : c.createOscillator();
    let out: AudioNode = src;
    if (src instanceof AudioBufferSourceNode) {
      src.buffer = noise;
      src.loop = true;
      // random start so repeated noise bursts differ
      src.start(t0, Math.random() * 0.8);
    } else {
      src.type = l.wave as OscillatorType;
      src.frequency.setValueAtTime(l.freq * jitter, t0);
      if (l.freqEnd !== l.freq) src.frequency.exponentialRampToValueAtTime(l.freqEnd * jitter, t0 + dur);
      src.start(t0);
    }
    if (l.filter) {
      const f = c.createBiquadFilter();
      f.type = l.filter.type;
      f.Q.value = l.filter.q;
      // noise layers filter around their own freq glide; oscillators use a fixed filter freq
      if (l.wave === 'noise') {
        f.frequency.setValueAtTime(l.freq * jitter, t0);
        f.frequency.exponentialRampToValueAtTime(l.freqEnd * jitter, t0 + dur);
      } else {
        const f0 = l.filter.freq ?? l.freq * 4;
        f.frequency.setValueAtTime(f0, t0);
        if (l.filter.freqEnd) f.frequency.exponentialRampToValueAtTime(l.filter.freqEnd, t0 + dur);
      }
      out.connect(f);
      out = f;
    } else if (l.wave === 'noise') {
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(l.freq * jitter, t0);
      f.frequency.exponentialRampToValueAtTime(l.freqEnd * jitter, t0 + dur);
      out.connect(f);
      out = f;
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(l.gain, t0 + Math.min(dur, Math.max(attack, m.rampSec)));
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    out.connect(g).connect(bus);
    const end = t0 + dur + 0.02;
    src.stop(end);
    voices++;
    src.onended = () => {
      voices--;
      src.disconnect();
      g.disconnect();
    };
  }

  /** Plays a set of layers unless the voice cap is reached (stings always play). */
  function play(layers: readonly AudioLayer[], opts: { sting?: boolean; span?: number } = {}): void {
    if (!ctx || paused) return;
    if (!opts.sting && voices + layers.length > m.maxVoices) return;
    const jitter = 1 + (Math.random() * 2 - 1) * m.pitchJitter;
    for (const l of layers) layer(l, opts.sting ? 1 : jitter, opts.span);
  }

  function startDrone(): Loop | null {
    if (!ctx || !bus) return null;
    const c = ctx;
    const d = cfg.drone;
    const out = c.createGain();
    out.gain.setValueAtTime(0, c.currentTime);
    out.gain.linearRampToValueAtTime(d.gain, c.currentTime + d.fadeIn);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = d.cutoff;
    lp.connect(out).connect(bus);
    // two slightly detuned saws beat against each other; a slow tremolo breathes
    const oscs = [0, d.detune].map((det) => {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = d.freq + det;
      o.connect(lp);
      o.start();
      return o;
    });
    const wob = c.createOscillator();
    wob.frequency.value = d.wobbleHz;
    const depth = c.createGain();
    depth.gain.value = d.gain * d.wobbleDepth * 0.5;
    wob.connect(depth).connect(out.gain);
    wob.start();
    return fadeOutLoop(c, out, [...oscs, wob], d.fadeOut, () => [lp, depth]);
  }

  function startAlarm(): Loop | null {
    if (!ctx || !bus) return null;
    const c = ctx;
    const a = cfg.alarm;
    const out = c.createGain();
    out.gain.setValueAtTime(0, c.currentTime);
    out.gain.linearRampToValueAtTime(a.gain, c.currentTime + a.fadeIn);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = a.cutoff;
    lp.connect(out).connect(bus);
    const tone = c.createOscillator();
    tone.type = 'square';
    // two-tone siren: the pitch flips between `freq` and `freqHigh` at pulseHz
    const mid = (a.freq + a.freqHigh) / 2;
    tone.frequency.value = mid;
    const swing = c.createOscillator();
    swing.type = 'square';
    swing.frequency.value = a.pulseHz;
    const swingDepth = c.createGain();
    swingDepth.gain.value = (a.freqHigh - a.freq) / 2;
    swing.connect(swingDepth).connect(tone.frequency);
    // the loudness pulses with the same beat, so each tone is a short beep
    const pulse = c.createOscillator();
    pulse.type = 'sine';
    pulse.frequency.value = a.pulseHz * 2;
    const pulseDepth = c.createGain();
    pulseDepth.gain.value = a.gain * 0.45;
    pulse.connect(pulseDepth).connect(out.gain);
    tone.connect(lp);
    for (const o of [tone, swing, pulse]) o.start();
    return fadeOutLoop(c, out, [tone, swing, pulse], a.fadeOut, () => [lp, swingDepth, pulseDepth]);
  }

  function fadeOutLoop(c: AudioContext, out: GainNode, oscs: OscillatorNode[], fade: number, extra: () => AudioNode[]): Loop {
    let done = false;
    return {
      stop() {
        if (done) return;
        done = true;
        const now = c.currentTime;
        out.gain.cancelScheduledValues(now);
        out.gain.setValueAtTime(out.gain.value, now);
        out.gain.linearRampToValueAtTime(0, now + fade);
        for (const o of oscs) o.stop(now + fade + 0.03);
        oscs[0].onended = () => {
          out.disconnect();
          for (const n of extra()) n.disconnect();
        };
      },
    };
  }

  const stopLoops = (): void => {
    drone?.stop();
    alarm?.stop();
    drone = alarm = null;
  };

  return {
    get unlocked() {
      return ctx !== null;
    },
    unlock() {
      if (ctx) return;
      build();
      resumeIfNeeded();
      // pointerdown does not always count as a user activation: retry on click or key
      const retry = (): void => {
        resumeIfNeeded();
        if (!ctx || ctx.state === 'running') {
          window.removeEventListener('click', retry, true);
          window.removeEventListener('keydown', retry, true);
        }
      };
      window.addEventListener('click', retry, true);
      window.addEventListener('keydown', retry, true);
    },
    setVolume(v) {
      volume = Math.min(1, Math.max(0, v));
      applyVolume();
    },
    setPaused(p) {
      if (p === paused) return;
      paused = p;
      if (!ctx) return;
      if (p) void ctx.suspend().catch(() => undefined);
      else resumeIfNeeded();
    },
    stopLoops,
    handle(events) {
      if (!ctx) return;
      // Loop state is kept in sync even while paused (the context is suspended, so
      // a loop started or stopped here takes effect audibly on resume).
      const want = nextLoopState({ drone: drone !== null, alarm: alarm !== null }, events);
      if (want.drone && !drone) drone = startDrone();
      else if (!want.drone && drone) {
        drone.stop();
        drone = null;
      }
      if (want.alarm && !alarm) alarm = startAlarm();
      else if (!want.alarm && alarm) {
        alarm.stop();
        alarm = null;
      }
      if (paused) return;
      const used = { hit: 0, kill: 0, windup: 0, swing: 0, shot: 0 };
      const one = (name: SoundName, cap?: keyof typeof used, sting = false): void => {
        if (cap && used[cap]++ >= m.maxPerBatch[cap]) return;
        play(cfg.sounds[name], { sting });
      };
      for (const e of events) {
        switch (e.type) {
          case 'swing':
            if (used.swing++ < m.maxPerBatch.swing) {
              const layers = cfg.swing[e.step - 1];
              if (layers) play(layers);
            }
            break;
          case 'hit':
            one('hit', 'hit');
            break;
          case 'enemyDied':
            one('kill', 'kill');
            break;
          case 'dash':
            one('dash');
            break;
          case 'phase':
            one('phase');
            break;
          case 'phaseDenied':
            one('phaseDenied');
            break;
          case 'playerHurt':
            one('hurt', undefined, true);
            break;
          case 'telegraph':
            if (used.windup++ < m.maxPerBatch.windup) play(cfg.windup[e.kind], { span: e.duration });
            break;
          case 'shot':
            one('shot', 'shot');
            break;
          case 'encounterCleared':
            one('cleared');
            break;
          case 'victory':
            one('victory', undefined, true);
            break;
          case 'defeat':
            one('defeat', undefined, true);
            break;
          default:
            break;
        }
      }
    },
  };
}
