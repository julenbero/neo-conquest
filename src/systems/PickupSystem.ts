import Phaser from 'phaser';
import type { PlayerController } from './PlayerController';
import type { WeaponSystem } from './WeaponSystem';
import type { VehicleSystem } from './VehicleSystem';
import {
  DISTRICT_PICKUP_TEXTURE_KEYS,
  getGridSpriteBounds,
} from './TextureGenerator';
import { soundEffects } from './SoundEffectSystem';

export type PickupType =
  | 'shield'
  | 'heal'
  | 'weapon'
  | 'vehicle'
  | 'money'
  | 'ammo'
  | 'energy';

interface PickupDefinition {
  frame: number;
  type: PickupType;
  moneyAmount: number;
  shieldAmount: number;
  healAmount: number;
}

/** Frames de `district_pickups_grid.png`: 0-5 dinero, 6-11 utilidad. */
const PICKUP_DEFINITIONS: readonly PickupDefinition[] = [
  { frame: 0, type: 'money', moneyAmount: 100, shieldAmount: 0, healAmount: 0 },
  { frame: 1, type: 'money', moneyAmount: 250, shieldAmount: 0, healAmount: 0 },
  { frame: 2, type: 'money', moneyAmount: 500, shieldAmount: 0, healAmount: 0 },
  { frame: 3, type: 'money', moneyAmount: 850, shieldAmount: 0, healAmount: 0 },
  { frame: 4, type: 'money', moneyAmount: 1200, shieldAmount: 0, healAmount: 0 },
  { frame: 5, type: 'money', moneyAmount: 1800, shieldAmount: 0, healAmount: 0 },
  { frame: 6, type: 'shield', moneyAmount: 0, shieldAmount: 50, healAmount: 0 },
  { frame: 7, type: 'heal', moneyAmount: 0, shieldAmount: 0, healAmount: 35 },
  { frame: 8, type: 'vehicle', moneyAmount: 0, shieldAmount: 0, healAmount: 0 },
  { frame: 9, type: 'weapon', moneyAmount: 0, shieldAmount: 0, healAmount: 0 },
  { frame: 10, type: 'ammo', moneyAmount: 0, shieldAmount: 15, healAmount: 0 },
  { frame: 11, type: 'energy', moneyAmount: 0, shieldAmount: 35, healAmount: 12 },
];

const MONEY_DEFINITIONS = PICKUP_DEFINITIONS.slice(0, 6);

/** Secuencia inicial de frames repartidos por el distrito. */
const PICKUP_PLAN: readonly number[] = [6, 1, 9, 0, 8, 7, 2, 10, 4, 11, 5, 9, 3];
const CREDITS_REGISTRY_KEY = 'ndc-pickup-credits';

const WEAPON_PICKUP_IDS = [
  'wpn_rotary_cannon',
  'wpn_emp_smg',
  'wpn_plasma_shotgun',
  'wpn_pulse_carbine',
  'wpn_flamethrower',
  'wpn_railgun',
] as const;

const RESPAWN_MS = 35000;

const PICKUP_COLORS: Record<PickupType, string> = {
  shield: '#7dd3fc',
  heal: '#4ade80',
  weapon: '#fbbf24',
  vehicle: '#facc15',
  money: '#4ade80',
  ammo: '#fb923c',
  energy: '#c084fc',
};

const PICKUP_GLOW_COLORS: Record<PickupType, number> = {
  shield: 0x22d3ee,
  heal: 0x4ade80,
  weapon: 0xf59e0b,
  vehicle: 0xfacc15,
  money: 0x4ade80,
  ammo: 0xfb923c,
  energy: 0xa855f7,
};

export interface PickupSystemOptions {
  player: PlayerController;
  weaponSystem: WeaponSystem;
  vehicleSystem: VehicleSystem;
  findOpenPosition?: (
    preferred: { x: number; y: number },
    margin: number,
  ) => { x: number; y: number };
}

interface PickupEntity {
  sprite: Phaser.Types.Physics.Arcade.ImageWithStaticBody;
  glow: Phaser.GameObjects.Ellipse;
  type: PickupType;
  frame: number;
  awaitingVehicleExit: boolean;
  weaponId: string | null;
  moneyAmount: number;
  shieldAmount: number;
  healAmount: number;
  active: boolean;
  respawnAt: number;
}

