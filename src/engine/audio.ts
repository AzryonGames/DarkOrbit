import { GameSettings } from '../types/game';

export class CinematicAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private initialized = false;
  private settings: GameSettings;
  private musicTimer = 0;

  constructor(settings: GameSettings) {
    this.settings = settings;
  }

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    this.masterGain = ctx.createGain();
    this.musicGain = ctx.createGain();
    this.sfxGain = ctx.createGain();

    this.musicGain.connect(this.masterGain);
    this.sfxGain.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // Pre-generate 2s noise buffer for wind, explosions, thrusters, radio static
    const sr = ctx.sampleRate;
    const buf = ctx.createBuffer(1, sr * 2, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;

    // Deep atmospheric space drone (low D minor / fifth)
    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 210;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.16;
    this.droneFilter.connect(droneGain);
    droneGain.connect(this.musicGain);

    this.droneOsc1 = ctx.createOscillator();
    this.droneOsc1.type = 'sawtooth';
    this.droneOsc1.frequency.value = 55; // A1
    this.droneOsc1.connect(this.droneFilter);
    this.droneOsc1.start();

    this.droneOsc2 = ctx.createOscillator();
    this.droneOsc2.type = 'triangle';
    this.droneOsc2.frequency.value = 82.41; // E2
    this.droneOsc2.connect(this.droneFilter);
    this.droneOsc2.start();

    // Continuous ship engine rumble
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 140;
    this.engineGain.connect(engineFilter);
    engineFilter.connect(this.sfxGain);

    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 42;
    this.engineOsc.connect(this.engineGain);
    this.engineOsc.start();

    // Continuous atmospheric wind loop
    if (this.noiseBuffer) {
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffer;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 340;
      windFilter.Q.value = 1.4;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      windSrc.connect(windFilter);
      windFilter.connect(this.windGain);
      this.windGain.connect(this.sfxGain);
      windSrc.start();
    }

    this.initialized = true;
    this.applySettings(this.settings);
  }

  public applySettings(settings: GameSettings): void {
    this.settings = settings;
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    const master = settings.muted ? 0 : settings.masterVolume;
    this.masterGain.gain.setTargetAtTime(master, t, 0.05);
    this.musicGain.gain.setTargetAtTime(settings.musicVolume, t, 0.08);
    this.sfxGain.gain.setTargetAtTime(settings.sfxVolume, t, 0.08);
  }

  public updateContinuous(dt: number, throttle: number, altitude: number, inSpace: boolean, onFoot: boolean): void {
    if (!this.ctx || !this.initialized) return;
    const t = this.ctx.currentTime;

    // Engine thrust modulation
    if (this.engineGain && this.engineOsc) {
      const targetGain = onFoot ? 0.0 : 0.03 + throttle * 0.14;
      const targetFreq = 36 + throttle * 52;
      this.engineGain.gain.setTargetAtTime(targetGain, t, 0.08);
      this.engineOsc.frequency.setTargetAtTime(targetFreq, t, 0.08);
    }

    // Wind fades as ship climbs above atmosphere (altitude > 420)
    if (this.windGain) {
      const atmoFactor = inSpace ? 0 : Math.max(0, 1 - altitude / 420);
      const targetWind = atmoFactor * (onFoot ? 0.09 : 0.055);
      this.windGain.gain.setTargetAtTime(targetWind, t, 0.2);
    }

    // Subtle emotional chord swells every ~9 seconds
    this.musicTimer += dt;
    if (this.musicTimer > 8.5) {
      this.musicTimer = 0;
      this.playAmbientSwell();
    }
  }

  private playAmbientSwell(): void {
    if (!this.ctx || !this.musicGain || this.settings.muted) return;
    const notes = [110, 130.81, 146.83, 164.81, 196.0, 220];
    const freq = notes[Math.floor(Math.random() * notes.length)];
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    filter.type = 'lowpass';
    filter.frequency.value = 480;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 2.2);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 6.5);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    osc.start(now);
    osc.stop(now + 6.6);
  }

  public playIgnition(): void {
    this.init();
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // Mechanical relay clunk
    const clunk = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(140, now);
    clunk.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    cGain.gain.setValueAtTime(0.32, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    clunk.connect(cGain);
    cGain.connect(this.sfxGain);
    clunk.start(now);
    clunk.stop(now + 0.2);

    // Turbine spool up
    const turbine = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    turbine.type = 'sawtooth';
    turbine.frequency.setValueAtTime(48, now + 0.1);
    turbine.frequency.exponentialRampToValueAtTime(220, now + 2.4);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(240, now + 0.1);
    filter.frequency.linearRampToValueAtTime(820, now + 2.4);
    tGain.gain.setValueAtTime(0.01, now + 0.1);
    tGain.gain.linearRampToValueAtTime(0.18, now + 1.2);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 2.7);
    turbine.connect(filter);
    filter.connect(tGain);
    tGain.connect(this.sfxGain);
    turbine.start(now + 0.1);
    turbine.stop(now + 2.8);
  }

  public playShoot(kind: 'autocannon' | 'plasma' | 'laser' | 'missile' | 'rifle'): void {
    this.init();
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (kind === 'autocannon') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.11);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    } else if (kind === 'plasma') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.22);
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    } else if (kind === 'laser') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.18);
      gain.gain.setValueAtTime(0.17, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    } else if (kind === 'missile') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.linearRampToValueAtTime(310, now + 0.35);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    } else {
      osc.type = 'square';
      osc.frequency.setValueAtTime(510, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.1);
      gain.gain.setValueAtTime(0.13, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    }

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.42);
  }

  public playExplosion(heavy = false): void {
    this.init();
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = heavy ? 1.45 : 0.65;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(heavy ? 360 : 520, now);
    filter.frequency.exponentialRampToValueAtTime(48, now + dur);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(heavy ? 0.48 : 0.26, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + dur);
  }

  public playHit(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.08);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playAlienCry(deep = false): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    const base = deep ? 88 : 260;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.linearRampToValueAtTime(base * 0.62, now + 0.35);
    osc.frequency.linearRampToValueAtTime(base * 1.15, now + 0.6);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = deep ? 220 : 620;
    filter.Q.value = 3.5;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  public playFootstep(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.09);
  }

  public playCockpitBeep(confirm = false): void {
    this.init();
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(confirm ? 680 : 480, now);
    if (confirm) osc.frequency.setValueAtTime(880, now + 0.06);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
