import Phaser from 'phaser';
import type { PlayerController } from './PlayerController';
import squadData from '../data/squad.json';
import { MUZZLE_FLASH_TEXTURE_KEY } from './TextureGenerator';
import { soundEffects } from './SoundEffectSystem';
import {
  PLAYER_FIRED_EVENT,
  type WeaponConfig,
  type WeaponState,
} from '../types/combat';

const BULLET_TEXTURE_KEY = 'bullet-neon';
const BULLET_WIDTH = 10;
const BULLET_HEIGHT = 4;
const BULLET_POOL_SIZE = 80;

/**
 * Los valores de `projectileSpeed` de squad.json están expresados en unidades
 * de diseño (1 unidad ≈ 10 px). Se convierten a píxeles por segundo para Arcade.
 */
const PROJECTILE_SPEED_SCALE = 10;

/** Distancia desde el centro del jugador hasta la boca del arma. */
const MUZZLE_OFFSET = 26;

/** Probabilidad y multiplicador de un impacto crítico. */
const CRIT_CHANCE = 0.18;
const CRIT_MULTIPLIER = 1.6;

/** Información de daño de un proyectil que impacta en un objetivo. */
export interface WeaponHit {
  damage: number;
  crit: boolean;
}

const DEFAULT_WEAPON: WeaponConfig = {
  id: 'wpn_default',
  name: 'Arma de servicio',
  damage: 10,
  fireRate: 6,
  projectileSpeed: 600,
  spread: 0.05,
  range: 900,
  magazineSize: 30,
  reloadTime: 1.5,
};

interface RawWeapon {
  id?: unknown;
  name?: unknown;
  damage?: unknown;
  fireRate?: unknown;
  projectileSpeed?: unknown;
  spread?: unknown;
  range?: unknown;
  magazineSize?: unknown;
  reloadTime?: unknown;
}

interface RawRunner {
  defaultWeaponId?: unknown;
}

interface RawSquadData {
  runners?: RawRunner[];
  weapons?: RawWeapon[];
}

type ArcadeCollisionTarget =
  | Phaser.Types.Physics.Arcade.GameObjectWithBody
  | Phaser.Physics.Arcade.Body
  | Phaser.Physics.Arcade.StaticBody
  | Phaser.Tilemaps.Tile;

function toStringValue(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0
    ? value
    : fallback;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : fallback;
}

function toPositiveNumber(value: unknown, fallback: number): number {
  const parsed = toFiniteNumber(value, fallback);
  return parsed > 0 ? parsed : fallback;
}

function toNonNegativeNumber(value: unknown, fallback: number): number {
  const parsed = toFiniteNumber(value, fallback);
  return parsed >= 0 ? parsed : fallback;
}

/**
 * Carga la configuración de un arma de squad.json por id. Si el id no existe,
 * usa la primera arma del catálogo. Cualquier campo ausente o inválido cae en
 * un valor por defecto seguro.
 */
function loadWeaponConfig(weaponId?: unknown): WeaponConfig {
  const data = squadData as unknown as RawSquadData;
  const weapons = Array.isArray(data.weapons) ? data.weapons : [];
  const raw =
    weapons.find((weapon) => weapon.id === weaponId) ?? weapons[0];

  if (!raw) {
    return { ...DEFAULT_WEAPON };
  }

  const rawSpeed = toPositiveNumber(
    raw.projectileSpeed,
    DEFAULT_WEAPON.projectileSpeed / PROJECTILE_SPEED_SCALE,
  );

  return {
    id: toStringValue(raw.id, DEFAULT_WEAPON.id),
    name: toStringValue(raw.name, DEFAULT_WEAPON.name),
    damage: toPositiveNumber(raw.damage, DEFAULT_WEAPON.damage),
    fireRate: toPositiveNumber(raw.fireRate, DEFAULT_WEAPON.fireRate),
    projectileSpeed: rawSpeed * PROJECTILE_SPEED_SCALE,
    spread: toNonNegativeNumber(raw.spread, DEFAULT_WEAPON.spread),
    range: toPositiveNumber(raw.range, DEFAULT_WEAPON.range),
    magazineSize: Math.max(
      1,
      Math.floor(
        toPositiveNumber(raw.magazineSize, DEFAULT_WEAPON.magazineSize),
      ),
    ),
    reloadTime: toPositiveNumber(raw.reloadTime, DEFAULT_WEAPON.reloadTime),
  };
}

