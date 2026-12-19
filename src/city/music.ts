import { LightingMoodId } from './types';

interface MoodMusicTheme {
  bpm: number;
  chords: number[][]; // MIDI note numbers for 4-bar loop
  bassRoots: number[]; // MIDI roots for each bar
  scale: number[]; // MIDI notes for melodic arpeggio/plucks
  padCutoff: number;
  bright: number; // 0..1 brightness factor
}

const THEMES: Record<LightingMoodId, MoodMusicTheme> = {
  // Warm coastal sunset chillwave / Rhodes lounge
  abendrot: {
    bpm: 96,
    chords: [
      [53, 57, 60, 64], // Fmaj7
      [52, 55, 59, 62], // Em7
      [50, 53, 57, 60], // Dm7
      [48, 52, 55, 59], // Cmaj7
    ],
    bassRoots: [41, 40, 38, 36],
    scale: [69, 72, 74, 76, 79, 81],
    padCutoff: 1150,
    bright: 0.65,
  },
  // Sunny upbeat coastal cruiser
  goldene_stunde: {
    bpm: 104,
    chords: [
      [48, 52, 55, 59], // Cmaj7
      [55, 59, 62, 64], // G6
      [57, 60, 64, 67], // Am7
      [53, 57, 60, 64], // Fmaj7
    ],
    bassRoots: [36, 43, 45, 41],
    scale: [72, 74, 76, 79, 81, 84],
    padCutoff: 1450,
    bright: 0.85,
  },
  // Moody neon night drive synthwave
  regennacht: {
    bpm: 102,
    chords: [
      [57, 60, 64, 67], // Am7
      [53, 57, 60, 64], // Fmaj7
      [50, 53, 57, 60], // Dm7
      [52, 56, 59, 62], // E7
    ],
    bassRoots: [45, 41, 38, 40],
    scale: [69, 72, 76, 79, 81, 83],
    padCutoff: 1050,
    bright: 0.55,
  },
  // Calm morning mist Rhodes & glass droplets
  morgennebel: {
    bpm: 86,
    chords: [
      [50, 54, 57, 61], // Dmaj7
      [47, 50, 54, 57], // Bm7
      [55, 59, 62, 66], // Gmaj7
      [57, 61, 64, 66], // A6
    ],
    bassRoots: [38, 35, 43, 45],
    scale: [74, 78, 81, 83, 86],
    padCutoff: 980,
    bright: 0.45,
  },
};

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class ProceduralMusic {
  private ctx: AudioContext;
  private bus: GainNode;
  private padBus: GainNode;
  private padFilter: BiquadFilterNode;
  private delayNode: DelayNode;
  private delayFeedback: GainNode;
  private noiseBuffer: AudioBuffer;

  private moodId: LightingMoodId = 'abendrot';
  private enabled = true;
  private speedEnergy = 0;

  private schedulerId: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0; // 16th-note steps (0..63 = 4 bars)
  private disposed = false;

  constructor(ctx: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer) {
    this.ctx = ctx;
    this.noiseBuffer = noiseBuffer;

    this.bus = ctx.createGain();
    this.bus.gain.value = 0.38;
    this.bus.connect(destination);

    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 1150;
    this.padFilter.Q.value = 0.6;

    this.padBus = ctx.createGain();
    this.padBus.gain.value = 0.72;
    this.padBus.connect(this.padFilter);
    this.padFilter.connect(this.bus);

    // Warm filtered stereo-feeling delay for melody & chimes
    this.delayNode = ctx.createDelay(1.0);
    this.delayNode.delayTime.value = 0.42;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 1350;
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0.3;

    this.delayNode.connect(delayFilter);
    delayFilter.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);
    delayFilter.connect(this.bus);

    this.nextStepTime = ctx.currentTime + 0.15;
    this.schedulerId = window.setInterval(() => this.schedule(), 110);
  }

  public setEnabled(enabled: boolean) {
    this.enabled = enabled;
    const now = this.ctx.currentTime;
    this.bus.gain.setTargetAtTime(enabled ? 0.38 : 0, now, 0.18);
    if (enabled && this.nextStepTime < now) {
      this.nextStepTime = now + 0.08;
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setMood(moodId: LightingMoodId) {
    this.moodId = moodId;
  }

  public update(speedNorm: number) {
    this.speedEnergy = speedNorm;
    const theme = THEMES[this.moodId];
    const targetCutoff = theme.padCutoff + speedNorm * 480;
    this.padFilter.frequency.setTargetAtTime(targetCutoff, this.ctx.currentTime, 0.25);
  }

  private schedule() {
    if (this.disposed || this.ctx.state !== 'running') return;
    if (!this.enabled) {
      this.nextStepTime = this.ctx.currentTime + 0.1;
      return;
    }

    const theme = THEMES[this.moodId];
    const sixteenth = 60 / theme.bpm / 4;
    this.delayNode.delayTime.setTargetAtTime(sixteenth * 3, this.ctx.currentTime, 0.3);

    const horizon = this.ctx.currentTime + 0.24;
    while (this.nextStepTime < horizon) {
      this.triggerStep(this.stepIndex, this.nextStepTime, sixteenth, theme);
      this.nextStepTime += sixteenth;
      this.stepIndex = (this.stepIndex + 1) % 64;
    }
  }

  private triggerStep(step: number, t: number, sixteenth: number, theme: MoodMusicTheme) {
    const bar = Math.floor(step / 16);
    const beatStep = step % 16;

    // 1. Warm Rhodes/Pad chord on beat 1 of each bar (and gentle re-voicing on beat 3)
    if (beatStep === 0) {
      const chord = theme.chords[bar];
      const dur = sixteenth * 15.2;
      for (let i = 0; i < chord.length; i++) {
        this.playPadVoice(midiToHz(chord[i]), t + i * 0.014, dur, 0.078);
      }
    } else if (beatStep === 10 && theme.bright > 0.5) {
      // Soft syncopated top chord shimmer
      const chord = theme.chords[bar];
      this.playPluckVoice(midiToHz(chord[2] + 12), t, sixteenth * 4.5, 0.042);
      this.playPluckVoice(midiToHz(chord[3] + 12), t + 0.02, sixteenth * 4.5, 0.036);
    }

    // 2. Warm analog bass groove
    const rootMidi = theme.bassRoots[bar];
    if (beatStep === 0 || beatStep === 6 || beatStep === 8 || (beatStep === 14 && theme.bright > 0.5)) {
      const note = beatStep === 8 ? rootMidi + 7 : beatStep === 14 ? rootMidi + 5 : rootMidi;
      const dur = beatStep === 0 ? sixteenth * 5.2 : sixteenth * 2.6;
      this.playBassVoice(midiToHz(note), t, dur, beatStep === 0 ? 0.16 : 0.115);
    }

    // 3. Melodic pentatonic Rhodes/Bell pluck (sparse & musical)
    const melodyPattern = [0, -1, 2, -1, 4, -1, 1, -1, 3, -1, -1, 5, 2, -1, 4, -1];
    const patIdx = melodyPattern[(beatStep + bar * 3) % melodyPattern.length];
    if (patIdx >= 0 && ((bar + beatStep) % 3 !== 0 || this.speedEnergy > 0.25)) {
      const noteMidi = theme.scale[(patIdx + bar) % theme.scale.length];
      const vol = 0.052 + this.speedEnergy * 0.022;
      this.playPluckVoice(midiToHz(noteMidi), t, sixteenth * 3.8, vol);
    }

    // 4. Soft non-intrusive beat (kicks in smoothly, gently lifts when driving)
    const drumScale = 0.65 + this.speedEnergy * 0.35;
    if (beatStep === 0 || beatStep === 8) {
      this.playSoftKick(t, 0.16 * drumScale);
    }
    if (beatStep === 4 || beatStep === 12) {
      this.playSoftBrushSnare(t, 0.045 * drumScale);
    }
    if (beatStep % 2 === 1 && theme.bright > 0.48) {
      this.playSoftHat(t, (beatStep % 4 === 2 ? 0.026 : 0.016) * drumScale);
    }
  }

  private playPadVoice(freq: number, t: number, dur: number, amp: number) {
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq * 1.003, t);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.08);
    env.gain.exponentialRampToValueAtTime(amp * 0.62, t + Math.min(dur * 0.5, 0.8));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(env);
    osc2.connect(env);
    env.connect(this.padBus);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.05);
    osc2.stop(t + dur + 0.05);
  }

  private playBassVoice(freq: number, t: number, dur: number, amp: number) {
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, t);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, t);
    lp.frequency.exponentialRampToValueAtTime(150, t + dur);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(lp);
    sub.connect(lp);
    lp.connect(env);
    env.connect(this.bus);

    osc.start(t);
    sub.start(t);
    osc.stop(t + dur + 0.04);
    sub.stop(t + dur + 0.04);
  }

  private playPluckVoice(freq: number, t: number, dur: number, amp: number) {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);

    const over = this.ctx.createOscillator();
    over.type = 'triangle';
    over.frequency.setValueAtTime(freq * 2, t);
    const overGain = this.ctx.createGain();
    overGain.gain.setValueAtTime(0.22, t);
    overGain.gain.exponentialRampToValueAtTime(0.02, t + Math.min(0.25, dur));

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(env);
    over.connect(overGain);
    overGain.connect(env);
    env.connect(this.bus);
    env.connect(this.delayNode);

    osc.start(t);
    over.start(t);
    osc.stop(t + dur + 0.04);
    over.stop(t + dur + 0.04);
  }

  private playSoftKick(t: number, amp: number) {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(108, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.09);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);

    osc.connect(env);
    env.connect(this.bus);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  private playSoftBrushSnare(t: number, amp: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1550;
    bp.Q.value = 0.9;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.bus);
    src.start(t, Math.random() * 1.2, 0.09);
  }

  private playSoftHat(t: number, amp: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6200;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);

    src.connect(hp);
    hp.connect(env);
    env.connect(this.bus);
    src.start(t, Math.random() * 1.2, 0.045);
  }

  public dispose() {
    this.disposed = true;
    if (this.schedulerId !== null) {
      clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    try {
      this.bus.disconnect();
      this.delayNode.disconnect();
      this.delayFeedback.disconnect();
    } catch {
      // ignore
    }
  }
}
