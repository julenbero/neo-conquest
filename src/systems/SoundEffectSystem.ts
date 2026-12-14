export type SoundEffectName =
  | 'uiHover'
  | 'uiClick'
  | 'uiConfirm'
  | 'uiBack'
  | 'uiError'
  | 'turnCycle'
  | 'capture'
  | 'failure'
  | 'shoot'
  | 'enemyShoot'
  | 'reload'
  | 'hit'
  | 'explosion'
  | 'pickup'
  | 'ability'
  | 'emp'
  | 'heal'
  | 'teleport'
  | 'vehicleEnter'
  | 'vehicleExit'
  | 'vehicleCrash'
  | 'alarm'
  | 'playerDown';

const AUDIO_MUTED_KEY = 'ndc-audio-muted';

const THROTTLE_MS: Partial<Record<SoundEffectName, number>> = {
  uiHover: 70,
  shoot: 45,
  enemyShoot: 110,
  hit: 75,
  explosion: 160,
  vehicleCrash: 180,
};

interface ToneOptions {
  frequency: number;
  endFrequency?: number;
  duration: number;
  type?: OscillatorType;
  volume?: number;
  delay?: number;
}

interface NoiseOptions {
  duration: number;
  volume?: number;
  filterFrequency?: number;
  filterEndFrequency?: number;
  type?: BiquadFilterType;
  delay?: number;
}

/**
 * Efectos de sonido sintetizados con Web Audio.
 *
 * No depende de assets externos: crea osciladores y ruido filtrado bajo
 * demanda, reanudando el contexto en el primer gesto del usuario. El estado
 * de silencio se comparte con el menú principal vía localStorage.
 */
export class SoundEffectSystem {
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private readonly lastPlayedAt = new Map<SoundEffectName, number>();

