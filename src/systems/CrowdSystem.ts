import Phaser from 'phaser';
import type { PlayerController } from './PlayerController';
import type { VehicleSystem } from './VehicleSystem';
import {
  CROWD_CIVILIAN_ROW_COUNT,
  crowdAnimationKey,
  crowdTextureKey,
  getGridSpriteBounds,
} from './TextureGenerator';
import { PLAYER_FIRED_EVENT } from '../types/combat';

const MIN_SECONDARY_ENTITIES = 15;
const MAX_SECONDARY_ENTITIES = 30;
const MIN_WORLD_COORD = 48;
const MAX_WORLD_COORD = 2352;
const SHOT_PANIC_RADIUS = 430;
const VEHICLE_PANIC_RADIUS = 240;
const FIRE_PANIC_RADIUS = 190;
const THREAT_SCAN_INTERVAL_MS = 150;
const WANDERING_ACCELERATION = 90;
const PANIC_ACCELERATION = 240;

export interface CrowdFireEffectPoint {
  x: number;
  y: number;
  column: number;
}

export interface CrowdSystemOptions {
  player: PlayerController;
  vehicleSystem: VehicleSystem;
  buildings: Phaser.Physics.Arcade.StaticGroup;
  getFireEffects?: () => readonly CrowdFireEffectPoint[];
  findOpenPosition?: (
    preferred: { x: number; y: number },
    margin: number,
  ) => { x: number; y: number };
}

type CrowdState = 'wandering' | 'panicked';

interface CrowdEntity {
  sprite: Phaser.Physics.Arcade.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  velocity: Phaser.Math.Vector2;
  indicator: Phaser.GameObjects.Text;
  row: number;
  animationKey: string;
  targetHeight: number;
  baseSpeed: number;
  panicMultiplier: number;
  direction: Phaser.Math.Vector2;
  state: CrowdState;
  changeDirectionAt: number;
  calmAt: number;
  indicatorUntil: number;
  nextBounceAt: number;
  threatX: number | null;
  threatY: number | null;
}

interface CrowdThreat {
  x: number;
  y: number;
  radius: number;
}

/**
 * CrowdSystem
 *
 * Personajes secundarios y animales que deambulan por las calles del distrito
 * y huyen en pánico ante disparos, vehículos acelerando o edificios en llamas.
 * Son entidades físicas con colisión contra edificios, pero no interactúan
 * con jugador, vehículos ni enemigos.
 */
export class CrowdSystem {
  private readonly scene: Phaser.Scene;
  private readonly player: PlayerController;
  private readonly vehicleSystem: VehicleSystem;
  private readonly getFireEffects?: () => readonly CrowdFireEffectPoint[];
  private readonly findOpenPosition?: CrowdSystemOptions['findOpenPosition'];
  private readonly entities: CrowdEntity[] = [];
  private readonly group: Phaser.Physics.Arcade.Group;
  private lastShotAt = -Infinity;
  private lastShotX = 0;
  private lastShotY = 0;
  private nextThreatScanAt = 0;
  private destroyed = false;

  private readonly handlePlayerFired = (): void => {
    this.lastShotX = this.player.x;
    this.lastShotY = this.player.y;
    this.lastShotAt = this.scene.time.now;
    this.scanThreats(this.scene.time.now);
  };

