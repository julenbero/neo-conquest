import Phaser from 'phaser';
import type { PlayerController } from './PlayerController';
import type { VehicleSystem } from './VehicleSystem';
import {
  HELICOPTER_MODELS,
  HELICOPTER_TEXTURE_KEYS,
  getGridSpriteBounds,
  type HelicopterModel,
} from './TextureGenerator';
import { soundEffects } from './SoundEffectSystem';

const WORLD_MIN = 140;
const WORLD_MAX = 2260;
const HELI_DEPTH = 3000;
const WAYPOINT_REACHED_DISTANCE = 80;
const SPOT_POOL_WIDTH = 116;
const SPOT_POOL_HEIGHT = 52;

interface Helicopter {
  model: HelicopterModel;
  sprite: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Ellipse;
  rotor: Phaser.GameObjects.Ellipse;
  cone: Phaser.GameObjects.Graphics;
  pool: Phaser.GameObjects.Graphics;
  position: Phaser.Math.Vector2;
  velocity: Phaser.Math.Vector2;
  waypoint: Phaser.Math.Vector2;
  waypointDeadline: number;
  speed: number;
  targetHeight: number;
  phase: number;
  frameKey: string;
  detectionProgress: number;
  trackingUntil: number;
  alerted: boolean;
}

export interface HelicopterSystemOptions {
  player: PlayerController;
  vehicleSystem: VehicleSystem;
}

/**
 * HelicopterSystem
 *
 * Helicópteros de patrulla que sobrevuelan todo el distrito siguiendo
 * waypoints aleatorios y barren el suelo con un cono reflector. No tienen
 * colisiones: vuelan por encima de edificios, runners y vehículos.
 */
