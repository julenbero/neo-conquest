import Phaser from 'phaser';
import squadData from '../data/squad.json';

const PLAYER_SIZE = 32;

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

/** Color neón distintivo de cada runner (mismo orden que squad.json). */
const RUNNER_COLORS = [0x22d3ee, 0xff2bd6, 0xa855f7, 0x22c55e];

/** Multiplicador de velocidad del sprint de Kai cuando va a pie. */
const SPRINT_SPEED_MULTIPLIER = 1.75;

/** El escudo de Rex reduce el daño recibido un 80%. */
const REX_SHIELD_DAMAGE_MULTIPLIER = 0.2;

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
      textureKey: `player-${id}`,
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
      textureKey: 'player-runner_default',
      ability: { ...DEFAULT_ABILITY },
    });
  }

  return profiles;
}

/**
 * PlayerController
 *
 * Jugador cenital controlado con WASD. El sprite apunta hacia el puntero del
 * mundo con un giro suavizado y su cuerpo físico es circular. Mantiene el
 * estado de los 4 runners del escuadrón y permite alternar el activo.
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

  /** Genera una textura procedural por runner con su color neón. */
  static ensureTextures(scene: Phaser.Scene): void {
    for (const profile of loadRunnerProfiles()) {
      PlayerController.drawRunnerTexture(scene, profile);
    }
  }

  private static drawRunnerTexture(
    scene: Phaser.Scene,
    profile: RunnerProfile,
  ): void {
    if (scene.textures.exists(profile.textureKey)) {
      return;
    }

    const graphics = scene.make.graphics({ x: 0, y: 0 }, false);
    const color = profile.color;

    // Cuerpo circular.
    graphics.fillStyle(0x0b0f19, 1);
    graphics.fillCircle(PLAYER_SIZE / 2, PLAYER_SIZE / 2, 15);
    graphics.lineStyle(2, color, 1);
    graphics.strokeCircle(PLAYER_SIZE / 2, PLAYER_SIZE / 2, 14);

    // Flecha frontal apuntando a la derecha (rotación 0).
    graphics.fillStyle(color, 1);
    graphics.beginPath();
    graphics.moveTo(30, 16);
    graphics.lineTo(20, 10);
    graphics.lineTo(20, 22);
    graphics.closePath();
    graphics.fillPath();

    // Núcleo luminoso.
    graphics.fillStyle(0xe0f2fe, 1);
    graphics.fillCircle(16, 16, 3);

    graphics.generateTexture(profile.textureKey, PLAYER_SIZE, PLAYER_SIZE);
    graphics.destroy();
  }

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, loadRunnerProfiles()[0]!.textureKey);

    this.profiles = loadRunnerProfiles();
    this.runnerStates = this.profiles.map((profile) => ({
      hp: profile.maxHp,
      shield: profile.maxShield,
    }));
    this.abilityReadyAt = this.profiles.map(() => 0);
    this.moveSpeed = this.profiles[0]!.moveSpeed;

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(10);
    this.setCollideWorldBounds(true);

    // Cuerpo circular de 22px de diámetro centrado en el sprite de 32x32.
    this.setCircle(11, 5, 5);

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

  /** Perfil del runner actualmente controlado. */
  get activeProfile(): RunnerProfile {
    return this.profiles[this.activeRunnerIndex]!;
  }

  /** Estado (HP/escudo) del runner activo. */
  get activeState(): Readonly<RunnerState> {
    return this.runnerStates[this.activeRunnerIndex]!;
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
    this.shieldUntil = now + durationMs;
  }

  isShieldActive(now: number): boolean {
    return now < this.shieldUntil;
  }

  /** Restaura escudo al runner activo sin superar su máximo. */
  restoreActiveShield(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
      return;
    }

    const state = this.runnerStates[this.activeRunnerIndex]!;
    state.shield = Math.min(this.activeProfile.maxShield, state.shield + amount);
  }

  /** Activa el sprint de Kai a pie durante `durationMs`. */
  activateSprint(now: number, durationMs: number): void {
    this.sprintUntil = now + durationMs;
  }

  isSprintActive(now: number): boolean {
    return now < this.sprintUntil;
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
    }
  }

  /** Restaura por completo al escuadrón (reintento tras una derrota). */
  restoreSquadHealth(): void {
    for (let index = 0; index < this.runnerStates.length; index += 1) {
      const state = this.runnerStates[index]!;
      const profile = this.profiles[index]!;
      state.hp = profile.maxHp;
      state.shield = profile.maxShield;
    }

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
      index === this.activeRunnerIndex
    ) {
      return false;
    }

    this.activeRunnerIndex = index;
    const profile = this.activeProfile;
    this.moveSpeed = profile.moveSpeed;
    this.setTexture(profile.textureKey);

    // Los efectos temporales pertenecen al runner que los activó.
    this.shieldUntil = 0;
    this.sprintUntil = 0;

    return true;
  }

  /** Habilita o deshabilita el movimiento y apuntado a pie (p. ej. al conducir). */
  setControlsEnabled(enabled: boolean): void {
    this.controlsEnabled = enabled;

    if (!enabled) {
      this.setVelocity(0, 0);
    }
  }

  /**
   * Aplica daño al runner activo: el escudo absorbe primero y el resto
   * descuenta HP. Ignora cantidades no finitas o no positivas.
   */
  takeDamage(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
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
  }

  update(delta: number): void {
    if (!this.controlsEnabled) {
      return;
    }

    this.updateMovement();
    this.updateRotation(delta);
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

  private updateRotation(delta: number): void {
    const pointer = this.scene.input.activePointer;
    pointer.updateWorldPoint(this.scene.cameras.main);

    const targetAngle = Phaser.Math.Angle.Between(
      this.x,
      this.y,
      pointer.worldX,
      pointer.worldY,
    );
    const maxStep = TURN_SPEED * (delta / 1000);

    this.rotation = Phaser.Math.Angle.RotateTo(
      this.rotation,
      targetAngle,
      maxStep,
    );
  }
}
