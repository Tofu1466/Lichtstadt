import { ProceduralMusic } from './music';
import { LightingMoodId } from './types';

export interface SpatialAudioEnvironment {
  oceanProximity: number; // 0..1 near coast, bridges, harbor, lighthouse
  cityProximity: number; // 0..1 inside downtown or village
  fountainProximity: number; // 0..1 near roundabout fountain
  harborDistance: number; // meters to nearest moored ship / harbor / bay
  harborPan: number; // -1 (left) .. +1 (right)
  elevation: number; // meters above sea level
}

export interface NpcAudioSource {
  id: number;
  kind: 'car' | 'tractor' | 'truck';
  archetype: 'sedan' | 'compact' | 'coupe' | 'suv' | 'van' | 'tractor' | 'truck';
  dist: number;
  pan: number;
  speed: number;
  closingSpeed: number;
  idling: boolean;
}

interface NpcVoice {
  panner: StereoPannerNode;
  oscMain: OscillatorNode;
  oscSub: OscillatorNode;
  chugOsc: OscillatorNode;
  chugGain: GainNode;
  filter: BiquadFilterNode;
  engGain: GainNode;
  tireFilter: BiquadFilterNode;
  tireGain: GainNode;
}

function createPinkNoiseBuffer(ctx: AudioContext, seconds = 3.0): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const out = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  // Crossfade edges slightly for click-free looping
  const fade = Math.min(2000, Math.floor(length * 0.04));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[i] = out[i] * t + out[length - fade + i] * (1 - t);
  }
  return buffer;
}