/**
 * WeaponSystem
 *
 * Gestiona el arma equipada por el jugador: pool de proyectiles, cadencia de
 * disparo, dispersión, alcance y recarga manual/automática.
 */
export class WeaponSystem {
  private readonly scene: Phaser.Scene;
  private readonly player: PlayerController;
  private weaponConfig: WeaponConfig;
  private weaponState: WeaponState;
  private readonly bullets: Phaser.Physics.Arcade.Group;
  private readonly reloadKey: Phaser.Input.Keyboard.Key;
  /** Munición restante guardada por arma para conservarla al cambiar runner. */
  private readonly ammoByWeapon = new Map<string, number>();
  private firingEnabled = true;

  /** Genera una sola vez la textura procedural de la bala (10x4). */
  static ensureBulletTexture(scene: Phaser.Scene): void {
    if (scene.textures.exists(BULLET_TEXTURE_KEY)) {
      return;
    }

    const graphics = scene.make.graphics({ x: 0, y: 0 }, false);

    // Halo neón exterior.
    graphics.fillStyle(0x22d3ee, 0.35);
    graphics.fillRect(0, 0, BULLET_WIDTH, BULLET_HEIGHT);

    // Núcleo luminoso.
    graphics.fillStyle(0xe0f2fe, 1);
    graphics.fillRect(2, 1, BULLET_WIDTH - 4, BULLET_HEIGHT - 2);

    graphics.generateTexture(BULLET_TEXTURE_KEY, BULLET_WIDTH, BULLET_HEIGHT);
    graphics.destroy();
  }

/** Fuente de disparo alternativa (p. ej. el cañón del vehículo). */
  private shooterOverride: { x: number; y: number } | null = null;

  /** Fija la posición del cañón como fuente de disparo, o null para el jugador. */
  setShooterOverride(shooter: { x: number; y: number } | null): void {
    this.shooterOverride = shooter;
  }

