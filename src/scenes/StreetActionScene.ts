import Phaser from 'phaser';
import { PlayerController } from '../systems/PlayerController';
import { VehicleSystem } from '../systems/VehicleSystem';
import { WeaponSystem } from '../systems/WeaponSystem';

const WORLD_WIDTH = 2400;
const WORLD_HEIGHT = 2400;

/** Ancho de las calles que separan cada manzana. */
const ROAD_WIDTH = 140;

/** Distancia entre los centros de dos manzanas consecutivas. */
const BLOCK_PITCH = 400;

/** Tamaño de la manzana (deja 70px de acera/calle a cada lado). */
const BLOCK_SIZE = 260;

/** Número de manzanas por eje (6 x 6 = 36 manzanas). */
const CITY_GRID = 6;

const NEON_COLORS = [0x22d3ee, 0xff2bd6, 0xa855f7];

/**
 * StreetActionScene
 *
 * Escena táctica cenital (estilo GTA 2 + Cyberdogs).
 * Contiene el escenario base: asfalto con cuadrícula neón, manzanas de
 * edificios con colisión estática, jugador y un vehículo conducido con `E`.
 * Todavía no hay enemigos.
 */
export class StreetActionScene extends Phaser.Scene {
  private buildings!: Phaser.Physics.Arcade.StaticGroup;
  private player!: PlayerController;
  private vehicleSystem!: VehicleSystem;
  private weaponSystem!: WeaponSystem;

  constructor() {
    super({ key: 'StreetActionScene' });
  }

  create(): void {
    this.physics.world.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    this.drawGround();
    this.buildings = this.physics.add.staticGroup();
    this.createCityBlocks();

    // Jugador en una intersección despejada de la ciudad.
    PlayerController.ensureTexture(this);
    this.player = new PlayerController(this, 450, 450);
    this.physics.add.collider(this.player, this.buildings);
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);

    // El pool de balas y los edificios ya existen: registramos el collider aquí.
    this.weaponSystem = new WeaponSystem(this, this.player);
    this.weaponSystem.registerBuildingCollisions(this.buildings);

    // Vehículo estacionado en la calle, a 50px del jugador.
    this.vehicleSystem = new VehicleSystem(
      this,
      this.player,
      this.buildings,
      400,
      450,
    );

    // El jugador no puede atravesar el vehículo cuando va a pie.
    this.physics.add.collider(
      this.player,
      this.vehicleSystem.sprite,
      undefined,
      () => !this.vehicleSystem.isDriving,
    );

    // Las balas impactan en el auto salvo cuando el jugador lo conduce.
    this.weaponSystem.registerVehicleCollisions(
      this.vehicleSystem.sprite,
      () => this.vehicleSystem.isDriving,
    );

