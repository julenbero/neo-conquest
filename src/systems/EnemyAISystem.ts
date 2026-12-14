import Phaser from 'phaser';
import { PlayerController } from './PlayerController';
import { applyEnemySpriteSize } from './TextureSizing';
import { VehicleSystem } from './VehicleSystem';
import {
  ENEMY_TEXTURES,
  MUZZLE_FLASH_TEXTURE_KEY,
  enemyAnimationKey,
  type EnemyKind,
} from './TextureGenerator';
import { COMBAT_DAMAGE_EVENT } from '../types/combat';
import { soundEffects } from './SoundEffectSystem';

/** Texturas y medidas de los enemigos. */
const ENEMY_BULLET_TEXTURE_KEY = 'enemy-bullet';
const ENEMY_MAX_HP = 100;
const ENEMY_BAR_HEIGHT = 4;
const ENEMY_BAR_GAP = 8;
const ENEMY_HIT_FLASH_MS = 80;
/** Las barras de vida quedan siempre por encima del mundo con Y-sorting. */
const ENEMY_BAR_DEPTH = 14000;

interface EnemyDefinition {
  maxHp: number;
  barWidth: number;
}

const ENEMY_DEFINITIONS: Readonly<Record<string, EnemyDefinition>> = {
  enemy_grunt: { maxHp: ENEMY_MAX_HP, barWidth: 32 },
  enemy_heavy: { maxHp: ENEMY_MAX_HP * 2, barWidth: 40 },
};

const DEFAULT_ENEMY_DEFINITION: EnemyDefinition = {
  maxHp: ENEMY_MAX_HP,
  barWidth: 32,
};

/** IA: detección, patrulla y combate. */
const ENEMY_DETECTION_RADIUS = 420;
const ENEMY_PATROL_SPEED = 52;
const ENEMY_CHASE_SPEED = 105;
const ENEMY_PATROL_ACCELERATION = 180;
const ENEMY_CHASE_ACCELERATION = 320;
const ENEMY_MIN_DISTANCE = 170;
const ENEMY_MAX_ENGAGE_DISTANCE = 310;
const ENEMY_FIRE_INTERVAL_MS = 1000;
const ENEMY_STUN_MS = 700;

/** Proyectiles enemigos. */
const ENEMY_BULLET_SPEED = 340;
const ENEMY_BULLET_DAMAGE = 8;
const ENEMY_BULLET_LIFETIME_MS = 2600;
const ENEMY_BULLET_POOL_SIZE = 60;
const ENEMY_BULLET_SIZE = 8;

/** Umbrales de daño por atropello con el vehículo. */
const RAM_MIN_SPEED = 150;
const RAM_INSTANT_SPEED = 320;
const RAM_DAMAGE_PER_SPEED = 0.5;
const RAM_COOLDOWN_MS = 250;

/** Puntos de aparición en intersecciones; se usan los primeros según el despliegue. */
const SPAWN_POINTS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 800, y: 400 },
  { x: 400, y: 1200 },
  { x: 1200, y: 800 },
  { x: 1200, y: 1600 },
  { x: 1600, y: 400 },
  { x: 2000, y: 1200 },
  { x: 1600, y: 800 },
  { x: 800, y: 1600 },
  { x: 2000, y: 800 },
  { x: 400, y: 2000 },
  { x: 1200, y: 2000 },
  { x: 2000, y: 2000 },
];

type EnemyState = 'PATROL' | 'CHASE';

type ArcadeCollisionTarget =
  | Phaser.Types.Physics.Arcade.GameObjectWithBody
  | Phaser.Physics.Arcade.Body
  | Phaser.Physics.Arcade.StaticBody
  | Phaser.Tilemaps.Tile;

/**
 * Enemigo de calle: patrulla su intersección y persigue al jugador cuando lo
 * detecta. Lleva su propia barra de vida y muere al quedarse sin HP.
 */