  constructor(scene: Phaser.Scene, player: PlayerController) {
    this.scene = scene;
    this.player = player;
    this.weaponConfig = loadWeaponConfig(
      (squadData as unknown as RawSquadData).runners?.[0]?.defaultWeaponId,
    );
    this.weaponState = {
      ammo: this.weaponConfig.magazineSize,
      isReloading: false,
      lastShotAt: -Infinity,
      reloadEndsAt: 0,
    };

    WeaponSystem.ensureBulletTexture(scene);

    this.bullets = scene.physics.add.group({
      classType: Phaser.Physics.Arcade.Image,
      maxSize: BULLET_POOL_SIZE,
      allowGravity: false,
    });

    const keyboard = scene.input.keyboard;
    if (!keyboard) {
      throw new Error('El plugin de teclado no está disponible.');
    }

    this.reloadKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R);
  }

  /**
   * Registra el collider contra los edificios. Debe llamarse cuando el grupo
   * de proyectiles y el StaticGroup de edificios ya existen.
   */
  registerBuildingCollisions(
    buildings: Phaser.Physics.Arcade.StaticGroup,
  ): void {
    this.scene.physics.add.collider(
      this.bullets,
      buildings,
      this.handleBulletImpact,
      this.canBulletCollide,
      this,
    );
  }

  /**
   * Registra el impacto de las balas contra un vehículo.
   * `shouldIgnore` permite ignorar los impactos contra el vehículo que el
   * jugador está conduciendo.
   */
  registerVehicleCollisions(
    vehicle: Phaser.Physics.Arcade.Sprite,
    shouldIgnore: () => boolean,
  ): void {
    this.scene.physics.add.overlap(
      this.bullets,
      vehicle,
      (...targets) => {
        if (!shouldIgnore()) {
          this.handleBulletImpact(...targets);
        }
      },
      (...targets) => !shouldIgnore() && this.canBulletCollide(...targets),
      this,
    );
  }

  /**
   * Registra el impacto de las balas contra un grupo de objetivos enemigos.
   * Cada impacto consume la bala y notifica al objetivo alcanzado.
   */
  registerTargetCollisions(
    targets: Phaser.Physics.Arcade.StaticGroup | Phaser.Physics.Arcade.Group,
    onHit: (
      target: Phaser.GameObjects.GameObject,
      hit: WeaponHit,
    ) => void,
  ): void {
    this.scene.physics.add.overlap(
      this.bullets,
      targets,
      (...collisionTargets) => {
        const bullet = this.resolveBullet(...collisionTargets);
        if (!bullet) {
          return;
        }

        const target = this.resolveHitTarget(bullet, ...collisionTargets);
        const rawDamage = bullet.getData('damage') as number | undefined;
        const hit: WeaponHit = {
          damage:
            typeof rawDamage === 'number' && Number.isFinite(rawDamage)
              ? rawDamage
              : this.weaponConfig.damage,
          crit: bullet.getData('crit') === true,
        };

        this.despawnBullet(bullet);

        if (target) {
          onHit(target, hit);
        }
      },
      (...collisionTargets) => this.canBulletCollide(...collisionTargets),
      this,
    );
  }

  /** Configuración del arma equipada. */
  get config(): Readonly<WeaponConfig> {
    return this.weaponConfig;
  }

  /** Id del arma equipada actualmente. */
  get activeWeaponId(): string {
    return this.weaponConfig.id;
  }

  /** Estado actual de munición y recarga. */
  get state(): Readonly<WeaponState> {
    return this.weaponState;
  }

  /**
   * Equipa el arma de un runner. Guarda la munición del arma anterior y
   * restaura la que tuviera la nueva, para conservar el estado por runner.
   */
  equipWeapon(weaponId: string): void {
    const nextId = weaponId.trim();

    if (!nextId || nextId === this.weaponConfig.id) {
      return;
    }

    this.ammoByWeapon.set(this.weaponConfig.id, this.weaponState.ammo);

    const nextConfig = loadWeaponConfig(nextId);
    const storedAmmo = this.ammoByWeapon.get(nextConfig.id);

    this.weaponConfig = nextConfig;
    this.weaponState = {
      ammo: storedAmmo ?? nextConfig.magazineSize,
      isReloading: false,
      lastShotAt: -Infinity,
      reloadEndsAt: 0,
    };
  }

  /** Munición actual de todas las armas conocidas (para persistir el escuadrón). */
  getAmmoSnapshot(): Record<string, number> {
    return {
      ...Object.fromEntries(this.ammoByWeapon),
      [this.weaponConfig.id]: this.weaponState.ammo,
    };
  }

  /** Restaura la munición guardada por arma y ajusta la equipada. */
  restoreAmmoSnapshot(snapshot: Record<string, number>): void {
    for (const [weaponId, ammo] of Object.entries(snapshot)) {
      if (!Number.isFinite(ammo)) {
        continue;
      }

      this.ammoByWeapon.set(
        weaponId,
        Phaser.Math.Clamp(Math.floor(ammo), 0, Number.MAX_SAFE_INTEGER),
      );
    }

    const current = snapshot[this.weaponConfig.id];
    if (typeof current === 'number' && Number.isFinite(current)) {
      this.weaponState.ammo = Phaser.Math.Clamp(
        Math.floor(current),
        0,
        this.weaponConfig.magazineSize,
      );
      this.weaponState.isReloading = false;
      this.weaponState.reloadEndsAt = 0;
    }
  }

  /** Rellena al instante el cargador del arma equipada. */
  refillCurrentWeapon(): void {
    this.weaponState.ammo = this.weaponConfig.magazineSize;
    this.weaponState.isReloading = false;
    this.weaponState.reloadEndsAt = 0;
  }

  /** Permite silenciar los disparos mientras el jugador conduce. */
  setFiringEnabled(enabled: boolean): void {
    this.firingEnabled = enabled;
  }

  update(_delta: number): void {
    const now = this.scene.time.now;

    this.finishReloadIfNeeded(now);

    if (Phaser.Input.Keyboard.JustDown(this.reloadKey)) {
      this.startReload(now);
    }

    if (this.firingEnabled && this.scene.input.activePointer.leftButtonDown()) {
      this.tryFire(now);
    }

    this.recycleBullets();
  }

  private tryFire(now: number): void {
    if (this.weaponState.isReloading) {
      return;
    }

    if (this.weaponState.ammo <= 0) {
      this.startReload(now);
      return;
    }

    const shotInterval = 1000 / this.weaponConfig.fireRate;
    if (now - this.weaponState.lastShotAt < shotInterval) {
      return;
    }

    if (!this.spawnBullet()) {
      return;
    }

    this.weaponState.lastShotAt = now;
    this.weaponState.ammo -= 1;
    this.scene.events.emit(PLAYER_FIRED_EVENT);

    if (this.weaponState.ammo <= 0) {
      this.startReload(now);
    }
  }

  private spawnBullet(): boolean {
    const spreadOffset = Phaser.Math.FloatBetween(
      -this.weaponConfig.spread / 2,
      this.weaponConfig.spread / 2,
    );
    const shooter = this.shooterOverride ?? this.player;
    let shotAngle: number;
    let muzzleX: number;
    let muzzleY: number;
    if (this.shooterOverride) {
      // Disparo desde el cañón del vehículo: apunta a la posición del cursor
      // en coordenadas de mundo.
      const pointer = this.scene.input.activePointer;
      pointer.updateWorldPoint(this.scene.cameras.main);
      const targetAngle = Phaser.Math.Angle.Between(
        shooter.x,
        shooter.y,
        pointer.worldX,
        pointer.worldY,
      );
      shotAngle = targetAngle + spreadOffset;
      muzzleX = shooter.x + Math.cos(shotAngle) * MUZZLE_OFFSET;
      muzzleY = shooter.y + Math.sin(shotAngle) * MUZZLE_OFFSET;
    } else {
      shotAngle = this.player.aimAngle + spreadOffset;
      muzzleX = this.player.x + Math.cos(shotAngle) * MUZZLE_OFFSET;
      muzzleY = this.player.y + Math.sin(shotAngle) * MUZZLE_OFFSET;
    }

    const bullet = this.bullets.get(
      muzzleX,
      muzzleY,
      BULLET_TEXTURE_KEY,
    ) as Phaser.Physics.Arcade.Image | null;

    if (!bullet) {
      return false;
    }

    bullet.enableBody(true, muzzleX, muzzleY, true, true);
    bullet.setActive(true).setVisible(true);

    const body = bullet.body as Phaser.Physics.Arcade.Body | null;
    if (!body) {
      this.despawnBullet(bullet);
      return false;
    }

    // Una bala reciclada debe tener siempre su cuerpo habilitado.
    body.enable = true;
    body.reset(muzzleX, muzzleY);
    body.setAllowGravity(false);
    body.setSize(BULLET_WIDTH, BULLET_HEIGHT, true);

    bullet
      .setRotation(shotAngle)
      .setDepth(9)
      .setBlendMode(Phaser.BlendModes.ADD);
    const crit = Math.random() < CRIT_CHANCE;
    const damage = Math.round(
      this.weaponConfig.damage * (crit ? CRIT_MULTIPLIER : 1),
    );

    bullet.setData('originX', muzzleX);
    bullet.setData('originY', muzzleY);
    bullet.setData('range', this.weaponConfig.range);
    bullet.setData('damage', damage);
    bullet.setData('crit', crit);

    body.setVelocity(
      Math.cos(shotAngle) * this.weaponConfig.projectileSpeed,
      Math.sin(shotAngle) * this.weaponConfig.projectileSpeed,
    );

    this.spawnMuzzleFlash(muzzleX, muzzleY, shotAngle);

    return true;
  }

  /** Destello breve en la boca del arma al disparar. */
  private spawnMuzzleFlash(x: number, y: number, angle: number): void {
    const flash = this.scene.add
      .image(x, y, MUZZLE_FLASH_TEXTURE_KEY)
      .setRotation(angle)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(y + 2)
      .setScale(0.85);

    this.scene.tweens.add({
      targets: flash,
      alpha: 0,
      scale: 1.5,
      duration: 90,
      ease: 'Quad.easeOut',
      onComplete: () => flash.destroy(),
    });
  }

  /** Recicla balas que salen del mundo o superan el alcance del arma. */
  private recycleBullets(): void {
    const bounds = this.scene.physics.world.bounds;

    for (const child of this.bullets.getChildren()) {
      const bullet = child as Phaser.Physics.Arcade.Image;

      if (!bullet.active) {
        continue;
      }

      const outsideWorld =
        bullet.x < bounds.left ||
        bullet.x > bounds.right ||
        bullet.y < bounds.top ||
        bullet.y > bounds.bottom;

      const originX = bullet.getData('originX') as number | undefined;
      const originY = bullet.getData('originY') as number | undefined;
      const range = bullet.getData('range') as number | undefined;
      const travelled =
        originX !== undefined && originY !== undefined
          ? Phaser.Math.Distance.Between(originX, originY, bullet.x, bullet.y)
          : 0;

      if (outsideWorld || (range !== undefined && travelled > range)) {
        this.despawnBullet(bullet);
      }
    }
  }

  /**
   * Desactiva y devuelve la bala al pool. Se usa al impactar un edificio,
   * salir del mundo o superar el alcance del arma.
   */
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

  private handleBulletImpact(
    ...targets: ArcadeCollisionTarget[]
  ): void {
    const bullet = this.resolveBullet(...targets);

    if (bullet) {
      this.despawnBullet(bullet);
    }
  }

  /** Evita que balas inactivas o con el cuerpo deshabilitado colisionen. */
  private canBulletCollide(...targets: ArcadeCollisionTarget[]): boolean {
    const bullet = this.resolveBullet(...targets);

    if (!bullet) {
      return false;
    }

    const body = bullet.body as Phaser.Physics.Arcade.Body | null;
    return bullet.active && body !== null && body.enable;
  }

  /**
   * Resuelve la bala implicada en una colisión. Phaser puede entregar los
   * argumentos en distinto orden según si colisiona grupo-grupo o grupo-sprite,
   * así que se comprueban todos.
   */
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

  /** Devuelve el objetivo que no es la bala dentro de una colisión. */
  private resolveHitTarget(
    bullet: Phaser.GameObjects.GameObject,
    ...targets: ArcadeCollisionTarget[]
  ): Phaser.GameObjects.GameObject | null {
    for (const target of targets) {
      const gameObject = this.unwrapCollisionTarget(target);

      if (gameObject && gameObject !== bullet) {
        return gameObject;
      }
    }

    return null;
  }

  /** Extrae el GameObject de un cuerpo Arcade, si lo hay. */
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

  private startReload(now: number): void {
    if (
      this.weaponState.isReloading ||
      this.weaponState.ammo >= this.weaponConfig.magazineSize
    ) {
      return;
    }

    this.weaponState.isReloading = true;
    this.weaponState.reloadEndsAt =
      now + this.weaponConfig.reloadTime * 1000;
    soundEffects.play('reload');
  }

  private finishReloadIfNeeded(now: number): void {
    if (
      !this.weaponState.isReloading ||
      now < this.weaponState.reloadEndsAt
    ) {
      return;
    }

    this.weaponState.ammo = this.weaponConfig.magazineSize;
    this.weaponState.isReloading = false;
    this.weaponState.reloadEndsAt = 0;
  }
}
