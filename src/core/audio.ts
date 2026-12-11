export interface ToneOptions {
  freq: number;
  freqEnd?: number;
  duration?: number;
  type?: OscillatorType;
  gain?: number;
  attack?: number;
  reverb?: number;
  pitchJitter?: number;
}

export interface NoiseOptions {
  duration?: number;
  filterFreq?: number;
  filterType?: BiquadFilterType;
  gain?: number;
  reverb?: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.75, this.ctx.currentTime, 0.02);
    }
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.75;
        this.masterGain.connect(this.ctx.destination);

        // Build simple algorithmic impulse response for room reverb
        this.reverbNode = this.ctx.createConvolver();
        this.reverbNode.buffer = this.createImpulseResponse(this.ctx, 0.75, 2.8);
        this.reverbSend = this.ctx.createGain();
        this.reverbSend.gain.value = 0.25;
        this.reverbSend.connect(this.reverbNode);
        this.reverbNode.connect(this.masterGain);

        this.noiseBuffer = this.createNoiseBuffer(this.ctx, 1.0);
      } catch {
        return null;
      }
    }
    return this.ctx;
  }

  private createImpulseResponse(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      }
    }
    return buffer;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public tone(opts: ToneOptions): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const duration = opts.duration ?? 0.14;
    const attack = opts.attack ?? 0.006;
    const peakGain = opts.gain ?? 0.24;
    const jitter = opts.pitchJitter ? 1 + (Math.random() * 2 - 1) * opts.pitchJitter : 1;

    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = opts.type ?? 'triangle';
    osc.frequency.setValueAtTime(Math.max(20, opts.freq * jitter), now);
    if (opts.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd * jitter), now + duration);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(this.masterGain);

    if (opts.reverb && opts.reverb > 0 && this.reverbSend) {
      const wet = ctx.createGain();
      wet.gain.value = opts.reverb;
      env.connect(wet);
      wet.connect(this.reverbSend);
    }

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public noise(opts: NoiseOptions = {}): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const duration = opts.duration ?? 0.12;
    const peakGain = opts.gain ?? 0.18;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType ?? 'bandpass';
    filter.frequency.setValueAtTime(opts.filterFreq ?? 1200, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    if (opts.reverb && opts.reverb > 0 && this.reverbSend) {
      const wet = ctx.createGain();
      wet.gain.value = opts.reverb;
      env.connect(wet);
      wet.connect(this.reverbSend);
    }

    src.start(now);
    src.stop(now + duration + 0.02);
  }

  public chord(freqs: number[], duration = 0.25, gain = 0.14): void {
    freqs.forEach((f, idx) => {
      setTimeout(() => {
        this.tone({
          freq: f,
          duration,
          gain,
          type: 'triangle',
          reverb: 0.35,
        });
      }, idx * 45);
    });
  }
}