class Enemy extends Phaser.Physics.Arcade.Sprite {
  readonly maxHp: number;
  hp: number;
  state: EnemyState = 'PATROL';
  readonly wanderTarget = new Phaser.Math.Vector2();
  wanderDeadline = 0;
  blockedSince = 0;
  readonly kind: EnemyKind;
  readonly walkAnimationKey: string;
  readonly fireAnimationKey: string;
  readonly velocity = new Phaser.Math.Vector2();
  fireAnimUntil = 0;
  lastShotAt = -Infinity;
  lastRamAt = -Infinity;
  stunUntil = 0;

  private readonly barBack: Phaser.GameObjects.Rectangle;
  private readonly barFill: Phaser.GameObjects.Rectangle;
  private readonly barWidth: number;
  private barOffset: number;
  private flashTimer?: Phaser.Time.TimerEvent;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    textureKey: string,
  ) {
    super(scene, x, y, textureKey);
    scene.add.existing(this);
    scene.physics.add.existing(this);

    const definition =
      ENEMY_DEFINITIONS[textureKey] ?? DEFAULT_ENEMY_DEFINITION;
    this.maxHp = definition.maxHp;
    this.hp = definition.maxHp;
    this.barWidth = definition.barWidth;

    this.kind = textureKey === ENEMY_TEXTURES[1] ? 'heavy' : 'grunt';
    this.walkAnimationKey = enemyAnimationKey(this.kind, 'walk');
    this.fireAnimationKey = enemyAnimationKey(this.kind, 'fire');

    this.setDepth(y);
    this.setCollideWorldBounds(true);
    this.setBounce(0.05);
    const visibleHeight = applyEnemySpriteSize(this, textureKey);
    this.on(
      Phaser.Animations.Events.ANIMATION_UPDATE,
      (_animation: Phaser.Animations.Animation, frame: Phaser.Animations.AnimationFrame) => {
        const frameKey = frame.frame.texture.key;
        if (this.scene.textures.exists(frameKey)) {
          this.barOffset =
            applyEnemySpriteSize(this, frameKey) / 2 + ENEMY_BAR_GAP;
        }
      },
    );
    if (scene.anims.exists(this.walkAnimationKey)) {
      this.play(this.walkAnimationKey, true);
    }

    // La barra queda centrada justo por encima de la silueta visible.
    this.barOffset = visibleHeight / 2 + ENEMY_BAR_GAP;

    this.wanderTarget.set(x, y);

    this.barBack = scene.add
      .rectangle(
        x,
        y - this.barOffset,
        this.barWidth,
        ENEMY_BAR_HEIGHT,
        0x0b0f19,
        0.92,
      )
      .setStrokeStyle(1, 0x64748b, 0.9)
      .setDepth(ENEMY_BAR_DEPTH);

    this.barFill = scene.add
      .rectangle(
        x - this.barWidth / 2 + 1,
        y - this.barOffset,
        this.barWidth - 2,
        ENEMY_BAR_HEIGHT - 2,
        0x22c55e,
        1,
      )
      .setOrigin(0, 0.5)
      .setDepth(ENEMY_BAR_DEPTH + 1);
  }

  get isAlive(): boolean {
    return this.active && this.hp > 0;
  }

  /** Mantiene la barra de vida pegada al enemigo. */
  updateBars(): void {
    this.barBack.setPosition(this.x, this.y - this.barOffset);
    this.barFill.setPosition(
      this.x - this.barWidth / 2 + 1,
      this.y - this.barOffset,
    );
  }

  /** Reproduce la animación de disparo durante unos instantes. */
  playFireAnimation(now: number): void {
    this.fireAnimUntil = now + 380;
    if (this.scene.anims.exists(this.fireAnimationKey)) {
      this.play(this.fireAnimationKey, true);
    }
  }

  /** Mantiene caminata/disparo y sincroniza la cadencia con la velocidad. */
  updateAnimationState(now: number): void {
    const desiredKey =
      now < this.fireAnimUntil && this.scene.anims.exists(this.fireAnimationKey)
        ? this.fireAnimationKey
        : this.walkAnimationKey;
    if (this.scene.anims.exists(desiredKey)) {
      if (this.anims.currentAnim?.key !== desiredKey) {
        this.play(desiredKey, true);
      } else if (!this.anims.isPlaying) {
        this.anims.resume();
      }
      const speed = this.velocity.length();
      this.anims.timeScale = Phaser.Math.Clamp(speed / 55, 0.65, 1.9);
      if (speed < 3) {
        this.anims.pause();
      }
    }
  }

  /** Aplica daño y devuelve true si el enemigo ha sido destruido. */
  applyDamage(amount: number): boolean {
    if (!this.isAlive || !Number.isFinite(amount) || amount <= 0) {
      return false;
    }

    this.hp = Math.max(0, this.hp - amount);
    const ratio = this.hp / this.maxHp;

    this.barFill.setScale(ratio, 1);
    this.barFill.setFillStyle(
      ratio > 0.5 ? 0x22c55e : ratio > 0.25 ? 0xf59e0b : 0xef4444,
    );
    this.flash(0xffffff, ENEMY_HIT_FLASH_MS);

    if (this.hp <= 0) {
      this.destroyEnemy();
      return true;
    }

    return false;
  }

  /** Aturde al enemigo con tinte púrpura durante `durationMs`. */
  stun(durationMs: number): void {
    if (!this.isAlive) {
      return;
    }

    this.stunUntil = Math.max(this.stunUntil, this.scene.time.now + durationMs);
    this.flash(0xa855f7, durationMs);
  }

  private flash(color: number, durationMs: number): void {
    this.flashTimer?.remove(false);
    this.setTintFill(color);

    this.flashTimer = this.scene.time.delayedCall(durationMs, () => {
      if (this.active) {
        this.clearTint();
      }
    });
  }

  private destroyEnemy(): void {
    if (!this.active) {
      return;
    }

    this.setVelocity(0, 0);

    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (body) {
      body.stop();
      body.enable = false;
    }

    this.setActive(false);
    this.setVisible(false);
    this.barBack.destroy();
    this.barFill.destroy();

    // Se elimina al final del frame para no romper la iteración de colisiones.
    this.scene.time.delayedCall(0, () => this.destroy());
  }
}

