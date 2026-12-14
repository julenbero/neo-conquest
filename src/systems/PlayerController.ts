import Phaser from 'phaser';
import squadData from '../data/squad.json';
import { applyRunnerSpriteSize } from './TextureSizing';
import {
  runnerFireTextureKey,
  runnerHitTextureKey,
  runnerRunTextureKey,
  runnerSkillTextureKey,
} from './TextureGenerator';
import { soundEffects } from './SoundEffectSystem';

/** Valores de reserva si squad.json no contiene datos válidos. */
const DEFAULT_MAX_HP = 100;
const DEFAULT_MAX_SHIELD = 50;
const DEFAULT_MOVE_SPEED = 240;

/**
 * Los valores de `moveSpeed` de squad.json están en unidades de diseño.
 * Se escalan para mantener la velocidad base original (~240 px/s).
 */
const MOVE_SPEED_SCALE = 30;

/** Velocidad de giro suave en radianes por segundo. */
const TURN_SPEED = 10;

/** Componente horizontal mínima para decidir el espejado del runner. */
const FLIP_DEAD_ZONE = 0.15;

/** Distancia mínima (px²) entre el runner y el puntero para considerar
 * que hay un objetivo de apuntado activo. */
const AIM_EPSILON = 4;

/** Color neón distintivo de cada runner (mismo orden que squad.json). */
const RUNNER_COLORS = [0x22d3ee, 0xff2bd6, 0xa855f7, 0x22c55e];

/** Multiplicador de velocidad del sprint de Kai cuando va a pie. */
const SPRINT_SPEED_MULTIPLIER = 1.75;

/** El escudo de Rex reduce el daño recibido un 80%. */
const REX_SHIELD_DAMAGE_MULTIPLIER = 0.2;

/** Velocidad mínima (px/s) para considerar que el runner avanza. */
const RUN_ANIMATION_MIN_SPEED = 20;

/** Distancia recorrida (px) entre fotogramas del ciclo de carrera. */
const RUN_ANIMATION_STEP = 26;

/** Duración por defecto de cada pose temporal en milisegundos. */
const POSE_DURATION_MS = {
  fire: 150,
  hit: 200,
  skill: 350,
} as const;

/** Pose temporal que se superpone al ciclo de carrera. */
export type RunnerPose = keyof typeof POSE_DURATION_MS;

/** Estado explícito del runner en vista cenital 2.5D. */
export type RunnerStateName = 'idle' | 'move' | 'fire' | 'hit' | 'skill';

/** Valores de reserva si squad.json no define una habilidad válida. */
const DEFAULT_ABILITY: RunnerAbility = {
  id: 'ab_default',
  name: 'Habilidad',
  cooldown: 10,
  duration: 4,
  description: '',
};

interface MovementKeys {
  up: Phaser.Input.Keyboard.Key;
  down: Phaser.Input.Keyboard.Key;
  left: Phaser.Input.Keyboard.Key;
  right: Phaser.Input.Keyboard.Key;
}

/** Habilidad activa definida en squad.json. */
export interface RunnerAbility {
  id: string;
  name: string;
  /** Enfriamiento en segundos. */
  cooldown: number;
  /** Duración base del efecto en segundos. */
  duration: number;
  description: string;
}

/** Perfil estático de un runner cargado desde squad.json. */
export interface RunnerProfile {
  id: string;
  name: string;
  role: string;
  /** Rol con la primera letra en mayúscula, para el HUD. */
  roleLabel: string;
  maxHp: number;
  maxShield: number;
  /** Velocidad de movimiento en píxeles por segundo. */
  moveSpeed: number;
  weaponId: string;
  color: number;
  textureKey: string;
  ability: RunnerAbility;
}

/** Estado dinámico individual de cada runner. */
export interface RunnerState {
  hp: number;
  shield: number;
  /** True cuando el runner está caído (hp <= 0) y fuera de combate. */
  isDown: boolean;
}

interface RawRunnerStats {
  maxHp?: unknown;
  maxShield?: unknown;
  moveSpeed?: unknown;
}

interface RawAbility {
  id?: unknown;
  name?: unknown;
  cooldown?: unknown;
  duration?: unknown;
  description?: unknown;
}

interface RawRunner {
  id?: unknown;
  name?: unknown;
  role?: unknown;
  baseStats?: RawRunnerStats;
  defaultWeaponId?: unknown;
  ability?: RawAbility;
}

interface RawSquadData {
  runners?: RawRunner[];
}

