export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private tireGain: GainNode | null = null;
  private muted = true;
  private initialized = false;
  private lastHornTime = 0;

  public unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.28;
    master.connect(ctx.destination);

    // Warm low-pass filtered engine purr (dual slightly detuned oscillators)
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    filter.Q.value = 1.8;

    const eGain = ctx.createGain();
    eGain.gain.value = 0.0;

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 54;

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = 108;

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(eGain);
    eGain.connect(master);

    // Soft filtered noise for tire drift hiss
    const bufferSize = ctx.sampleRate * 1.5;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1450;
    bp.Q.value = 3.2;

    const tGain = ctx.createGain();
    tGain.gain.value = 0;

    noise.connect(bp);
    bp.connect(tGain);
    tGain.connect(master);

    oscA.start();
    oscB.start();
    noise.start();

    this.ctx = ctx;
    this.masterGain = master;
    this.engineOscA = oscA;
    this.engineOscB = oscB;
    this.engineFilter = filter;
    this.engineGain = eGain;
    this.tireGain = tGain;
    this.initialized = true;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (!muted) {
      this.unlock();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.28, this.ctx.currentTime, 0.08);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Play a synthesized dual-tone European car horn with distance attenuation.
   */
  public playHorn(
    style: 'short' | 'double' | 'long' = 'short',
    volume = 0.8,
    pitchScale = 1.0
  ) {
    if (this.muted || !this.initialized || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Prevent overlapping horn chaos
    if (now - this.lastHornTime < 0.55) return;
    this.lastHornTime = now;

    const clampedVol = Math.max(0.05, Math.min(1, volume)) * 0.52;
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

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1150 * pitchScale;
    bp.Q.value = 0.85;
    bp.connect(this.masterGain);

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

    // Cleanup filter node after last pulse finishes
    const lastPulse = pulses[pulses.length - 1];
    const totalMs = Math.ceil((lastPulse[0] + lastPulse[1] + 0.12) * 1000);
    window.setTimeout(() => {
      try {
        bp.disconnect();
      } catch {
        // ignore if context already closed
      }
    }, totalMs);
  }

  public update(speedAbs: number, drifting: boolean, boosting: boolean) {
    if (!this.initialized || !this.ctx || !this.engineOscA || !this.engineOscB || !this.engineFilter || !this.engineGain || !this.tireGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const normSpeed = Math.min(1, speedAbs / 38);
    // Simulate soft 4-gear RPM saw wave
    const gearCycle = (normSpeed * 3.8) % 1;
    const baseFreq = 46 + normSpeed * 68 + gearCycle * 26 + (boosting ? 22 : 0);

    this.engineOscA.frequency.setTargetAtTime(baseFreq, now, 0.07);
    this.engineOscB.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.07);
    this.engineFilter.frequency.setTargetAtTime(
      170 + normSpeed * 520 + (boosting ? 280 : 0),
      now,
      0.08
    );
    this.engineGain.gain.setTargetAtTime(0.18 + normSpeed * 0.22, now, 0.08);
    this.tireGain.gain.setTargetAtTime(
      drifting && speedAbs > 6 ? Math.min(0.22, normSpeed * 0.22) : 0,
      now,
      0.06
    );
  }

  public dispose() {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