  constructor() {
    this.muted = this.readMutedPreference();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.context) {
      this.masterGain.gain.setValueAtTime(
        muted ? 0 : 0.9,
        this.context.currentTime,
      );
    }
  }

  isMuted(): boolean {
    return this.muted || this.readMutedPreference();
  }

  /** Crea/reanuda el contexto; debe llamarse desde un gesto del usuario. */
  unlock(): void {
    const context = this.ensureContext();
    if (context?.state === 'suspended') {
      void context.resume().catch(() => undefined);
    }
  }

  play(name: SoundEffectName, volumeScale = 1): void {
    if (this.isMuted() || volumeScale <= 0) {
      return;
    }

    const now = performance.now();
    const throttle = THROTTLE_MS[name] ?? 0;
    if (throttle > 0 && now - (this.lastPlayedAt.get(name) ?? -Infinity) < throttle) {
      return;
    }
    this.lastPlayedAt.set(name, now);

    const context = this.ensureContext();
    if (!context) {
      return;
    }
    if (context.state === 'suspended') {
      void context.resume().catch(() => undefined);
    }

    switch (name) {
      case 'uiHover':
        this.tone({ frequency: 880, endFrequency: 1320, duration: 0.05, type: 'square', volume: 0.045 * volumeScale });
        break;
      case 'uiClick':
        this.tone({ frequency: 660, endFrequency: 440, duration: 0.07, type: 'square', volume: 0.09 * volumeScale });
        this.noise({ duration: 0.035, volume: 0.05 * volumeScale, filterFrequency: 3200, type: 'highpass' });
        break;
      case 'uiConfirm':
        this.tone({ frequency: 659, duration: 0.08, type: 'sine', volume: 0.11 * volumeScale });
        this.tone({ frequency: 988, duration: 0.12, type: 'sine', volume: 0.11 * volumeScale, delay: 0.07 });
        break;
      case 'uiBack':
        this.tone({ frequency: 520, endFrequency: 330, duration: 0.09, type: 'triangle', volume: 0.09 * volumeScale });
        break;
      case 'uiError':
        this.tone({ frequency: 170, endFrequency: 95, duration: 0.17, type: 'sawtooth', volume: 0.1 * volumeScale });
        break;
      case 'turnCycle':
        [440, 554, 659, 880].forEach((frequency, index) => {
          this.tone({
            frequency,
            duration: 0.1,
            type: 'sine',
            volume: 0.1 * volumeScale,
            delay: index * 0.075,
          });
        });
        break;
      case 'capture':
        [523, 659, 784, 1046].forEach((frequency, index) => {
          this.tone({
            frequency,
            duration: 0.16,
            type: 'triangle',
            volume: 0.13 * volumeScale,
            delay: index * 0.09,
          });
        });
        break;
      case 'failure':
        [392, 330, 262].forEach((frequency, index) => {
          this.tone({
            frequency,
            endFrequency: frequency * 0.82,
            duration: 0.18,
            type: 'sawtooth',
            volume: 0.08 * volumeScale,
            delay: index * 0.14,
          });
        });
        break;
      case 'shoot':
        this.noise({ duration: 0.07, volume: 0.16 * volumeScale, filterFrequency: 1900, filterEndFrequency: 500 });
        this.tone({ frequency: 720, endFrequency: 140, duration: 0.055, type: 'square', volume: 0.09 * volumeScale });
        break;
      case 'enemyShoot':
        this.noise({ duration: 0.055, volume: 0.055 * volumeScale, filterFrequency: 1300, filterEndFrequency: 420 });
        this.tone({ frequency: 420, endFrequency: 120, duration: 0.045, type: 'square', volume: 0.04 * volumeScale });
        break;
      case 'reload':
        this.noise({ duration: 0.045, volume: 0.11 * volumeScale, filterFrequency: 2400, type: 'highpass' });
        this.tone({ frequency: 320, endFrequency: 520, duration: 0.05, type: 'square', volume: 0.07 * volumeScale, delay: 0.1 });
        this.noise({ duration: 0.05, volume: 0.12 * volumeScale, filterFrequency: 2000, type: 'highpass', delay: 0.16 });
        break;
      case 'hit':
        this.noise({ duration: 0.06, volume: 0.1 * volumeScale, filterFrequency: 900, filterEndFrequency: 260 });
        this.tone({ frequency: 230, endFrequency: 90, duration: 0.06, type: 'triangle', volume: 0.1 * volumeScale });
        break;
      case 'explosion':
        this.noise({ duration: 0.55, volume: 0.3 * volumeScale, filterFrequency: 520, filterEndFrequency: 90 });
        this.tone({ frequency: 130, endFrequency: 32, duration: 0.48, type: 'sine', volume: 0.28 * volumeScale });
        break;
      case 'pickup':
        this.tone({ frequency: 784, duration: 0.07, type: 'sine', volume: 0.11 * volumeScale });
        this.tone({ frequency: 1175, duration: 0.12, type: 'sine', volume: 0.11 * volumeScale, delay: 0.06 });
        break;
      case 'ability':
        this.tone({ frequency: 240, endFrequency: 980, duration: 0.22, type: 'sawtooth', volume: 0.09 * volumeScale });
        this.tone({ frequency: 1180, duration: 0.14, type: 'sine', volume: 0.07 * volumeScale, delay: 0.12 });
        break;
      case 'emp':
        this.tone({ frequency: 1500, endFrequency: 90, duration: 0.34, type: 'sawtooth', volume: 0.12 * volumeScale });
        this.noise({ duration: 0.26, volume: 0.09 * volumeScale, filterFrequency: 2600, filterEndFrequency: 300, type: 'bandpass' });
        break;
      case 'heal':
        [659, 831, 988].forEach((frequency, index) => {
          this.tone({
            frequency,
            duration: 0.12,
            type: 'sine',
            volume: 0.09 * volumeScale,
            delay: index * 0.07,
          });
        });
        break;
      case 'teleport':
        this.tone({ frequency: 420, endFrequency: 1500, duration: 0.22, type: 'sine', volume: 0.1 * volumeScale });
        [1200, 1600, 2100].forEach((frequency, index) => {
          this.tone({
            frequency,
            duration: 0.09,
            type: 'sine',
            volume: 0.07 * volumeScale,
            delay: 0.08 + index * 0.055,
          });
        });
        break;
      case 'vehicleEnter':
        this.noise({ duration: 0.07, volume: 0.12 * volumeScale, filterFrequency: 1200, type: 'bandpass' });
        this.tone({ frequency: 92, endFrequency: 145, duration: 0.16, type: 'sine', volume: 0.16 * volumeScale, delay: 0.05 });
        break;
      case 'vehicleExit':
        this.noise({ duration: 0.06, volume: 0.1 * volumeScale, filterFrequency: 1000, type: 'bandpass' });
        this.tone({ frequency: 180, endFrequency: 90, duration: 0.14, type: 'sine', volume: 0.13 * volumeScale, delay: 0.04 });
        break;
      case 'vehicleCrash':
        this.noise({ duration: 0.28, volume: 0.24 * volumeScale, filterFrequency: 850, filterEndFrequency: 160 });
        this.tone({ frequency: 110, endFrequency: 38, duration: 0.24, type: 'sine', volume: 0.2 * volumeScale });
        break;
      case 'alarm':
        this.tone({ frequency: 880, duration: 0.09, type: 'square', volume: 0.08 * volumeScale });
        this.tone({ frequency: 880, duration: 0.09, type: 'square', volume: 0.08 * volumeScale, delay: 0.14 });
        break;
      case 'playerDown':
        this.tone({ frequency: 330, endFrequency: 70, duration: 0.42, type: 'sawtooth', volume: 0.13 * volumeScale });
        this.noise({ duration: 0.2, volume: 0.08 * volumeScale, filterFrequency: 500, filterEndFrequency: 120 });
        break;
    }
  }

  private readMutedPreference(): boolean {
    try {
      return window.localStorage.getItem(AUDIO_MUTED_KEY) === '1';
    } catch {
      return false;
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') {
      return null;
    }
    const AudioContextConstructor =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextConstructor) {
      return null;
    }

    if (!this.context) {
      this.context = new AudioContextConstructor();
      this.masterGain = this.context.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.9;
      this.masterGain.connect(this.context.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.context);
    }
    return this.context;
  }

  private createNoiseBuffer(context: AudioContext): AudioBuffer {
    const length = Math.floor(context.sampleRate);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let index = 0; index < length; index += 1) {
      const white = Math.random() * 2 - 1;
      // Suaviza el ruido blanco para que no suene como estática dura.
      last = last * 0.72 + white * 0.28;
      data[index] = last * 1.6;
    }
    return buffer;
  }

  private tone(options: ToneOptions): void {
    const context = this.context;
    const master = this.masterGain;
    if (!context || !master) {
      return;
    }
    const startAt = context.currentTime + (options.delay ?? 0);
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = options.type ?? 'sine';
    oscillator.frequency.setValueAtTime(options.frequency, startAt);
    if (options.endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(20, options.endFrequency),
        startAt + options.duration,
      );
    }
    const volume = Math.max(0.0001, options.volume ?? 0.1);
    gain.gain.setValueAtTime(volume, startAt);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + options.duration);
    oscillator.connect(gain).connect(master);
    oscillator.start(startAt);
    oscillator.stop(startAt + options.duration + 0.02);
  }

  private noise(options: NoiseOptions): void {
    const context = this.context;
    const master = this.masterGain;
    if (!context || !master || !this.noiseBuffer) {
      return;
    }
    const startAt = context.currentTime + (options.delay ?? 0);
    const source = context.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = options.type ?? 'lowpass';
    filter.frequency.setValueAtTime(options.filterFrequency ?? 1000, startAt);
    if (options.filterEndFrequency) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(30, options.filterEndFrequency),
        startAt + options.duration,
      );
    }
    const gain = context.createGain();
    const volume = Math.max(0.0001, options.volume ?? 0.1);
    gain.gain.setValueAtTime(volume, startAt);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + options.duration);
    source.connect(filter).connect(gain).connect(master);
    source.start(startAt, Math.random() * 0.5);
    source.stop(startAt + options.duration + 0.02);
  }
}

export const soundEffects = new SoundEffectSystem();