function toStringValue(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0
    ? value
    : fallback;
}

function toPositiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function toRoleLabel(role: string): string {
  return role.length > 0
    ? role.charAt(0).toUpperCase() + role.slice(1)
    : 'Runner';
}

function loadAbility(raw: RawAbility | undefined): RunnerAbility {
  if (!raw) {
    return { ...DEFAULT_ABILITY };
  }

  return {
    id: toStringValue(raw.id, DEFAULT_ABILITY.id),
    name: toStringValue(raw.name, DEFAULT_ABILITY.name),
    cooldown: toPositiveNumber(raw.cooldown, DEFAULT_ABILITY.cooldown),
    duration: toPositiveNumber(raw.duration, DEFAULT_ABILITY.duration),
    description: toStringValue(raw.description, DEFAULT_ABILITY.description),
  };
}

/**
 * Carga los 4 runners de squad.json con sus estadísticas y color distintivo.
 * Si el JSON no tuviera runners, devuelve un perfil de reserva.
 */
export function loadRunnerProfiles(): RunnerProfile[] {
  const data = squadData as unknown as RawSquadData;
  const runners = Array.isArray(data.runners) ? data.runners : [];

  const profiles = runners.map((raw, index) => {
    const id = toStringValue(raw.id, `runner_${index + 1}`);
    const role = toStringValue(raw.role, 'runner');
    const moveSpeedUnits = toPositiveNumber(
      raw.baseStats?.moveSpeed,
      DEFAULT_MOVE_SPEED / MOVE_SPEED_SCALE,
    );

    return {
      id,
      name: toStringValue(raw.name, `Runner ${index + 1}`),
      role,
      roleLabel: toRoleLabel(role),
      maxHp: toPositiveNumber(raw.baseStats?.maxHp, DEFAULT_MAX_HP),
      maxShield: toPositiveNumber(raw.baseStats?.maxShield, DEFAULT_MAX_SHIELD),
      moveSpeed: moveSpeedUnits * MOVE_SPEED_SCALE,
      weaponId: toStringValue(raw.defaultWeaponId, ''),
      color: RUNNER_COLORS[index % RUNNER_COLORS.length]!,
      textureKey: id,
      ability: loadAbility(raw.ability),
    };
  });

  if (profiles.length === 0) {
    profiles.push({
      id: 'runner_default',
      name: 'Runner',
      role: 'runner',
      roleLabel: 'Runner',
      maxHp: DEFAULT_MAX_HP,
      maxShield: DEFAULT_MAX_SHIELD,
      moveSpeed: DEFAULT_MOVE_SPEED,
      weaponId: '',
      color: RUNNER_COLORS[0]!,
      textureKey: 'runner_default',
      ability: { ...DEFAULT_ABILITY },
    });
  }

  return profiles;
}

/**
 * PlayerController
 *
 * Jugador cenital controlado con WASD. En vista 2.5D el sprite se mantiene de
 * pie y solo voltea a izquierda/derecha según el apuntado; `aimAngle` conserva
 * el ángulo real para las armas y efectos. Mantiene el estado de los 4 runners
 * del escuadrón y permite alternar el activo.
 */
export class PlayerController extends Phaser.Physics.Arcade.Sprite {
  private readonly keys: MovementKeys;
  private readonly moveDirection = new Phaser.Math.Vector2();
  private readonly profiles: RunnerProfile[];
  private readonly runnerStates: RunnerState[];
  private readonly abilityReadyAt: number[];
  private controlsEnabled = true;
  private activeRunnerIndex = 0;
  private moveSpeed: number;
  private shieldUntil = 0;
  private sprintUntil = 0;
  private currentAimAngle = 0;
  private currentTextureKey: string;
  private moveAnimTimerMs = 0;
  private fireTimerMs = 0;
  private hitTimerMs = 0;
  private skillTimerMs = 0;
  private facingSign = 1;
  private lastDirX = 1;
  private readonly downedMarkers = new Map<number, Phaser.GameObjects.Text>();

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, loadRunnerProfiles()[0]!.textureKey);

    this.profiles = loadRunnerProfiles();
    this.runnerStates = this.profiles.map((profile) => ({
      hp: profile.maxHp,
      shield: profile.maxShield,
      isDown: false,
    }));
    this.abilityReadyAt = this.profiles.map(() => 0);
    this.moveSpeed = this.profiles[0]!.moveSpeed;
    this.currentTextureKey = this.texture.key;

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(10);
    this.setCollideWorldBounds(true);

    // Escala y cuerpo circular adaptados al sprite externo o al fallback.
    applyRunnerSpriteSize(this, this.texture.key);

    const keyboard = scene.input.keyboard;
    if (!keyboard) {
      throw new Error('El plugin de teclado no está disponible.');
    }

    this.keys = {
      up: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };
  }