/**
 * PickupSystem
 *
 * Recompensas recogibles repartidas por las calles del distrito: escudos,
 * cambios de arma, llaves del blindado y créditos en efectivo.
 * Cada recompensa reaparece en otro punto abierto tras un tiempo.
 */
export class PickupSystem {
  private readonly scene: Phaser.Scene;
  private readonly player: PlayerController;
  private readonly weaponSystem: WeaponSystem;
  private readonly vehicleSystem: VehicleSystem;
  private readonly findOpenPosition?: PickupSystemOptions['findOpenPosition'];
  private readonly group: Phaser.Physics.Arcade.StaticGroup;
  private readonly overlap: Phaser.Physics.Arcade.Collider;
  private readonly pickups: PickupEntity[] = [];
  private lastWeaponPickupId: string | null = null;
  private collectedCredits = 0;
  private destroyed = false;

  private readonly handleOverlap = (
    _playerObject:
      | Phaser.Types.Physics.Arcade.GameObjectWithBody
      | Phaser.Physics.Arcade.Body
      | Phaser.Physics.Arcade.StaticBody
      | Phaser.Tilemaps.Tile,
    pickupObject:
      | Phaser.Types.Physics.Arcade.GameObjectWithBody
      | Phaser.Physics.Arcade.Body
      | Phaser.Physics.Arcade.StaticBody
      | Phaser.Tilemaps.Tile,
  ): void => {
    const sprite = pickupObject as unknown as Phaser.Types.Physics.Arcade.ImageWithStaticBody;
    const pickup = sprite.getData('pickup') as PickupEntity | undefined;
    if (!pickup || !pickup.active || this.destroyed) {
      return;
    }

    let message = '';
    if (pickup.type === 'shield') {
      const shieldBefore = this.player.shield;
      this.player.restoreActiveShield(pickup.shieldAmount);
      if (this.player.shield > shieldBefore) {
        message = `+${pickup.shieldAmount} ESCUDO`;
      } else {
        this.player.healActive(12);
        message = '+12 SALUD';
      }
    } else if (pickup.type === 'heal') {
      this.player.healActive(pickup.healAmount);
      message = `+${pickup.healAmount} SALUD`;
    } else if (pickup.type === 'weapon' && pickup.weaponId) {
      this.weaponSystem.equipWeapon(pickup.weaponId);
      message = this.weaponSystem.config.name.toUpperCase();
    } else if (pickup.type === 'ammo') {
      this.weaponSystem.refillCurrentWeapon();
      this.player.restoreActiveShield(pickup.shieldAmount);
      soundEffects.play('reload');
      message = 'MUNICIÓN COMPLETA';
    } else if (pickup.type === 'energy') {
      this.player.restoreActiveShield(pickup.shieldAmount);
      this.player.healActive(pickup.healAmount);
      message = `+${pickup.shieldAmount} ESCUDO · +${pickup.healAmount} SALUD`;
    } else if (pickup.type === 'money') {
      this.collectedCredits += pickup.moneyAmount;
      this.scene.registry.set(CREDITS_REGISTRY_KEY, this.collectedCredits);
      message = `+${pickup.moneyAmount}¢`;
    } else if (pickup.type === 'vehicle') {
      if (!this.vehicleSystem.enterVehicleFromPickup()) {
        return;
      }
      message = '¡AL BLINDADO!';
    }

    if (pickup.type !== 'vehicle') {
      soundEffects.play('pickup');
    }
    this.consumePickup(pickup, message);
  };