export class HelicopterSystem {
  private readonly scene: Phaser.Scene;
  private readonly player: PlayerController;
  private readonly vehicleSystem: VehicleSystem;
  private readonly helicopters: Helicopter[] = [];
  private readonly alertTexts = new Set<Phaser.GameObjects.Text>();
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: HelicopterSystemOptions) {
    this.scene = scene;
    this.player = options.player;
    this.vehicleSystem = options.vehicleSystem;

    this.spawnHelicopters();
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  /** Número de helicópteros activos. */
  get count(): number {
    return this.helicopters.length;
  }

  /** Entidades activas (diagnóstico). */
  get entities(): readonly Helicopter[] {
    return this.helicopters;
  }

  update(time: number, delta: number): void {
    if (this.destroyed) {
      return;
    }

    const deltaSeconds = Math.min(delta / 1000, 0.05);
    const target = this.vehicleSystem.isDriving
      ? this.vehicleSystem.sprite
      : this.player;

    for (const heli of this.helicopters) {
      const tracking = time < heli.trackingUntil;

      if (tracking) {
        heli.waypoint.set(target.x + 90, target.y - 60);
      } else if (
        Phaser.Math.Distance.Between(
          heli.position.x,
          heli.position.y,
          heli.waypoint.x,
          heli.waypoint.y,
        ) < WAYPOINT_REACHED_DISTANCE ||
        time >= heli.waypointDeadline
      ) {
        this.chooseWaypoint(heli, time);
      }

      let desiredX = heli.waypoint.x - heli.position.x;
      let desiredY = heli.waypoint.y - heli.position.y;
      const desiredLength = Math.hypot(desiredX, desiredY);
      const targetSpeed = heli.speed * (tracking ? 0.75 : 1);
      if (desiredLength > 0.001) {
        desiredX = (desiredX / desiredLength) * targetSpeed;
        desiredY = (desiredY / desiredLength) * targetSpeed;
      } else {
        desiredX = 0;
        desiredY = 0;
      }

      const maxDelta = 240 * deltaSeconds;
      let dvx = desiredX - heli.velocity.x;
      let dvy = desiredY - heli.velocity.y;
      const dvLength = Math.hypot(dvx, dvy);
      if (dvLength > maxDelta && dvLength > 0.001) {
        dvx *= maxDelta / dvLength;
        dvy *= maxDelta / dvLength;
      }
      heli.velocity.x += dvx;
      heli.velocity.y += dvy;
      heli.position.x += heli.velocity.x * deltaSeconds;
      heli.position.y += heli.velocity.y * deltaSeconds;

      // Rebote suave en los límites del distrito.
      if (heli.position.x < WORLD_MIN) {
        heli.position.x = WORLD_MIN;
        heli.velocity.x = Math.abs(heli.velocity.x);
      }
      if (heli.position.x > WORLD_MAX) {
        heli.position.x = WORLD_MAX;
        heli.velocity.x = -Math.abs(heli.velocity.x);
      }
      if (heli.position.y < WORLD_MIN) {
        heli.position.y = WORLD_MIN;
        heli.velocity.y = Math.abs(heli.velocity.y);
      }
      if (heli.position.y > WORLD_MAX) {
        heli.position.y = WORLD_MAX;
        heli.velocity.y = -Math.abs(heli.velocity.y);
      }

      this.updateAppearance(heli, time, deltaSeconds);
      this.updateSearchlight(heli, time, delta, target.x, target.y);
    }
  }

  /** Libera sprites, sombras, conos y textos de alerta. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    for (const text of this.alertTexts) {
      text.destroy();
    }
    this.alertTexts.clear();

    for (const heli of this.helicopters) {
      heli.pool.destroy();
      heli.cone.destroy();
      heli.rotor.destroy();
      heli.shadow.destroy();
      heli.sprite.destroy();
    }
    this.helicopters.length = 0;
  }

  private spawnHelicopters(): void {
    const count = Phaser.Math.Between(1, 3);
    const models = Phaser.Utils.Array.Shuffle([...HELICOPTER_MODELS]).slice(
      0,
      count,
    );

    models.forEach((model, index) => {
      const frameKeys = HELICOPTER_TEXTURE_KEYS[model];
      const initialKey =
        frameKeys.find((key) => this.scene.textures.exists(key)) ??
        frameKeys[2]!;
      const position = {
        x: Phaser.Math.Between(WORLD_MIN + 60, WORLD_MAX - 60),
        y: Phaser.Math.Between(WORLD_MIN + 60, WORLD_MAX - 60),
      };
      const targetHeight = model === 'transport' ? 88 : model === 'attack' ? 82 : 78;
      const sprite = this.scene.add
        .image(position.x, position.y, initialKey)
        .setDepth(HELI_DEPTH + index)
        .setVisible(this.scene.textures.exists(initialKey));
      this.applyHelicopterSize(sprite, initialKey, targetHeight);

      const shadow = this.scene.add
        .ellipse(position.x + 26, position.y + 74, 70, 18, 0x000000, 0.25)
        .setDepth(position.y + 73);
      const rotor = this.scene.add
        .ellipse(position.x, position.y - 10, 90, 26, 0xffffff, 0.14)
        .setDepth(HELI_DEPTH + index + 1);
      const cone = this.scene.add.graphics().setDepth(HELI_DEPTH - 10);
      const pool = this.scene.add.graphics().setDepth(position.y + 70);

      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const speed =
        model === 'attack'
          ? Phaser.Math.Between(165, 205)
          : model === 'police'
            ? Phaser.Math.Between(145, 180)
            : Phaser.Math.Between(125, 155);
      const heli: Helicopter = {
        model,
        sprite,
        shadow,
        rotor,
        cone,
        pool,
        position: new Phaser.Math.Vector2(position.x, position.y),
        velocity: new Phaser.Math.Vector2(
          Math.cos(angle) * speed * 0.5,
          Math.sin(angle) * speed * 0.5,
        ),
        waypoint: new Phaser.Math.Vector2(position.x, position.y),
        waypointDeadline: 0,
        speed,
        targetHeight,
        phase: Math.random() * Math.PI * 2,
        frameKey: initialKey,
        detectionProgress: 0,
        trackingUntil: 0,
        alerted: false,
      };
      this.chooseWaypoint(heli, this.scene.time.now);
      this.helicopters.push(heli);
    });
  }

  private chooseWaypoint(heli: Helicopter, now: number): void {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const candidate = {
        x: Phaser.Math.Between(WORLD_MIN, WORLD_MAX),
        y: Phaser.Math.Between(WORLD_MIN, WORLD_MAX),
      };
      if (
        Phaser.Math.Distance.Between(
          candidate.x,
          candidate.y,
          heli.position.x,
          heli.position.y,
        ) >= 280
      ) {
        heli.waypoint.set(candidate.x, candidate.y);
        heli.waypointDeadline = now + Phaser.Math.Between(6000, 11000);
        return;
      }
    }
    heli.waypoint.set(
      Phaser.Math.Clamp(heli.position.x + Phaser.Math.Between(-600, 600), WORLD_MIN, WORLD_MAX),
      Phaser.Math.Clamp(heli.position.y + Phaser.Math.Between(-600, 600), WORLD_MIN, WORLD_MAX),
    );
    heli.waypointDeadline = now + 8000;
  }

  private applyHelicopterSize(
    sprite: Phaser.GameObjects.Image,
    textureKey: string,
    targetHeight: number,
  ): number {
    const frame = this.scene.textures.get(textureKey).get();
    const bounds = getGridSpriteBounds(textureKey);
    const sourceHeight = bounds?.height ?? frame.height;
    const scale = targetHeight / sourceHeight;
    sprite.setOrigin(0.5, 0.5);
    sprite.setScale(scale);
    sprite.setRotation(0);
    return scale;
  }

  private frameForVelocity(velocity: Phaser.Math.Vector2): {
    frameIndex: number;
    flipX: boolean;
  } {
    const angle = Math.atan2(velocity.y, velocity.x);
    const normalized = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const sector = Math.round(normalized / (Math.PI / 4)) % 8;
    // Sectores (y hacia abajo): 0=E, 1=SE, 2=S, 3=SW, 4=W, 5=NW, 6=N, 7=NE.
    switch (sector) {
      case 1:
        return { frameIndex: 1, flipX: false };
      case 2:
        return { frameIndex: 0, flipX: false };
      case 3:
        return { frameIndex: 1, flipX: true };
      case 4:
        return { frameIndex: 6, flipX: false };
      case 5:
        return { frameIndex: 5, flipX: false };
      case 6:
        return { frameIndex: 4, flipX: false };
      case 7:
        return { frameIndex: 3, flipX: false };
      default:
        return { frameIndex: 2, flipX: false };
    }
  }

  private updateAppearance(heli: Helicopter, time: number, _deltaSeconds: number): void {
    const bob = Math.sin(time / 260 + heli.phase) * 3;
    heli.sprite.setPosition(heli.position.x, heli.position.y + bob);
    heli.sprite.setRotation(0);

    const { frameIndex, flipX } = this.frameForVelocity(heli.velocity);
    const frameKey = HELICOPTER_TEXTURE_KEYS[heli.model][frameIndex]!;
    if (frameKey !== heli.frameKey && this.scene.textures.exists(frameKey)) {
      heli.frameKey = frameKey;
      heli.sprite.setTexture(frameKey);
      this.applyHelicopterSize(heli.sprite, frameKey, heli.targetHeight);
    }
    heli.sprite.setFlipX(flipX);

    const groundX = heli.position.x + 26;
    const groundY = heli.position.y + 74;
    heli.shadow.setPosition(groundX, groundY);
    heli.shadow.setDepth(groundY - 0.05);
    heli.shadow.setDisplaySize(
      heli.sprite.displayWidth * 0.85,
      Math.max(12, heli.sprite.displayHeight * 0.22),
    );

    const rotorPulse = 1 + Math.sin(time / 45 + heli.phase) * 0.04;
    heli.rotor.setPosition(heli.position.x, heli.position.y + bob - heli.sprite.displayHeight * 0.18);
    heli.rotor.setDisplaySize(
      heli.sprite.displayWidth * 1.08 * rotorPulse,
      heli.sprite.displayHeight * 0.3,
    );
  }

  private updateSearchlight(
    heli: Helicopter,
    time: number,
    delta: number,
    targetX: number,
    targetY: number,
  ): void {
    const tracking = time < heli.trackingUntil;
    let spotX: number;
    let spotY: number;

    if (tracking) {
      spotX = targetX;
      spotY = targetY + 4;
    } else {
      const heading = Math.atan2(heli.velocity.y, heli.velocity.x);
      const sweep = heading + Math.sin(time / 650 + heli.phase) * 0.65;
      spotX = heli.position.x + Math.cos(sweep) * 135;
      spotY = heli.position.y + 72 + Math.sin(sweep) * 38;
    }
    spotX = Phaser.Math.Clamp(spotX, 30, 2370);
    spotY = Phaser.Math.Clamp(spotY, 30, 2370);

    const dx = (targetX - spotX) / (SPOT_POOL_WIDTH / 2);
    const dy = (targetY - spotY) / (SPOT_POOL_HEIGHT / 2);
    const insidePool = dx * dx + dy * dy <= 1;
    if (insidePool) {
      heli.detectionProgress = Math.min(1, heli.detectionProgress + delta / 800);
    } else {
      heli.detectionProgress = Math.max(0, heli.detectionProgress - delta / 1200);
    }

    if (heli.detectionProgress >= 1 && !heli.alerted) {
      heli.alerted = true;
      heli.trackingUntil = time + 2500;
      soundEffects.play('alarm');
      this.spawnAlertText(targetX, targetY);
    }
    if (tracking && time >= heli.trackingUntil) {
      heli.alerted = false;
      heli.detectionProgress = 0.35;
    }

    const detected = heli.detectionProgress > 0.25;
    const coneColor = detected ? 0xffb703 : 0x9be7ff;
    const originX = heli.position.x;
    const originY = heli.position.y + heli.sprite.displayHeight * 0.18;
    heli.cone.clear();
    const layers = [
      { width: 62, alpha: 0.05 },
      { width: 42, alpha: 0.09 },
      { width: 24, alpha: 0.16 },
    ];
    for (const layer of layers) {
      heli.cone.fillStyle(coneColor, layer.alpha);
      heli.cone.fillTriangle(
        originX,
        originY,
        spotX - layer.width,
        spotY,
        spotX + layer.width,
        spotY,
      );
    }
    heli.cone.setDepth(HELI_DEPTH - 10);

    heli.pool.clear();
    heli.pool.fillStyle(detected ? 0xffb703 : 0xbfe9ff, detected ? 0.34 : 0.24);
    heli.pool.fillEllipse(spotX, spotY, SPOT_POOL_WIDTH, SPOT_POOL_HEIGHT);
    heli.pool.lineStyle(2, detected ? 0xef4444 : 0x9be7ff, 0.8);
    heli.pool.strokeEllipse(spotX, spotY, SPOT_POOL_WIDTH, SPOT_POOL_HEIGHT);
    const tick = 10;
    heli.pool.lineBetween(spotX - SPOT_POOL_WIDTH / 2, spotY, spotX - SPOT_POOL_WIDTH / 2 + tick, spotY);
    heli.pool.lineBetween(spotX + SPOT_POOL_WIDTH / 2, spotY, spotX + SPOT_POOL_WIDTH / 2 - tick, spotY);
    heli.pool.lineBetween(spotX, spotY - SPOT_POOL_HEIGHT / 2, spotX, spotY - SPOT_POOL_HEIGHT / 2 + tick);
    heli.pool.lineBetween(spotX, spotY + SPOT_POOL_HEIGHT / 2, spotX, spotY + SPOT_POOL_HEIGHT / 2 - tick);
    if (heli.detectionProgress > 0) {
      const ringScale = 0.45 + heli.detectionProgress * 0.55;
      heli.pool.lineStyle(2, 0xef4444, 0.75);
      heli.pool.strokeEllipse(
        spotX,
        spotY,
        SPOT_POOL_WIDTH * ringScale,
        SPOT_POOL_HEIGHT * ringScale,
      );
    }
    heli.pool.setDepth(spotY + 1);
  }

  private spawnAlertText(x: number, y: number): void {
    const text = this.scene.add
      .text(x, y - 42, '¡DETECTADO!', {
        fontFamily: 'monospace',
        fontSize: '13px',
        color: '#ef4444',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(y + 40)
      .setShadow(0, 1, '#000000', 3, true, true);
    this.alertTexts.add(text);
    this.scene.tweens.add({
      targets: text,
      y: y - 66,
      alpha: 0,
      duration: 950,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.alertTexts.delete(text);
        text.destroy();
      },
    });
  }
}