export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private pinkBuffer: AudioBuffer | null = null;

  // Player engine (warm 3-layer synth + smooth intake whoosh)
  private engSubOsc: OscillatorNode | null = null;
  private engMidOsc: OscillatorNode | null = null;
  private engGrowlOsc: OscillatorNode | null = null;
  private engGrowlGain: GainNode | null = null;
  private engFilterA: BiquadFilterNode | null = null;
  private engFilterB: BiquadFilterNode | null = null;
  private engGain: GainNode | null = null;
  private turboGain: GainNode | null = null;
  private turboFilter: BiquadFilterNode | null = null;
  private smoothRpm = 0;

  // Tires & driving wind
  private tireDriftGain: GainNode | null = null;
  private tireRollGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Spatial Ambient: Ocean waves, City murmur, Fountain shimmer
  private oceanFilter: BiquadFilterNode | null = null;
  private oceanGain: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private cityGain: GainNode | null = null;
  private fountainGain: GainNode | null = null;

  // NPC engine pool (up to 4 nearest vehicles)
  private npcVoices: NpcVoice[] = [];

  // Procedural adaptive music
  private music: ProceduralMusic | null = null;
  private musicEnabled = true;
  private currentMood: LightingMoodId = 'abendrot';

  private muted = false; // Sound ON by default!
  private initialized = false;
  private lastHornTime = 0;
  private nextShipHornTime = 6;
  private nextSeagullTime = 10;
  private nextCityChimeTime = 12;
  private ambientClock = 0;

  public unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.42;
    master.connect(ctx.destination);

    // Gentle mastering compressor prevents clipping across engine + horns + music + ocean
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 14;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.01;
    comp.release.value = 0.18;
    comp.connect(master);

    const pinkBuffer = createPinkNoiseBuffer(ctx, 3.5);

    // --- 1. Refined Warm Player Engine ---
    const filterA = ctx.createBiquadFilter();
    filterA.type = 'lowpass';
    filterA.frequency.value = 135;
    filterA.Q.value = 0.65;

    const filterB = ctx.createBiquadFilter();
    filterB.type = 'lowpass';
    filterB.frequency.value = 210;
    filterB.Q.value = 0.55;

    const eGain = ctx.createGain();
    eGain.gain.value = 0;

    // Sub body (sine) + warm 2nd harmonic (triangle) + tiny bit of 1.5x growl (sawtooth)
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = 38;

    const midOsc = ctx.createOscillator();
    midOsc.type = 'triangle';
    midOsc.frequency.value = 76;
    const midGain = ctx.createGain();
    midGain.gain.value = 0.48;

    const growlOsc = ctx.createOscillator();
    growlOsc.type = 'sawtooth';
    growlOsc.frequency.value = 57;
    const growlGain = ctx.createGain();
    growlGain.gain.value = 0.14;

    subOsc.connect(filterA);
    midOsc.connect(midGain);
    midGain.connect(filterA);
    growlOsc.connect(growlGain);
    growlGain.connect(filterA);

    filterA.connect(filterB);
    filterB.connect(eGain);
    eGain.connect(comp);

    subOsc.start();
    midOsc.start();
    growlOsc.start();

    // Subtle intake / boost air rush
    const turboSrc = ctx.createBufferSource();
    turboSrc.buffer = pinkBuffer;
    turboSrc.loop = true;
    const turboFilter = ctx.createBiquadFilter();
    turboFilter.type = 'bandpass';
    turboFilter.frequency.value = 650;
    turboFilter.Q.value = 1.1;
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turboSrc.connect(turboFilter);
    turboFilter.connect(turboGain);
    turboGain.connect(comp);
    turboSrc.start();

    // --- 2. Tire Roll & Drift Hiss ---
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = pinkBuffer;
    tireSrc.loop = true;

    const tireRollLp = ctx.createBiquadFilter();
    tireRollLp.type = 'lowpass';
    tireRollLp.frequency.value = 175;
    const tireRollGain = ctx.createGain();
    tireRollGain.gain.value = 0;
    tireSrc.connect(tireRollLp);
    tireRollLp.connect(tireRollGain);
    tireRollGain.connect(comp);

    const driftBp = ctx.createBiquadFilter();
    driftBp.type = 'bandpass';
    driftBp.frequency.value = 1480;
    driftBp.Q.value = 2.6;
    const driftGain = ctx.createGain();
    driftGain.gain.value = 0;
    tireSrc.connect(driftBp);
    driftBp.connect(driftGain);
    driftGain.connect(comp);
    tireSrc.start(0, 0.4);

    // --- 3. Speed-Reactive Driving Wind ---
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = pinkBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 240;
    windFilter.Q.value = 0.55;
    const windLp = ctx.createBiquadFilter();
    windLp.type = 'lowpass';
    windLp.frequency.value = 1200;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windLp);
    windLp.connect(windGain);
    windGain.connect(comp);
    windSrc.start(0, 1.1);

    // --- 4. Spatial Ambient: Ocean Waves (Meeresrauschen) ---
    const oceanSrc = ctx.createBufferSource();
    oceanSrc.buffer = pinkBuffer;
    oceanSrc.loop = true;
    const oceanFilter = ctx.createBiquadFilter();
    oceanFilter.type = 'lowpass';
    oceanFilter.frequency.value = 280;
    oceanFilter.Q.value = 0.7;
    const oceanGain = ctx.createGain();
    oceanGain.gain.value = 0;
    oceanSrc.connect(oceanFilter);
    oceanFilter.connect(oceanGain);
    oceanGain.connect(comp);

    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'bandpass';
    surfFilter.frequency.value = 1350;
    surfFilter.Q.value = 0.8;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0;
    oceanSrc.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(comp);
    oceanSrc.start(0, 1.9);

    // --- 5. Spatial Ambient: City Murmur & Roundabout Fountain ---
    const citySrc = ctx.createBufferSource();
    citySrc.buffer = pinkBuffer;
    citySrc.loop = true;
    const cityBp = ctx.createBiquadFilter();
    cityBp.type = 'bandpass';
    cityBp.frequency.value = 260;
    cityBp.Q.value = 0.55;
    const cityGain = ctx.createGain();
    cityGain.gain.value = 0;
    citySrc.connect(cityBp);
    cityBp.connect(cityGain);
    cityGain.connect(comp);

    const fountHp = ctx.createBiquadFilter();
    fountHp.type = 'bandpass';
    fountHp.frequency.value = 2200;
    fountHp.Q.value = 0.7;
    const fountainGain = ctx.createGain();
    fountainGain.gain.value = 0;
    citySrc.connect(fountHp);
    fountHp.connect(fountainGain);
    fountainGain.connect(comp);
    citySrc.start(0, 2.5);

    // --- 6. NPC Traffic Engine Pool (4 stereo-panned voices) ---
    const voices: NpcVoice[] = [];
    for (let i = 0; i < 4; i++) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;
      panner.connect(comp);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 220;
      filter.Q.value = 0.7;

      const engGain = ctx.createGain();
      engGain.gain.value = 0;

      const oscMain = ctx.createOscillator();
      oscMain.type = 'triangle';
      oscMain.frequency.value = 72;

      const oscSub = ctx.createOscillator();
      oscSub.type = 'sawtooth';
      oscSub.frequency.value = 36;
      const subMix = ctx.createGain();
      subMix.gain.value = 0.28;

      // Tractor diesel chug modulator
      const chugOsc = ctx.createOscillator();
      chugOsc.type = 'sine';
      chugOsc.frequency.value = 10;
      const chugGain = ctx.createGain();
      chugGain.gain.value = 0;

      oscMain.connect(filter);
      oscSub.connect(subMix);
      subMix.connect(filter);
      chugOsc.connect(chugGain);
      chugGain.connect(engGain.gain);

      filter.connect(engGain);
      engGain.connect(panner);

      // Tire pass-by noise for NPC cars
      const nTireSrc = ctx.createBufferSource();
      nTireSrc.buffer = pinkBuffer;
      nTireSrc.loop = true;
      const tireFilter = ctx.createBiquadFilter();
      tireFilter.type = 'bandpass';
      tireFilter.frequency.value = 620;
      tireFilter.Q.value = 0.9;
      const tireGain = ctx.createGain();
      tireGain.gain.value = 0;
      nTireSrc.connect(tireFilter);
      tireFilter.connect(tireGain);
      tireGain.connect(panner);

      oscMain.start();
      oscSub.start();
      chugOsc.start();
      nTireSrc.start(0, (i * 0.7) % 3.0);

      voices.push({
        panner,
        oscMain,
        oscSub,
        chugOsc,
        chugGain,
        filter,
        engGain,
        tireFilter,
        tireGain,
      });
    }

    // --- 7. Adaptive Procedural Music ---
    const music = new ProceduralMusic(ctx, comp, pinkBuffer);
    music.setMood(this.currentMood);
    music.setEnabled(this.musicEnabled);

    this.ctx = ctx;
    this.masterGain = master;
    this.compressor = comp;
    this.pinkBuffer = pinkBuffer;

    this.engSubOsc = subOsc;
    this.engMidOsc = midOsc;
    this.engGrowlOsc = growlOsc;
    this.engGrowlGain = growlGain;
    this.engFilterA = filterA;
    this.engFilterB = filterB;
    this.engGain = eGain;
    this.turboGain = turboGain;
    this.turboFilter = turboFilter;

    this.tireDriftGain = driftGain;
    this.tireRollGain = tireRollGain;
    this.windFilter = windFilter;
    this.windGain = windGain;

    this.oceanFilter = oceanFilter;
    this.oceanGain = oceanGain;
    this.surfGain = surfGain;
    this.cityGain = cityGain;
    this.fountainGain = fountainGain;

    this.npcVoices = voices;
    this.music = music;
    this.initialized = true;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (!muted) {
      this.unlock();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.08);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMusicEnabled(enabled: boolean) {
    this.musicEnabled = enabled;
    if (enabled && !this.muted) {
      this.unlock();
    }
    this.music?.setEnabled(enabled);
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public setMood(moodId: LightingMoodId) {
    this.currentMood = moodId;
    this.music?.setMood(moodId);
  }

  /**
   * Play a synthesized dual-tone European car horn with distance attenuation & stereo pan.
   */
  public playHorn(
    style: 'short' | 'double' | 'long' = 'short',
    volume = 0.8,
    pitchScale = 1.0,
    pan = 0
  ) {
    if (this.muted || !this.initialized || !this.ctx || !this.compressor) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastHornTime < 0.32) return;
    this.lastHornTime = now;

    const clampedVol = Math.max(0.08, Math.min(1, volume)) * 0.44;
    const f1 = 410 * pitchScale;
    const f2 = 514 * pitchScale;

    const pulses: Array<[number, number]> =
      style === 'long'
        ? [[0, 0.58]]
        : style === 'double'
          ? [
              [0, 0.14],
              [0.21, 0.24],
            ]
          : [[0, 0.3]];

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.9, Math.min(0.9, pan));
    panner.connect(this.compressor);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1150 * pitchScale;
    bp.Q.value = 0.85;
    bp.connect(panner);

    for (const [offset, dur] of pulses) {
      const t0 = now + offset;
      const tEnd = t0 + dur;

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(clampedVol, t0 + 0.02);
      env.gain.setValueAtTime(clampedVol, Math.max(t0 + 0.03, tEnd - 0.04));
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);
      env.connect(bp);

      const osc1 = this.ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(f1, t0);
      osc1.connect(env);

      const osc2 = this.ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(f2, t0);
      osc2.connect(env);

      osc1.start(t0);
      osc2.start(t0);
      osc1.stop(tEnd + 0.02);
      osc2.stop(tEnd + 0.02);
    }

    const lastPulse = pulses[pulses.length - 1];
    const totalMs = Math.ceil((lastPulse[0] + lastPulse[1] + 0.12) * 1000);
    window.setTimeout(() => {
      try {
        bp.disconnect();
        panner.disconnect();
      } catch {
        // ignore
      }
    }, totalMs);
  }

  /**
   * Deep maritime harbor foghorn / cargo ship horn with warm stereo reverb tail.
   */
  public playShipHorn(distanceMeters = 180, pan = 0) {
    if (this.muted || !this.initialized || !this.ctx || !this.compressor) return;
    if (this.ctx.state !== 'running') return;

    const att = Math.max(0.12, Math.min(1, 1 - distanceMeters / 950));
    const peak = 0.24 * att * att;
    if (peak < 0.015) return;

    const now = this.ctx.currentTime;
    const dur = 2.8;

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    panner.connect(this.compressor);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(260 + att * 140, now);
    lp.Q.value = 1.1;
    lp.connect(panner);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.42);
    env.gain.setValueAtTime(peak * 0.92, now + 1.65);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    env.connect(lp);

    // Rich maritime horn chord (fundamental + major third + fifth)
    const freqs = [78, 98.5, 117];
    const oscs: OscillatorNode[] = [];
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.linearRampToValueAtTime(freqs[i] * 0.988, now + dur);
      osc.connect(env);
      osc.start(now);
      osc.stop(now + dur + 0.05);
      oscs.push(osc);
    }

    window.setTimeout(() => {
      try {
        env.disconnect();
        lp.disconnect();
        panner.disconnect();
      } catch {
        // ignore
      }
    }, Math.ceil((dur + 0.2) * 1000));
  }

  private playSeagullCall(pan: number, volume = 0.045) {
    if (!this.ctx || !this.compressor || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    panner.connect(this.compressor);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1750;
    bp.Q.value = 2.2;
    bp.connect(panner);

    const chirps = Math.random() > 0.45 ? 2 : 1;
    for (let i = 0; i < chirps; i++) {
      const t0 = now + i * 0.28;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      const base = 1350 + Math.random() * 260;
      osc.frequency.setValueAtTime(base, t0);
      osc.frequency.exponentialRampToValueAtTime(base * 1.38, t0 + 0.08);
      osc.frequency.exponentialRampToValueAtTime(base * 0.86, t0 + 0.22);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(volume, t0 + 0.04);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.23);

      osc.connect(env);
      env.connect(bp);
      osc.start(t0);
      osc.stop(t0 + 0.25);
    }

    window.setTimeout(() => {
      try {
        bp.disconnect();
        panner.disconnect();
      } catch {
        // ignore
      }
    }, 900);
  }

  public playSplash() {
    if (this.muted || !this.initialized || !this.ctx || !this.compressor || !this.pinkBuffer) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.frequency.exponentialRampToValueAtTime(340, now + 0.65);
    bp.Q.value = 0.7;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.36, now + 0.035);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.compressor);
    src.start(now, Math.random() * 1.2, 0.9);
    window.setTimeout(() => {
      try {
        src.disconnect();
        bp.disconnect();
        env.disconnect();
      } catch {
        // ignore
      }
    }, 1050);
  }

  /**
   * Subtle mechanical gear shift click + soft clutch/intake relief pulse.
   */
  public playGearShift(upshift: boolean, boosting = false) {
    if (this.muted || !this.initialized || !this.ctx || !this.compressor) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Tactile short mechanical selector thud/click
    const clickOsc = this.ctx.createOscillator();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(upshift ? 185 : 230, now);
    clickOsc.frequency.exponentialRampToValueAtTime(upshift ? 72 : 95, now + 0.055);

    const clickGain = this.ctx.createGain();
    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.linearRampToValueAtTime(upshift ? 0.14 : 0.11, now + 0.006);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    clickOsc.connect(clickGain);
    clickGain.connect(this.compressor);
    clickOsc.start(now);
    clickOsc.stop(now + 0.075);

    // Subtle intake / wastegate relief whoosh on high-load upshift
    if (upshift && this.pinkBuffer) {
      const puffSrc = this.ctx.createBufferSource();
      puffSrc.buffer = this.pinkBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(boosting ? 1850 : 1250, now);
      bp.frequency.exponentialRampToValueAtTime(520, now + 0.13);
      bp.Q.value = 1.6;

      const puffGain = this.ctx.createGain();
      puffGain.gain.setValueAtTime(0.0001, now);
      puffGain.gain.linearRampToValueAtTime(boosting ? 0.075 : 0.032, now + 0.014);
      puffGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

      puffSrc.connect(bp);
      bp.connect(puffGain);
      puffGain.connect(this.compressor);
      puffSrc.start(now, Math.random() * 1.4, 0.16);
      window.setTimeout(() => {
        try {
          puffSrc.disconnect();
          bp.disconnect();
          puffGain.disconnect();
        } catch {
          // ignore
        }
      }, 240);
    }

    window.setTimeout(() => {
      try {
        clickOsc.disconnect();
        clickGain.disconnect();
      } catch {
        // ignore
      }
    }, 150);
  }

  private playCityMicroChime(pan: number) {
    if (!this.ctx || !this.compressor || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.compressor);

    // Gentle distant pedestrian signal / city clock bell pulse
    const notes = Math.random() > 0.5 ? [880, 660] : [784];
    for (let i = 0; i < notes.length; i++) {
      const t0 = now + i * 0.22;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t0);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(0.022, t0 + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
      osc.connect(env);
      env.connect(panner);
      osc.start(t0);
      osc.stop(t0 + 0.45);
    }

    window.setTimeout(() => {
      try {
        panner.disconnect();
      } catch {
        // ignore
      }
    }, 950);
  }

  public update(
    dt: number,
    speedAbs: number,
    drifting: boolean,
    boosting: boolean,
    throttleActive: boolean,
    env: SpatialAudioEnvironment,
    npcSources: NpcAudioSource[],
    offroadFactor = 0,
    airborne = false,
    rpmNormOverride?: number,
    shifting = false,
    driftIntensity = 1,
    isPlane = false
  ) {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') {
      return;
    }

    const now = this.ctx.currentTime;
    this.ambientClock += dt;
    const normSpeed = Math.min(1, speedAbs / 44);

    // --- 1. Smooth 6-Gear Player Engine (Warm, Responsive Gear Drops) ---
    if (
      this.engSubOsc &&
      this.engMidOsc &&
      this.engGrowlOsc &&
      this.engGrowlGain &&
      this.engFilterA &&
      this.engFilterB &&
      this.engGain &&
      this.turboGain &&
      this.turboFilter
    ) {
      if (isPlane) {
        // Warm Lycoming-style flat-4 propeller thrum + rhythmic blade pulse
        const propNorm = Math.max(0.12, Math.min(1.0, rpmNormOverride ?? 0.25));
        this.smoothRpm += (propNorm - this.smoothRpm) * Math.min(1, dt * 6.5);
        const propBase = 29 + this.smoothRpm * 46;
        this.engSubOsc.frequency.setTargetAtTime(propBase, now, 0.05);
        this.engMidOsc.frequency.setTargetAtTime(propBase * 2.0, now, 0.05);
        this.engGrowlOsc.frequency.setTargetAtTime(propBase * 3.0, now, 0.05);
        const cutoff = 165 + this.smoothRpm * 340;
        this.engFilterA.frequency.setTargetAtTime(cutoff, now, 0.06);
        this.engFilterB.frequency.setTargetAtTime(cutoff * 1.45, now, 0.06);
        this.engGrowlGain.gain.setTargetAtTime(0.12 + this.smoothRpm * 0.14, now, 0.05);
        this.engGain.gain.setTargetAtTime(0.068 + this.smoothRpm * 0.085, now, 0.06);
        this.turboFilter.frequency.setTargetAtTime(340 + this.smoothRpm * 520, now, 0.08);
        this.turboGain.gain.setTargetAtTime(0.025 + this.smoothRpm * 0.065, now, 0.08);
      } else {
        const speedKmh = speedAbs * 3.6;
        const gearThresholds = [0, 28, 56, 86, 116, 146, 182];
        let gear = 1;
        for (let g = 1; g < gearThresholds.length; g++) {
          if (speedKmh >= gearThresholds[g]) gear = Math.min(6, g + 1);
        }
        const gLo = gearThresholds[gear - 1];
        const gHi = gearThresholds[gear];
        const inGearFrac = Math.max(0, Math.min(1, (speedKmh - gLo) / Math.max(12, gHi - gLo)));
        const targetRpm =
          rpmNormOverride !== undefined
            ? Math.max(0.08, Math.min(1.05, rpmNormOverride))
            : speedAbs < 0.8
              ? 0.08
              : 0.24 + inGearFrac * 0.62 + (throttleActive ? 0.1 : 0) + (boosting ? 0.16 : 0);

        // Faster response when using physics gearbox RPM so upshift drops are crisp & audible!
        const rpmRate = rpmNormOverride !== undefined ? 18.0 : 7.5;
        this.smoothRpm += (targetRpm - this.smoothRpm) * Math.min(1, dt * rpmRate);

        const baseFreq = 33 + this.smoothRpm * 58 + (boosting && !shifting ? 10 : 0);
        this.engSubOsc.frequency.setTargetAtTime(baseFreq, now, 0.035);
        this.engMidOsc.frequency.setTargetAtTime(baseFreq * 2.0, now, 0.035);
        this.engGrowlOsc.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.035);

        // Momentarily unload engine tone while clutch is disengaged during a shift
        const loadFactor = shifting ? 0.28 : boosting ? 1.0 : throttleActive ? 0.84 : 0.42;
        const cutoff = 110 + this.smoothRpm * 240 * loadFactor + (boosting && !shifting ? 125 : 0);
        this.engFilterA.frequency.setTargetAtTime(cutoff, now, 0.045);
        this.engFilterB.frequency.setTargetAtTime(cutoff * 1.55, now, 0.045);
        this.engGrowlGain.gain.setTargetAtTime(0.07 + loadFactor * 0.1, now, 0.05);

        const targetEngGain =
          speedAbs < 0.8
            ? 0.048
            : (0.062 + normSpeed * 0.055 + (throttleActive ? 0.032 : 0) + (boosting ? 0.032 : 0)) *
              (shifting ? 0.62 : 1.0);
        this.engGain.gain.setTargetAtTime(targetEngGain, now, 0.045);

        // Subtle intake/turbo whoosh on acceleration & boost
        const turboTarget =
          !shifting && boosting
            ? 0.075
            : !shifting && throttleActive && normSpeed > 0.25
              ? normSpeed * 0.03
              : 0;
        this.turboFilter.frequency.setTargetAtTime(520 + normSpeed * 820, now, 0.08);
        this.turboGain.gain.setTargetAtTime(turboTarget, now, 0.06);
      }
    }

    // --- 2. Tires & Driving Wind (hushed in mid-air, scaled by actual drift slip!) ---
    if (this.tireRollGain && this.tireDriftGain) {
      const groundMult = airborne ? 0 : 1;
      const offroadBoost = 1 + offroadFactor * 0.85;
      this.tireRollGain.gain.setTargetAtTime(
        speedAbs > 3 ? Math.min(0.085, normSpeed * 0.042 * offroadBoost) * groundMult : 0,
        now,
        0.08
      );
      const slipScale = Math.max(0.15, Math.min(1.25, driftIntensity));
      this.tireDriftGain.gain.setTargetAtTime(
        drifting && !airborne && speedAbs > 4
          ? Math.min(0.22, Math.max(0.04, normSpeed * 0.22) * slipScale * (1 - offroadFactor * 0.35))
          : 0,
        now,
        0.04
      );
    }

    if (this.windGain && this.windFilter) {
      const speedWind = Math.pow(normSpeed, 1.55);
      const altitudeBreeze = Math.max(0, Math.min(1, (env.elevation - 16) / 28)) * 0.22;
      const windLevel = Math.min(0.24, speedWind * 0.21 + altitudeBreeze * 0.09);
      const windFreq = 190 + speedWind * 740 + altitudeBreeze * 220;
      this.windFilter.frequency.setTargetAtTime(windFreq, now, 0.12);
      this.windGain.gain.setTargetAtTime(windLevel, now, 0.14);
    }

    // --- 3. Spatial Ocean Waves (Meeresrauschen) & Seagulls ---
    if (this.oceanGain && this.oceanFilter && this.surfGain) {
      // Two overlapping slow wave swells (~8s and ~13s periods)
      const w1 = 0.5 + 0.5 * Math.sin(this.ambientClock * 0.72);
      const w2 = 0.5 + 0.5 * Math.sin(this.ambientClock * 0.46 + 1.9);
      const swell = 0.42 + 0.58 * (w1 * 0.65 + w2 * 0.35);

      const oceanVol = env.oceanProximity * 0.165 * swell;
      const surfCrest = Math.pow(swell, 2.2);
      this.oceanFilter.frequency.setTargetAtTime(160 + swell * 260, now, 0.25);
      this.oceanGain.gain.setTargetAtTime(oceanVol, now, 0.25);
      this.surfGain.gain.setTargetAtTime(env.oceanProximity * 0.036 * surfCrest, now, 0.25);

      if (!this.muted && env.oceanProximity > 0.55 && this.currentMood !== 'regennacht') {
        if (this.ambientClock >= this.nextSeagullTime) {
          this.nextSeagullTime = this.ambientClock + 16 + Math.random() * 18;
          this.playSeagullCall((Math.random() * 2 - 1) * 0.75, 0.025 + env.oceanProximity * 0.022);
        }
      }
    }

    // --- 4. Spatial City Ambience & Fountain ---
    if (this.cityGain && this.fountainGain) {
      this.cityGain.gain.setTargetAtTime(env.cityProximity * 0.075, now, 0.3);
      this.fountainGain.gain.setTargetAtTime(env.fountainProximity * 0.048, now, 0.2);

      if (!this.muted && env.cityProximity > 0.55 && this.ambientClock >= this.nextCityChimeTime) {
        this.nextCityChimeTime = this.ambientClock + 14 + Math.random() * 16;
        this.playCityMicroChime((Math.random() * 2 - 1) * 0.65);
      }
    }

    // --- 5. Occasional Maritime Ship Horn (Schiffshorn) ---
    if (!this.muted && this.ambientClock >= this.nextShipHornTime) {
      const nearHarbor = env.harborDistance < 420;
      this.nextShipHornTime = this.ambientClock + (nearHarbor ? 18 + Math.random() * 14 : 28 + Math.random() * 22);
      if (env.oceanProximity > 0.25 || env.harborDistance < 650) {
        this.playShipHorn(env.harborDistance, env.harborPan);
      }
    }

    // --- 6. Spatial NPC Traffic Engines (up to 4 nearest vehicles) ---
    for (let i = 0; i < this.npcVoices.length; i++) {
      const voice = this.npcVoices[i];
      const npc = npcSources[i];
      if (!npc) {
        voice.engGain.gain.setTargetAtTime(0, now, 0.14);
        voice.tireGain.gain.setTargetAtTime(0, now, 0.14);
        voice.chugGain.gain.setTargetAtTime(0, now, 0.12);
        continue;
      }

      const att = 1 / (1 + Math.pow(npc.dist / 10.5, 1.75));
      const doppler = Math.max(0.86, Math.min(1.16, 1 + npc.closingSpeed / 135));
      const npcNormSpd = Math.min(1, npc.speed / 28);

      voice.panner.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, npc.pan)), now, 0.08);

      if (npc.kind === 'tractor' || npc.kind === 'truck') {
        const isLkw = npc.kind === 'truck';
        const tFreq = ((isLkw ? 38 : 34) + npcNormSpd * (isLkw ? 24 : 18)) * doppler;
        voice.oscMain.frequency.setTargetAtTime(tFreq, now, 0.08);
        voice.oscSub.frequency.setTargetAtTime(tFreq * 0.5, now, 0.08);
        voice.chugOsc.frequency.setTargetAtTime((isLkw ? 9.5 : 7.5) + npcNormSpd * 7.5, now, 0.1);
        voice.chugGain.gain.setTargetAtTime((isLkw ? 0.045 : 0.065) * att, now, 0.1);
        voice.filter.frequency.setTargetAtTime((isLkw ? 215 : 195) + npcNormSpd * 145, now, 0.1);
        voice.engGain.gain.setTargetAtTime((isLkw ? 0.125 : 0.145) * att, now, 0.1);
        const passWhoosh = isLkw && npc.speed > 5 ? Math.min(0.095, (npc.speed / 28) * 0.095 * att) : 0;
        voice.tireFilter.frequency.setTargetAtTime(340 + npcNormSpd * 420, now, 0.1);
        voice.tireGain.gain.setTargetAtTime(passWhoosh, now, 0.1);
      } else {
        const archBase =
          npc.archetype === 'coupe'
            ? 66
            : npc.archetype === 'van' || npc.archetype === 'suv'
              ? 48
              : 56;
        const nFreq = (archBase + npcNormSpd * 48) * doppler;
        voice.oscMain.frequency.setTargetAtTime(nFreq, now, 0.08);
        voice.oscSub.frequency.setTargetAtTime(nFreq * 0.5, now, 0.08);
        voice.chugGain.gain.setTargetAtTime(0, now, 0.1);
        voice.filter.frequency.setTargetAtTime(175 + npcNormSpd * 220, now, 0.1);
        voice.engGain.gain.setTargetAtTime((npc.idling ? 0.042 : 0.088) * att, now, 0.1);

        // Tire pass-by whoosh makes oncoming & overtaking cars feel super alive!
        const passWhoosh = npc.speed > 5 ? Math.min(0.085, (npc.speed / 28) * 0.085 * att) : 0;
        voice.tireFilter.frequency.setTargetAtTime(420 + npcNormSpd * 520, now, 0.1);
        voice.tireGain.gain.setTargetAtTime(passWhoosh, now, 0.1);
      }
    }

    // --- 7. Update Adaptive Music Energy ---
    this.music?.update(normSpeed);
  }

  public dispose() {
    this.music?.dispose();
    this.music = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.npcVoices = [];
    this.initialized = false;
  }
}