  private readonly handleBuildingCollision = (
    target:
      | Phaser.Types.Physics.Arcade.GameObjectWithBody
      | Phaser.Physics.Arcade.Body
      | Phaser.Physics.Arcade.StaticBody
      | Phaser.Tilemaps.Tile,
    buildingObject:
      | Phaser.Types.Physics.Arcade.GameObjectWithBody
      | Phaser.Physics.Arcade.Body
      | Phaser.Physics.Arcade.StaticBody
      | Phaser.Tilemaps.Tile,
  ): void => {
    const sprite = target as unknown as Phaser.Physics.Arcade.Sprite;
    const entity = sprite.getData('crowdEntity') as CrowdEntity | undefined;
    if (!entity || entity.sprite !== sprite) {
      return;
    }

    const now = this.scene.time.now;
    if (now < entity.nextBounceAt) {
      return;
    }
    entity.nextBounceAt = now + 250;

    const building = buildingObject as unknown as Phaser.GameObjects.Rectangle;
    let dx = sprite.x - building.x;
    let dy = sprite.y - building.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.001) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      dx = Math.cos(angle);
      dy = Math.sin(angle);
    } else {
      dx /= length;
      dy /= length;
    }

    // Rebota alejándose de la base del edificio, con un toque errático si
    // está en pánico.
    const angle = Math.atan2(dy, dx);
    const jitter = entity.state === 'panicked' ? Phaser.Math.FloatBetween(-0.55, 0.55) : 0;
    entity.direction.set(Math.cos(angle + jitter), Math.sin(angle + jitter));
    entity.changeDirectionAt = now + Phaser.Math.Between(500, 950);
  };

  constructor(scene: Phaser.Scene, options: CrowdSystemOptions) {
    this.scene = scene;
    this.player = options.player;
    this.vehicleSystem = options.vehicleSystem;
    this.getFireEffects = options.getFireEffects;
    this.findOpenPosition = options.findOpenPosition;

    this.group = scene.physics.add.group({ allowGravity: false });
    this.spawnEntities();

    scene.physics.add.collider(
      this.group,
      options.buildings,
      this.handleBuildingCollision,
    );

    scene.events.on(PLAYER_FIRED_EVENT, this.handlePlayerFired);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  /** Número de entidades secundarias activas. */
  get entityCount(): number {
    return this.entities.length;
  }

  /** Número de entidades actualmente en pánico. */
  get panickedCount(): number {
    return this.entities.filter((entity) => entity.state === 'panicked').length;
  }

  /** Sincroniza el orden 2.5D tras el paso físico de Phaser. */
  syncDepths(): void {
    for (const entity of this.entities) {
      entity.sprite.setDepth(entity.sprite.y);
      entity.shadow.setPosition(entity.sprite.x, entity.sprite.y + 2);
      entity.shadow.setDepth(entity.sprite.y - 0.05);
      entity.indicator.setDepth(entity.sprite.y + 5);
    }
  }

  /** Actualiza movimiento, pánico, orientación y animación de la multitud. */
  update(time: number, delta: number): void {
    if (this.destroyed) {
      return;
    }

    if (time >= this.nextThreatScanAt) {
      this.scanThreats(time);
      this.nextThreatScanAt = time + THREAT_SCAN_INTERVAL_MS;
    }

    for (const entity of this.entities) {
      const sprite = entity.sprite;

      if (entity.state === 'panicked' && time >= entity.calmAt) {
        entity.state = 'wandering';
        entity.indicator.setVisible(false);
      }

      if (time >= entity.changeDirectionAt) {
        this.changeDirection(entity, time);
      }

      // Rebote en los límites del mapa.
      if (sprite.x <= MIN_WORLD_COORD) entity.direction.x = Math.abs(entity.direction.x);
      if (sprite.x >= MAX_WORLD_COORD) entity.direction.x = -Math.abs(entity.direction.x);
      if (sprite.y <= MIN_WORLD_COORD) entity.direction.y = Math.abs(entity.direction.y);
      if (sprite.y >= MAX_WORLD_COORD) entity.direction.y = -Math.abs(entity.direction.y);
      if (entity.direction.lengthSq() < 0.001) {
        const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
        entity.direction.set(Math.cos(angle), Math.sin(angle));
      }
      entity.direction.normalize();

      const targetSpeed =
        entity.baseSpeed *
        (entity.state === 'panicked' ? entity.panicMultiplier : 1);
      const desiredVelocityX = entity.direction.x * targetSpeed;
      const desiredVelocityY = entity.direction.y * targetSpeed;
      const acceleration =
        entity.state === 'panicked' ? PANIC_ACCELERATION : WANDERING_ACCELERATION;
      const maxVelocityDelta = acceleration * Math.min(delta / 1000, 0.05);
      let deltaVelocityX = desiredVelocityX - entity.velocity.x;
      let deltaVelocityY = desiredVelocityY - entity.velocity.y;
      const deltaVelocityLength = Math.hypot(deltaVelocityX, deltaVelocityY);
      if (deltaVelocityLength > maxVelocityDelta && deltaVelocityLength > 0.001) {
        const scale = maxVelocityDelta / deltaVelocityLength;
        deltaVelocityX *= scale;
        deltaVelocityY *= scale;
      }
      entity.velocity.x += deltaVelocityX;
      entity.velocity.y += deltaVelocityY;

      sprite.setVelocity(entity.velocity.x, entity.velocity.y);
      sprite.setRotation(0);
      sprite.setFlipX(
        entity.velocity.lengthSq() > 9
          ? entity.velocity.x < 0
          : entity.direction.x < 0,
      );
      sprite.setDepth(sprite.y);
      entity.shadow.setPosition(sprite.x, sprite.y + 2);
      entity.shadow.setDepth(sprite.y - 0.05);

      entity.indicator
        .setPosition(sprite.x, sprite.y - entity.targetHeight - 10)
        .setDepth(sprite.y + 5)
        .setVisible(
          entity.state === 'panicked' && time < entity.indicatorUntil,
        );

      const strideLength =
        entity.targetHeight * (entity.row < CROWD_CIVILIAN_ROW_COUNT ? 1.25 : 2);
      sprite.anims.timeScale = Phaser.Math.Clamp(
        entity.velocity.length() / (strideLength * 1.2),
        0.35,
        2,
      );
    }
  }

  /** Elimina entidades, indicadores y el listener de disparos. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    this.scene.events.off(PLAYER_FIRED_EVENT, this.handlePlayerFired);
    for (const entity of this.entities) {
      entity.indicator.destroy();
      entity.shadow.destroy();
      entity.sprite.destroy();
    }
    this.entities.length = 0;
    this.group.destroy();
  }

  private spawnEntities(): void {
    const count = Phaser.Math.Between(
      MIN_SECONDARY_ENTITIES,
      MAX_SECONDARY_ENTITIES,
    );

    for (let i = 0; i < count; i += 1) {
      const row =
        Math.random() < 0.75
          ? Phaser.Math.Between(0, CROWD_CIVILIAN_ROW_COUNT - 1)
          : Phaser.Math.Between(CROWD_CIVILIAN_ROW_COUNT, 21);
      const animationKey = crowdAnimationKey(row);
      const key = crowdTextureKey(row, 0);
      if (!this.scene.textures.exists(key) || !this.scene.anims.exists(animationKey)) {
        continue;
      }

      const position = this.findSpawnPosition();
      const targetHeight = row < CROWD_CIVILIAN_ROW_COUNT ? 32 : 19;
      const sprite = this.scene.physics.add.sprite(position.x, position.y, key);
      this.group.add(sprite);
      sprite.setCollideWorldBounds(true);
      sprite.setDepth(position.y);
      sprite.setRotation(0);

      const body = sprite.body as Phaser.Physics.Arcade.Body;
      body.setAllowGravity(false);
      body.setMaxVelocity(320, 320);

      this.applyCrowdSpriteSize(sprite, key, targetHeight);
      sprite.play(animationKey, true);
      sprite.anims.timeScale = 0.35;

      const shadowWidth =
        targetHeight * (row < CROWD_CIVILIAN_ROW_COUNT ? 1.05 : 2.1);
      const shadow = this.scene.add
        .ellipse(
          position.x,
          position.y + 2,
          shadowWidth,
          shadowWidth * 0.26,
          0x000000,
          0.28,
        )
        .setDepth(position.y - 0.05);

      const indicator = this.scene.add
        .text(position.x, position.y - targetHeight - 10, '!', {
          fontFamily: 'monospace',
          fontSize: '16px',
          color: '#facc15',
          fontStyle: 'bold',
        })
        .setOrigin(0.5, 1)
        .setDepth(position.y + 5)
        .setVisible(false)
        .setShadow(0, 1, '#000000', 2, true, true);

      const direction = new Phaser.Math.Vector2(
        Phaser.Math.FloatBetween(-1, 1),
        Phaser.Math.FloatBetween(-1, 1),
      );
      if (direction.lengthSq() < 0.001) {
        direction.set(1, 0);
      }
      direction.normalize();

      const baseSpeed =
        row < CROWD_CIVILIAN_ROW_COUNT
          ? Phaser.Math.FloatBetween(24, 34)
          : Phaser.Math.FloatBetween(34, 48);

      const entity: CrowdEntity = {
        sprite,
        shadow,
        velocity: direction.clone().scale(baseSpeed * 0.4),
        indicator,
        row,
        animationKey,
        targetHeight,
        baseSpeed,
        panicMultiplier: Phaser.Math.FloatBetween(2.8, 3.2),
        direction,
        state: 'wandering',
        changeDirectionAt:
          this.scene.time.now + Phaser.Math.Between(1400, 3800),
        calmAt: 0,
        indicatorUntil: 0,
        nextBounceAt: 0,
        threatX: null,
        threatY: null,
      };
      sprite.setData('crowdEntity', entity);
      this.entities.push(entity);
    }
  }

  private findSpawnPosition(): { x: number; y: number } {
    let position = { x: 450, y: 450 };

    for (let attempt = 0; attempt < 12; attempt += 1) {
      const preferred = {
        x: Phaser.Math.Between(MIN_WORLD_COORD + 32, MAX_WORLD_COORD - 32),
        y: Phaser.Math.Between(MIN_WORLD_COORD + 32, MAX_WORLD_COORD - 32),
      };
      position = this.findOpenPosition
        ? this.findOpenPosition(preferred, 30)
        : preferred;

      const nearPlayer =
        Phaser.Math.Distance.Between(
          position.x,
          position.y,
          this.player.x,
          this.player.y,
        ) < 110;
      const nearExisting = this.entities.some(
        (entity) =>
          Phaser.Math.Distance.Between(
            position.x,
            position.y,
            entity.sprite.x,
            entity.sprite.y,
          ) < 34,
      );
      if (!nearPlayer && !nearExisting) {
        break;
      }
    }

    return position;
  }

  private applyCrowdSpriteSize(
    sprite: Phaser.Physics.Arcade.Sprite,
    textureKey: string,
    targetHeight: number,
  ): void {
    const frame = this.scene.textures.get(textureKey).get();
    const bounds = getGridSpriteBounds(textureKey);
    const sourceWidth = bounds?.width ?? frame.width;
    const sourceHeight = bounds?.height ?? frame.height;
    const scale = targetHeight / sourceHeight;
    const originX = 0.5;
    const originY = 1;

    sprite.setOrigin(originX, originY);
    sprite.setScale(scale);
    sprite.setRotation(0);

    const body = sprite.body as Phaser.Physics.Arcade.Body | null;
    if (!body) {
      return;
    }
    body.updateBounds();
    const bodySourceWidth = sourceWidth * 0.52;
    const bodySourceHeight = sourceHeight * 0.28;
    body.setSize(bodySourceWidth, bodySourceHeight, false);
    body.setOffset(
      frame.width * originX - bodySourceWidth / 2,
      frame.height * originY - bodySourceHeight,
    );
  }

  private scanThreats(now: number): void {
    const threats: CrowdThreat[] = [];

    if (now - this.lastShotAt < 2600) {
      threats.push({
        x: this.lastShotX,
        y: this.lastShotY,
        radius: SHOT_PANIC_RADIUS,
      });
    }

    if (this.vehicleSystem.isDriving && this.vehicleSystem.speed > 170) {
      threats.push({
        x: this.vehicleSystem.sprite.x,
        y: this.vehicleSystem.sprite.y,
        radius: VEHICLE_PANIC_RADIUS,
      });
    }

    for (const effect of this.getFireEffects?.() ?? []) {
      threats.push({
        x: effect.x,
        y: effect.y,
        radius:
          effect.column >= 7 ? FIRE_PANIC_RADIUS - 50 : FIRE_PANIC_RADIUS,
      });
    }

    if (threats.length === 0) {
      return;
    }

    for (const entity of this.entities) {
      let nearest: CrowdThreat | null = null;
      let nearestDistance = Infinity;

      for (const threat of threats) {
        const distance = Phaser.Math.Distance.Between(
          entity.sprite.x,
          entity.sprite.y,
          threat.x,
          threat.y,
        );
        if (distance <= threat.radius && distance < nearestDistance) {
          nearest = threat;
          nearestDistance = distance;
        }
      }

      if (!nearest) {
        continue;
      }

      entity.state = 'panicked';
      entity.calmAt = now + Phaser.Math.Between(2200, 4200);
      entity.indicatorUntil = now + 1200;
      entity.threatX = nearest.x;
      entity.threatY = nearest.y;

      let dx = entity.sprite.x - nearest.x;
      let dy = entity.sprite.y - nearest.y;
      const length = Math.hypot(dx, dy);
      if (length < 0.001) {
        const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
        dx = Math.cos(angle);
        dy = Math.sin(angle);
      } else {
        dx /= length;
        dy /= length;
      }
      const jitter = Phaser.Math.FloatBetween(-0.5, 0.5);
      const cos = Math.cos(jitter);
      const sin = Math.sin(jitter);
      entity.direction.set(dx * cos - dy * sin, dx * sin + dy * cos);
      entity.changeDirectionAt = now + Phaser.Math.Between(350, 800);
    }
  }

  private changeDirection(entity: CrowdEntity, now: number): void {
    if (entity.state === 'panicked') {
      if (entity.threatX !== null && entity.threatY !== null) {
        let dx = entity.sprite.x - entity.threatX;
        let dy = entity.sprite.y - entity.threatY;
        const length = Math.hypot(dx, dy);
        if (length < 0.001) {
          const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
          dx = Math.cos(angle);
          dy = Math.sin(angle);
        } else {
          dx /= length;
          dy /= length;
        }
        const jitter = Phaser.Math.FloatBetween(-0.7, 0.7);
        const cos = Math.cos(jitter);
        const sin = Math.sin(jitter);
        entity.direction.set(dx * cos - dy * sin, dx * sin + dy * sin);
      } else {
        entity.direction.rotate(Phaser.Math.FloatBetween(-0.9, 0.9));
      }
      entity.changeDirectionAt = now + Phaser.Math.Between(350, 800);
      return;
    }

    const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
    entity.direction.set(Math.cos(angle), Math.sin(angle));
    entity.changeDirectionAt = now + Phaser.Math.Between(1400, 3800);
  }
}
