import Phaser from 'phaser';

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
  destination?: AudioNode;
}

interface NoiseOptions {
  duration: number;
  volume?: number;
  filterFrequency?: number;
  filterEndFrequency?: number;
  type?: BiquadFilterType;
  delay?: number;
  destination?: AudioNode;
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
  private warAmbienceBus: GainNode | null = null;
  private warAmbienceDroneGain: GainNode | null = null;
  private warAmbienceWindGain: GainNode | null = null;
  private warAmbienceNodes: Array<OscillatorNode | AudioBufferSourceNode> = [];
  private warAmbienceTimers: number[] = [];
  private warAmbienceIntensity = 0.45;
  private lastAmbienceIntensityAt = 0;
  private warAmbienceStarted = false;
  private warMusicBus: GainNode | null = null;
  private warMusicTimer: number | null = null;
  private warMusicNextNoteTime = 0;
  private warMusicStep = 0;
  private warMusicIntensity = 0.55;
  private warMusicStarted = false;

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

  get isWarAmbiencePlaying(): boolean {
    return this.warAmbienceStarted;
  }

  /**
   * Ambiente bélico continuo para los distritos: drone grave, viento,
   * pulsos subterráneos, artillería lejana y chasquidos de radio.
   * Se mantiene a bajo volumen para no cubrir los efectos de combate.
   */
  startWarAmbience(intensity = 0.45): void {
    if (this.warAmbienceStarted) {
      this.setWarAmbienceIntensity(intensity, true);
      return;
    }
    const context = this.ensureContext();
    if (!context || !this.masterGain || !this.noiseBuffer) {
      return;
    }
    if (context.state === 'suspended') {
      void context.resume().catch(() => undefined);
    }

    this.warAmbienceStarted = true;
    this.warAmbienceIntensity = Phaser.Math.Clamp(intensity, 0, 1);
    const nodes: Array<OscillatorNode | AudioBufferSourceNode> = [];

    const bus = context.createGain();
    bus.gain.setValueAtTime(0, context.currentTime);
    bus.connect(this.masterGain);
    this.warAmbienceBus = bus;

    // Drone grave ligeramente desafinado, con LFO lento de amplitud.
    const droneFilter = context.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 180;
    droneFilter.Q.value = 0.7;
    const droneGain = context.createGain();
    droneGain.gain.value = 0.055;
    droneFilter.connect(droneGain).connect(bus);
    this.warAmbienceDroneGain = droneGain;

    const addDroneOscillator = (
      frequency: number,
      type: OscillatorType,
      volume: number,
    ): void => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      gain.gain.value = volume;
      oscillator.connect(gain).connect(droneFilter);
      oscillator.start();
      nodes.push(oscillator);
    };
    addDroneOscillator(55, 'sine', 0.55);
    addDroneOscillator(55.7, 'sine', 0.38);
    addDroneOscillator(82.4, 'triangle', 0.24);
    addDroneOscillator(27.5, 'sawtooth', 0.1);

    const droneLfo = context.createOscillator();
    const droneLfoGain = context.createGain();
    droneLfo.frequency.value = 0.07;
    droneLfoGain.gain.value = 0.018;
    droneLfo.connect(droneLfoGain).connect(droneGain.gain);
    droneLfo.start();
    nodes.push(droneLfo);

    // Viento/noise filtrado con barrido lento.
    const windSource = context.createBufferSource();
    windSource.buffer = this.noiseBuffer;
    windSource.loop = true;
    const windFilter = context.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.65;
    const windGain = context.createGain();
    windGain.gain.value = 0.018;
    windSource.connect(windFilter).connect(windGain).connect(bus);
    windSource.start();
    nodes.push(windSource);
    this.warAmbienceWindGain = windGain;

    const windLfo = context.createOscillator();
    const windLfoGain = context.createGain();
    windLfo.frequency.value = 0.043;
    windLfoGain.gain.value = 150;
    windLfo.connect(windLfoGain).connect(windFilter.frequency);
    windLfo.start();
    nodes.push(windLfo);