/**
 * EnemyAISystem
 *
 * Gestiona los enemigos de calle: máquina de estados PATROL/CHASE, pool de
 * proyectiles rojos, daño al jugador o al vehículo y compatibilidad con el
 * atropello y el EMP de Val.
 */
export class EnemyAISystem {
  private readonly scene: Phaser.Scene;
  private readonly player: PlayerController;
  private readonly vehicleSystem: VehicleSystem;
  private readonly buildings: Phaser.Physics.Arcade.StaticGroup;
  private readonly findOpenPosition?: (
    preferred: { x: number; y: number },
    margin: number,
  ) => { x: number; y: number };
  private readonly getSlowZones?: () => ReadonlyArray<{
    x: number;
    y: number;
    radius: number;
    factor: number;
  }>;
  private readonly enemies: Phaser.Physics.Arcade.Group;
  private readonly bullets: Phaser.Physics.Arcade.Group;
  private readonly initialEnemyCount: number;

  constructor(
    scene: Phaser.Scene,
    player: PlayerController,
    vehicleSystem: VehicleSystem,
    buildings: Phaser.Physics.Arcade.StaticGroup,
    enemyCount = SPAWN_POINTS.length,
    findOpenPosition?: (
      preferred: { x: number; y: number },
      margin: number,
    ) => { x: number; y: number },
    getSlowZones?: () => ReadonlyArray<{
      x: number;
      y: number;
      radius: number;
      factor: number;
    }>,
  ) {
    this.scene = scene;
    this.player = player;
    this.vehicleSystem = vehicleSystem;
    this.buildings = buildings;
    this.findOpenPosition = findOpenPosition;
    this.getSlowZones = getSlowZones;

    EnemyAISystem.ensureBulletTexture(scene);

    this.enemies = scene.physics.add.group();
    this.bullets = scene.physics.add.group({
      classType: Phaser.Physics.Arcade.Image,
      maxSize: ENEMY_BULLET_POOL_SIZE,
      allowGravity: false,
    });

    const total = Phaser.Math.Clamp(
      Math.round(enemyCount),
      1,
      SPAWN_POINTS.length,
    );
    this.initialEnemyCount = total;

    for (let index = 0; index < total; index += 1) {
      const spawn = SPAWN_POINTS[index]!;
      const textureKey = ENEMY_TEXTURES[index % ENEMY_TEXTURES.length]!;
      const enemy = new Enemy(scene, spawn.x, spawn.y, textureKey);
      this.assignWanderTarget(enemy, scene.time.now);
      this.enemies.add(enemy);
    }

    scene.physics.add.collider(this.enemies, buildings);
    scene.physics.add.collider(this.player, this.enemies);

    // Atropello: overlap para no frenar el vehículo al impactar.
    scene.physics.add.overlap(
      this.vehicleSystem.sprite,
      this.enemies,
      (...targets) => {
        const enemy = this.resolveEnemy(...targets);
        if (enemy) {
          this.handleVehicleRam(enemy);
        }
      },
      () => !this.vehicleSystem.isWrecked,
    );

    // Balas enemigas: desaparecen contra edificios y dañan jugador o vehículo.
    scene.physics.add.collider(
      this.bullets,
      buildings,
      (...targets) => {
        const bullet = this.resolveBullet(...targets);
        if (bullet) {
          this.despawnBullet(bullet);
        }
      },
      (...targets) => this.canBulletCollide(...targets),
    );

    scene.physics.add.overlap(
      this.bullets,
      this.player,
      (...targets) => {
        const bullet = this.resolveBullet(...targets);
        if (!bullet) {
          return;
        }

        this.despawnBullet(bullet);

        if (!this.vehicleSystem.isDriving) {
          this.player.takeDamage(ENEMY_BULLET_DAMAGE);
          this.emitDamage(
            this.player.x,
            this.player.y,
            ENEMY_BULLET_DAMAGE,
            false,
          );
          scene.cameras.main.shake(60, 0.002);
        }
      },
      (...targets) => this.canBulletCollide(...targets),
    );

    scene.physics.add.overlap(
      this.bullets,
      this.vehicleSystem.sprite,
      (...targets) => {
        const bullet = this.resolveBullet(...targets);
        if (!bullet) {
          return;
        }

        this.despawnBullet(bullet);

        if (this.vehicleSystem.isDriving) {
          this.vehicleSystem.takeDamage(ENEMY_BULLET_DAMAGE);
          this.emitDamage(
            this.vehicleSystem.sprite.x,
            this.vehicleSystem.sprite.y,
            ENEMY_BULLET_DAMAGE,
            false,
          );
        }
      },
      (...targets) => this.canBulletCollide(...targets),
    );
  }