  constructor(scene: Phaser.Scene, options: PickupSystemOptions) {
    this.scene = scene;
    this.player = options.player;
    this.weaponSystem = options.weaponSystem;
    this.vehicleSystem = options.vehicleSystem;
    this.findOpenPosition = options.findOpenPosition;
    const savedCredits = scene.registry.get(CREDITS_REGISTRY_KEY) as unknown;
    this.collectedCredits =
      typeof savedCredits === 'number' && Number.isFinite(savedCredits)
        ? Math.max(0, Math.floor(savedCredits))
        : 0;

    this.group = scene.physics.add.staticGroup();
    this.spawnPickups();
    this.overlap = scene.physics.add.overlap(
      this.player,
      this.group,
      this.handleOverlap,
      undefined,
      this,
    );

    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  /** Créditos totales recogidos en esta sesión de juego. */
  get creditsCollected(): number {
    return this.collectedCredits;
  }

  /** Reactiva las recompensas cuya cuenta atrás de reaparición ha terminado. */
  update(time: number): void {
    if (this.destroyed) {
      return;
    }

    for (const pickup of this.pickups) {
      if (pickup.active) {
        continue;
      }
      if (pickup.type === 'vehicle' && pickup.awaitingVehicleExit) {
        // La llave reaparece en otro lugar cuando el jugador abandona el
        // blindado (manualmente o al agotarse el tiempo de uso).
        if (
          this.vehicleSystem.isDriving ||
          this.vehicleSystem.isWrecked ||
          time < pickup.respawnAt
        ) {
          continue;
        }
      } else if (time < pickup.respawnAt) {
        continue;
      }
      this.respawnPickup(pickup);
    }
  }

  /** Retira recompensas y su collider de solape. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    this.overlap.destroy();
    for (const pickup of this.pickups) {
      pickup.glow.destroy();
      pickup.sprite.destroy();
    }
    this.pickups.length = 0;
    this.group.destroy();
  }

  private spawnPickups(): void {
    for (const frame of PICKUP_PLAN) {
      const definition = PICKUP_DEFINITIONS[frame]!;
      const position = this.findPickupPosition();
      const extractedKey = DISTRICT_PICKUP_TEXTURE_KEYS[frame]!;
      const useExtracted = this.scene.textures.exists(extractedKey);
      const sprite = this.scene.physics.add.staticImage(
        position.x,
        position.y,
        useExtracted ? extractedKey : 'district_pickups',
        useExtracted ? undefined : frame,
      );
      sprite.setDepth(position.y + 2);

      const glow = this.scene.add
        .ellipse(
          position.x,
          position.y + 3,
          34,
          12,
          PICKUP_GLOW_COLORS[definition.type],
          0.22,
        )
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(position.y - 1);
      this.scene.tweens.add({
        targets: glow,
        alpha: { from: 0.12, to: 0.34 },
        scaleX: { from: 0.9, to: 1.18 },
        scaleY: { from: 0.9, to: 1.18 },
        duration: Phaser.Math.Between(650, 950),
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });

      const pickup: PickupEntity = {
        sprite,
        glow,
        awaitingVehicleExit: false,
        type: definition.type,
        frame,
        weaponId: definition.type === 'weapon' ? this.nextWeaponPickupId() : null,
        moneyAmount: definition.moneyAmount,
        shieldAmount: definition.shieldAmount,
        healAmount: definition.healAmount,
        active: true,
        respawnAt: 0,
      };
      sprite.setData('pickup', pickup);
      this.group.add(sprite);
      this.applyPickupSpriteSize(sprite, frame);
      this.pickups.push(pickup);
    }
  }

  private findPickupPosition(): { x: number; y: number } {
    let position = { x: 450, y: 450 };

    for (let attempt = 0; attempt < 16; attempt += 1) {
      const preferred = {
        x: Phaser.Math.Between(80, 2320),
        y: Phaser.Math.Between(80, 2320),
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
      const nearVehicle =
        Phaser.Math.Distance.Between(
          position.x,
          position.y,
          this.vehicleSystem.sprite.x,
          this.vehicleSystem.sprite.y,
        ) < 90;
      const nearPickup = this.pickups.some(
        (pickup) =>
          Phaser.Math.Distance.Between(
            position.x,
            position.y,
            pickup.sprite.x,
            pickup.sprite.y,
          ) < 130,
      );
      if (!nearPlayer && !nearVehicle && !nearPickup) {
        break;
      }
    }

    return position;
  }

  private nextWeaponPickupId(): string {
    const candidates = WEAPON_PICKUP_IDS.filter(
      (id) =>
        id !== this.weaponSystem.activeWeaponId &&
        id !== this.lastWeaponPickupId,
    );
    const pool = candidates.length > 0 ? candidates : [...WEAPON_PICKUP_IDS];
    const weaponId = Phaser.Utils.Array.GetRandom(pool);
    this.lastWeaponPickupId = weaponId;
    return weaponId;
  }

  private consumePickup(pickup: PickupEntity, message: string): void {
    pickup.active = false;
    pickup.respawnAt = this.scene.time.now + RESPAWN_MS;
    pickup.sprite.setVisible(false);
    pickup.glow.setVisible(false);
    if (pickup.type === 'vehicle') {
      pickup.awaitingVehicleExit = true;
      pickup.respawnAt = this.scene.time.now + 1200;
    }
    const body = pickup.sprite.body as Phaser.Physics.Arcade.StaticBody | null;
    if (body) {
      body.enable = false;
    }

    if (message) {
      this.spawnFeedback(pickup.sprite.x, pickup.sprite.y, message, pickup.type);
    }
  }

  /**
   * Escala cada icono por su caja visible real (sin deformar la celda
   * completa 448×756) y ajusta el cuerpo estático a esa caja visible.
   */
  private applyPickupSpriteSize(
    sprite: Phaser.Types.Physics.Arcade.ImageWithStaticBody,
    frame: number,
  ): void {
    const frameWidth = 448;
    const frameHeight = 756;
    const extractedKey = DISTRICT_PICKUP_TEXTURE_KEYS[frame]!;
    const bounds = this.scene.textures.exists(extractedKey)
      ? getGridSpriteBounds(extractedKey)
      : undefined;

    if (bounds) {
      const scale = Math.min(56 / bounds.width, 42 / bounds.height);
      sprite.setOrigin(
        (bounds.x + bounds.width / 2) / frameWidth,
        (bounds.y + bounds.height) / frameHeight,
      );
      sprite.setDisplaySize(frameWidth * scale, frameHeight * scale);
      sprite.refreshBody();
      const body =
        sprite.body as Phaser.Physics.Arcade.StaticBody | null;
      if (body) {
        // StaticBody trabaja en píxeles de mundo: la caja visible y el
        // desplazamiento deben escalarse, no usarse en píxeles de textura.
        body.setSize(bounds.width * scale, bounds.height * scale, false);
        body.setOffset(bounds.x * scale, bounds.y * scale);
        // refreshBody/updateFromGameObject no suma el offset previo al
        // recolocar; reset() sí: posición = topLeft + offset visible.
        body.reset(sprite.x, sprite.y);
      }
      return;
    }

    sprite.setOrigin(0.5, 0.8);
    sprite.setDisplaySize(25, 42);
  }

  private respawnPickup(pickup: PickupEntity): void {
    const position = this.findPickupPosition();
    if (pickup.type === 'weapon') {
      pickup.weaponId = this.nextWeaponPickupId();
    }
    if (pickup.type === 'money') {
      const definition = Phaser.Utils.Array.GetRandom([...MONEY_DEFINITIONS]);
      pickup.frame = definition.frame;
      pickup.moneyAmount = definition.moneyAmount;
    }
    const extractedKey = DISTRICT_PICKUP_TEXTURE_KEYS[pickup.frame]!;
    if (this.scene.textures.exists(extractedKey)) {
      pickup.sprite.setTexture(extractedKey);
    } else {
      pickup.sprite.setTexture('district_pickups', pickup.frame);
    }
    pickup.sprite.setPosition(position.x, position.y);
    this.applyPickupSpriteSize(pickup.sprite, pickup.frame);
    pickup.glow.setFillStyle(PICKUP_GLOW_COLORS[pickup.type], 0.22);
    pickup.sprite.setVisible(true);
    pickup.sprite.setDepth(position.y + 2);
    pickup.glow.setPosition(position.x, position.y + 3);
    pickup.glow.setVisible(true);
    pickup.glow.setDepth(position.y - 1);
    pickup.awaitingVehicleExit = false;
    const body = pickup.sprite.body as Phaser.Physics.Arcade.StaticBody | null;
    if (body) {
      body.enable = true;
    }
    pickup.active = true;
  }

  private spawnFeedback(
    x: number,
    y: number,
    message: string,
    type: PickupType,
  ): void {
    const text = this.scene.add
      .text(x, y - 38, message, {
        fontFamily: 'monospace',
        fontSize: '14px',
        color: PICKUP_COLORS[type],
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(y + 30)
      .setShadow(0, 1, '#000000', 3, true, true);

    this.scene.tweens.add({
      targets: text,
      y: y - 64,
      alpha: 0,
      duration: 950,
      ease: 'Cubic.easeOut',
      onComplete: () => text.destroy(),
    });
  }
}
