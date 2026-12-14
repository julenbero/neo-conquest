import Phaser from 'phaser';
import type { PlayerController } from './PlayerController';
import type { WeaponSystem } from './WeaponSystem';
import type { VehicleSystem } from './VehicleSystem';
import { PICKUP_TEXTURE_KEYS } from './TextureGenerator';
import { soundEffects } from './SoundEffectSystem';

export type PickupType = 'shield' | 'weapon' | 'vehicle' | 'money';

const PICKUP_PLAN: readonly PickupType[] = [
  'shield',
  'money',
  'weapon',
  'shield',
  'vehicle',
  'money',
  'shield',
  'weapon',
  'money',
  'vehicle',
  'shield',
  'money',
  'weapon',
];

const MONEY_AMOUNTS = [100, 150, 250] as const;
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
const SHIELD_REWARD = 50;
const FALLBACK_HEAL = 12;

const PICKUP_COLORS: Record<PickupType, string> = {
  shield: '#7dd3fc',
  weapon: '#fbbf24',
  vehicle: '#facc15',
  money: '#4ade80',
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
  awaitingVehicleExit: boolean;
  weaponId: string | null;
  moneyAmount: number;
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
      this.player.restoreActiveShield(SHIELD_REWARD);
      if (this.player.shield > shieldBefore) {
        message = `+${SHIELD_REWARD} ESCUDO`;
      } else {
        this.player.healSquad(FALLBACK_HEAL, 0);
        message = `+${FALLBACK_HEAL} SALUD`;
      }
    } else if (pickup.type === 'weapon' && pickup.weaponId) {
      this.weaponSystem.equipWeapon(pickup.weaponId);
      message = this.weaponSystem.config.name.toUpperCase();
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
    for (const type of PICKUP_PLAN) {
      const position = this.findPickupPosition();
      const textureKey = PICKUP_TEXTURE_KEYS[type];
      const sprite = this.scene.physics.add.staticImage(
        position.x,
        position.y,
        textureKey,
      );
      sprite.setOrigin(0.5, 0.8);
      sprite.setScale(0.55);
      sprite.setDepth(position.y + 2);

      const glow = this.scene.add
        .ellipse(
          position.x,
          position.y + 3,
          30,
          10,
          type === 'shield'
            ? 0x22d3ee
            : type === 'money'
              ? 0x4ade80
              : 0xf59e0b,
          0.22,
        )
        .setDepth(position.y - 1);
      this.scene.tweens.add({
        targets: glow,
        alpha: { from: 0.12, to: 0.32 },
        duration: Phaser.Math.Between(650, 950),
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });

      const pickup: PickupEntity = {
        sprite,
        glow,
        awaitingVehicleExit: false,
        type,
        weaponId: type === 'weapon' ? this.nextWeaponPickupId() : null,
        moneyAmount:
          type === 'money'
            ? Phaser.Utils.Array.GetRandom([...MONEY_AMOUNTS])
            : 0,
        active: true,
        respawnAt: 0,
      };
      sprite.setData('pickup', pickup);
      this.group.add(sprite);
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

  private respawnPickup(pickup: PickupEntity): void {
    const position = this.findPickupPosition();
    if (pickup.type === 'weapon') {
      pickup.weaponId = this.nextWeaponPickupId();
    }
    if (pickup.type === 'money') {
      pickup.moneyAmount = Phaser.Utils.Array.GetRandom([...MONEY_AMOUNTS]);
    }
    pickup.sprite.setPosition(position.x, position.y);
    pickup.sprite.refreshBody();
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