  /** Grupo de enemigos, para registrar las balas del jugador contra ellos. */
  get enemyGroup(): Phaser.Physics.Arcade.Group {
    return this.enemies;
  }

  /** Enemigos vivos que quedan en el sector. */
  get remaining(): number {
    return this.enemies.countActive(true);
  }

  /** Enemigos desplegados al inicio, para el medidor de Heat. */
  get initial(): number {
    return this.initialEnemyCount;
  }

  /** Sincroniza la profundidad Y-sorting con la posición final del frame. */
  syncDepths(): void {
    for (const child of this.enemies.getChildren()) {
      const enemy = child as Enemy;
      if (enemy.active) {
        enemy.setDepth(enemy.y);
      }
    }
  }

  /** Aplica daño de una bala del jugador a un enemigo del grupo. */
  applyBulletDamage(
    target: Phaser.GameObjects.GameObject,
    amount: number,
    crit = false,
  ): void {
    if (!(target instanceof Enemy)) {
      return;
    }

    this.emitDamage(target.x, target.y, amount, crit);

    if (target.applyDamage(amount)) {
      this.spawnDeathEffect(target.x, target.y);
    }
  }

  /** Pulso EMP de Val: daña y aturde enemigos y borra sus balas cercanas. */
  applyEmpPulse(
    x: number,
    y: number,
    radius: number,
    damage: number,
  ): void {
    for (const child of this.enemies.getChildren()) {
      const enemy = child as Enemy;
      if (
        !enemy.isAlive ||
        Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y) > radius
      ) {
        continue;
      }

      enemy.stun(ENEMY_STUN_MS);
      this.emitDamage(enemy.x, enemy.y, damage, false);

      if (enemy.applyDamage(damage)) {
        this.spawnDeathEffect(enemy.x, enemy.y);
      }
    }

