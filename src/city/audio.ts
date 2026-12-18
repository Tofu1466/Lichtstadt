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
