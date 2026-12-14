import Phaser from 'phaser';
import { PlayerController } from './PlayerController';
import { applyVehicleSpriteSize } from './TextureSizing';
import {
  PROP_TEXTURE_KEYS,
  VEHICLE_TEXTURE_KEYS,
} from './TextureGenerator';
import { soundEffects } from './SoundEffectSystem';

/** Velocidades y aceleraciones en píxeles por segundo (o por segundo al cuadrado). */
const NITRO_GHOST_WIDTH = 52;
const NITRO_GHOST_HEIGHT = 26;

const MAX_FORWARD_SPEED = 420;
/** La marcha atrás alcanza la misma velocidad punta que la marcha adelante. */
const MAX_REVERSE_SPEED = MAX_FORWARD_SPEED;


/** Amortiguación lateral: más alto = más agarre y menos derrape. */
const LATERAL_GRIP = 6;

/** Deceleración del vehículo cuando no se acelera. */
const VEHICLE_DRAG = 180;

const ENTER_DISTANCE = 70;
const EXIT_OFFSET = 46;
const TOGGLE_COOLDOWN_MS = 400;
const MAX_DELTA_SECONDS = 0.05;

/** Nitro de Kai: duplica velocidad y aceleración y deja una estela neón. */
const NITRO_MULTIPLIER = 2;
const NITRO_TRAIL_INTERVAL_MS = 45;
const NITRO_TRAIL_FADE_MS = 320;

/** Integridad del vehículo frente a los proyectiles enemigos. */
const VEHICLE_MAX_HP = 300;
const VEHICLE_HIT_FLASH_MS = 70;

/** Textura de avería asociada a cada vehículo, si existe en la escena. */
const VEHICLE_DAMAGED_TEXTURES: Readonly<Record<string, string>> = {
  [VEHICLE_TEXTURE_KEYS.armored]: VEHICLE_TEXTURE_KEYS.armoredDamaged,
  [VEHICLE_TEXTURE_KEYS.police]: VEHICLE_TEXTURE_KEYS.policeDamaged,
  [VEHICLE_TEXTURE_KEYS.sedan]: VEHICLE_TEXTURE_KEYS.sedanDamaged,
};

/** Variante "destruido en llamas" por vehículo base. */
const VEHICLE_WRECKED_TEXTURES: Readonly<Record<string, string>> = {
  [VEHICLE_TEXTURE_KEYS.armored]: VEHICLE_TEXTURE_KEYS.armoredWrecked,
  [VEHICLE_TEXTURE_KEYS.police]: VEHICLE_TEXTURE_KEYS.policeWrecked,
  [VEHICLE_TEXTURE_KEYS.sedan]: VEHICLE_TEXTURE_KEYS.sedanWrecked,
};

/** A partir de este porcentaje de vida el vehículo humea y arde. */
const VEHICLE_DAMAGE_RATIO = 0.4;
const VEHICLE_FIRE_INTERVAL_MS = 120;
const VEHICLE_SMOKE_INTERVAL_MS = 240;

interface VehicleKeys {
  up: Phaser.Input.Keyboard.Key;
  down: Phaser.Input.Keyboard.Key;
  left: Phaser.Input.Keyboard.Key;
  right: Phaser.Input.Keyboard.Key;
  interact: Phaser.Input.Keyboard.Key;
}

/**
 * VehicleSystem
 *
 * Vehículo blindado cenital con conducción arcade. Permite entrar y salir con
 * `E` cuando el jugador está cerca, alternando el control y la cámara.
 */
export class VehicleSystem {
  private readonly scene: Phaser.Scene;
  private readonly player: PlayerController;
  private readonly vehicle: Phaser.Physics.Arcade.Sprite;
  private readonly keys: VehicleKeys;
  private driving = false;
  private entryUnlocked = false;
  private useEndsAt = 0;
  private lastToggleAt = -Infinity;
  /** Rumbo real de conducción; la imagen 2.5D no lo rota, solo se voltea. */
  private heading = 0;
  private nitroUntil = 0;
  private nitroTrailAccumulator = 0;
  private hp = VEHICLE_MAX_HP;
  private wrecked = false;
  private readonly baseTextureKey: string;
  private conditionTextureKey: string;
  private hitFlashTimer?: Phaser.Time.TimerEvent;
  private fireAccumulator = 0;
  private smokeAccumulator = 0;