    for (const child of this.bullets.getChildren()) {
      const bullet = child as Phaser.Physics.Arcade.Image;
      if (
        bullet.active &&
        Phaser.Math.Distance.Between(x, y, bullet.x, bullet.y) <= radius
      ) {
        this.despawnBullet(bullet);
      }
    }
  }

  /** Actualiza la IA de cada enemigo y recicla proyectiles. */
  update(delta = 16.7): void {
    const now = this.scene.time.now;
    const target = this.vehicleSystem.isDriving
      ? this.vehicleSystem.sprite
      : this.player;

    for (const child of this.enemies.getChildren()) {
      const enemy = child as Enemy;
      if (!enemy.isAlive) {
        continue;
      }

      enemy.updateBars();

      if (now < enemy.stunUntil) {
        enemy.velocity.set(0, 0);
        enemy.setVelocity(0, 0);
        enemy.anims.pause();
        enemy.setDepth(enemy.y);
        continue;
      }

      const distance = Phaser.Math.Distance.Between(
        enemy.x,
        enemy.y,
        target.x,
        target.y,
      );
      const previousState = enemy.state;
      enemy.state = distance <= ENEMY_DETECTION_RADIUS ? 'CHASE' : 'PATROL';
      if (previousState === 'CHASE' && enemy.state === 'PATROL') {
        // Al perder al jugador no vuelve a su spawn: sigue explorando
        // el distrito desde su posición actual.
        this.assignWanderTarget(enemy, now);
      }

      if (enemy.state === 'CHASE') {
        this.updateChase(enemy, target, distance, now, delta);
      } else {
        this.updatePatrol(enemy, delta, now);
      }
      enemy.updateAnimationState(now);

      // Y-sorting 2.5D tras mover al enemigo en este frame.
      enemy.setDepth(enemy.y);
    }

    this.recycleBullets();
  }

  private updateChase(
    enemy: Enemy,
    target: Phaser.Physics.Arcade.Sprite,
    distance: number,
    now: number,
    delta: number,
  ): void {
    const angle = Phaser.Math.Angle.Between(
      enemy.x,
      enemy.y,
      target.x,
      target.y,
    );

    let desiredX = 0;
    let desiredY = 0;
    if (distance > ENEMY_MAX_ENGAGE_DISTANCE) {
      desiredX = Math.cos(angle) * ENEMY_CHASE_SPEED;
      desiredY = Math.sin(angle) * ENEMY_CHASE_SPEED;
    } else if (distance < ENEMY_MIN_DISTANCE) {
      desiredX = -Math.cos(angle) * ENEMY_CHASE_SPEED * 0.8;
      desiredY = -Math.sin(angle) * ENEMY_CHASE_SPEED * 0.8;
    } else {
      // Mantiene la distancia orbitando lateralmente.
      const strafe = Math.sin(now / 600 + enemy.x + enemy.y) >= 0 ? 1 : -1;
      desiredX = -Math.sin(angle) * ENEMY_CHASE_SPEED * 0.45 * strafe;
      desiredY = Math.cos(angle) * ENEMY_CHASE_SPEED * 0.45 * strafe;
    }

    this.setSmoothedVelocity(
      enemy,
      desiredX,
      desiredY,
      ENEMY_CHASE_ACCELERATION,
      delta,
    );

    if (distance <= ENEMY_DETECTION_RADIUS) {
      this.tryFire(enemy, target, now);
    }
  }

  private isPointInsideBuilding(x: number, y: number, margin: number): boolean {
    for (const child of this.buildings.getChildren()) {
      const building = child as Phaser.GameObjects.Rectangle;
      if (
        x >= building.x - building.width / 2 - margin &&
        x <= building.x + building.width / 2 + margin &&
        y >= building.y - building.height / 2 - margin &&
        y <= building.y + building.height / 2 + margin
      ) {
        return true;
      }
    }
    return false;
  }

  /** Asigna una nueva meta de merodeo en una zona abierta del distrito. */
  private assignWanderTarget(enemy: Enemy, now: number): void {
    let fallback = { x: enemy.x, y: enemy.y };

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const preferred = {
        x: Phaser.Math.Between(90, 2310),
        y: Phaser.Math.Between(90, 2310),
      };
      const candidate = this.findOpenPosition
        ? this.findOpenPosition(preferred, 34)
        : preferred;
      fallback = candidate;

      if (!this.findOpenPosition && this.isPointInsideBuilding(candidate.x, candidate.y, 24)) {
        continue;
      }
      if (
        Phaser.Math.Distance.Between(
          candidate.x,
          candidate.y,
          enemy.x,
          enemy.y,
        ) < 180
      ) {
        continue;
      }

      enemy.wanderTarget.set(candidate.x, candidate.y);
      enemy.wanderDeadline = now + Phaser.Math.Between(6000, 10000);
      enemy.blockedSince = 0;
      return;
    }

    enemy.wanderTarget.set(fallback.x, fallback.y);
    enemy.wanderDeadline = now + 6000;
    enemy.blockedSince = 0;
  }

  private updatePatrol(enemy: Enemy, delta: number, now: number): void {
    const body = enemy.body as Phaser.Physics.Arcade.Body | null;
    const blocked =
      body !== null &&
      (body.blocked.left ||
        body.blocked.right ||
        body.blocked.up ||
        body.blocked.down);

    if (blocked) {
      if (enemy.blockedSince === 0) {
        enemy.blockedSince = now;
      } else if (now - enemy.blockedSince > 650) {
        this.assignWanderTarget(enemy, now);
      }
    } else {
      enemy.blockedSince = 0;
    }

    const reached =
      Phaser.Math.Distance.Between(
        enemy.x,
        enemy.y,
        enemy.wanderTarget.x,
        enemy.wanderTarget.y,
      ) < 18;
    if (reached || now >= enemy.wanderDeadline) {
      this.assignWanderTarget(enemy, now);
    }

    const angle = Phaser.Math.Angle.Between(
      enemy.x,
      enemy.y,
      enemy.wanderTarget.x,
      enemy.wanderTarget.y,
    );

    this.setSmoothedVelocity(
      enemy,
      Math.cos(angle) * ENEMY_PATROL_SPEED,
      Math.sin(angle) * ENEMY_PATROL_SPEED,
      ENEMY_PATROL_ACCELERATION,
      delta,
    );
  }

  /**
   * Acelera suavemente hacia la velocidad deseada y orienta el sprite en
   * 2.5D con flipX según la velocidad real del cuerpo (nunca rota 360°).
   */
  private setSmoothedVelocity(
    enemy: Enemy,
    desiredX: number,
    desiredY: number,
    acceleration: number,
    delta: number,
  ): void {
    const maxDelta = acceleration * Math.min(delta / 1000, 0.05);
    let deltaX = desiredX - enemy.velocity.x;
    let deltaY = desiredY - enemy.velocity.y;
    const deltaLength = Math.hypot(deltaX, deltaY);
    if (deltaLength > maxDelta && deltaLength > 0.001) {
      const scale = maxDelta / deltaLength;
      deltaX *= scale;
      deltaY *= scale;
    }
    enemy.velocity.x += deltaX;
    enemy.velocity.y += deltaY;

    let slowFactor = 1;
    for (const zone of this.getSlowZones?.() ?? []) {
      if (
        Phaser.Math.Distance.Between(enemy.x, enemy.y, zone.x, zone.y) <=
        zone.radius
      ) {
        slowFactor = Math.min(slowFactor, Phaser.Math.Clamp(zone.factor, 0.1, 1));
      }
    }
    enemy.setVelocity(enemy.velocity.x * slowFactor, enemy.velocity.y * slowFactor);
    enemy.setRotation(0);
    const bodyVelocityX =
      (enemy.body as Phaser.Physics.Arcade.Body | null)?.velocity.x ??
      enemy.velocity.x;
    enemy.setFlipX(
      Math.abs(bodyVelocityX) > 2 ? bodyVelocityX < 0 : desiredX < 0,
    );
  }

  private tryFire(
    enemy: Enemy,
    target: Phaser.Physics.Arcade.Sprite,
    now: number,
  ): void {
    if (now - enemy.lastShotAt < ENEMY_FIRE_INTERVAL_MS) {
      return;
    }

    enemy.lastShotAt = now;

    const angle =
      Phaser.Math.Angle.Between(enemy.x, enemy.y, target.x, target.y) +
      Phaser.Math.FloatBetween(-0.05, 0.05);
    const muzzleX = enemy.x + Math.cos(angle) * 18;
    const muzzleY = enemy.y + Math.sin(angle) * 18;

    const bullet = this.bullets.get(
      muzzleX,
      muzzleY,
      ENEMY_BULLET_TEXTURE_KEY,
    ) as Phaser.Physics.Arcade.Image | null;

    if (!bullet) {
      return;
    }

    bullet.enableBody(true, muzzleX, muzzleY, true, true);
    bullet.setActive(true).setVisible(true);

    const body = bullet.body as Phaser.Physics.Arcade.Body | null;
    if (!body) {
      this.despawnBullet(bullet);
      return;
    }

    body.enable = true;
    body.reset(muzzleX, muzzleY);
    body.setAllowGravity(false);
    body.setSize(ENEMY_BULLET_SIZE, ENEMY_BULLET_SIZE, true);
    body.setVelocity(
      Math.cos(angle) * ENEMY_BULLET_SPEED,
      Math.sin(angle) * ENEMY_BULLET_SPEED,
    );

    bullet
      .setRotation(angle)
      .setDepth(12)
      .setBlendMode(Phaser.BlendModes.ADD);
    bullet.setData('expireAt', now + ENEMY_BULLET_LIFETIME_MS);

    this.spawnMuzzleFlash(muzzleX, muzzleY, angle);
    const distanceToTarget = Phaser.Math.Distance.Between(
      enemy.x,
      enemy.y,
      target.x,
      target.y,
    );
    soundEffects.play(
      'enemyShoot',
      Phaser.Math.Clamp(1 - distanceToTarget / 900, 0.18, 1),
    );
    enemy.playFireAnimation(now);
  }

  /** Destello rojizo en la boca del rifle enemigo. */
  private spawnMuzzleFlash(x: number, y: number, angle: number): void {
    const flash = this.scene.add
      .image(x, y, MUZZLE_FLASH_TEXTURE_KEY)
      .setRotation(angle)
      .setTint(0xff8a3d)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(y + 2)
      .setScale(0.7);

    this.scene.tweens.add({
      targets: flash,
      alpha: 0,
      scale: 1.2,
      duration: 90,
      ease: 'Quad.easeOut',
      onComplete: () => flash.destroy(),
    });
  }

  /** Atropello: daña según la velocidad, sin importar el lado del impacto. */
  private handleVehicleRam(enemy: Enemy): void {
    const speed = this.vehicleSystem.speed;
    const now = this.scene.time.now;

    if (
      speed <= RAM_MIN_SPEED ||
      !enemy.isAlive ||
      now - enemy.lastRamAt < RAM_COOLDOWN_MS
    ) {
      return;
    }

    enemy.lastRamAt = now;

    const damage =
      speed >= RAM_INSTANT_SPEED
        ? enemy.hp
        : Math.max(1, Math.round(speed * RAM_DAMAGE_PER_SPEED));

    this.emitDamage(enemy.x, enemy.y, damage, speed >= RAM_INSTANT_SPEED);

    if (enemy.applyDamage(damage)) {
      this.spawnDeathEffect(enemy.x, enemy.y);
    }
  }

  /** Solicita a la escena un número flotante de daño. */
  private emitDamage(
    x: number,
    y: number,
    amount: number,
    crit: boolean,
  ): void {
    this.scene.events.emit(COMBAT_DAMAGE_EVENT, {
      x,
      y,
      amount,
      crit,
    });
  }

  private recycleBullets(): void {
    const now = this.scene.time.now;
    const bounds = this.scene.physics.world.bounds;

    for (const child of this.bullets.getChildren()) {
      const bullet = child as Phaser.Physics.Arcade.Image;
      if (!bullet.active) {
        continue;
      }

      const expireAt = bullet.getData('expireAt') as number | undefined;
      const outsideWorld =
        bullet.x < bounds.left ||
        bullet.x > bounds.right ||
        bullet.y < bounds.top ||
        bullet.y > bounds.bottom;

      if (outsideWorld || (expireAt !== undefined && now >= expireAt)) {
        this.despawnBullet(bullet);
      }
    }
  }

  private despawnBullet(bullet: Phaser.Physics.Arcade.Image): void {
    const body = bullet.body as Phaser.Physics.Arcade.Body | null;

    if (body) {
      body.stop();
      body.setVelocity(0, 0);
    }

    bullet.setPosition(-1000, -1000);
    bullet.setActive(false);
    bullet.setVisible(false);

    if (body) {
      body.enable = false;
    }
  }

  private canBulletCollide(...targets: ArcadeCollisionTarget[]): boolean {
    const bullet = this.resolveBullet(...targets);
    if (!bullet) {
      return false;
    }

    const body = bullet.body as Phaser.Physics.Arcade.Body | null;
    return bullet.active && body !== null && body.enable;
  }

  private resolveBullet(
    ...targets: ArcadeCollisionTarget[]
  ): Phaser.Physics.Arcade.Image | null {
    for (const target of targets) {
      const gameObject = this.unwrapCollisionTarget(target);
      if (gameObject && this.bullets.contains(gameObject)) {
        return gameObject as Phaser.Physics.Arcade.Image;
      }
    }

    return null;
  }

  private resolveEnemy(...targets: ArcadeCollisionTarget[]): Enemy | null {
    for (const target of targets) {
      const gameObject = this.unwrapCollisionTarget(target);
      if (gameObject instanceof Enemy) {
        return gameObject;
      }
    }

    return null;
  }

  private unwrapCollisionTarget(
    target: ArcadeCollisionTarget,
  ): Phaser.GameObjects.GameObject | null {
    const gameObject =
      target instanceof Phaser.Physics.Arcade.Body ||
      target instanceof Phaser.Physics.Arcade.StaticBody
        ? target.gameObject
        : target;

    return gameObject instanceof Phaser.GameObjects.GameObject
      ? gameObject
      : null;
  }

  private spawnDeathEffect(x: number, y: number): void {
    soundEffects.play('explosion', 0.5);
    const ring = this.scene.add
      .circle(x, y, 16, 0xff8a3d, 0)
      .setStrokeStyle(3, 0xff8a3d, 0.9)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(15)
      .setScale(0.4);

    this.scene.tweens.add({
      targets: ring,
      scale: 2.2,
      alpha: 0,
      duration: 380,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  /** Genera la textura circular del proyectil enemigo rojo. */
  private static ensureBulletTexture(scene: Phaser.Scene): void {
    if (scene.textures.exists(ENEMY_BULLET_TEXTURE_KEY)) {
      return;
    }

    const graphics = scene.make.graphics({ x: 0, y: 0 }, false);

    graphics.fillStyle(0xff3b30, 0.35);
    graphics.fillCircle(4, 4, 4);
    graphics.fillStyle(0xff8a3d, 1);
    graphics.fillCircle(4, 4, 2.5);
    graphics.fillStyle(0xffe4c4, 1);
    graphics.fillCircle(4, 4, 1);

    graphics.generateTexture(
      ENEMY_BULLET_TEXTURE_KEY,
      ENEMY_BULLET_SIZE,
      ENEMY_BULLET_SIZE,
    );
    graphics.destroy();
  }
}
