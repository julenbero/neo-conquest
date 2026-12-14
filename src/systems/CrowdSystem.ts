import Phaser from 'phaser';
import type { PlayerController } from './PlayerController';
import type { VehicleSystem } from './VehicleSystem';
import {
  CROWD_CIVILIAN_ROW_COUNT,
  DUST_PARTICLE_TEXTURE_KEY,
  crowdAnimationKey,
  crowdTextureKey,
  getGridSpriteBounds,
} from './TextureGenerator';
import {
  COMBAT_DAMAGE_EVENT,
  PLAYER_FIRED_EVENT,
  type CombatDamageEvent,
} from '../types/combat';

const MIN_SECONDARY_ENTITIES = 15;
const MAX_SECONDARY_ENTITIES = 30;
const MIN_WORLD_COORD = 48;
const MAX_WORLD_COORD = 2352;
const SHOT_PANIC_RADIUS = 340;
const VEHICLE_PANIC_RADIUS = 190;
const FIRE_PANIC_RADIUS = 150;
const THREAT_SCAN_INTERVAL_MS = 150;
const WANDERING_ACCELERATION = 90;
const PANIC_ACCELERATION = 300;
const RECOVERING_ACCELERATION = 130;
const PANIC_PHRASES = ['¡FUEGO!', '¡CORRAN!', '¡AYUDA!', '¡PELIGRO!'] as const;

export interface CrowdFireEffectPoint {
  x: number;
  y: number;
  column: number;
}

export interface CrowdSystemOptions {
  player: PlayerController;
  vehicleSystem: VehicleSystem;
  buildings: Phaser.Physics.Arcade.StaticGroup;
  /** Grupo opcional adicional (p. ej. postes/hidrantes) con el que también colisionan. */
  extraColliders?: Phaser.Physics.Arcade.StaticGroup;
  getFireEffects?: () => readonly CrowdFireEffectPoint[];
  findOpenPosition?: (
    preferred: { x: number; y: number },
    margin: number,
  ) => { x: number; y: number };
  /** Filas civiles preferidas para este distrito. */
  civilianRows?: readonly number[];
  /** Probabilidad de generar un animal en lugar de un civil. */
  animalChance?: number;
  /** Rango [min, max] de entidades simultáneas. */
  countRange?: readonly [number, number];
  walkSpeedScale?: number;
  panicSpeedScale?: number;
  panicIndicatorColor?: string;
}

type CrowdState = 'wandering' | 'panicked' | 'recovering';

interface CrowdEntity {
  sprite: Phaser.Physics.Arcade.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  dust: Phaser.GameObjects.Particles.ParticleEmitter;
  velocity: Phaser.Math.Vector2;
  indicator: Phaser.GameObjects.Text;
  row: number;
  animationKey: string;
  targetHeight: number;
  baseScale: number;
  baseSpeed: number;
  panicSpeed: number;
  direction: Phaser.Math.Vector2;
  state: CrowdState;
  changeDirectionAt: number;
  calmAt: number;
  recoverStartedAt: number;
  recoverUntil: number;
  lastThreatAt: number;
  indicatorUntil: number;
  nextBounceAt: number;
  threatX: number | null;
  threatY: number | null;
  escapeTargetX: number | null;
  escapeTargetY: number | null;
  escapeTargetUntil: number;
  erraticAngle: number;
  nextErraticAt: number;
  hopStartedAt: number;
  hopUntil: number;
  hopHeight: number;
  postureBlend: number;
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
  private readonly civilianRows?: readonly number[];
  private readonly animalChance: number;
  private readonly countRange: readonly [number, number];
  private readonly walkSpeedScale: number;
  private readonly panicSpeedScale: number;
  private readonly panicIndicatorColor: string;
  private readonly entities: CrowdEntity[] = [];
  private readonly group: Phaser.Physics.Arcade.Group;
  private lastShotAt = -Infinity;
  private lastShotX = 0;
  private lastShotY = 0;
  private lastImpactAt = -Infinity;
  private lastImpactX = 0;
  private lastImpactY = 0;
  private nextThreatScanAt = 0;
  private destroyed = false;

