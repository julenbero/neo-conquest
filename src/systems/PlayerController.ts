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

interface MovementKeys {
  up: Phaser.Input.Keyboard.Key;
  down: Phaser.Input.Keyboard.Key;
  left: Phaser.Input.Keyboard.Key;
  right: Phaser.Input.Keyboard.Key;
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

interface RawRunner {
  id?: unknown;
  name?: unknown;
  role?: unknown;
  baseStats?: RawRunnerStats;
  defaultWeaponId?: unknown;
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
  private controlsEnabled = true;
  private activeRunnerIndex = 0;
  private moveSpeed: number;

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

    const state = this.runnerStates[this.activeRunnerIndex]!;
    const shieldDamage = Math.min(state.shield, amount);
    state.shield -= shieldDamage;

    const hpDamage = amount - shieldDamage;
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
      this.moveDirection.normalize().scale(this.moveSpeed);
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