    this.warAmbienceNodes = nodes;
    this.applyWarAmbienceIntensity(true);
    this.scheduleAmbiencePulse();
    this.scheduleDistantArtillery();
  }

  setWarAmbienceIntensity(intensity: number, force = false): void {
    const next = Phaser.Math.Clamp(intensity, 0, 1);
    const now = performance.now();
    if (
      !force &&
      Math.abs(next - this.warAmbienceIntensity) < 0.025 &&
      now - this.lastAmbienceIntensityAt < 350
    ) {
      return;
    }
    this.warAmbienceIntensity = next;
    this.lastAmbienceIntensityAt = now;
    this.applyWarAmbienceIntensity(force);
  }

  stopWarAmbience(): void {
    if (!this.warAmbienceStarted) {
      return;
    }
    this.warAmbienceStarted = false;
    for (const timer of this.warAmbienceTimers) {
      window.clearTimeout(timer);
    }
    this.warAmbienceTimers = [];

    const context = this.context;
    const bus = this.warAmbienceBus;
    const nodes = this.warAmbienceNodes;
    this.warAmbienceBus = null;
    this.warAmbienceDroneGain = null;
    this.warAmbienceWindGain = null;
    this.warAmbienceNodes = [];

    if (context && bus) {
      bus.gain.setTargetAtTime(0, context.currentTime, 0.12);
      window.setTimeout(() => {
        for (const node of nodes) {
          try {
            node.stop();
          } catch {
            // El nodo ya estaba detenido.
          }
          node.disconnect();
        }
        bus.disconnect();
      }, 500);
    }
  }

  private applyWarAmbienceIntensity(force = false): void {
    if (!this.context || !this.warAmbienceBus) {
      return;
    }
    const now = this.context.currentTime;
    const intensity = this.warAmbienceIntensity;
    const timeConstant = force ? 0.05 : 0.45;
    this.warAmbienceBus.gain.setTargetAtTime(0.34 + intensity * 0.42, now, timeConstant);
    this.warAmbienceDroneGain?.gain.setTargetAtTime(
      0.038 + intensity * 0.038,
      now,
      timeConstant,
    );
    this.warAmbienceWindGain?.gain.setTargetAtTime(
      0.011 + intensity * 0.017,
      now,
      timeConstant,
    );
  }

  private scheduleAmbiencePulse(): void {
    if (!this.warAmbienceStarted) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!this.warAmbienceStarted) {
        return;
      }
      this.tone({
        frequency: 68,
        endFrequency: 38,
        duration: 0.17,
        type: 'sine',
        volume: 0.035 + this.warAmbienceIntensity * 0.045,
      });
      this.scheduleAmbiencePulse();
    }, 1650 + Math.random() * 650);
    this.warAmbienceTimers.push(timer);
  }

  private scheduleDistantArtillery(): void {
    if (!this.warAmbienceStarted) {
      return;
    }
    const baseDelay = 5200 + Math.random() * 6500;
    const delay = Math.max(
      2600,
      baseDelay - this.warAmbienceIntensity * 1600,
    );
    const timer = window.setTimeout(() => {
      if (!this.warAmbienceStarted) {
        return;
      }
      const intensity = this.warAmbienceIntensity;
      this.noise({
        duration: 0.68,
        volume: 0.055 + intensity * 0.085,
        filterFrequency: 240,
        filterEndFrequency: 65,
      });
      this.noise({
        duration: 0.45,
        volume: 0.025 + intensity * 0.035,
        filterFrequency: 420,
        filterEndFrequency: 110,
        delay: 0.24,
      });
      this.tone({
        frequency: 96,
        endFrequency: 30,
        duration: 0.52,
        type: 'sine',
        volume: 0.04 + intensity * 0.05,
      });
      if (Math.random() < 0.22) {
        this.tone({
          frequency: 1240,
          duration: 0.045,
          type: 'square',
          volume: 0.012,
          delay: 0.12,
        });
      }
      this.scheduleDistantArtillery();
    }, delay);
    this.warAmbienceTimers.push(timer);
  }

  get isWarMusicPlaying(): boolean {
    return this.warMusicStarted;
  }

  /**
   * Canción de fondo para los distritos: tema oscuro en Re menor a 76 BPM.
   * Pad, bajo pulsante, percusión marcial y melodía sparse con eco, bajo el
   * ambiente bélico existente. Se programa por lookahead con Web Audio.
   */
  startWarMusic(intensity = 0.55): void {
    if (this.warMusicStarted) {
      this.setWarMusicIntensity(intensity, true);
      return;
    }
    const context = this.ensureContext();
    if (!context || !this.masterGain) {
      return;
    }
    if (context.state === 'suspended') {
      void context.resume().catch(() => undefined);
    }

    this.warMusicStarted = true;
    this.warMusicIntensity = Phaser.Math.Clamp(intensity, 0, 1);
    this.warMusicBus = context.createGain();
    this.warMusicBus.gain.setValueAtTime(0, context.currentTime);
    this.warMusicBus.connect(this.masterGain);
    this.applyWarMusicIntensity(true);
    this.warMusicStep = 0;
    this.warMusicNextNoteTime = context.currentTime + 0.08;
    this.warMusicTimer = window.setInterval(() => {
      this.scheduleWarMusic();
    }, 75);
    this.scheduleWarMusic();
  }

  setWarMusicIntensity(intensity: number, force = false): void {
    this.warMusicIntensity = Phaser.Math.Clamp(intensity, 0, 1);
    this.applyWarMusicIntensity(force);
  }

  stopWarMusic(): void {
    if (!this.warMusicStarted) {
      return;
    }
    this.warMusicStarted = false;
    if (this.warMusicTimer !== null) {
      window.clearInterval(this.warMusicTimer);
      this.warMusicTimer = null;
    }
    const context = this.context;
    const bus = this.warMusicBus;
    this.warMusicBus = null;
    if (context && bus) {
      bus.gain.setTargetAtTime(0, context.currentTime, 0.08);
      window.setTimeout(() => bus.disconnect(), 420);
    }
  }

  private applyWarMusicIntensity(force = false): void {
    if (!this.context || !this.warMusicBus) {
      return;
    }
    this.warMusicBus.gain.setTargetAtTime(
      0.34 + this.warMusicIntensity * 0.34,
      this.context.currentTime,
      force ? 0.05 : 0.4,
    );
  }

  private scheduleWarMusic(): void {
    const context = this.context;
    if (!context || !this.warMusicStarted) {
      return;
    }
    const stepDuration = 60 / 76 / 4;
    if (this.warMusicNextNoteTime < context.currentTime - 0.05) {
      this.warMusicNextNoteTime = context.currentTime + 0.05;
    }
    while (this.warMusicNextNoteTime < context.currentTime + 0.28) {
      this.scheduleWarMusicStep(
        this.warMusicStep,
        this.warMusicNextNoteTime - context.currentTime,
      );
      this.warMusicNextNoteTime += stepDuration;
      this.warMusicStep = (this.warMusicStep + 1) % 64;
    }
  }

  private scheduleWarMusicStep(step: number, delay: number): void {
    const bus = this.warMusicBus;
    if (!bus) {
      return;
    }
    const intensity = this.warMusicIntensity;
    const bar = Math.floor(step / 16);
    const stepInBar = step % 16;
    const chords = [
      { root: 73.42, pad: [146.83, 174.61, 220.0] },
      { root: 58.27, pad: [116.54, 146.83, 174.61] },
      { root: 49.0, pad: [98.0, 116.54, 146.83] },
      { root: 55.0, pad: [110.0, 138.59, 164.81] },
    ];
    const chord = chords[bar]!;

    if (stepInBar === 0) {
      for (const frequency of chord.pad) {
        this.tone({
          frequency,
          duration: stepDurationForBar(),
          type: 'triangle',
          volume: 0.032 + intensity * 0.012,
          delay,
          destination: bus,
        });
        this.tone({
          frequency: frequency * 1.003,
          duration: stepDurationForBar(),
          type: 'sine',
          volume: 0.018,
          delay,
          destination: bus,
        });
      }
    }

    if (stepInBar % 2 === 0) {
      const bassFrequency = stepInBar === 14 ? chord.root * 1.5 : chord.root;
      this.tone({
        frequency: bassFrequency,
        endFrequency: bassFrequency * 0.985,
        duration: 0.17,
        type: 'sawtooth',
        volume: 0.055 + intensity * 0.035,
        delay,
        destination: bus,
      });
    }

    if (stepInBar % 4 === 0) {
      this.tone({
        frequency: 118,
        endFrequency: 36,
        duration: 0.14,
        type: 'sine',
        volume: 0.13 + intensity * 0.05,
        delay,
        destination: bus,
      });
    }
    if (stepInBar === 4 || stepInBar === 12) {
      this.noise({
        duration: 0.12,
        volume: 0.045 + intensity * 0.02,
        filterFrequency: 1800,
        filterEndFrequency: 700,
        type: 'bandpass',
        delay,
        destination: bus,
      });
    }
    if (stepInBar % 2 === 1) {
      this.noise({
        duration: stepInBar === 15 ? 0.09 : 0.035,
        volume: stepInBar === 15 ? 0.024 : 0.013,
        filterFrequency: 7200,
        type: 'highpass',
        delay,
        destination: bus,
      });
    }

    const melody: Record<number, number> = {
      0: 293.66,
      6: 349.23,
      10: 440.0,
      14: 392.0,
      16: 233.08,
      20: 293.66,
      26: 261.63,
      30: 233.08,
      32: 196.0,
      38: 233.08,
      44: 293.66,
      50: 233.08,
      48: 277.18,
      54: 329.63,
      58: 440.0,
      62: 415.3,
    };
    const leadFrequency = melody[step];
    if (leadFrequency) {
      this.tone({
        frequency: leadFrequency,
        duration: 0.24,
        type: 'triangle',
        volume: 0.042 + intensity * 0.014,
        delay,
        destination: bus,
      });
      this.tone({
        frequency: leadFrequency,
        duration: 0.2,
        type: 'sine',
        volume: 0.016,
        delay: delay + 0.29,
        destination: bus,
      });
    }

    function stepDurationForBar(): number {
      return (60 / 76) * 4 * 0.96;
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
    oscillator.connect(gain).connect(options.destination ?? master);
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
    source.connect(filter).connect(gain).connect(options.destination ?? master);
    source.start(startAt, Math.random() * 0.5);
    source.stop(startAt + options.duration + 0.02);
  }
}

export const soundEffects = new SoundEffectSystem();