/** Teclas de movimiento (W/A/S/D) presionadas actualmente. */
  getPressedMovementKeys(): string[] {
    const pressed: string[] = [];
    if (this.keys.up.isDown) pressed.push('W');
    if (this.keys.down.isDown) pressed.push('S');
    if (this.keys.left.isDown) pressed.push('A');
    if (this.keys.right.isDown) pressed.push('D');
    return pressed;
  }

  /** Perfil del runner actualmente controlado. */
  get activeProfile(): RunnerProfile {
    return this.profiles[this.activeRunnerIndex]!;
  }

  /**
   * Ángulo de apuntado en radianes. Es independiente de la orientación 2.5D
   * del sprite (que se mantiene de pie y solo se voltea horizontalmente).
   */
  get aimAngle(): number {
    return this.currentAimAngle;
  }

  /** Estado (HP/escudo) del runner activo. */
  get activeState(): Readonly<RunnerState> {
    return this.runnerStates[this.activeRunnerIndex]!;
  }

  /** True si el runner activo está caído. */
  get isActiveDown(): boolean {
    return this.isRunnerDown(this.activeRunnerIndex);
  }

  /** True si el runner indicado está caído/fuera de combate. */
  isRunnerDown(index: number): boolean {
    const state = this.runnerStates[index];
    return !state || state.isDown || state.hp <= 0;
  }

  /** True si queda al menos un runner vivo en la escuadra. */
  get hasAliveRunner(): boolean {
    return this.runnerStates.some((state) => state.hp > 0 && !state.isDown);
  }

  /** Recalcula isDown desde el HP actual (tras cargar instantáneas). */
  syncDownStates(): void {
    for (const state of this.runnerStates) {
      state.isDown = state.hp <= 0;
    }
  }

  /** Número de runner para el HUD (1-4). */
  get activeRunnerNumber(): number {
    return this.activeRunnerIndex + 1;
  }

  /** Cantidad total de runners del escuadrón. */
  get runnerCount(): number {
    return this.profiles.length;
  }

  /** Perfiles cargados del escuadrón. */
  get allProfiles(): readonly RunnerProfile[] {
    return this.profiles;
  }

  get maxHp(): number {
    return this.activeProfile.maxHp;
  }

  get maxShield(): number {
    return this.activeProfile.maxShield;
  }

  get hp(): number {
    return this.activeState.hp;
  }

  get shield(): number {
    return this.activeState.shield;
  }

  get currentMoveSpeed(): number {
    return this.moveSpeed;
  }

  /** Estado de la habilidad del runner activo para el HUD. */
  getAbilityStatus(now: number): {
    name: string;
    cooldownRemaining: number;
    ready: boolean;
  } {
    return this.getAbilityStatusFor(this.activeRunnerIndex, now);
  }

  /** Estado de la habilidad de un runner concreto (tarjetas del HUD). */
  getAbilityStatusFor(
    index: number,
    now: number,
  ): { name: string; cooldownRemaining: number; ready: boolean } {
    const profile = this.profiles[index];
    const readyAt = this.abilityReadyAt[index] ?? 0;
    const cooldownRemaining = profile ? Math.max(0, (readyAt - now) / 1000) : 0;

    return {
      name: profile?.ability.name ?? DEFAULT_ABILITY.name,
      cooldownRemaining,
      ready: profile !== undefined && cooldownRemaining <= 0,
    };
  }

  /** Estado (HP/escudo) de todos los runners, en el orden de squad.json. */
  get allStates(): readonly RunnerState[] {
    return this.runnerStates;
  }

  /**
   * Intenta activar la habilidad del runner activo. Si está lista, inicia su
   * enfriamiento y devuelve el perfil para que la escena aplique el efecto.
   */
  tryActivateAbility(now: number): RunnerProfile | null {
    if (this.isActiveDown) {
      return null;
    }

    const status = this.getAbilityStatus(now);

    if (!status.ready) {
      return null;
    }

    this.abilityReadyAt[this.activeRunnerIndex] =
      now + this.activeProfile.ability.cooldown * 1000;

    return this.activeProfile;
  }

  /** Activa el escudo frontal de Rex durante `durationMs`. */
  activateShield(now: number, durationMs: number): void {
    if (this.isActiveDown) {
      return;
    }
    this.shieldUntil = now + durationMs;
  }

  isShieldActive(now: number): boolean {
    return now < this.shieldUntil;
  }

  /** Restaura escudo al runner activo sin superar su máximo. */
  restoreActiveShield(amount: number): void {
    if (this.isActiveDown || !Number.isFinite(amount) || amount <= 0) {
      return;
    }

    const state = this.runnerStates[this.activeRunnerIndex]!;
    state.shield = Math.min(this.activeProfile.maxShield, state.shield + amount);
  }

  /** Activa el sprint de Kai a pie durante `durationMs`. */
  activateSprint(now: number, durationMs: number): void {
    if (this.isActiveDown) {
      return;
    }
    this.sprintUntil = now + durationMs;
  }

  isSprintActive(now: number): boolean {
    return now < this.sprintUntil;
  }

  /** Restaura vida al runner activo sin superar su máximo. */
  healActive(amount: number): void {
    if (this.isActiveDown || !Number.isFinite(amount) || amount <= 0) {
      return;
    }
    const state = this.runnerStates[this.activeRunnerIndex]!;
    state.hp = Math.min(this.activeProfile.maxHp, state.hp + amount);
  }

  /** Cura HP y escudo a todos los miembros del escuadrón. */
  healSquad(hpAmount: number, shieldAmount: number): void {
    for (let index = 0; index < this.runnerStates.length; index += 1) {
      const state = this.runnerStates[index]!;
      const profile = this.profiles[index]!;

      if (Number.isFinite(shieldAmount) && shieldAmount > 0) {
        state.shield = Math.min(
          profile.maxShield,
          state.shield + shieldAmount,
        );
      }

      if (Number.isFinite(hpAmount) && hpAmount > 0) {
        state.hp = Math.min(profile.maxHp, state.hp + hpAmount);
      }

      state.isDown = state.hp <= 0;
      if (!state.isDown) {
        this.clearDownedMarker(index);
        if (index === this.activeRunnerIndex) {
          this.clearTint();
          this.setAlpha(1);
          this.controlsEnabled = true;
        }
      }
    }
  }

  /** Restaura por completo al escuadrón (reintento tras una derrota). */
  restoreSquadHealth(): void {
    for (let index = 0; index < this.runnerStates.length; index += 1) {
      const state = this.runnerStates[index]!;
      const profile = this.profiles[index]!;
      state.hp = profile.maxHp;
      state.shield = profile.maxShield;
      state.isDown = false;
    }

    for (const marker of this.downedMarkers.values()) {
      marker.destroy();
    }
    this.downedMarkers.clear();
    this.clearTint();
    this.setAlpha(1);

    this.shieldUntil = 0;
    this.sprintUntil = 0;
  }

  /**
   * Activa un runner por índice conservando la posición y el cuerpo actuales.
   * Devuelve true si el cambio se ha aplicado.
   */
  activateRunner(index: number): boolean {
    if (
      index < 0 ||
      index >= this.profiles.length ||
      index === this.activeRunnerIndex ||
      this.isRunnerDown(index)
    ) {
      return false;
    }

    this.activeRunnerIndex = index;
    const profile = this.activeProfile;
    this.moveSpeed = profile.moveSpeed;
    this.setTexture(profile.textureKey);
    this.currentTextureKey = profile.textureKey;
    this.moveAnimTimerMs = 0;
    this.fireTimerMs = 0;
    this.hitTimerMs = 0;
    this.skillTimerMs = 0;
    this.controlsEnabled = true;
    this.clearTint();
    this.setAlpha(1);
    applyRunnerSpriteSize(this, profile.textureKey);

    // Los efectos temporales pertenecen al runner que los activó.
    this.shieldUntil = 0;
    this.sprintUntil = 0;

    return true;
  }

  /**
   * Cambia al siguiente runner vivo (en orden circular). Devuelve true si
   * se ha aplicado el cambio.
   */
  activateNextAliveRunner(): boolean {
    for (let offset = 1; offset <= this.profiles.length; offset += 1) {
      const candidate =
        (this.activeRunnerIndex + offset) % this.profiles.length;
      if (candidate === this.activeRunnerIndex) {
        continue;
      }
      if (this.activateRunner(candidate)) {
        return true;
      }
    }
    return false;
  }

  /** Habilita o deshabilita el movimiento y apuntado a pie (p. ej. al conducir). */
  setControlsEnabled(enabled: boolean): void {
    this.controlsEnabled = enabled;

    if (!enabled) {
      this.setVelocity(0, 0);
      this.fireTimerMs = 0;
      this.hitTimerMs = 0;
      this.skillTimerMs = 0;
    }
  }

  /**
   * Aplica daño al runner activo: el escudo absorbe primero y el resto
   * descuenta HP. Ignora cantidades no finitas o no positivas.
   */
  takeDamage(amount: number): void {
    if (this.isActiveDown || !Number.isFinite(amount) || amount <= 0) {
      return;
    }

    // El escudo balístico de Rex reduce drásticamente el daño recibido.
    const multiplier = this.isShieldActive(this.scene.time.now)
      ? REX_SHIELD_DAMAGE_MULTIPLIER
      : 1;
    const effectiveDamage = amount * multiplier;

    const state = this.runnerStates[this.activeRunnerIndex]!;
    const shieldDamage = Math.min(state.shield, effectiveDamage);
    state.shield -= shieldDamage;

    const hpDamage = effectiveDamage - shieldDamage;
    if (hpDamage > 0) {
      state.hp = Math.max(0, state.hp - hpDamage);
    }

    if (state.hp <= 0) {
      state.hp = 0;
      state.shield = 0;
      state.isDown = true;
      this.setVelocity(0, 0);
      this.fireTimerMs = 0;
      this.hitTimerMs = 0;
      this.skillTimerMs = 0;
      this.shieldUntil = 0;
      this.sprintUntil = 0;
      this.setTint(0x64748b);
      this.setAlpha(0.55);
      soundEffects.play('playerDown');
      this.showDownedMarker(this.activeRunnerIndex);
      return;
    }

    soundEffects.play('hit', hpDamage > 0 ? 1 : 0.45);
    this.playPose('hit');
  }

  /** Marca visual persistente del punto donde cayó un runner. */
  private showDownedMarker(index: number): void {
    if (this.downedMarkers.has(index)) {
      return;
    }
    const marker = this.scene.add
      .text(this.x, this.y - 34, 'CAÍDO', {
        fontFamily: 'monospace',
        fontSize: '13px',
        color: '#f87171',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(this.y + 20)
      .setShadow(0, 1, '#000000', 3, true, true);
    this.downedMarkers.set(index, marker);
  }

  private clearDownedMarker(index: number): void {
    this.downedMarkers.get(index)?.destroy();
    this.downedMarkers.delete(index);
  }

  update(delta: number): void {
    // Y-sorting 2.5D: el runner se dibuja según su posición vertical.
    this.setDepth(this.y);

    if (!this.controlsEnabled || this.isActiveDown) {
      this.setVelocity(0, 0);
      return;
    }

    // (a) Actualizar los temporizadores de las poses temporales.
    this.fireTimerMs = Math.max(0, this.fireTimerMs - delta);
    this.hitTimerMs = Math.max(0, this.hitTimerMs - delta);
    this.skillTimerMs = Math.max(0, this.skillTimerMs - delta);

    // (b) Dirección de apuntado/movimiento y facingSign.
    this.updateMovement();
    this.updateDirection(delta);

    // Vista 2.5D: sin rotación que deje al runner de cabeza.
    this.setRotation(0);

    // (c) Estado activo con prioridad.
    const state = this.resolveState();

    // (d) Textura/frame según el estado; setFlipX una sola vez.
    this.applyStateTexture(state, delta);
    this.setFlipX(this.facingSign < 0);
  }

  /**
   * Estado activo con prioridad: hit > skill > fire > move > idle.
   */
  private resolveState(): RunnerStateName {
    if (this.hitTimerMs > 0) {
      return 'hit';
    }
    if (this.skillTimerMs > 0) {
      return 'skill';
    }
    if (this.fireTimerMs > 0) {
      return 'fire';
    }
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (body && body.speed > RUN_ANIMATION_MIN_SPEED) {
      return 'move';
    }
    return 'idle';
  }

  /**
   * Aplica la textura/frame del estado activo. En 'move' la animación avanza
   * con moveAnimTimerMs (acumulado escalado por la velocidad real) y el frame
   * cambia solo al superar el intervalo del paso.
   */
  private applyStateTexture(state: RunnerStateName, delta: number): void {
    const baseKey = this.activeProfile.textureKey;
    switch (state) {
      case 'fire':
        this.applyPoseTexture(runnerFireTextureKey(baseKey));
        break;
      case 'hit':
        this.applyPoseTexture(runnerHitTextureKey(baseKey));
        break;
      case 'skill':
        this.applyPoseTexture(runnerSkillTextureKey(baseKey));
        break;
      case 'move': {
        const body = this.body as Phaser.Physics.Arcade.Body | null;
        const speed = body ? body.speed : 0;
        if (speed > RUN_ANIMATION_MIN_SPEED) {
          this.moveAnimTimerMs += delta * (speed / 1000);
        }
        const frameCount = this.runFrameCount(baseKey);
        if (frameCount > 0) {
          const frame =
            Math.floor(this.moveAnimTimerMs / RUN_ANIMATION_STEP) % frameCount;
          this.applyPoseTexture(runnerRunTextureKey(baseKey, frame));
        } else {
          this.applyPoseTexture(baseKey);
        }
        break;
      }
      case 'idle':
      default:
        this.applyPoseTexture(baseKey);
        break;
    }
  }

  /** Número de fotogramas de carrera extraídos para un runner. */
  private runFrameCount(baseKey: string): number {
    let count = 0;
    while (this.scene.textures.exists(runnerRunTextureKey(baseKey, count))) {
      count += 1;
    }
    return count;
  }

  /**
   * Muestra una pose temporal con prioridad sobre el ciclo de carrera.
   * Los temporizadores se consumen en update().
   */
  playPose(
    pose: RunnerPose,
    durationMs: number = POSE_DURATION_MS[pose],
  ): void {
    if (pose === 'fire') {
      this.fireTimerMs = durationMs;
    } else if (pose === 'hit') {
      this.hitTimerMs = durationMs;
    } else {
      this.skillTimerMs = durationMs;
    }
  }

  /** Cambia la textura solo si existe y aún no está activa. */
  private applyPoseTexture(key: string): void {
    if (key === this.currentTextureKey || !this.scene.textures.exists(key)) {
      return;
    }

    this.currentTextureKey = key;
    this.setTexture(key);
    applyRunnerSpriteSize(this, key);
  }

  private updateMovement(): void {
    const horizontal =
      (this.keys.right.isDown ? 1 : 0) - (this.keys.left.isDown ? 1 : 0);
    const vertical =
      (this.keys.down.isDown ? 1 : 0) - (this.keys.up.isDown ? 1 : 0);

    this.moveDirection.set(horizontal, vertical);

    if (this.moveDirection.lengthSq() > 0) {
      // Normaliza para que las diagonales no sean más rápidas.
      const sprintMultiplier = this.isSprintActive(this.scene.time.now)
        ? SPRINT_SPEED_MULTIPLIER
        : 1;
      this.moveDirection
        .normalize()
        .scale(this.moveSpeed * sprintMultiplier);
      this.setVelocity(this.moveDirection.x, this.moveDirection.y);
    } else {
      this.setVelocity(0, 0);
    }
  }

  /**
   * Actualiza el ángulo de apuntado (suavizado) y la dirección unificada:
   * si el puntero está lejos del runner, la dirección es el vector hacia
   * el objetivo (mismo ángulo que aimAngle); si no hay apuntado activo pero
   * hay movimiento, usa la dirección normalizada de movimiento; si no hay
   * ninguno, conserva la última dirección.
   */
  private updateDirection(delta: number): void {
    const pointer = this.scene.input.activePointer;
    pointer.updateWorldPoint(this.scene.cameras.main);

    const targetAngle = Phaser.Math.Angle.Between(
      this.x,
      this.y,
      pointer.worldX,
      pointer.worldY,
    );
    const maxStep = TURN_SPEED * (delta / 1000);

    this.currentAimAngle = Phaser.Math.Angle.RotateTo(
      this.currentAimAngle,
      targetAngle,
      maxStep,
    );

    const dx = pointer.worldX - this.x;
    const dy = pointer.worldY - this.y;
    if (dx * dx + dy * dy > AIM_EPSILON) {
      const len = Math.hypot(dx, dy);
      this.lastDirX = dx / len;
    } else if (this.moveDirection.lengthSq() > 0) {
      const len = this.moveDirection.length();
      this.lastDirX = this.moveDirection.x / len;
    }

    // facingSign: -1 izquierda, +1 derecha; conserva el último si la
    // dirección no tiene componente horizontal.
    if (this.lastDirX < -FLIP_DEAD_ZONE) {
      this.facingSign = -1;
    } else if (this.lastDirX > FLIP_DEAD_ZONE) {
      this.facingSign = 1;
    }
  }
}