    this.createSceneLabel();
  }

  update(_time: number, delta: number): void {
    this.weaponSystem.setFiringEnabled(!this.vehicleSystem.isDriving);
    this.player.update(delta);
    this.vehicleSystem.update(delta);
    this.weaponSystem.update(delta);
  }

  /** Pinta el asfalto, la cuadrícula sutil y las líneas de las calles. */
  private drawGround(): void {
    const ground = this.add.graphics();
    ground.setDepth(0);

    // Asfalto base.
    ground.fillStyle(0x0b0f19, 1);
    ground.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Superficie algo más clara en las calles interiores.
    ground.fillStyle(0x0f172a, 0.55);
    for (let i = 1; i <= CITY_GRID - 1; i++) {
      const axis = i * BLOCK_PITCH;
      ground.fillRect(axis - ROAD_WIDTH / 2, 0, ROAD_WIDTH, WORLD_HEIGHT);
      ground.fillRect(0, axis - ROAD_WIDTH / 2, WORLD_WIDTH, ROAD_WIDTH);
    }

    // Cuadrícula menor, muy sutil.
    ground.lineStyle(1, 0x334155, 0.16);
    for (let x = 0; x <= WORLD_WIDTH; x += 40) {
      ground.lineBetween(x, 0, x, WORLD_HEIGHT);
    }
    for (let y = 0; y <= WORLD_HEIGHT; y += 40) {
      ground.lineBetween(0, y, WORLD_WIDTH, y);
    }

    // Cuadrícula mayor con tinte cian.
    ground.lineStyle(1, 0x22d3ee, 0.07);
    for (let x = 0; x <= WORLD_WIDTH; x += 200) {
      ground.lineBetween(x, 0, x, WORLD_HEIGHT);
    }
    for (let y = 0; y <= WORLD_HEIGHT; y += 200) {
      ground.lineBetween(0, y, WORLD_WIDTH, y);
    }

    // Línea discontinua central de cada calle.
    ground.lineStyle(2, 0x22d3ee, 0.22);
    for (let i = 1; i <= CITY_GRID - 1; i++) {
      const axis = i * BLOCK_PITCH;
      this.drawDashedLine(ground, axis, 0, axis, WORLD_HEIGHT);
      this.drawDashedLine(ground, 0, axis, WORLD_WIDTH, axis);
    }
  }

  /** Recorre la cuadrícula y genera una variante de manzana en cada celda. */
  private createCityBlocks(): void {
    for (let row = 0; row < CITY_GRID; row++) {
      for (let col = 0; col < CITY_GRID; col++) {
        const centerX = BLOCK_PITCH / 2 + col * BLOCK_PITCH;
        const centerY = BLOCK_PITCH / 2 + row * BLOCK_PITCH;
        const color = NEON_COLORS[(col + row * 2) % NEON_COLORS.length]!;
        const variant = (col * 3 + row * 5 + col * row) % 5;

        this.createBlockVariant(centerX, centerY, variant, color);
      }
    }
  }

  /**
   * Distribuye uno o varios edificios dentro de una manzana de 260x260,
   * dejando calles y pequeños callejones libres entre ellos.
   */
  private createBlockVariant(
    centerX: number,
    centerY: number,
    variant: number,
    color: number,
  ): void {
    const half = BLOCK_SIZE / 2 - 18; // 112px desde el centro de la manzana
    const span = half * 2; // 224px

    switch (variant) {
      case 0:
        // Edificio único que ocupa casi toda la manzana.
        this.addBuilding(centerX, centerY, span, span, color);
        break;

      case 1:
        // Dos edificios apilados con un callejón horizontal.
        this.addBuilding(centerX, centerY - 56, span, 104, color);
        this.addBuilding(centerX, centerY + 56, span, 104, color);
        break;

      case 2:
        // Dos edificios separados por un callejón vertical.
        this.addBuilding(centerX - 56, centerY, 104, span, color);
        this.addBuilding(centerX + 56, centerY, 104, span, color);
        break;

      case 3:
        // Manzana en forma de L.
        this.addBuilding(centerX - 56, centerY, 104, span, color);
        this.addBuilding(centerX + 56, centerY - 56, 104, 104, color);
        break;

      default:
        // Edificio ancho arriba y dos torres abajo.
        this.addBuilding(centerX, centerY - 56, span, 104, color);
        this.addBuilding(centerX - 56, centerY + 56, 104, 104, color);
        this.addBuilding(centerX + 56, centerY + 56, 104, 104, color);
        break;
    }
  }

  /**
   * Añade un edificio rectangular con borde neón y su cuerpo físico estático.
   */
  private addBuilding(
    x: number,
    y: number,
    width: number,
    height: number,
    color: number,
  ): void {
    // Halo neón exterior (solo visual).
    this.add
      .rectangle(x, y, width + 14, height + 14, color, 0.07)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(1);

    // Edificio sólido con colisión.
    const building = this.add
      .rectangle(x, y, width, height, 0x0d1524, 1)
      .setStrokeStyle(2, color, 0.92)
      .setDepth(2);

    this.buildings.add(building);

    // Detalle interior y tira de luz en la azotea.
    this.add
      .rectangle(x, y, Math.max(width - 18, 0), Math.max(height - 18, 0), 0x000000, 0)
      .setStrokeStyle(1, color, 0.18)
      .setDepth(3);

    const stripWidth = Math.min(56, width * 0.35);
    this.add
      .rectangle(x - width / 2 + 14, y - height / 2 + 14, stripWidth, 3, color, 0.65)
      .setOrigin(0, 0.5)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(4);
  }

  /** Dibuja una línea discontinua entre dos puntos. */
  private drawDashedLine(
    graphics: Phaser.GameObjects.Graphics,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): void {
    const dashLength = 18;
    const gapLength = 16;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.hypot(dx, dy);

    if (length === 0) {
      return;
    }

    const ux = dx / length;
    const uy = dy / length;

    for (let offset = 0; offset < length; offset += dashLength + gapLength) {
      const end = Math.min(offset + dashLength, length);
      graphics.lineBetween(
        x1 + ux * offset,
        y1 + uy * offset,
        x1 + ux * end,
        y1 + uy * end,
      );
    }
  }

  /** Etiqueta fija sobre la cámara para identificar la escena. */
  private createSceneLabel(): void {
    const { width } = this.scale;

    this.add
      .text(width / 2, 34, 'NEO-DISTRICT CONQUEST', {
        fontFamily: 'monospace',
        fontSize: '28px',
        color: '#22d3ee',
        align: 'center',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setShadow(0, 0, '#22d3ee', 8, true, true)
      .setDepth(100);

    this.add
      .text(width / 2, 66, 'StreetActionScene', {
        fontFamily: 'monospace',
        fontSize: '16px',
        color: '#64748b',
        align: 'center',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(100);
  }
}