  private readonly handlePlayerFired = (): void => {
    this.lastShotX = this.player.x;
    this.lastShotY = this.player.y;
    this.lastShotAt = this.scene.time.now;
    this.scanThreats(this.scene.time.now);
  };

  private readonly handleCombatDamage = (event: CombatDamageEvent): void => {
    this.lastImpactX = event.x;
    this.lastImpactY = event.y;
    this.lastImpactAt = this.scene.time.now;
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

    // Desliza hacia el borde más cercano de la fachada en lugar de rebotar
    // en línea recta contra el centro del edificio.
    const expandedLeft = building.x - building.width / 2 - 26;
    const expandedRight = building.x + building.width / 2 + 26;
    const expandedTop = building.y - building.height / 2 - 26;
    const expandedBottom = building.y + building.height / 2 + 26;
    const edgeX = Phaser.Math.Clamp(sprite.x, expandedLeft, expandedRight);
    const edgeY = Phaser.Math.Clamp(sprite.y, expandedTop, expandedBottom);
    const onVerticalEdge =
      Math.abs(edgeX - expandedLeft) < 0.001 ||
      Math.abs(edgeX - expandedRight) < 0.001;
    const tangentSign =
      (entity.escapeTargetY ?? sprite.y) >= sprite.y ? 1 : -1;
    const edgeTarget = {
      x: onVerticalEdge ? edgeX : sprite.x + tangentSign * 72,
      y: onVerticalEdge ? sprite.y + tangentSign * 72 : edgeY,
    };
    const snappedTarget = this.findOpenPosition
      ? this.findOpenPosition(edgeTarget, 18)
      : edgeTarget;
    entity.escapeTargetX = snappedTarget.x;
    entity.escapeTargetY = snappedTarget.y;
    entity.escapeTargetUntil = now + 2500;

    let dx = snappedTarget.x - sprite.x;
    let dy = snappedTarget.y - sprite.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.001) {
      dx = entity.direction.x;
      dy = entity.direction.y;
    } else {
      dx /= length;
      dy /= length;
    }
    const jitter =
      entity.state === 'panicked' ? Phaser.Math.FloatBetween(-0.35, 0.35) : 0;
    const angle = Math.atan2(dy, dx) + jitter;
    entity.direction.set(Math.cos(angle), Math.sin(angle));
    entity.changeDirectionAt = now + Phaser.Math.Between(500, 950);
  };

  constructor(scene: Phaser.Scene, options: CrowdSystemOptions) {
    this.scene = scene;
    this.player = options.player;
    this.vehicleSystem = options.vehicleSystem;
    this.getFireEffects = options.getFireEffects;
    this.findOpenPosition = options.findOpenPosition;
    this.civilianRows = options.civilianRows;
    this.animalChance = Phaser.Math.Clamp(options.animalChance ?? 0.25, 0, 1);
    this.countRange = options.countRange ?? [
      MIN_SECONDARY_ENTITIES,
      MAX_SECONDARY_ENTITIES,
    ];
    this.walkSpeedScale = options.walkSpeedScale ?? 1;
    this.panicSpeedScale = options.panicSpeedScale ?? 1;
    this.panicIndicatorColor = options.panicIndicatorColor ?? '#facc15';

    this.group = scene.physics.add.group({ allowGravity: false });
    this.spawnEntities();

    scene.physics.add.collider(
      this.group,
      options.buildings,
      this.handleBuildingCollision,
    );
    if (options.extraColliders) {
      scene.physics.add.collider(
        this.group,
        options.extraColliders,
        this.handleBuildingCollision,
      );
    }

    scene.events.on(PLAYER_FIRED_EVENT, this.handlePlayerFired);
    scene.events.on(COMBAT_DAMAGE_EVENT, this.handleCombatDamage);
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
    const now = this.scene.time.now;
    for (const entity of this.entities) {
      const groundX = entity.sprite.x;
      const groundY = entity.sprite.y;
      let hopOffset = 0;
      if (now < entity.hopUntil && entity.hopUntil > entity.hopStartedAt) {
        const progress = Phaser.Math.Clamp(
          (now - entity.hopStartedAt) / (entity.hopUntil - entity.hopStartedAt),
          0,
          1,
        );
        hopOffset = Math.sin(progress * Math.PI) * entity.hopHeight;
      }
      const frameKey = entity.sprite.anims.currentFrame?.frame?.name;
      const frameBounds = frameKey ? getGridSpriteBounds(frameKey) : undefined;
      if (frameBounds) {
        const frameHeight = entity.sprite.frame.height;
        entity.sprite.setOrigin(
          0.5,
          (frameBounds.y + frameBounds.height) / frameHeight,
        );
      }
      entity.sprite.setPosition(groundX, groundY - hopOffset);
      entity.sprite.setDepth(groundY);
      entity.shadow.setPosition(groundX, groundY + 2);
      entity.shadow.setDepth(groundY - 0.05);
      entity.indicator.setDepth(groundY + 5);
      entity.dust.setPosition(groundX, groundY + 2);
      entity.dust.setDepth(groundY - 0.02);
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
        entity.state = 'recovering';
        entity.recoverStartedAt = time;
        entity.recoverUntil = time + Phaser.Math.Between(6000, 8000);
        entity.indicator.setVisible(false);
      } else if (entity.state === 'recovering' && time >= entity.recoverUntil) {
        entity.state = 'wandering';
        entity.escapeTargetX = null;
        entity.escapeTargetY = null;
      }

      this.updateSteering(entity, time);

      // Separación suave: evita que varios civiles se apelotonen en el
      // mismo punto al huir hacia metas parecidas.
      let separationX = 0;
      let separationY = 0;
      for (const other of this.entities) {
        if (other === entity) continue;
        const dx = sprite.x - other.sprite.x;
        const dy = sprite.y - other.sprite.y;
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq > 0.001 && distanceSq < 64 * 64) {
          const distance = Math.sqrt(distanceSq);
          const weight = 1 - distance / 64;
          separationX += (dx / distance) * weight;
          separationY += (dy / distance) * weight;
        }
      }
      if (separationX !== 0 || separationY !== 0) {
        entity.direction.x += separationX * 0.55;
        entity.direction.y += separationY * 0.55;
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

      let targetSpeed: number;
      if (entity.state === 'panicked') {
        targetSpeed = entity.panicSpeed;
      } else if (entity.state === 'recovering') {
        const duration = Math.max(1, entity.recoverUntil - entity.recoverStartedAt);
        const progress = Phaser.Math.Clamp(
          (time - entity.recoverStartedAt) / duration,
          0,
          1,
        );
        const smooth = progress * progress * (3 - 2 * progress);
        targetSpeed = Phaser.Math.Linear(entity.panicSpeed, entity.baseSpeed, smooth);
      } else {
        targetSpeed = entity.baseSpeed;
      }

      const desiredVelocityX = entity.direction.x * targetSpeed;
      const desiredVelocityY = entity.direction.y * targetSpeed;
      const acceleration =
        entity.state === 'panicked'
          ? PANIC_ACCELERATION
          : entity.state === 'recovering'
            ? RECOVERING_ACCELERATION
            : WANDERING_ACCELERATION;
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
      const bodyVelocityX = (sprite.body as Phaser.Physics.Arcade.Body | null)?.velocity.x ?? entity.velocity.x;
      sprite.setFlipX(
        Math.abs(bodyVelocityX) > 2 ? bodyVelocityX < 0 : entity.direction.x < 0,
      );
      sprite.setDepth(sprite.y);
      entity.shadow.setPosition(sprite.x, sprite.y + 2);
      entity.shadow.setDepth(sprite.y - 0.05);
      entity.dust.setPosition(sprite.x, sprite.y + 2);
      entity.dust.setDepth(sprite.y - 0.02);
      entity.dust.emitting =
        entity.state === 'panicked' && entity.velocity.length() > 95;

      // Postura de sprint: leve compresión vertical sin rotar el sprite.
      const postureTarget = entity.state === 'panicked' ? 1 : 0;
      const postureStep = Math.min(delta / 280, 0.2);
      entity.postureBlend += Phaser.Math.Clamp(
        postureTarget - entity.postureBlend,
        -postureStep,
        postureStep,
      );
      sprite.setScale(
        entity.baseScale * (1 + 0.02 * entity.postureBlend),
        entity.baseScale * (1 - 0.03 * entity.postureBlend),
      );

      entity.indicator
        .setPosition(sprite.x, sprite.y - entity.targetHeight - 10)
        .setDepth(sprite.y + 5)
        .setVisible(
          entity.state === 'panicked' && time < entity.indicatorUntil,
        );

      const currentSpeed = entity.velocity.length();
      if (entity.state === 'panicked') {
        sprite.anims.timeScale = Phaser.Math.Clamp(
          1.05 + currentSpeed / 520,
          1.15,
          1.45,
        );
      } else {
        sprite.anims.timeScale = Phaser.Math.Clamp(currentSpeed / 34, 0.65, 0.95);
      }
    }
  }

  /** Elimina entidades, indicadores y el listener de disparos. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    this.scene.events.off(PLAYER_FIRED_EVENT, this.handlePlayerFired);
    this.scene.events.off(COMBAT_DAMAGE_EVENT, this.handleCombatDamage);
    for (const entity of this.entities) {
      entity.indicator.destroy();
      entity.dust.destroy();
      entity.shadow.destroy();
      entity.sprite.destroy();
    }
    this.entities.length = 0;
    this.group.destroy();
  }

  private spawnEntities(): void {
    const count = Phaser.Math.Between(
      this.countRange[0],
      this.countRange[1],
    );

    const sectorIndexes = Phaser.Utils.Array.Shuffle(
      Array.from({ length: 25 }, (_, index) => index),
    );

    for (let i = 0; i < count; i += 1) {
      const row =
        Math.random() < this.animalChance
          ? Phaser.Math.Between(CROWD_CIVILIAN_ROW_COUNT, 21)
          : this.civilianRows && this.civilianRows.length > 0
            ? Phaser.Utils.Array.GetRandom([...this.civilianRows])
            : Phaser.Math.Between(0, CROWD_CIVILIAN_ROW_COUNT - 1);
      const animationKey = crowdAnimationKey(row);
      const key = crowdTextureKey(row, 0);
      if (!this.scene.textures.exists(key) || !this.scene.anims.exists(animationKey)) {
        continue;
      }

      const sector = sectorIndexes[i % sectorIndexes.length]!;
      const position = this.findSpawnPosition(sector % 5, Math.floor(sector / 5));
      const targetHeight = row < CROWD_CIVILIAN_ROW_COUNT ? 32 : 19;
      const sprite = this.scene.physics.add.sprite(position.x, position.y, key);
      this.group.add(sprite);
      sprite.setCollideWorldBounds(true);
      sprite.setDepth(position.y);
      sprite.setRotation(0);

      const body = sprite.body as Phaser.Physics.Arcade.Body;
      body.setAllowGravity(false);
      body.setMaxVelocity(340, 340);
      sprite.setBounce(0.1);

      const baseScale = this.applyCrowdSpriteSize(sprite, key, targetHeight);
      sprite.play(animationKey, true);
      sprite.anims.timeScale = 0.9;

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

      const dust = this.scene.add
        .particles(position.x, position.y + 2, DUST_PARTICLE_TEXTURE_KEY, {
          speed: { min: 4, max: 18 },
          angle: { min: 250, max: 290 },
          lifespan: { min: 350, max: 800 },
          quantity: 1,
          frequency: 110,
          scale: { start: 0.35, end: 0.9 },
          alpha: { start: 0.32, end: 0 },
          tint: [0xcbb59a, 0xa08b6d, 0xe2d2b8],
          blendMode: Phaser.BlendModes.NORMAL,
          maxAliveParticles: 6,
          emitting: false,
        })
        .setDepth(position.y - 0.02);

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
        (row < CROWD_CIVILIAN_ROW_COUNT
          ? Phaser.Math.FloatBetween(20, 30)
          : Phaser.Math.FloatBetween(30, 44)) * this.walkSpeedScale;
      const panicSpeed =
        (row < CROWD_CIVILIAN_ROW_COUNT
          ? Phaser.Math.FloatBetween(95, 135)
          : Phaser.Math.FloatBetween(150, 195)) * this.panicSpeedScale;

      const entity: CrowdEntity = {
        sprite,
        shadow,
        dust,
        velocity: direction.clone().scale(baseSpeed * 0.4),
        indicator,
        row,
        animationKey,
        targetHeight,
        baseScale,
        baseSpeed,
        panicSpeed,
        direction,
        state: 'wandering',
        changeDirectionAt:
          this.scene.time.now + Phaser.Math.Between(1400, 3800),
        calmAt: 0,
        recoverStartedAt: 0,
        recoverUntil: 0,
        lastThreatAt: 0,
        indicatorUntil: 0,
        nextBounceAt: 0,
        threatX: null,
        threatY: null,
        escapeTargetX: null,
        escapeTargetY: null,
        escapeTargetUntil: 0,
        erraticAngle: 0,
        nextErraticAt: 0,
        hopStartedAt: 0,
        hopUntil: 0,
        hopHeight: 0,
        postureBlend: 0,
      };
      sprite.setData('crowdEntity', entity);
      this.entities.push(entity);
    }
  }

  private findSpawnPosition(
    sectorX: number,
    sectorY: number,
  ): { x: number; y: number } {
    let position = { x: 450, y: 450 };
    const sectorSize = 480;

    for (let attempt = 0; attempt < 12; attempt += 1) {
      const preferred = {
        x: Phaser.Math.Between(
          sectorX * sectorSize + 70,
          sectorX * sectorSize + sectorSize - 70,
        ),
        y: Phaser.Math.Between(
          sectorY * sectorSize + 70,
          sectorY * sectorSize + sectorSize - 70,
        ),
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
          ) < 64,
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
  ): number {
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
      return scale;
    }
    body.updateBounds();
    const bodySourceWidth = sourceWidth * 0.52;
    const bodySourceHeight = sourceHeight * 0.28;
    body.setSize(bodySourceWidth, bodySourceHeight, false);
    body.setOffset(
      frame.width * originX - bodySourceWidth / 2,
      frame.height * originY - bodySourceHeight,
    );
    return scale;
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

    if (now - this.lastImpactAt < 1800) {
      threats.push({
        x: this.lastImpactX,
        y: this.lastImpactY,
        radius: 240,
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

      const wasPanicked = entity.state === 'panicked';
      entity.state = 'panicked';
      entity.lastThreatAt = now;
      entity.calmAt = now + Phaser.Math.Between(1800, 3200);
      if (!wasPanicked) {
        this.showPanicIndicator(entity, now);
      } else {
        entity.indicatorUntil = Math.max(entity.indicatorUntil, now + 700);
      }
      entity.threatX = nearest.x;
      entity.threatY = nearest.y;
      if (
        entity.escapeTargetX === null ||
        entity.escapeTargetY === null ||
        now >= entity.escapeTargetUntil
      ) {
        this.chooseEscapeTarget(entity, nearest.x, nearest.y, now);
      }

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

  private showPanicIndicator(entity: CrowdEntity, now: number): void {
    const usePhrase = Math.random() < 0.05;
    const phrase = usePhrase
      ? PANIC_PHRASES[Phaser.Math.Between(0, PANIC_PHRASES.length - 1)]!
      : '!';
    entity.indicator
      .setText(phrase)
      .setFontSize(phrase === '!' ? 16 : 11)
      .setColor(phrase === '!' ? this.panicIndicatorColor : '#ef4444');
    entity.indicatorUntil = now + (phrase === '!' ? 1200 : 1700);
  }

  private chooseEscapeTarget(
    entity: CrowdEntity,
    threatX: number,
    threatY: number,
    now: number,
  ): void {
    const sprite = entity.sprite;
    let awayX = sprite.x - threatX;
    let awayY = sprite.y - threatY;
    const awayLength = Math.hypot(awayX, awayY);
    if (awayLength < 0.001) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      awayX = Math.cos(angle);
      awayY = Math.sin(angle);
    } else {
      awayX /= awayLength;
      awayY /= awayLength;
    }

    const awayAngle = Math.atan2(awayY, awayX);
    let best: { x: number; y: number } | null = null;
    let bestScore = -Infinity;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const angle = awayAngle + Phaser.Math.FloatBetween(-1, 1);
      const distance = Phaser.Math.FloatBetween(260, 480);
      const preferred = {
        x: sprite.x + Math.cos(angle) * distance,
        y: sprite.y + Math.sin(angle) * distance,
      };
      const candidate = this.findOpenPosition
        ? this.findOpenPosition(preferred, 26)
        : preferred;
      const selfDistance = Phaser.Math.Distance.Between(
        candidate.x,
        candidate.y,
        sprite.x,
        sprite.y,
      );
      if (selfDistance < 180) {
        continue;
      }

      let score = selfDistance * 0.35;
      for (const other of this.entities) {
        if (other === entity) continue;
        const otherDistance = Phaser.Math.Distance.Between(
          candidate.x,
          candidate.y,
          other.sprite.x,
          other.sprite.y,
        );
        if (otherDistance < 120) {
          score -= (120 - otherDistance) * 1.6;
        }
        if (other.escapeTargetX !== null && other.escapeTargetY !== null) {
          const targetDistance = Phaser.Math.Distance.Between(
            candidate.x,
            candidate.y,
            other.escapeTargetX,
            other.escapeTargetY,
          );
          if (targetDistance < 140) {
            score -= (140 - targetDistance) * 1.2;
          }
        }
      }
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    if (best) {
      entity.escapeTargetX = best.x;
      entity.escapeTargetY = best.y;
      entity.escapeTargetUntil = now + Phaser.Math.Between(2800, 4200);
      return;
    }

    const fallback = this.findOpenPosition
      ? this.findOpenPosition(
          { x: sprite.x + awayX * 420, y: sprite.y + awayY * 420 },
          26,
        )
      : { x: sprite.x + awayX * 420, y: sprite.y + awayY * 420 };
    entity.escapeTargetX = fallback.x;
    entity.escapeTargetY = fallback.y;
    entity.escapeTargetUntil = now + 3000;
  }

  private updateSteering(entity: CrowdEntity, now: number): void {
    const sprite = entity.sprite;

    if (entity.state === 'panicked' || entity.state === 'recovering') {
      const hasTarget = entity.escapeTargetX !== null && entity.escapeTargetY !== null;
      const reached =
        hasTarget &&
        Phaser.Math.Distance.Between(
          sprite.x,
          sprite.y,
          entity.escapeTargetX!,
          entity.escapeTargetY!,
        ) < 52;
      if (!hasTarget || reached || now >= entity.escapeTargetUntil) {
        const threatX = entity.threatX ?? sprite.x - entity.direction.x * 300;
        const threatY = entity.threatY ?? sprite.y - entity.direction.y * 300;
        this.chooseEscapeTarget(entity, threatX, threatY, now);
      }

      if (now >= entity.nextErraticAt) {
        const isAnimal = entity.row >= CROWD_CIVILIAN_ROW_COUNT;
        entity.erraticAngle = Phaser.Math.FloatBetween(
          isAnimal ? -0.85 : -0.45,
          isAnimal ? 0.85 : 0.45,
        );
        entity.nextErraticAt = now + Phaser.Math.Between(300, 700);
        if (isAnimal && Math.random() < 0.3) {
          entity.hopStartedAt = now;
          entity.hopUntil = now + 380;
          entity.hopHeight = Phaser.Math.FloatBetween(6, 12);
        }
      }

      let dx = entity.escapeTargetX! - sprite.x;
      let dy = entity.escapeTargetY! - sprite.y;
      const length = Math.hypot(dx, dy);
      if (length < 0.001) {
        dx = entity.direction.x;
        dy = entity.direction.y;
      } else {
        dx /= length;
        dy /= length;
      }
      const cos = Math.cos(entity.erraticAngle);
      const sin = Math.sin(entity.erraticAngle);
      entity.direction.set(dx * cos - dy * sin, dx * sin + dy * cos);
      return;
    }

    if (now >= entity.changeDirectionAt) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      entity.direction.set(Math.cos(angle), Math.sin(angle));
      entity.changeDirectionAt = now + Phaser.Math.Between(1400, 3800);
    }
  }
}
