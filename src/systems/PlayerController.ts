import Phaser from 'phaser';
import squadData from '../data/squad.json';

const PLAYER_TEXTURE_KEY = 'player-runner';
const PLAYER_SIZE = 32;

/** Valores de reserva si squad.json no contiene datos válidos. */
const DEFAULT_MAX_HP = 100;
const DEFAULT_MAX_SHIELD = 50;

/** Velocidad de desplazamiento en píxeles por segundo. */
const MOVE_SPEED = 240;

/** Velocidad de giro suave en radianes por segundo. */
const TURN_SPEED = 10;

interface MovementKeys {
  up: Phaser.Input.Keyboard.Key;
  down: Phaser.Input.Keyboard.Key;
  left: Phaser.Input.Keyboard.Key;
  right: Phaser.Input.Keyboard.Key;
}

interface RawRunnerStats {
  maxHp?: unknown;
  maxShield?: unknown;
}

interface RawRunner {
  baseStats?: RawRunnerStats;
}

interface RawSquadData {
  runners?: RawRunner[];
}

function toPositiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

/**
 * Lee HP y escudo iniciales del primer runner de squad.json (Rex por defecto).
 */
function loadInitialStats(): { maxHp: number; maxShield: number } {
  const data = squadData as unknown as RawSquadData;
  const baseStats = data.runners?.[0]?.baseStats;

  return {
    maxHp: toPositiveNumber(baseStats?.maxHp, DEFAULT_MAX_HP),
    maxShield: toPositiveNumber(baseStats?.maxShield, DEFAULT_MAX_SHIELD),
  };
}

/**
 * PlayerController
 *
 * Jugador cenital controlado con WASD. El sprite apunta hacia el puntero del
 * mundo con un giro suavizado y su cuerpo físico es circular.
 */
export class PlayerController extends Phaser.Physics.Arcade.Sprite {
  private readonly keys: MovementKeys;
  private readonly moveDirection = new Phaser.Math.Vector2();
  private controlsEnabled = true;

  /** Puntos de vida máximos del runner. */
  readonly maxHp: number;
  /** Escudo máximo del runner. */
  readonly maxShield: number;
  /** Puntos de vida actuales. */
  hp: number;
  /** Escudo actual; absorbe daño antes que la vida. */
  shield: number;

  /**
   * Genera una sola vez la textura procedural del jugador:
   * círculo oscuro con borde cian y una flecha frontal.
   */
  static ensureTexture(scene: Phaser.Scene): void {
    if (scene.textures.exists(PLAYER_TEXTURE_KEY)) {
      return;
    }

    const graphics = scene.make.graphics({ x: 0, y: 0 }, false);

    // Cuerpo circular.
    graphics.fillStyle(0x0b0f19, 1);
    graphics.fillCircle(PLAYER_SIZE / 2, PLAYER_SIZE / 2, 15);
    graphics.lineStyle(2, 0x22d3ee, 1);
    graphics.strokeCircle(PLAYER_SIZE / 2, PLAYER_SIZE / 2, 14);

    // Flecha frontal apuntando a la derecha (rotación 0).
    graphics.fillStyle(0x22d3ee, 1);
    graphics.beginPath();
    graphics.moveTo(30, 16);
    graphics.lineTo(20, 10);
    graphics.lineTo(20, 22);
    graphics.closePath();
    graphics.fillPath();

    // Núcleo luminoso.
    graphics.fillStyle(0xe0f2fe, 1);
    graphics.fillCircle(16, 16, 3);

    graphics.generateTexture(PLAYER_TEXTURE_KEY, PLAYER_SIZE, PLAYER_SIZE);
    graphics.destroy();
  }

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, PLAYER_TEXTURE_KEY);

    const { maxHp, maxShield } = loadInitialStats();
    this.maxHp = maxHp;
    this.maxShield = maxShield;
    this.hp = maxHp;
    this.shield = maxShield;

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

  /** Habilita o deshabilita el movimiento y apuntado a pie (p. ej. al conducir). */
  setControlsEnabled(enabled: boolean): void {
    this.controlsEnabled = enabled;

    if (!enabled) {
      this.setVelocity(0, 0);
    }
  }

  /**
   * Aplica daño: el escudo absorbe primero y el resto descuenta HP.
   * Ignora cantidades no finitas o no positivas.
   */
  takeDamage(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
      return;
    }

    const shieldDamage = Math.min(this.shield, amount);
    this.shield -= shieldDamage;

    const hpDamage = amount - shieldDamage;
    if (hpDamage > 0) {
      this.hp = Math.max(0, this.hp - hpDamage);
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
      this.moveDirection.normalize().scale(MOVE_SPEED);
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