  constructor(
    scene: Phaser.Scene,
    player: PlayerController,
    buildings: Phaser.Physics.Arcade.StaticGroup,
    x: number,
    y: number,
    textureKey: string = VEHICLE_TEXTURE_KEYS.armored,
  ) {
    this.scene = scene;
    this.player = player;

    const resolvedTexture =
      scene.textures.exists(textureKey)
        ? textureKey
        : VEHICLE_TEXTURE_KEYS.armored;
    this.baseTextureKey = resolvedTexture;
    this.conditionTextureKey = resolvedTexture;
    this.vehicle = scene.physics.add.sprite(x, y, resolvedTexture);
    this.vehicle.setDepth(y);
    this.vehicle.setCollideWorldBounds(true);
    this.vehicle.setImmovable(true);

    applyVehicleSpriteSize(this.vehicle);

    const body = this.vehicle.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setDrag(VEHICLE_DRAG, VEHICLE_DRAG);
    body.setMaxVelocity(MAX_FORWARD_SPEED, MAX_FORWARD_SPEED);

    scene.physics.add.collider(this.vehicle, buildings);

    const keyboard = scene.input.keyboard;
    if (!keyboard) {
      throw new Error('El plugin de teclado no está disponible.');
    }

    this.keys = {
      up: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      interact: keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E),
    };
  }

  /**
   * Crea una patrulla aparcada y colisionable, sin controles de conducción.
   * Permite usar la variante `vehicle_police` sin duplicar la lógica del
   * vehículo manejable.
   */
  static createParked(
    scene: Phaser.Scene,
    x: number,
    y: number,
    textureKey: string = VEHICLE_TEXTURE_KEYS.police,
  ): Phaser.Physics.Arcade.Sprite {
    const resolvedTexture = scene.textures.exists(textureKey)
      ? textureKey
      : VEHICLE_TEXTURE_KEYS.police;
    const sprite = scene.physics.add.sprite(x, y, resolvedTexture);
    applyVehicleSpriteSize(sprite);
    sprite.setDepth(y);
    sprite.setImmovable(true);

    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);

    return sprite;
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

  get isDriving(): boolean {
    return this.driving;
  }

  /** True si una llave de vehículo recogida permite subir al blindado. */
  get isEntryUnlocked(): boolean {
    return this.entryUnlocked;
  }

  /** Segundos restantes de uso del vehículo (0 si no se está conduciendo). */
  get useTimeRemainingSeconds(): number {
    if (!this.driving) {
      return 0;
    }
    return Math.max(0, Math.ceil((this.useEndsAt - this.scene.time.now) / 1000));
  }

  /** Desbloquea la entrada al vehículo (llave recogida). */
  unlockVehicle(): void {
    if (!this.wrecked) {
      this.entryUnlocked = true;
    }
  }

  /** Bloquea la entrada al vehículo (llave consumida o tiempo agotado). */
  lockVehicle(): void {
    this.entryUnlocked = false;
  }

  /** Sprite físico del vehículo, para colisiones externas. */
  get sprite(): Phaser.Physics.Arcade.Sprite {
    return this.vehicle;
  }

  /**
   * Rumbo real de conducción en radianes. La imagen 2.5D se mantiene vertical
   * y solo se voltea, pero las armas y efectos usan este ángulo.
   */
  get headingAngle(): number {
    return this.heading;
  }

  /**
   * Velocidad actual del vehículo en píxeles por segundo. Usa `Body.speed`,
   * que conserva la magnitud previa a la separación durante una colisión.
   */
  get speed(): number {
    const body = this.vehicle.body as Phaser.Physics.Arcade.Body | null;
    return body ? body.speed : 0;
  }

  /** Indica si el nitro de Kai está activo. */
  get isNitroActive(): boolean {
    return this.scene.time.now < this.nitroUntil;
  }

  /** Integridad actual del vehículo. */
  get integrity(): number {
    return this.hp;
  }

  /** Integridad máxima del vehículo. */
  get maxIntegrity(): number {
    return VEHICLE_MAX_HP;
  }

  /** Indica si el vehículo quedó destruido. */
  get isWrecked(): boolean {
    return this.wrecked;
  }

  /** Activa el nitro: duplica la velocidad máxima y la aceleración. */
  activateNitro(durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      return;
    }

    this.nitroUntil = Math.max(this.nitroUntil, this.scene.time.now + durationMs);
  }

  /**
   * Daña el vehículo. Al llegar a 0 queda destruido, expulsa al conductor y
   * deja de poder conducirse.
   */
  takeDamage(amount: number): void {
    if (this.wrecked || !Number.isFinite(amount) || amount <= 0) {
      return;
    }

    this.hp = Math.max(0, this.hp - amount);
    this.flashHit();
    this.updateVehicleFacing();
    if (this.hp > 0) {
      soundEffects.play('vehicleCrash', 0.55);
    }

    if (this.hp <= 0) {
      this.wreck();
    }
  }

  update(delta: number): void {
    const now = this.scene.time.now;

    if (
      Phaser.Input.Keyboard.JustDown(this.keys.interact) &&
      now - this.lastToggleAt >= TOGGLE_COOLDOWN_MS
    ) {
      if (this.driving) {
        this.exitVehicle(now);
      } else {
        this.tryEnterVehicle(now);
      }
    }

    if (this.driving && this.useEndsAt > 0 && now >= this.useEndsAt) {
      this.spawnUseExpiredText();
      this.exitVehicle(now);
    } else if (this.driving) {
      this.updateDriving(delta);
      this.updateNitroTrail(delta);
    } else {
      this.nitroTrailAccumulator = 0;
    }

    // Y-sorting 2.5D y efectos de avería con poca vida.
    this.vehicle.setDepth(this.vehicle.y);
    this.updateVehicleFacing();
    this.updateDamageEffects(delta);
  }

  /**
   * Selecciona la textura direccional según el sector de 45° del rumbo
   * (`heading`) y aplica el espejado horizontal necesario. El sprite se
   * mantiene sin rotación (setRotation(0)) para que nunca quede boca abajo.
   */
  private updateVehicleFacing(): void {
    this.vehicle.setRotation(0);

    let key: string;
    let flipX: boolean;
    if (this.wrecked) {
      key = VEHICLE_WRECKED_TEXTURES[this.baseTextureKey];
      flipX = Math.cos(this.heading) < 0;
    } else if (this.hp / VEHICLE_MAX_HP <= VEHICLE_DAMAGE_RATIO) {
      key = VEHICLE_DAMAGED_TEXTURES[this.baseTextureKey];
      flipX = Math.cos(this.heading) < 0;
    } else {
      const direction = this.vehicleDirectionForAngle(this.heading);
      key = direction.key;
      flipX = direction.flipX;
    }
    if (key && this.scene.textures.exists(key) && key !== this.conditionTextureKey) {
      this.conditionTextureKey = key;
      this.vehicle.setTexture(key);
      applyVehicleSpriteSize(this.vehicle);
    }
    this.vehicle.setFlipX(flipX);
  }

  /**
   * Devuelve la vista direccional y su espejado para el ángulo dado.
   * Las vistas W y NW ya miran a la izquierda en la hoja, así que solo el
   * sector SW necesita espejar la vista SE; espejar también W/NW las
   * invertía y hacía parecer que el vehículo circulaba en reversa.
   */
  private vehicleDirectionForAngle(angle: number): {
    key: string;
    flipX: boolean;
  } {
    const normalized =
      ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const sector = Math.round(normalized / (Math.PI / 4)) % 8;
    const directions = [
      { suffix: 'DirE', flipX: false },
      { suffix: 'DirSE', flipX: false },
      { suffix: 'DirS', flipX: false },
      { suffix: 'DirSE', flipX: true },
      { suffix: 'DirW', flipX: false },
      { suffix: 'DirNW', flipX: false },
      { suffix: 'DirN', flipX: false },
      { suffix: 'DirNE', flipX: false },
    ];
    const direction = directions[sector]!;
    const base = this.baseTextureKey.replace('vehicle_', '');
    return {
      key: (VEHICLE_TEXTURE_KEYS as unknown as Record<string, string>)[
        `${base}${direction.suffix}`
      ],
      flipX: direction.flipX,
    };
  }

  /** Humo y llamas cuando la integridad del vehículo es baja. */
  private updateDamageEffects(delta: number): void {
    const ratio = this.hp / VEHICLE_MAX_HP;

    if (this.wrecked || ratio > VEHICLE_DAMAGE_RATIO) {
      this.fireAccumulator = 0;
      this.smokeAccumulator = 0;
      return;
    }

    this.fireAccumulator += delta;
    this.smokeAccumulator += delta;

    while (this.fireAccumulator >= VEHICLE_FIRE_INTERVAL_MS) {
      this.fireAccumulator -= VEHICLE_FIRE_INTERVAL_MS;
      this.spawnFire();
    }

    while (this.smokeAccumulator >= VEHICLE_SMOKE_INTERVAL_MS) {
      this.smokeAccumulator -= VEHICLE_SMOKE_INTERVAL_MS;
      this.spawnSmoke();
    }
  }

  private spawnFire(): void {
    const angle = this.heading;
    const x =
      this.vehicle.x - Math.cos(angle) * 14 + Phaser.Math.Between(-5, 5);
    const y =
      this.vehicle.y - Math.sin(angle) * 14 + Phaser.Math.Between(-5, 5);

    const flame = this.scene.add
      .image(x, y, PROP_TEXTURE_KEYS.fuego)
      .setOrigin(0.5, 0.85)
      .setDepth(this.vehicle.y + 2)
      .setScale(Phaser.Math.FloatBetween(0.5, 0.9))
      .setAlpha(0.92)
      .setRotation(Phaser.Math.FloatBetween(-0.4, 0.4))
      .setBlendMode(Phaser.BlendModes.ADD);

    this.scene.tweens.add({
      targets: flame,
      y: y - 10,
      scale: 0.2,
      alpha: 0,
      duration: 280,
      ease: 'Cubic.easeOut',
      onComplete: () => flame.destroy(),
    });
  }

  private spawnSmoke(): void {
    const angle = this.heading;
    const x =
      this.vehicle.x - Math.cos(angle) * 10 + Phaser.Math.Between(-6, 6);
    const y =
      this.vehicle.y - Math.sin(angle) * 10 + Phaser.Math.Between(-6, 6);

    const smoke = this.scene.add
      .circle(x, y, Phaser.Math.Between(4, 7), 0x64748b, 0.4)
      .setDepth(this.vehicle.y + 1);

    this.scene.tweens.add({
      targets: smoke,
      y: y - Phaser.Math.Between(18, 30),
      scale: Phaser.Math.FloatBetween(2.2, 3.2),
      alpha: 0,
      duration: Phaser.Math.Between(620, 900),
      ease: 'Cubic.easeOut',
      onComplete: () => smoke.destroy(),
    });
  }

  /** Deja una estela de fantasmas neón mientras el nitro está activo. */
  private updateNitroTrail(delta: number): void {
    if (!this.isNitroActive) {
      this.nitroTrailAccumulator = 0;
      return;
    }

    this.nitroTrailAccumulator += delta;
    while (this.nitroTrailAccumulator >= NITRO_TRAIL_INTERVAL_MS) {
      this.nitroTrailAccumulator -= NITRO_TRAIL_INTERVAL_MS;
      this.spawnNitroGhost();
    }
  }

  private spawnNitroGhost(): void {
    const ghost = this.scene.add
      .rectangle(
        this.vehicle.x,
        this.vehicle.y,
        NITRO_GHOST_WIDTH,
        NITRO_GHOST_HEIGHT,
        0x22d3ee,
        0.3,
      )
      .setRotation(this.heading)
      .setDepth(7)
      .setBlendMode(Phaser.BlendModes.ADD);

    this.scene.tweens.add({
      targets: ghost,
      alpha: 0,
      scaleX: 0.6,
      scaleY: 0.6,
      duration: NITRO_TRAIL_FADE_MS,
      ease: 'Cubic.easeOut',
      onComplete: () => ghost.destroy(),
    });
  }

  /** Destello rojo breve al recibir un impacto. */
  private flashHit(): void {
    this.vehicle.setTintFill(0xff6b6b);
    this.hitFlashTimer?.remove(false);
    this.hitFlashTimer = this.scene.time.delayedCall(
      VEHICLE_HIT_FLASH_MS,
      () => {
        if (this.vehicle.active && !this.wrecked) {
          this.vehicle.clearTint();
        }
      },
    );
  }

  /** Convierte el vehículo en un amasijo inutilizable con explosión. */
  private wreck(): void {
    if (this.wrecked) {
      return;
    }

    this.wrecked = true;
    soundEffects.play('explosion');
    this.hitFlashTimer?.remove(false);
    this.updateVehicleFacing();

    if (this.driving) {
      this.exitVehicle(this.scene.time.now);
    }

    const body = this.vehicle.body as Phaser.Physics.Arcade.Body | null;
    if (body) {
      body.stop();
      body.enable = false;
    }

    this.vehicle.setTint(0x475569).setAlpha(0.55);

    const blast = this.scene.add
      .circle(this.vehicle.x, this.vehicle.y, 12, 0xff8a3d, 0.85)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(15);
    this.scene.tweens.add({
      targets: blast,
      scale: 5,
      alpha: 0,
      duration: 520,
      ease: 'Cubic.easeOut',
      onComplete: () => blast.destroy(),
    });
  }

  /**
   * Fuerza la entrada al blindado (p. ej. al recoger la llave del vehículo),
   * sin requerir proximidad. Devuelve true si el jugador ya está conduciendo.
   */
  enterVehicleFromPickup(): boolean {
    if (this.driving || this.wrecked) {
      return false;
    }
    this.unlockVehicle();
    this.tryEnterVehicle(this.scene.time.now, true);
    if (!this.driving) {
      this.lockVehicle();
    }
    return this.driving;
  }

  private tryEnterVehicle(now: number, ignoreDistance = false): void {
    if (this.wrecked) {
      return;
    }

    // La entrada normal exige la llave recogida; la recompensa la concede
    // y entra directamente con ignoreDistance.
    if (!ignoreDistance && !this.entryUnlocked) {
      return;
    }

    const playerBody = this.player.body as Phaser.Physics.Arcade.Body | null;
    if (!playerBody || !playerBody.enable || !this.player.visible) {
      return;
    }

    const distance = Phaser.Math.Distance.Between(
      this.player.x,
      this.player.y,
      this.vehicle.x,
      this.vehicle.y,
    );

    if (!ignoreDistance && distance > ENTER_DISTANCE) {
      return;
    }

    this.driving = true;
    soundEffects.play('vehicleEnter');
    this.lastToggleAt = now;
    this.useEndsAt = now + Phaser.Math.Between(25000, 45000);
    this.vehicle.setImmovable(false);

    this.player.setControlsEnabled(false);
    this.player.setVisible(false);
    playerBody.stop();
    playerBody.enable = false;

    this.scene.cameras.main.startFollow(this.vehicle, true, 0.12, 0.12);
  }

  private exitVehicle(now: number): void {
    const bounds = this.scene.physics.world.bounds;
    const exitAngle = this.heading + Math.PI / 2;
    const exitX = Phaser.Math.Clamp(
      this.vehicle.x + Math.cos(exitAngle) * EXIT_OFFSET,
      bounds.left + 18,
      bounds.right - 18,
    );
    const exitY = Phaser.Math.Clamp(
      this.vehicle.y + Math.sin(exitAngle) * EXIT_OFFSET,
      bounds.top + 18,
      bounds.bottom - 18,
    );

    const playerBody = this.player.body as Phaser.Physics.Arcade.Body | null;
    const vehicleBody = this.vehicle.body as Phaser.Physics.Arcade.Body;

    this.driving = false;
    this.entryUnlocked = false;
    this.useEndsAt = 0;
    this.lastToggleAt = now;
    this.vehicle.setImmovable(true);

    vehicleBody.stop();
    vehicleBody.setAcceleration(0, 0);

    if (playerBody) {
      playerBody.enable = true;
      playerBody.reset(exitX, exitY);
    } else {
      this.player.setPosition(exitX, exitY);
    }

    this.player.setVisible(true);
    this.player.setControlsEnabled(true);
    soundEffects.play('vehicleExit');

    this.scene.cameras.main.startFollow(this.player, true, 0.1, 0.1);
  }

  /** Aviso flotante cuando se agota el tiempo de uso del blindado. */
  private spawnUseExpiredText(): void {
    const text = this.scene.add
      .text(this.vehicle.x, this.vehicle.y - 42, 'TIEMPO AGOTADO', {
        fontFamily: 'monospace',
        fontSize: '13px',
        color: '#ef4444',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(this.vehicle.y + 30)
      .setShadow(0, 1, '#000000', 3, true, true);

    this.scene.tweens.add({
      targets: text,
      y: text.y - 24,
      alpha: 0,
      duration: 1100,
      ease: 'Cubic.easeOut',
      onComplete: () => text.destroy(),
    });
  }

  private updateDriving(delta: number): void {
    const body = this.vehicle.body as Phaser.Physics.Arcade.Body;
    const deltaSeconds = Math.min(delta / 1000, MAX_DELTA_SECONDS);

    const nitroBoost = this.isNitroActive ? NITRO_MULTIPLIER : 1;
    const maxSpeed = MAX_FORWARD_SPEED * nitroBoost;

    body.setMaxVelocity(maxSpeed, maxSpeed);

    // Dirección directa desde las teclas (mismo mapeo que los runners):
    // dx = derecha - izquierda, dy = abajo - arriba.
    const right = this.keys.right.isDown ? 1 : 0;
    const left = this.keys.left.isDown ? 1 : 0;
    const up = this.keys.up.isDown ? 1 : 0;
    const down = this.keys.down.isDown ? 1 : 0;
    const dx = right - left;
    const dy = down - up;

    if (dx === 0 && dy === 0) {
      // Sin dirección de teclas: derrape la velocidad actual.
      const newForwardX = Math.cos(this.heading);
      const newForwardY = Math.sin(this.heading);
      const rightX = -newForwardY;
      const rightY = newForwardX;

      let forward = body.velocity.x * newForwardX + body.velocity.y * newForwardY;
      let lateral = body.velocity.x * rightX + body.velocity.y * rightY;

      forward = Phaser.Math.Clamp(
        forward,
        -MAX_REVERSE_SPEED,
        maxSpeed,
      );
      lateral *= Math.exp(-LATERAL_GRIP * deltaSeconds);

      body.setVelocity(
        newForwardX * forward + rightX * lateral,
        newForwardY * forward + rightY * lateral,
      );
    } else {
      const len = Math.hypot(dx, dy);
      const dirX = dx / len;
      const dirY = dy / len;
      // Fijar heading en la dirección de las teclas para que el sprite
      // direccional (sectores de 45°) coincida con el movimiento al
      // instante (setRotation(0) se mantiene, solo se voltea con flipX).
      this.heading = Math.atan2(dy, dx);
      // Velocidad máxima en esa dirección (sin derrape que frene el giro).
      body.setVelocity(dirX * maxSpeed, dirY * maxSpeed);
    }
  }
}
