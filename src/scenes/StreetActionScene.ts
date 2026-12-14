import Phaser from 'phaser';
import {
  PlayerController,
  type RunnerProfile,
} from '../systems/PlayerController';
import { VehicleSystem } from '../systems/VehicleSystem';
import { WeaponSystem } from '../systems/WeaponSystem';
import { EnemyAISystem } from '../systems/EnemyAISystem';
import { CrowdSystem } from '../systems/CrowdSystem';
import { PickupSystem } from '../systems/PickupSystem';
import { HelicopterSystem } from '../systems/HelicopterSystem';
import {
  getDistrictPersonality,
  type DistrictPersonality,
} from '../systems/DistrictPersonality';
import {
  FLAME_PARTICLE_TEXTURE_KEY,
  PROP_TEXTURE_KEYS,
  SMOKE_PARTICLE_TEXTURE_KEY,
  TextureGenerator,
  getBuildingTexturePool,
  getGridSpriteBounds,
  preloadExternalSprites,
  type BuildingChaosLevel,
} from '../systems/TextureGenerator';
import { HudOverlay } from '../ui/HudOverlay';
import {
  SQUAD_SNAPSHOT_KEY,
  type IncursionData,
  type SquadSnapshot,
} from '../types/strategy';
import {
  COMBAT_DAMAGE_EVENT,
  PLAYER_FIRED_EVENT,
  type CombatDamageEvent,
} from '../types/combat';

const WORLD_WIDTH = 2400;
const WORLD_HEIGHT = 2400;

/** Ancho de las calles que separan cada manzana. */
const ROAD_WIDTH = 140;

/** Distancia entre los centros de dos manzanas consecutivas. */
const BLOCK_PITCH = 400;

/** Número de manzanas por eje (6 x 6 = 36 manzanas). */
const CITY_GRID = 6;

/** Ancho de la acera que invade la calzada en cada manzana. */
const SIDEWALK_MARGIN = 22;

/** Medidas de los pasos de cebra en las intersecciones. */
const CROSSWALK_BAND = 30;
const CROSSWALK_STRIPE = 6;
const CROSSWALK_GAP = 5;

/** Margen alrededor del viewport para activar efectos de edificios. */
const BUILDING_FIRE_VIEW_MARGIN = 180;

/** Máximo de edificios dañados con emisores activos a la vez. */
const MAX_ACTIVE_BUILDING_FIRE_EFFECTS = 18;

/** Intervalo de actualización de la selección de emisores, en ms. */
const BUILDING_FIRE_UPDATE_INTERVAL_MS = 220;

type ActionPropKind = 'lamp' | 'hydrant' | 'grate' | 'decor';

interface ActionProp {
  sprite: Phaser.GameObjects.Image;
  kind: ActionPropKind;
  hp: number;
  maxHp: number;
  frame: number;
  cone?: Phaser.GameObjects.Graphics;
  glow?: Phaser.GameObjects.Ellipse;
  flames?: Phaser.GameObjects.Particles.ParticleEmitter;
  smoke?: Phaser.GameObjects.Particles.ParticleEmitter;
  water?: Phaser.GameObjects.Particles.ParticleEmitter;
  sparks?: Phaser.GameObjects.Particles.ParticleEmitter;
  leaking: boolean;
  activeFire: boolean;
  sparksUntil: number;
  lastDamageAt: number;
  nextBurnAt: number;
}

interface BuildingFireEffect {
  x: number;
  y: number;
  baseY: number;
  column: number;
  smoke: Phaser.GameObjects.Particles.ParticleEmitter;
  flames: Phaser.GameObjects.Particles.ParticleEmitter;
  glow: Phaser.GameObjects.Image;
}

interface CityRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CityBlockLayout {
  row: number;
  col: number;
  /** Rectángulo exterior de la manzana (sin contar la acera). */
  outer: CityRect;
  /** Lotes edificables dentro de la manzana (sin solapes). */
  lots: CityRect[];
  /** Plaza interior opcional (espacio abierto transitable). */
  plaza: CityRect | null;
}

/** Hash FNV-1a de un texto, para sembrar el generador procedural. */
function hashMapSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Generador pseudoaleatorio determinista mulberry32. */
function createSeededRandom(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Capas fijas por encima de cualquier sprite ordenado por Y. */
const DEPTH_ABILITY_FX = 15000;
const DEPTH_FLOATING_TEXT = 16000;
const DEPTH_NOTICE_BACK = 30000;
const DEPTH_NOTICE = 30001;
const DEPTH_SCENE_LABEL = 30002;

/** Dummies de prueba: objetivo estático con barra de vida. */
const DUMMY_TEXTURE_KEY = 'dummy-target';
const DUMMY_SIZE = 26;
const DUMMY_HP = 140;
const DUMMY_BAR_WIDTH = 34;
const DUMMY_BAR_HEIGHT = 5;
const DUMMY_BAR_DEPTH = 14000;

/** Daño por atropello: requiere velocidad mínima y escala con la velocidad. */
const VEHICLE_RAM_MIN_SPEED = 150;
const VEHICLE_RAM_INSTANT_SPEED = 320;
const VEHICLE_RAM_DAMAGE_PER_SPEED = 0.5;
const VEHICLE_RAM_COOLDOWN_MS = 250;

const DUMMY_HIT_FLASH_MS = 70;

/** Habilidades activas del escuadrón. */
const REX_SHIELD_DURATION_MS = 6000;
const REX_SHIELD_RESTORE = 40;
const VAL_EMP_RADIUS = 220;
const VAL_EMP_DAMAGE = 70;
const KAI_SPRINT_DURATION_MS = 3000;
const CHIP_HEAL_INTERVAL_MS = 1000;
const CHIP_HEAL_HP_PER_TICK = 6;
const CHIP_HEAL_SHIELD_PER_TICK = 8;
const CHIP_INITIAL_HEAL_HP = 20;
const CHIP_INITIAL_HEAL_SHIELD = 25;
/**
 * Objetivo estático de prueba. Muestra una barra de vida simple encima,
 * destella al recibir daño y se destruye al quedarse sin HP.
 */
class DummyTarget extends Phaser.Physics.Arcade.Sprite {
  readonly maxHp = DUMMY_HP;
  hp = DUMMY_HP;

  private readonly barBack: Phaser.GameObjects.Rectangle;
  private readonly barFill: Phaser.GameObjects.Rectangle;
  private lastRamAt = -Infinity;
  private flashTimer?: Phaser.Time.TimerEvent;

  static ensureTexture(scene: Phaser.Scene): void {
    if (scene.textures.exists(DUMMY_TEXTURE_KEY)) {
      return;
    }

    const graphics = scene.make.graphics({ x: 0, y: 0 }, false);

    // Sombra.
    graphics.fillStyle(0x000000, 0.35);
    graphics.fillCircle(13, 14, 12);

    // Cuerpo y borde del dummy.
    graphics.fillStyle(0x2a0f1a, 1);
    graphics.fillCircle(13, 13, 11);
    graphics.lineStyle(2, 0xff2bd6, 0.95);
    graphics.strokeCircle(13, 13, 11);

    // Anillo interior.
    graphics.lineStyle(1, 0xff6b6b, 0.65);
    graphics.strokeCircle(13, 13, 6);

    // Ojo central.
    graphics.fillStyle(0xfca5a5, 1);
    graphics.fillCircle(13, 13, 3);

    graphics.generateTexture(DUMMY_TEXTURE_KEY, DUMMY_SIZE, DUMMY_SIZE);
    graphics.destroy();
  }

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, DUMMY_TEXTURE_KEY);
    scene.add.existing(this);

    this.setDepth(y);

    this.barBack = scene.add
      .rectangle(x, y - 24, DUMMY_BAR_WIDTH, DUMMY_BAR_HEIGHT, 0x0b0f19, 0.92)
      .setStrokeStyle(1, 0x64748b, 0.9)
      .setDepth(DUMMY_BAR_DEPTH);

    this.barFill = scene.add
      .rectangle(
        x - DUMMY_BAR_WIDTH / 2 + 1,
        y - 24,
        DUMMY_BAR_WIDTH - 2,
        DUMMY_BAR_HEIGHT - 2,
        0x22c55e,
        1,
      )
      .setOrigin(0, 0.5)
      .setDepth(DUMMY_BAR_DEPTH + 1);
  }

  /** Indica si el dummy sigue vivo (activo y con HP). */
  get isAlive(): boolean {
    return this.active && this.hp > 0;
  }

  /** Aplica daño, actualiza la barra y devuelve true si ha sido destruido. */
  applyDamage(amount: number): boolean {
    if (!this.active || !Number.isFinite(amount) || amount <= 0) {
      return false;
    }

    this.hp = Math.max(0, this.hp - amount);

    // Mientras siga vivo, su cuerpo debe permanecer habilitado.
    if (this.hp > 0) {
      const body = this.body as Phaser.Physics.Arcade.StaticBody | null;
      if (body) {
        body.enable = true;
      }
    }

    const ratio = this.hp / this.maxHp;

    this.barFill.setScale(ratio, 1);
    this.barFill.setFillStyle(
      ratio > 0.5 ? 0x22c55e : ratio > 0.25 ? 0xf59e0b : 0xef4444,
    );

    this.flash();

    if (this.hp <= 0) {
      this.destroyTarget();
      return true;
    }

    return false;
  }

  /** El atropello solo puede aplicarse una vez por ventana de tiempo. */
  canRam(now: number): boolean {
    return this.active && now - this.lastRamAt >= VEHICLE_RAM_COOLDOWN_MS;
  }

  markRam(now: number): void {
    this.lastRamAt = now;
  }

  /** Tinta el dummy de púrpura para representar el aturdimiento del EMP. */
  applyStun(durationMs: number): void {
    if (!this.active) {
      return;
    }

    this.flashTimer?.remove(false);
    this.setTintFill(0xa855f7);

    this.flashTimer = this.scene.time.delayedCall(durationMs, () => {
      if (this.active) {
        this.clearTint();
      }
    });
  }

  private flash(): void {
    this.flashTimer?.remove(false);
    this.setTintFill(0xffffff);

    this.flashTimer = this.scene.time.delayedCall(
      DUMMY_HIT_FLASH_MS,
      () => {
        if (this.active) {
          this.clearTint();
        }
      },
    );
  }

  private destroyTarget(): void {
    if (!this.active) {
      return;
    }

    // Desactiva el cuerpo de inmediato para que no reciba más impactos.
    const body = this.body as Phaser.Physics.Arcade.StaticBody | null;
    if (body) {
      body.enable = false;
    }

    this.setActive(false);
    this.setVisible(false);
    this.barBack.destroy();
    this.barFill.destroy();

    // El sprite se elimina al final del frame para no romper la iteración
    // de colisiones de Arcade en curso.
    this.scene.time.delayedCall(0, () => this.destroy());
  }
}

/**
 * StreetActionScene
 *
 * Escena táctica cenital (estilo GTA 2 + Cyberdogs).
 * Contiene el escenario base: asfalto con cuadrícula neón, manzanas de
 * edificios con colisión estática, jugador, vehículo conducido con `E` y
 * tres dummies de prueba para validar combate y atropellos.
 */
export class StreetActionScene extends Phaser.Scene {
  private buildings!: Phaser.Physics.Arcade.StaticGroup;
  private player!: PlayerController;
  private vehicleSystem!: VehicleSystem;
  private weaponSystem!: WeaponSystem;
  private dummies!: Phaser.Physics.Arcade.StaticGroup;
  private enemyAiSystem!: EnemyAISystem;
  private crowdSystem: CrowdSystem | null = null;
  private pickupSystem: PickupSystem | null = null;
  private helicopterSystem: HelicopterSystem | null = null;
  private districtPersonality: DistrictPersonality = getDistrictPersonality();
  private hud!: HudOverlay;
  private runnerKeys!: Phaser.Input.Keyboard.Key[];
  private abilitySpaceKey!: Phaser.Input.Keyboard.Key;
  private abilityQKey!: Phaser.Input.Keyboard.Key;
  private shieldAura!: Phaser.GameObjects.Graphics;
  private sprintAura!: Phaser.GameObjects.Arc;
  private chipAura!: Phaser.GameObjects.Arc;
  private chipAuraUntil = 0;
  private chipHealAccumulator = 0;
  private incursionData?: IncursionData;
  private resolutionPending = false;
  private resolutionNotice!: Phaser.GameObjects.Text;
  private resolutionNoticeBack!: Phaser.GameObjects.Rectangle;
  private movementDebugText!: Phaser.GameObjects.Text;
  private activeRunnerBeam: Phaser.GameObjects.Graphics | null = null;
  private activeRunnerBeamStartedAt = 0;
  private activeRunnerBaseScaleX = 0;
  private activeRunnerBaseScaleY = 0;
  private activeRunnerTubeSuppressed = false;
  private sceneTitleText!: Phaser.GameObjects.Text;
  private sceneSubtitleText!: Phaser.GameObjects.Text;
  private buildingTexturePool: string[] = [];
  private buildingChaosLevel: BuildingChaosLevel = 'stable';
  private buildingFireEffects: BuildingFireEffect[] = [];
  private actionProps: ActionProp[] = [];
  private actionPropPlacementIndex = 0;
  private lampPropCount = 0;
  private hydrantPropCount = 0;
  private decorPropCount = 0;
  private gratePropCount = 0;
  private actionPropTargets!: Phaser.Physics.Arcade.StaticGroup;
  private nextBuildingFireEffectsAt = 0;
  private lastBuildingTextureKey: string | null = null;
  private mapSeed = 1;
  private cityLayout: CityBlockLayout[] = [];

  private readonly handleResize = (gameSize: Phaser.Structs.Size): void => {
    const { width, height } = gameSize;
    const camera = this.cameras.main;
    camera.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    camera.setViewport(0, 0, width, height);
    // Encuadre estable: el alto visible ronda los 720px de mundo (con
    // límites), para que los sprites no se encojan en pantallas anchas.
    camera.setZoom(Phaser.Math.Clamp(Math.min(width / 1280, height / 720), 0.8, 1.5));

    const focus = this.vehicleSystem?.isDriving
      ? this.vehicleSystem.sprite
      : this.player;
    if (focus) {
      camera.startFollow(focus, true, 0.1, 0.1);
    }

    this.sceneTitleText?.setPosition(width / 2, 56);
    this.sceneSubtitleText?.setPosition(width / 2, 80);
    this.resolutionNoticeBack?.setPosition(width / 2, height / 2);
    this.resolutionNotice?.setPosition(width / 2, height / 2);
    this.hud?.refreshPosition();
  };

  constructor() {
    super({ key: 'StreetActionScene' });
  }

  /**
   * Recibe los datos del distrito desde StrategyScene. Sin datos, la escena
   * funciona como campo de pruebas libre.
   */
  init(data?: Partial<IncursionData>): void {
    if (
      data &&
      typeof data.districtId === 'string' &&
      typeof data.districtName === 'string'
    ) {
      this.incursionData = {
        districtId: data.districtId,
        districtName: data.districtName,
        enemyTroops:
          typeof data.enemyTroops === 'number' &&
          Number.isFinite(data.enemyTroops)
            ? Math.max(1, data.enemyTroops)
            : 6,
        faction: typeof data.faction === 'string' ? data.faction : '',
        returnScene:
          typeof data.returnScene === 'string' && data.returnScene.length > 0
            ? data.returnScene
            : 'StrategyScene',
      };
    } else {
      this.incursionData = undefined;
    }

    this.districtPersonality = getDistrictPersonality(
      this.incursionData?.districtId,
      this.incursionData?.districtName,
    );

    // Semilla por incursión: combina el distrito con un token aleatorio
    // para que cada entrada genere un trazado distinto.
    const districtSeed = hashMapSeed(this.incursionData?.districtId ?? 'free-play');
    this.mapSeed =
      (districtSeed ^
        Math.floor(Math.random() * 0x100000000) ^
        (Date.now() & 0xffffffff)) >>>
      0 || 1;

    this.resolutionPending = false;
  }

  /**
   * Precarga los sprites ilustrados externos también aquí, de modo que la
   * escena de acción funcione aunque se inicie sin pasar por StrategyScene.
   * Si ya están cargados, no se vuelven a descargar.
   */
  preload(): void {
    preloadExternalSprites(this);
    this.load.spritesheet(
      'action_props',
      'assets/sprites/action_props_grid.png',
      { frameWidth: 448, frameHeight: 378 },
    );
  }

  create(): void {
    // Genera todas las texturas 2.5D antes de crear sprites.
    TextureGenerator.generateAll(this);

    this.physics.world.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.cameras.main.setBackgroundColor(this.districtPersonality.palette.background);

    this.cityLayout = this.generateCityLayout();
    this.drawGround();
    this.buildings = this.physics.add.staticGroup();
    this.actionPropTargets = this.physics.add.staticGroup();
    this.actionProps = [];
    this.createCityBlocks();

    // Jugador en una posición aleatoria despejada de cada distrito.
    const playerSpawn = this.findRandomOpenPosition({ margin: 34 });
    this.player = new PlayerController(this, playerSpawn.x, playerSpawn.y);
    this.registerRunnerKeys();
    this.registerAbilityKeys();
    this.physics.add.collider(this.player, this.buildings);
    this.physics.add.collider(this.player, this.actionPropTargets);
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);

    // El pool de balas y los edificios ya existen: registramos el collider aquí.
    this.weaponSystem = new WeaponSystem(this, this.player);
    this.weaponSystem.registerBuildingCollisions(this.buildings);
    this.weaponSystem.registerTargetCollisions(
      this.actionPropTargets,
      (target, hit) => this.damageActionProp(target, hit.damage),
    );

    // Recupera HP/escudo/munición de la incursión anterior, si la hay.
    this.applySquadSnapshot();

    // Vehículo estacionado en una posición aleatoria independiente del
    // jugador, en cualquier calle o plaza abierta del distrito.
    const vehicleSpawn = this.findRandomOpenPosition({
      margin: 45,
      avoidPlayerDistance: 260,
    });
    this.vehicleSystem = new VehicleSystem(
      this,
      this.player,
      this.buildings,
      vehicleSpawn.x,
      vehicleSpawn.y,
    );

    // El vehículo también colisiona físicamente con postes, hidrantes,
    // semáforos y barreras (además del daño por atropello registrado abajo).
    this.physics.add.collider(
      this.vehicleSystem.sprite,
      this.actionPropTargets,
    );
    this.physics.add.overlap(
      this.vehicleSystem.sprite,
      this.actionPropTargets,
      (vehicleObject, propObject) => {
        void vehicleObject;
        if (this.vehicleSystem.speed > 150) {
          this.damageActionProp(propObject as unknown as Phaser.GameObjects.GameObject, 25);
        }
      },
    );

    // El jugador no puede atravesar el vehículo cuando va a pie.
    this.physics.add.collider(
      this.player,
      this.vehicleSystem.sprite,
      undefined,
      () => !this.vehicleSystem.isDriving,
    );

    // Vehículo aparcado acorde a la personalidad del distrito.
    const parkedPoliceSpawn = this.findRandomOpenPosition({
      margin: 45,
      avoidPlayerDistance: 170,
      avoid: [{ x: vehicleSpawn.x, y: vehicleSpawn.y, minDistance: 120 }],
    });
    const parkedPolice = VehicleSystem.createParked(
      this,
      parkedPoliceSpawn.x,
      parkedPoliceSpawn.y,
      this.districtPersonality.parkedVehicles[0],
    );
    this.physics.add.collider(this.player, parkedPolice);
    this.physics.add.collider(this.vehicleSystem.sprite, parkedPolice);

    const parkedSedanSpawn = this.findRandomOpenPosition({
      margin: 45,
      avoidPlayerDistance: 170,
      avoid: [
        { x: vehicleSpawn.x, y: vehicleSpawn.y, minDistance: 120 },
        { x: parkedPoliceSpawn.x, y: parkedPoliceSpawn.y, minDistance: 160 },
      ],
    });
    const parkedSedan = VehicleSystem.createParked(
      this,
      parkedSedanSpawn.x,
      parkedSedanSpawn.y,
      this.districtPersonality.parkedVehicles[1],
    );
    this.physics.add.collider(this.player, parkedSedan);
    this.physics.add.collider(this.vehicleSystem.sprite, parkedSedan);

    // Las balas impactan en el auto salvo cuando el jugador lo conduce.
    this.weaponSystem.registerVehicleCollisions(
      this.vehicleSystem.sprite,
      () => this.vehicleSystem.isDriving,
    );

    this.createDummyTargets();
    this.connectDummyCollisions();

    // Enemigos con IA: también reciben las balas del jugador.
    const enemyCount = this.incursionData
      ? Phaser.Math.Clamp(Math.round(this.incursionData.enemyTroops), 4, 12)
      : 6;
    this.enemyAiSystem = new EnemyAISystem(
      this,
      this.player,
      this.vehicleSystem,
      this.buildings,
      enemyCount,
      (preferred, margin) => this.findOpenWorldPosition(preferred, margin),
      () =>
        this.actionProps
          .filter((prop) => prop.kind === 'hydrant' && prop.leaking)
          .map((prop) => ({
            x: prop.sprite.x,
            y: prop.sprite.y,
            radius: 95,
            factor: 0.55,
          })),
    );
    this.weaponSystem.registerTargetCollisions(
      this.enemyAiSystem.enemyGroup,
      (target, hit) => {
        this.enemyAiSystem.applyBulletDamage(target, hit.damage, hit.crit);
      },
    );

    this.physics.add.collider(this.enemyAiSystem.enemyGroup, parkedPolice);
    this.physics.add.collider(
      this.enemyAiSystem.enemyGroup,
      this.actionPropTargets,
    );

    // Civiles y animales asustados que deambulan/huyen por el distrito.
    this.crowdSystem = new CrowdSystem(this, {
      player: this.player,
      vehicleSystem: this.vehicleSystem,
      buildings: this.buildings,
      extraColliders: this.actionPropTargets,
      getFireEffects: () => this.buildingFireEffects,
      findOpenPosition: (preferred, margin) =>
        this.findOpenWorldPosition(preferred, margin),
      civilianRows: this.districtPersonality.crowdRows,
      animalChance: this.districtPersonality.animalChance,
      countRange: this.districtPersonality.crowdCount,
      walkSpeedScale: this.districtPersonality.walkSpeedScale,
      panicSpeedScale: this.districtPersonality.panicSpeedScale,
      panicIndicatorColor: this.districtPersonality.palette.accentCss,
    });

    // Recompensas recogibles: escudo, arma y llave del blindado.
    this.pickupSystem = new PickupSystem(this, {
      player: this.player,
      weaponSystem: this.weaponSystem,
      vehicleSystem: this.vehicleSystem,
      findOpenPosition: (preferred, margin) =>
        this.findOpenWorldPosition(preferred, margin),
    });

    // Helicópteros de patrulla con reflector de búsqueda.
    this.helicopterSystem = new HelicopterSystem(this, {
      player: this.player,
      vehicleSystem: this.vehicleSystem,
    });

    this.createAbilityVisuals();
    this.createSceneLabel();
    this.createResolutionNotice();
    this.hud = new HudOverlay(this.game.canvas, (index) => {
      this.switchRunner(index);
    });

    // Debug: teclas de movimiento presionadas (runner y vehículo, si conduce).
    this.movementDebugText = this.add
      .text(16, 120, '', {
        fontFamily: 'monospace',
        fontSize: '18px',
        color: '#facc15',
      })
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH_NOTICE + 1);

    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize);
    this.handleResize(this.scale.gameSize);

    this.createActiveRunnerBeam();

    const handleDamage = (event: CombatDamageEvent): void => {
      this.spawnDamageText(event);
    };
    this.events.on(COMBAT_DAMAGE_EVENT, handleDamage);

    // Pose breve de disparo cada vez que el arma lanza un proyectil.
    const handlePlayerFired = (): void => {
      this.player.playPose('fire');
    };
    this.events.on(PLAYER_FIRED_EVENT, handlePlayerFired);

    // Tras la física del frame, ajusta el Y-sorting con la posición final.
    const syncDepths = (): void => {
      this.player.setDepth(this.player.y);
      this.vehicleSystem.sprite.setDepth(this.vehicleSystem.sprite.y);
      this.enemyAiSystem.syncDepths();
      this.crowdSystem?.syncDepths();
    };
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, syncDepths);

    // El HUD es DOM y el escuadrón persiste: se guarda y se limpia al salir.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(COMBAT_DAMAGE_EVENT, handleDamage);
      this.events.off(PLAYER_FIRED_EVENT, handlePlayerFired);
      this.events.off(Phaser.Scenes.Events.POST_UPDATE, syncDepths);
      this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize);
      this.saveSquadSnapshot();
      this.activeRunnerBeam?.destroy();
      this.activeRunnerBeam = null;
      this.hud.destroy();
    });
  }

  update(_time: number, delta: number): void {
    this.updateRunnerSwitch();
    this.updateAbilityInput();
    this.updateAbilityEffects(delta);
    // El arma dispara también desde el cañón del vehículo mientras el
    // jugador conduce; la fuente de disparo se actualiza cada frame.
    this.weaponSystem.setFiringEnabled(!this.resolutionPending);
    this.player.update(delta);
    this.handleActiveRunnerDown();
    this.vehicleSystem.update(delta);
    this.weaponSystem.setShooterOverride(
      this.vehicleSystem.isDriving
        ? { x: this.vehicleSystem.sprite.x, y: this.vehicleSystem.sprite.y }
        : null,
    );
    this.weaponSystem.update(delta);
    this.enemyAiSystem.update(delta);
    this.crowdSystem?.update(_time, delta);
    this.pickupSystem?.update(_time);
    this.updateActionProps(_time);
    this.helicopterSystem?.update(_time, delta);
    this.updateActiveRunnerBeam(_time);
    this.updateBuildingFireEffects(_time);
    this.updateHud();
    this.checkIncursionResolution();
    this.updateMovementDebug();
  }

  /** Crea (una sola vez) el gráfico reutilizable del haz de localización. */
  private createActiveRunnerBeam(): void {
    if (this.activeRunnerBeam) {
      return;
    }
    this.activeRunnerBeam = this.add.graphics().setDepth(6000);
    this.startActiveRunnerBeam();
  }

  /** Dispara teletransportación + tubo (solo al entrar al distrito). */
  private startActiveRunnerBeam(): void {
    this.beginActiveRunnerEffect(true);
  }

  /** Dispara materialización + teletransportación, sin tubo, al cambiar de runner. */
  private startActiveRunnerTeleport(): void {
    this.beginActiveRunnerEffect(false);
  }

  private beginActiveRunnerEffect(showTube: boolean): void {
    if (!this.activeRunnerBeam) {
      this.activeRunnerBeam = this.add.graphics().setDepth(6000);
    }
    // Captura la escala base solo fuera de una teletransportación previa.
    const age = this.time.now - this.activeRunnerBeamStartedAt;
    if (this.player && age >= 900) {
      this.activeRunnerBaseScaleX = this.player.scaleX;
      this.activeRunnerBaseScaleY = this.player.scaleY;
    }
    this.activeRunnerTubeSuppressed = !showTube;
    this.activeRunnerBeamStartedAt = this.time.now;
    this.activeRunnerBeam.setVisible(showTube);
    this.updateActiveRunnerBeam(this.time.now);
  }

  /**
   * Teletransporta visualmente al runner dentro de un tubo de luz
   * verde-azuláceo: destello de materialización, parpadeo durante 3 s
   * tras aparecer y apagado completo (el tubo no es permanente).
   */
  private updateActiveRunnerBeam(time: number): void {
    const beam = this.activeRunnerBeam;
    if (!beam || !this.player) {
      return;
    }

    const age = Math.max(0, time - this.activeRunnerBeamStartedAt);
    if (age >= 3900) {
      beam.clear();
      beam.setVisible(false);
      if (!this.vehicleSystem?.isDriving && this.activeRunnerBaseScaleX > 0) {
        this.player.setScale(this.activeRunnerBaseScaleX, this.activeRunnerBaseScaleY);
        this.player.setAlpha(1);
      }
      return;
    }
    beam.setVisible(true);

    const driving = this.vehicleSystem?.isDriving ?? false;
    const target = driving ? this.vehicleSystem.sprite : this.player;
    const x = target.x;
    const groundY = target.y + 8;
    // Tubo ceñido al tamaño del personaje/vehículo, no una columna alta.
    const tubeHeight = driving ? 74 : 52;
    const tubeTopY = groundY - tubeHeight;
    const tubeHalfWidth = driving ? 58 : 24;

    // Materialización: aparece desde un núcleo pequeño hasta su escala real.
    if (!driving && this.activeRunnerBaseScaleX > 0) {
      const progress = Phaser.Math.Clamp(age / 900, 0, 1);
      const overshoot = 1 + 2.70158 * Math.pow(progress - 1, 3) + 1.70158 * Math.pow(progress - 1, 2);
      const scaleFactor = 0.18 + 0.82 * overshoot;
      this.player.setScale(
        this.activeRunnerBaseScaleX * scaleFactor,
        this.activeRunnerBaseScaleY * (0.5 + 0.5 * overshoot),
      );
      this.player.setAlpha(progress < 0.3 ? (progress / 0.3) * 0.9 : 0.9 + progress * 0.1);
      if (progress >= 1) {
        this.player.setScale(this.activeRunnerBaseScaleX, this.activeRunnerBaseScaleY);
        this.player.setAlpha(1);
      }
    }

    if (this.activeRunnerTubeSuppressed) {
      this.drawSwitchTeleportEffect(beam, x, groundY, age, driving);
      return;
    }

    const pulse = 0.92 + Math.sin(time / 150) * 0.08;
    let intensity: number;
    if (age < 900) {
      intensity = 1;
    } else {
      intensity = Math.sin((age - 900) / 110) > 0 ? 1 : 0.06;
    }
    intensity *= pulse;

    beam.clear();

    // Onda expansiva de teletransportación en el suelo.
    if (age < 750) {
      const waveProgress = age / 750;
      for (let i = 0; i < 2; i += 1) {
        const wave = Phaser.Math.Clamp(waveProgress - i * 0.18, 0, 1);
        beam.lineStyle(2.5, 0xa8fff3, (1 - wave) * 0.85 * intensity);
        beam.strokeEllipse(
          x,
          groundY,
          30 + wave * 150,
          12 + wave * 54,
        );
      }
    }

    // Relleno translúcido de la cápsula (laterales del tubo).
    beam.fillStyle(0x4ef2d8, 0.1 * intensity);
    beam.fillRect(x - tubeHalfWidth, tubeTopY, tubeHalfWidth * 2, groundY - tubeTopY);

    // Cono interior desde la boca superior al resplandor del suelo.
    const layers = [
      { halfWidth: tubeHalfWidth + 14, color: 0x38f8e8, alpha: 0.06 },
      { halfWidth: tubeHalfWidth * 0.72, color: 0x4ef2d8, alpha: 0.11 },
      { halfWidth: tubeHalfWidth * 0.38, color: 0xa8fff3, alpha: 0.2 },
    ];
    for (const layer of layers) {
      beam.fillStyle(layer.color, layer.alpha * intensity);
      beam.fillTriangle(
        x,
        tubeTopY + 8,
        x - layer.halfWidth,
        groundY,
        x + layer.halfWidth,
        groundY,
      );
    }

    // Paredes y aros superior/inferior del tubo.
    beam.lineStyle(2, 0x4ef2d8, 0.75 * intensity);
    beam.lineBetween(x - tubeHalfWidth, tubeTopY, x - tubeHalfWidth, groundY);
    beam.lineBetween(x + tubeHalfWidth, tubeTopY, x + tubeHalfWidth, groundY);
    beam.strokeEllipse(x, tubeTopY, tubeHalfWidth * 2, 14);
    beam.strokeEllipse(x, groundY, tubeHalfWidth * 2, 22);
    beam.lineStyle(1.5, 0xa8fff3, 0.45 * intensity);
    beam.strokeEllipse(x, tubeTopY, tubeHalfWidth * 1.5, 10);

    // Resplandor en el suelo bajo los pies.
    const ringPulse = 1 + Math.sin(time / 200) * 0.06;
    beam.fillStyle(0x4ef2d8, 0.3 * intensity);
    beam.fillEllipse(x, groundY, tubeHalfWidth * 2.2 * ringPulse, 18 * ringPulse);
    beam.lineStyle(2, 0x38f8e8, 0.75 * intensity);
    beam.strokeEllipse(x, groundY, tubeHalfWidth * 2.2 * ringPulse, 18 * ringPulse);
  }

  /** Teletransportación visible al cambiar de runner: destello, ondas y chispas. */
  private drawSwitchTeleportEffect(
    beam: Phaser.GameObjects.Graphics,
    x: number,
    groundY: number,
    age: number,
    driving: boolean,
  ): void {
    beam.clear();
    if (driving || age >= 1050) {
      beam.setVisible(false);
      return;
    }
    beam.setVisible(true);

    // Destello inicial bajo los pies del runner materializado.
    if (age < 280) {
      const flash = 1 - age / 280;
      beam.fillStyle(0xa8fff3, 0.34 * flash);
      beam.fillEllipse(x, groundY, 92, 26);
      beam.fillStyle(0xffffff, 0.18 * flash);
      beam.fillEllipse(x, groundY, 48, 14);
    }

    // Ondas expansivas escalonadas de la teletransportación.
    for (let index = 0; index < 3; index += 1) {
      const wave = Phaser.Math.Clamp((age - index * 130) / 720, 0, 1);
      if (wave <= 0 || wave >= 1) {
        continue;
      }
      beam.lineStyle(2.5, index === 1 ? 0x38f8e8 : 0xa8fff3, (1 - wave) * 0.9);
      beam.strokeEllipse(x, groundY, 34 + wave * 142, 12 + wave * 50);
    }

    // Chispas deterministas que suben alrededor del personaje.
    for (let index = 0; index < 26; index += 1) {
      const delay = (index % 7) * 55;
      const progress = Phaser.Math.Clamp((age - delay) / 680, 0, 1);
      if (progress <= 0 || progress >= 1) {
        continue;
      }
      const angle = index * 2.399963;
      const startRadius = 8 + (index % 5) * 4;
      const radius = Phaser.Math.Linear(
        startRadius,
        startRadius + 20 + (index % 4) * 7,
        progress,
      );
      const sparkX = x + Math.cos(angle) * radius;
      const sparkY = groundY - progress * (24 + (index % 6) * 9) - (index % 3) * 3;
      beam.fillStyle(
        index % 3 === 0 ? 0xa8fff3 : 0x38f8e8,
        (1 - progress) * 0.9,
      );
      beam.fillEllipse(
        sparkX,
        sparkY,
        index % 5 === 0 ? 5 : 3,
        index % 5 === 0 ? 13 : 8,
      );
    }
  }

  /** Muestra en pantalla qué teclas de movimiento se están pulsando. */
  private updateMovementDebug(): void {
    const runnerKeys = this.player.getPressedMovementKeys().join(' ');
    const vehicleKeys = this.vehicleSystem.isDriving
      ? this.vehicleSystem.getPressedMovementKeys().join(' ')
      : '-';
    const pickupCredits = this.pickupSystem?.creditsCollected ?? 0;
    const vehicleTimer = this.vehicleSystem.isDriving
      ? ` | Tiempo vehículo: ${this.vehicleSystem.useTimeRemainingSeconds}s`
      : '';
    this.movementDebugText.setText(
      `Runner: ${runnerKeys || '-'} | Vehicle: ${vehicleKeys} | Botín: ${pickupCredits}¢${vehicleTimer}`,
    );
  }

  /** Aviso central para el desenlace de la incursión. */
  private createResolutionNotice(): void {
    const { width, height } = this.scale;

    this.resolutionNoticeBack = this.add
      .rectangle(width / 2, height / 2, 560, 92, 0x020617, 0.92)
      .setStrokeStyle(1, 0x22d3ee, 0.6)
      .setScrollFactor(0)
      .setDepth(DEPTH_NOTICE_BACK)
      .setVisible(false);

    this.resolutionNotice = this.add
      .text(width / 2, height / 2, '', {
        fontFamily: 'monospace',
        fontSize: '26px',
        color: '#34d399',
        fontStyle: 'bold',
        align: 'center',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH_NOTICE)
      .setVisible(false);
  }

  /**
   * Si el runner activo acaba de caer, pasa el control al siguiente vivo.
   * Si no queda ninguno, la derrota la procesa checkIncursionResolution().
   */
  private handleActiveRunnerDown(): void {
    if (this.resolutionPending || !this.player.isActiveDown) {
      return;
    }

    if (this.player.activateNextAliveRunner()) {
      this.weaponSystem.equipWeapon(this.player.activeProfile.weaponId);
      this.cameras.main.startFollow(this.player, true, 0.1, 0.1);
      this.startActiveRunnerTeleport();
    }
  }

  /**
   * Resuelve la incursión: victoria al eliminar a todos los enemigos,
   * derrota cuando los 4 runners han caído.
   */
  private checkIncursionResolution(): void {
    if (!this.incursionData || this.resolutionPending) {
      return;
    }

    const victory = this.enemyAiSystem.remaining === 0;
    const defeat = this.player.allStates.every((state) => state.hp <= 0);

    if (!victory && !defeat) {
      return;
    }

    this.resolutionPending = true;
    const incursion = this.incursionData;

    if (victory) {
      this.showResolutionNotice('DISTRITO CONQUISTADO', '#34d399');
      this.time.delayedCall(1600, () => {
        this.scene.start(incursion.returnScene, {
          conquered: true,
          districtId: incursion.districtId,
        });
      });
    } else {
      // Bloquea la entrada durante el aviso; el escuadrón se restaura
      // justo antes de volver al mapa para poder reintentar.
      this.player.setControlsEnabled(false);
      this.showResolutionNotice('ESCUDRÓN CAÍDO', '#f87171');
      this.time.delayedCall(1600, () => {
        this.player.restoreSquadHealth();
        this.scene.start(incursion.returnScene, {
          conquered: false,
          districtId: incursion.districtId,
        });
      });
    }
  }

  private showResolutionNotice(message: string, color: string): void {
    this.resolutionNoticeBack.setVisible(true);
    this.resolutionNotice
      .setText(message)
      .setColor(color)
      .setVisible(true)
      .setAlpha(1);

    this.tweens.add({
      targets: [this.resolutionNotice, this.resolutionNoticeBack],
      alpha: 0.55,
      duration: 500,
      yoyo: true,
      repeat: -1,
    });
  }

  /** Restaura HP/escudo/munición guardados de la incursión anterior. */
  private applySquadSnapshot(): void {
    const snapshot = this.registry.get(SQUAD_SNAPSHOT_KEY) as
      | SquadSnapshot
      | undefined;

    if (!snapshot || !Array.isArray(snapshot.runners)) {
      return;
    }

    // Si el escuadrón quedó completamente caído, se empieza de cero.
    if (!snapshot.runners.some((runner) => runner.hp > 0)) {
      return;
    }

    snapshot.runners.forEach((runner, index) => {
      const state = this.player.allStates[index];
      const profile = this.player.allProfiles[index];

      if (!state || !profile) {
        return;
      }

      const hp = Number.isFinite(runner.hp)
        ? Math.round(runner.hp)
        : profile.maxHp;
      const shield = Number.isFinite(runner.shield)
        ? Math.round(runner.shield)
        : profile.maxShield;

      state.hp = Phaser.Math.Clamp(hp, 0, profile.maxHp);
      state.shield = Phaser.Math.Clamp(shield, 0, profile.maxShield);
    });

    const rawIndex = snapshot.activeRunnerIndex;
    const activeIndex = Number.isFinite(rawIndex)
      ? Phaser.Math.Clamp(
          Math.round(rawIndex),
          0,
          this.player.runnerCount - 1,
        )
      : 0;

    this.player.syncDownStates();
    if (
      activeIndex > 0 &&
      this.player.activateRunner(activeIndex)
    ) {
      this.weaponSystem.equipWeapon(this.player.activeProfile.weaponId);
    } else if (
      this.player.isActiveDown &&
      this.player.activateNextAliveRunner()
    ) {
      this.weaponSystem.equipWeapon(this.player.activeProfile.weaponId);
    }

    if (snapshot.weaponAmmo && typeof snapshot.weaponAmmo === 'object') {
      this.weaponSystem.restoreAmmoSnapshot(snapshot.weaponAmmo);
    }
  }

  /** Guarda el estado del escuadrón para la siguiente incursión. */
  private saveSquadSnapshot(): void {
    const snapshot: SquadSnapshot = {
      runners: this.player.allStates.map((state) => ({
        hp: state.hp,
        shield: state.shield,
      })),
      activeRunnerIndex: this.player.activeRunnerNumber - 1,
      weaponAmmo: this.weaponSystem.getAmmoSnapshot(),
    };

    this.registry.set(SQUAD_SNAPSHOT_KEY, snapshot);
  }

  /** Teclas 1-4 para alternar el runner activo. */
  private registerRunnerKeys(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('El plugin de teclado no está disponible.');
    }

    const codes = [
      Phaser.Input.Keyboard.KeyCodes.ONE,
      Phaser.Input.Keyboard.KeyCodes.TWO,
      Phaser.Input.Keyboard.KeyCodes.THREE,
      Phaser.Input.Keyboard.KeyCodes.FOUR,
    ];

    this.runnerKeys = codes.map((code) => keyboard.addKey(code));
  }

  private updateRunnerSwitch(): void {
    if (this.vehicleSystem.isDriving) {
      return;
    }

    for (let index = 0; index < this.runnerKeys.length; index += 1) {
      const key = this.runnerKeys[index];
      if (key && Phaser.Input.Keyboard.JustDown(key)) {
        this.switchRunner(index);
      }
    }
  }

  /**
   * Cambia el runner activo conservando la posición del sprite y equipa el
   * arma que le asigna squad.json.
   */
  private switchRunner(index: number): void {
    if (this.vehicleSystem.isDriving) {
      return;
    }

    if (!this.player.activateRunner(index)) {
      return;
    }

    this.weaponSystem.equipWeapon(this.player.activeProfile.weaponId);
    this.startActiveRunnerTeleport();
  }

  /** Teclas Space y Q para activar la habilidad del runner activo. */
  private registerAbilityKeys(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('El plugin de teclado no está disponible.');
    }

    this.abilitySpaceKey = keyboard.addKey(
      Phaser.Input.Keyboard.KeyCodes.SPACE,
    );
    this.abilityQKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Q);
  }

  private updateAbilityInput(): void {
    const spacePressed = Phaser.Input.Keyboard.JustDown(
      this.abilitySpaceKey,
    );
    const qPressed = Phaser.Input.Keyboard.JustDown(this.abilityQKey);

    if (!spacePressed && !qPressed) {
      return;
    }

    const profile = this.player.tryActivateAbility(this.time.now);
    if (profile) {
      this.activateAbility(profile);
    }
  }

  /** Aplica el efecto mecánico y visual de la habilidad del runner. */
  private activateAbility(profile: RunnerProfile): void {
    const now = this.time.now;

    this.player.playPose('skill');

    switch (profile.role) {
      case 'tank': {
        // Escudo Balístico: arco frontal que reduce el daño un 80%.
        this.player.activateShield(now, REX_SHIELD_DURATION_MS);
        this.player.restoreActiveShield(REX_SHIELD_RESTORE);
        break;
      }

      case 'netrunner':
      case 'hacker': {
        // Overload / EMP: pulso que daña y aturde dummies cercanos.
        this.triggerEmpPulse();
        break;
      }

      case 'smuggler': {
        if (this.vehicleSystem.isDriving) {
          // Nitro: duplica velocidad y aceleración con estela neón.
          this.vehicleSystem.activateNitro(profile.ability.duration * 1000);
        } else {
          // Sprint rápido a pie.
          this.player.activateSprint(now, KAI_SPRINT_DURATION_MS);
        }
        break;
      }

      case 'medic': {
        // Nano-Dron: cura al escuadrón al instante y durante un tiempo.
        this.player.healSquad(
          CHIP_INITIAL_HEAL_HP,
          CHIP_INITIAL_HEAL_SHIELD,
        );
        this.chipAuraUntil = now + profile.ability.duration * 1000;
        this.chipHealAccumulator = 0;
        break;
      }

      default:
        break;
    }
  }

  private triggerEmpPulse(): void {
    const origin = this.getActiveOrigin();

    this.spawnEmpRing(origin.x, origin.y, 0x22d3ee, 0);
    this.spawnEmpRing(origin.x, origin.y, 0xa855f7, 90);
    this.cameras.main.shake(120, 0.004);

    for (const target of this.dummies.getChildren()) {
      const dummy = target as DummyTarget;
      if (
        !dummy.isAlive ||
        Phaser.Math.Distance.Between(origin.x, origin.y, dummy.x, dummy.y) >
          VAL_EMP_RADIUS
      ) {
        continue;
      }

      this.emitDamage(dummy.x, dummy.y, VAL_EMP_DAMAGE, false);
      dummy.applyDamage(VAL_EMP_DAMAGE);
      dummy.applyStun(400);
    }

    // El EMP también aturde y daña a los enemigos cercanos.
    this.enemyAiSystem.applyEmpPulse(
      origin.x,
      origin.y,
      VAL_EMP_RADIUS,
      VAL_EMP_DAMAGE,
    );
  }

  /** Anillo expansivo del EMP; `delay` permite encadenar dos colores. */
  private spawnEmpRing(
    x: number,
    y: number,
    color: number,
    delay: number,
  ): void {
    const ring = this.add
      .circle(x, y, VAL_EMP_RADIUS, color, 0)
      .setStrokeStyle(4, color, 0.85)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(DEPTH_ABILITY_FX)
      .setScale(0.08)
      .setAlpha(0);

    this.tweens.add({
      targets: ring,
      scale: 1,
      alpha: { from: 0.9, to: 0 },
      delay,
      duration: 480,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  /** Crea las auras reutilizables de las habilidades. */
  private createAbilityVisuals(): void {
    this.shieldAura = this.add
      .graphics()
      .setDepth(DEPTH_ABILITY_FX)
      .setBlendMode(Phaser.BlendModes.ADD);

    this.sprintAura = this.add
      .circle(0, 0, 24, 0xa855f7, 0)
      .setStrokeStyle(2, 0xa855f7, 0.85)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(DEPTH_ABILITY_FX)
      .setVisible(false);

    this.chipAura = this.add
      .circle(0, 0, 34, 0x22c55e, 0.14)
      .setStrokeStyle(2, 0x22c55e, 0.75)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(DEPTH_ABILITY_FX)
      .setVisible(false);
  }

  /** Origen de los efectos: el jugador a pie o el vehículo al conducir. */
  private getActiveOrigin(): Phaser.Physics.Arcade.Sprite {
    return this.vehicleSystem.isDriving
      ? this.vehicleSystem.sprite
      : this.player;
  }

  /** Actualiza auras y efectos temporales de las habilidades. */
  private updateAbilityEffects(delta: number): void {
    const now = this.time.now;
    const origin = this.getActiveOrigin();

    // Arco frontal del escudo de Rex.
    this.shieldAura.clear();
    if (this.player.isShieldActive(now)) {
      const halfArc = Math.PI / 3;
      const facing =
        origin === this.player
          ? this.player.aimAngle
          : this.vehicleSystem.headingAngle;
      const start = facing - halfArc;
      const end = facing + halfArc;

      this.shieldAura.lineStyle(4, 0x22d3ee, 0.9);
      this.shieldAura.beginPath();
      this.shieldAura.arc(origin.x, origin.y, 30, start, end);
      this.shieldAura.strokePath();

      this.shieldAura.lineStyle(2, 0x7dd3fc, 0.5);
      this.shieldAura.beginPath();
      this.shieldAura.arc(origin.x, origin.y, 36, start, end);
      this.shieldAura.strokePath();
    }

    // Aura del sprint de Kai.
    if (this.player.isSprintActive(now)) {
      this.sprintAura
        .setPosition(this.player.x, this.player.y)
        .setVisible(true)
        .setAlpha(0.55 + 0.35 * Math.sin(now / 90));
    } else {
      this.sprintAura.setVisible(false);
    }

    // Aura y curación periódica del Nano-Dron de Chip.
    if (now < this.chipAuraUntil) {
      this.chipAura
        .setPosition(origin.x, origin.y)
        .setVisible(true)
        .setAlpha(0.6 + 0.3 * Math.sin(now / 120));

      this.chipHealAccumulator += delta;
      while (this.chipHealAccumulator >= CHIP_HEAL_INTERVAL_MS) {
        this.chipHealAccumulator -= CHIP_HEAL_INTERVAL_MS;
        this.player.healSquad(
          CHIP_HEAL_HP_PER_TICK,
          CHIP_HEAL_SHIELD_PER_TICK,
        );
      }
    } else {
      this.chipAura.setVisible(false);
      this.chipHealAccumulator = 0;
    }
  }

  /** Pinta el asfalto, las aceras, las líneas viales y los pasos de cebra. */
  private drawGround(): void {
    const ground = this.add.graphics();
    ground.setDepth(0);

    // Asfalto base.
    ground.fillStyle(this.districtPersonality.palette.asphalt, 1);
    ground.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Calzada algo más clara en las calles interiores.
    ground.fillStyle(this.districtPersonality.palette.road, 0.65);
    for (let i = 1; i <= CITY_GRID - 1; i++) {
      const axis = i * BLOCK_PITCH;
      ground.fillRect(axis - ROAD_WIDTH / 2, 0, ROAD_WIDTH, WORLD_HEIGHT);
      ground.fillRect(0, axis - ROAD_WIDTH / 2, WORLD_WIDTH, ROAD_WIDTH);
    }

    this.drawSidewalks(ground);
    this.drawLaneMarkings(ground);
    this.drawCrosswalks(ground);
  }

  /** Aceras con losas, bordillo exterior y junta interior de cada manzana. */
  private drawSidewalks(ground: Phaser.GameObjects.Graphics): void {
    for (const layout of this.cityLayout) {
      const { outer } = layout;
      const left = outer.x - SIDEWALK_MARGIN;
      const top = outer.y - SIDEWALK_MARGIN;
      const right = outer.x + outer.width + SIDEWALK_MARGIN;
      const bottom = outer.y + outer.height + SIDEWALK_MARGIN;
      const sidewalkWidth = right - left;
      const sidewalkHeight = bottom - top;

      // Solera de la acera.
      ground.fillStyle(this.districtPersonality.palette.sidewalk, 1);
      ground.fillRoundedRect(left, top, sidewalkWidth, sidewalkHeight, 12);

      // Plaza interior opcional (transitable).
      if (layout.plaza) {
        ground.fillStyle(this.districtPersonality.palette.plaza, 0.9);
        ground.fillRoundedRect(
          layout.plaza.x,
          layout.plaza.y,
          layout.plaza.width,
          layout.plaza.height,
          8,
        );
        ground.lineStyle(1, this.districtPersonality.palette.laneCenter, 0.22);
        ground.strokeRoundedRect(
          layout.plaza.x,
          layout.plaza.y,
          layout.plaza.width,
          layout.plaza.height,
          8,
        );
      }

      // Contornos de los lotes edificables y callejones entre ellos.
      ground.lineStyle(1, this.districtPersonality.palette.lotLine, 0.75);
      for (const lot of layout.lots) {
        ground.strokeRoundedRect(lot.x, lot.y, lot.width, lot.height, 5);
      }

      // Bordillo exterior y filo neón.
      ground.lineStyle(2, this.districtPersonality.palette.sidewalkBorder, 0.9);
      ground.strokeRoundedRect(left, top, sidewalkWidth, sidewalkHeight, 12);
      ground.lineStyle(1, this.districtPersonality.palette.laneCenter, 0.12);
      ground.strokeRoundedRect(left + 4, top + 4, sidewalkWidth - 8, sidewalkHeight - 8, 9);
      ground.lineStyle(1, this.districtPersonality.palette.lotLine, 0.85);
      ground.strokeRoundedRect(outer.x, outer.y, outer.width, outer.height, 6);

      // Losas de la acera en las bandas perimetrales.
      ground.lineStyle(1, this.districtPersonality.palette.lotLine, 0.45);
      for (let seamX = left + 14; seamX < right; seamX += 24) {
        ground.lineBetween(seamX, top + 3, seamX, outer.y - 3);
        ground.lineBetween(seamX, outer.y + outer.height + 3, seamX, bottom - 3);
      }
      for (let seamY = top + 14; seamY < bottom; seamY += 24) {
        ground.lineBetween(left + 3, seamY, outer.x - 3, seamY);
        ground.lineBetween(outer.x + outer.width + 3, seamY, right - 3, seamY);
      }
    }
  }

  /** Pintura vial: bordes de calzada sólidos y línea central discontinua. */
  private drawLaneMarkings(ground: Phaser.GameObjects.Graphics): void {
    const asphaltHalf = ROAD_WIDTH / 2 - SIDEWALK_MARGIN;

    for (let i = 1; i <= CITY_GRID - 1; i++) {
      const axis = i * BLOCK_PITCH;

      for (const offset of [-asphaltHalf + 5, asphaltHalf - 5]) {
        this.drawRoadPaint(ground, true, axis, offset, this.districtPersonality.palette.laneEdge, 0.18, false);
        this.drawRoadPaint(ground, false, axis, offset, this.districtPersonality.palette.laneEdge, 0.18, false);
      }

      this.drawRoadPaint(ground, true, axis, 0, this.districtPersonality.palette.laneCenter, 0.26, true);
      this.drawRoadPaint(ground, false, axis, 0, this.districtPersonality.palette.laneCenter, 0.26, true);
    }
  }

  /** Dibuja una línea vial dejando libres las intersecciones. */
  private drawRoadPaint(
    graphics: Phaser.GameObjects.Graphics,
    vertical: boolean,
    axis: number,
    offset: number,
    color: number,
    alpha: number,
    dashed: boolean,
  ): void {
    const length = vertical ? WORLD_HEIGHT : WORLD_WIDTH;
    const paintLength = dashed ? 18 : 40;
    const gapLength = dashed ? 16 : 0;
    const exclusion = ROAD_WIDTH / 2 + CROSSWALK_BAND + 12;

    graphics.lineStyle(2, color, alpha);

    for (let start = 0; start < length; start += paintLength + gapLength) {
      const end = Math.min(start + paintLength, length);
      const middle = (start + end) / 2;
      const nearest = Math.round(middle / BLOCK_PITCH) * BLOCK_PITCH;

      if (Math.abs(middle - nearest) < exclusion) {
        continue;
      }

      if (vertical) {
        graphics.lineBetween(axis + offset, start, axis + offset, end);
      } else {
        graphics.lineBetween(start, axis + offset, end, axis + offset);
      }
    }
  }

  /** Pasos de cebra en los cuatro accesos de cada intersección. */
  private drawCrosswalks(ground: Phaser.GameObjects.Graphics): void {
    const asphaltHalf = ROAD_WIDTH / 2 - SIDEWALK_MARGIN;
    const bandOffset = asphaltHalf + CROSSWALK_BAND / 2 + 6;

    for (let gy = 1; gy <= CITY_GRID - 1; gy++) {
      for (let gx = 1; gx <= CITY_GRID - 1; gx++) {
        const ix = gx * BLOCK_PITCH;
        const iy = gy * BLOCK_PITCH;

        this.drawCrosswalkBand(
          ground,
          ix,
          iy - bandOffset,
          true,
          asphaltHalf,
        );
        this.drawCrosswalkBand(
          ground,
          ix,
          iy + bandOffset,
          true,
          asphaltHalf,
        );
        this.drawCrosswalkBand(
          ground,
          ix - bandOffset,
          iy,
          false,
          asphaltHalf,
        );
        this.drawCrosswalkBand(
          ground,
          ix + bandOffset,
          iy,
          false,
          asphaltHalf,
        );
      }
    }
  }

  private drawCrosswalkBand(
    ground: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    stripesHorizontal: boolean,
    halfSpan: number,
  ): void {
    ground.fillStyle(0xe2e8f0, 0.55);
    const span = halfSpan * 2 - 8;
    const bandStart = -CROSSWALK_BAND / 2;
    const bandEnd = CROSSWALK_BAND / 2;

    for (
      let offset = bandStart;
      offset + CROSSWALK_STRIPE <= bandEnd;
      offset += CROSSWALK_STRIPE + CROSSWALK_GAP
    ) {
      if (stripesHorizontal) {
        ground.fillRect(cx - span / 2, cy + offset, span, CROSSWALK_STRIPE);
      } else {
        ground.fillRect(cx + offset, cy - span / 2, CROSSWALK_STRIPE, span);
      }
    }
  }

  /** True si el punto cae dentro de un lote edificable (con margen). */
  private isPointInsideBuildingLot(
    x: number,
    y: number,
    margin = 0,
  ): boolean {
    for (const layout of this.cityLayout) {
      for (const lot of layout.lots) {
        if (
          x >= lot.x - margin &&
          x <= lot.x + lot.width + margin &&
          y >= lot.y - margin &&
          y <= lot.y + lot.height + margin
        ) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Devuelve una posición despejada cercana a la preferida: si cae en un
   * lote, busca en anillos alrededor hasta salir a una calle, callejón o
   * plaza; como último recurso, usa la intersección de avenidas más cercana.
   */
  private findOpenWorldPosition(
    preferred: { x: number; y: number },
    margin = 28,
  ): { x: number; y: number } {
    const clampPoint = (x: number, y: number): { x: number; y: number } => ({
      x: Phaser.Math.Clamp(Math.round(x), 40, WORLD_WIDTH - 40),
      y: Phaser.Math.Clamp(Math.round(y), 40, WORLD_HEIGHT - 40),
    });

    const start = clampPoint(preferred.x, preferred.y);
    if (!this.isPointInsideBuildingLot(start.x, start.y, margin)) {
      return start;
    }

    for (let radius = 24; radius <= 320; radius += 24) {
      const offsets: Array<[number, number]> = [
        [radius, 0],
        [-radius, 0],
        [0, radius],
        [0, -radius],
        [radius, radius],
        [radius, -radius],
        [-radius, radius],
        [-radius, -radius],
      ];
      for (const [dx, dy] of offsets) {
        const candidate = clampPoint(start.x + dx, start.y + dy);
        if (!this.isPointInsideBuildingLot(candidate.x, candidate.y, margin)) {
          return candidate;
        }
      }
    }

    return clampPoint(
      Math.round(start.x / BLOCK_PITCH) * BLOCK_PITCH,
      Math.round(start.y / BLOCK_PITCH) * BLOCK_PITCH,
    );
  }

  /**
   * Busca una posición abierta aleatoria en el distrito, rechazando las que
   * queden demasiado cerca del jugador o de los puntos a evitar indicados.
   */
  private findRandomOpenPosition(
    options: {
      margin?: number;
      avoidPlayerDistance?: number;
      avoid?: ReadonlyArray<{ x: number; y: number; minDistance: number }>;
    } = {},
  ): { x: number; y: number } {
    const margin = options.margin ?? 34;
    const avoidPlayerDistance = options.avoidPlayerDistance ?? 0;
    let fallback = this.findOpenWorldPosition({ x: 450, y: 450 }, margin);

    for (let attempt = 0; attempt < 24; attempt += 1) {
      const preferred = {
        x: Phaser.Math.Between(120, WORLD_WIDTH - 120),
        y: Phaser.Math.Between(120, WORLD_HEIGHT - 120),
      };
      const candidate = this.findOpenWorldPosition(preferred, margin);
      fallback = candidate;

      const player = this.player as PlayerController | undefined;
      if (
        player &&
        avoidPlayerDistance > 0 &&
        Phaser.Math.Distance.Between(
          candidate.x,
          candidate.y,
          player.x,
          player.y,
        ) < avoidPlayerDistance
      ) {
        continue;
      }
      if (
        options.avoid?.some(
          (point) =>
            Phaser.Math.Distance.Between(
              candidate.x,
              candidate.y,
              point.x,
              point.y,
            ) < point.minDistance,
        )
      ) {
        continue;
      }
      return candidate;
    }

    return fallback;
  }

  /**
   * Genera el trazado procedural de las 36 manzanas con una semilla por
   * incursión: tamaños exteriores variables y subdivisiones en 1-4 lotes
   * con callejones transitables (o una plaza abierta).
   */
  private generateCityLayout(): CityBlockLayout[] {
    const random = createSeededRandom(this.mapSeed);
    const rand = (min: number, max: number): number =>
      min + random() * (max - min);
    const layouts: CityBlockLayout[] = [];

    const verticalSplit = (rect: CityRect): CityRect[] => {
      const alley = rand(28, 40);
      const firstWidth = Math.floor((rect.width - alley) * rand(0.42, 0.58));
      return [
        { x: rect.x, y: rect.y, width: firstWidth, height: rect.height },
        {
          x: rect.x + firstWidth + alley,
          y: rect.y,
          width: rect.width - firstWidth - alley,
          height: rect.height,
        },
      ];
    };

    const horizontalSplit = (rect: CityRect): CityRect[] => {
      const alley = rand(28, 40);
      const firstHeight = Math.floor((rect.height - alley) * rand(0.42, 0.58));
      return [
        { x: rect.x, y: rect.y, width: rect.width, height: firstHeight },
        {
          x: rect.x,
          y: rect.y + firstHeight + alley,
          width: rect.width,
          height: rect.height - firstHeight - alley,
        },
      ];
    };

    for (let row = 0; row < CITY_GRID; row += 1) {
      for (let col = 0; col < CITY_GRID; col += 1) {
        const centerX = BLOCK_PITCH / 2 + col * BLOCK_PITCH;
        const centerY = BLOCK_PITCH / 2 + row * BLOCK_PITCH;
        const outerWidth = rand(224, 268);
        const outerHeight = rand(224, 268);
        const outer: CityRect = {
          x: centerX - outerWidth / 2 + rand(-12, 12),
          y: centerY - outerHeight / 2 + rand(-12, 12),
          width: outerWidth,
          height: outerHeight,
        };
        const inner: CityRect = {
          x: outer.x + 8,
          y: outer.y + 8,
          width: outer.width - 16,
          height: outer.height - 16,
        };

        let lots: CityRect[];
        let plaza: CityRect | null = null;
        const roll = random();
        if (roll < 0.18) {
          // Manzana compacta: un único edificio principal.
          lots = [inner];
        } else if (roll < 0.36) {
          lots = verticalSplit(inner);
        } else if (roll < 0.52) {
          lots = horizontalSplit(inner);
        } else if (roll < 0.68) {
          // Cuatro lotes en cuadrícula con callejones en cruz.
          const alleyX = rand(28, 40);
          const alleyY = rand(28, 40);
          const leftWidth = Math.floor(
            (inner.width - alleyX) * rand(0.42, 0.58),
          );
          const topHeight = Math.floor(
            (inner.height - alleyY) * rand(0.42, 0.58),
          );
          const rightWidth = inner.width - leftWidth - alleyX;
          const bottomHeight = inner.height - topHeight - alleyY;
          lots = [
            { x: inner.x, y: inner.y, width: leftWidth, height: topHeight },
            {
              x: inner.x + leftWidth + alleyX,
              y: inner.y,
              width: rightWidth,
              height: topHeight,
            },
            {
              x: inner.x,
              y: inner.y + topHeight + alleyY,
              width: leftWidth,
              height: bottomHeight,
            },
            {
              x: inner.x + leftWidth + alleyX,
              y: inner.y + topHeight + alleyY,
              width: rightWidth,
              height: bottomHeight,
            },
          ];
        } else if (roll < 0.84) {
          // Forma de L: lateral completo + dos lotes apilados.
          const [left, right] = verticalSplit(inner);
          lots = [left!, ...horizontalSplit(right!)];
        } else if (roll < 0.93) {
          // Tres franjas horizontales.
          const [first, rest] = horizontalSplit(inner);
          lots = [first!, ...horizontalSplit(rest!)];
        } else {
          // Plaza abierta con dos edificios en esquinas opuestas.
          const lotWidth = inner.width * rand(0.42, 0.5);
          const lotHeight = inner.height * rand(0.42, 0.5);
          const northWest: CityRect = {
            x: inner.x,
            y: inner.y,
            width: lotWidth,
            height: lotHeight,
          };
          const southEast: CityRect = {
            x: inner.x + inner.width - lotWidth,
            y: inner.y + inner.height - lotHeight,
            width: lotWidth,
            height: lotHeight,
          };
          lots = [northWest, southEast];
          plaza = {
            x: inner.x + lotWidth * 0.55,
            y: inner.y + lotHeight * 0.55,
            width: inner.width - lotWidth * 1.1,
            height: inner.height - lotHeight * 1.1,
          };
        }

        layouts.push({ row, col, outer, lots, plaza });
      }
    }

    return layouts;
  }

  /** Recorre las manzanas generadas y coloca sus edificios y props. */
  private createCityBlocks(): void {
    // Pool ponderado por distrito y nivel de caos, filtrado por las
    // texturas realmente extraídas de la rejilla.
    this.buildingChaosLevel = this.districtPersonality.chaos;
    this.buildingTexturePool = getBuildingTexturePool(
      this.incursionData?.districtId,
      this.incursionData?.districtName,
      this.buildingChaosLevel,
    ).filter((key) => this.textures.exists(key));
    this.lastBuildingTextureKey = null;
    this.buildingFireEffects = [];
    this.nextBuildingFireEffectsAt = 0;
    this.actionPropPlacementIndex = 0;
    this.lampPropCount = 0;
    this.hydrantPropCount = 0;
    this.decorPropCount = 0;
    this.gratePropCount = 0;

    for (const layout of this.cityLayout) {
      const neonColors = this.districtPersonality.palette.neonColors;
      const color = neonColors[(layout.col + layout.row * 2) % neonColors.length]!;
      for (const lot of layout.lots) {
        this.addBuilding(
          lot.x + lot.width / 2,
          lot.y + lot.height / 2,
          lot.width,
          lot.height,
          color,
        );
      }
      this.placeBlockProps(layout);
    }

    for (const prop of this.actionProps) {
      if (prop.kind === 'hydrant' && prop.leaking) {
        this.extinguishNearbyFires(prop.sprite.x, prop.sprite.y, 220);
      }
    }
  }

  private hasActionPropsSheet(): boolean {
    return this.textures.exists('action_props');
  }

  /** Crea un sprite de utilería (rejilla nueva o respaldo procedural). */
  private addActionPropSprite(
    x: number,
    y: number,
    frame: number,
    displayHeight: number,
    fallbackKey: string,
    rotation = 0,
  ): Phaser.GameObjects.Image {
    if (this.hasActionPropsSheet()) {
      const sprite = this.physics.add.staticImage(x, y, 'action_props', frame);
      // El origen rotado debe fijarse antes de refrescar el cuerpo para
      // que la colisión quede centrada sobre el sprite ya girado.
      sprite.setOrigin(0.5, rotation !== 0 ? 0.5 : 0.9);
      sprite.setDisplaySize(displayHeight * (448 / 378), displayHeight);
      sprite.refreshBody();
      sprite.setRotation(rotation);
      sprite.setDepth(y);
      return sprite;
    }
    const sprite = this.add.image(x, y, fallbackKey);
    sprite.setOrigin(0.5, 0.9);
    sprite.setDepth(y);
    return sprite;
  }

  private createLampProp(x: number, y: number, frame: number): void {
    const sprite = this.addActionPropSprite(x, y, frame, 72, PROP_TEXTURE_KEYS.farola);
    this.setActionPropBodySize(sprite, 18, 56);
    const cone = this.add.graphics().setDepth(y - 2);
    cone.fillStyle(0xffd166, 0.1);
    cone.fillTriangle(x, y - 52, x - 36, y + 3, x + 36, y + 3);
    cone.setBlendMode(Phaser.BlendModes.ADD);
    const glow = this.add
      .ellipse(x, y + 3, 74, 26, 0xffd166, 0.16)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(y - 1);
    const sparks = this.add
      .particles(x, y - 44, FLAME_PARTICLE_TEXTURE_KEY, {
        speed: { min: 15, max: 65 },
        angle: { min: 250, max: 290 },
        lifespan: { min: 250, max: 650 },
        quantity: 1,
        frequency: 90,
        scale: { start: 0.45, end: 0.1 },
        alpha: { start: 0.95, end: 0 },
        tint: [0xffb703, 0xff6b00, 0xffe08a],
        blendMode: Phaser.BlendModes.ADD,
        maxAliveParticles: 10,
        emitting: false,
      })
      .setDepth(y + 3);

    if (frame === 3) {
      this.tweens.add({
        targets: [cone, glow],
        alpha: { from: 0.45, to: 1 },
        duration: 180,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }

    const prop: ActionProp = {
      sprite,
      kind: 'lamp',
      hp: 30,
      maxHp: 30,
      frame,
      cone,
      glow,
      sparks,
      leaking: false,
      activeFire: false,
      sparksUntil: 0,
      lastDamageAt: 0,
      nextBurnAt: 0,
    };
    sprite.setData('actionProp', prop);
    if (this.hasActionPropsSheet()) {
      this.actionPropTargets.add(sprite);
    }
    this.actionProps.push(prop);
  }

  private createHydrantProp(x: number, y: number, frame: number): void {
    const sprite = this.addActionPropSprite(x, y, frame, 54, PROP_TEXTURE_KEYS.hidrante);
    this.setActionPropBodySize(sprite, 30, 40);
    const water = this.add
      .particles(x, y - 20, SMOKE_PARTICLE_TEXTURE_KEY, {
        speedX: { min: -95, max: 95 },
        speedY: { min: -85, max: -15 },
        gravityY: 260,
        lifespan: { min: 350, max: 750 },
        quantity: 1,
        frequency: 55,
        scale: { start: 0.3, end: 0.55 },
        alpha: { start: 0.75, end: 0 },
        tint: [0x7dd3fc, 0xe0f2fe, 0x38bdf8],
        blendMode: Phaser.BlendModes.NORMAL,
        maxAliveParticles: 20,
        emitting: false,
      })
      .setDepth(y + 3);

    const prop: ActionProp = {
      sprite,
      kind: 'hydrant',
      hp: 40,
      maxHp: 40,
      frame,
      water,
      leaking: false,
      activeFire: false,
      sparksUntil: 0,
      lastDamageAt: 0,
      nextBurnAt: 0,
    };
    sprite.setData('actionProp', prop);
    if (this.hasActionPropsSheet()) {
      this.actionPropTargets.add(sprite);
    }
    this.actionProps.push(prop);
    if (frame >= 10) {
      prop.leaking = true;
      if (prop.water) {
        prop.water.emitting = true;
      }
      if (frame === 11) {
        this.disableActionPropBody(prop);
      }
    }
  }

  private createDecorProp(x: number, y: number, frame: number, rotation = 0): void {
    const sprite = this.addActionPropSprite(
      x,
      y,
      frame,
      62,
      PROP_TEXTURE_KEYS.senal,
      rotation,
    );
    if (frame === 21) {
      // La barrera es una franja estrecha: su cuerpo sigue la dirección
      // visual (ancho si va horizontal, alto si va rotada 90°), no todo el frame.
      const body = sprite.body as Phaser.Physics.Arcade.StaticBody | null;
      if (body) {
        if (rotation !== 0) {
          body.setSize(28, 54, true);
        } else {
          body.setSize(54, 28, true);
        }
        body.updateCenter();
      }
    }
    const prop: ActionProp = {
      sprite,
      kind: 'decor',
      hp: frame === 21 ? 40 : 9999,
      maxHp: frame === 21 ? 40 : 9999,
      frame,
      leaking: false,
      activeFire: false,
      sparksUntil: 0,
      lastDamageAt: 0,
      nextBurnAt: 0,
    };
    sprite.setData('actionProp', prop);
    // Caja eléctrica, contenedor, barrera y generador: sólidos sobre la acera.
    // Entran en el grupo de edificios para colisionar con jugador, enemigos
    // y civiles; el semáforo (18) queda sin colisión en la esquina.
    if (frame >= 19 && frame <= 23 && frame !== 21 && this.hasActionPropsSheet()) {
      this.buildings.add(sprite);
    }
    if (frame === 21 && this.hasActionPropsSheet()) {
      // Destructible: objetivo de balas/vehículo; al romperse pierde el cuerpo.
      this.actionPropTargets.add(sprite);
    }
    if (frame === 18 && this.hasActionPropsSheet()) {
      this.setActionPropBodySize(sprite, 18, 54);
      this.actionPropTargets.add(sprite);
    }
    this.actionProps.push(prop);

    if (frame === 23 && this.hasActionPropsSheet()) {
      prop.sparks = this.add
        .particles(x, y - 26, FLAME_PARTICLE_TEXTURE_KEY, {
          speed: { min: 20, max: 80 },
          angle: { min: 240, max: 300 },
          lifespan: { min: 200, max: 550 },
          quantity: 1,
          frequency: 110,
          scale: { start: 0.4, end: 0.1 },
          alpha: { start: 0.95, end: 0 },
          tint: [0xffb703, 0xffe08a],
          blendMode: Phaser.BlendModes.ADD,
          maxAliveParticles: 10,
          emitting: true,
        })
        .setDepth(y + 3);
    }
  }

  private createFireGrateProp(x: number, y: number, frame: number, rotation = 0): void {
    const sprite = this.addActionPropSprite(x, y, frame, 58, PROP_TEXTURE_KEYS.crater);
    sprite.setRotation(rotation);
    const flames = this.add
      .particles(x, y - 8, FLAME_PARTICLE_TEXTURE_KEY, {
        speed: { min: 18, max: 55 },
        angle: { min: 250, max: 290 },
        lifespan: { min: 300, max: 750 },
        quantity: 1,
        frequency: 80,
        scale: { start: 0.8, end: 0.15 },
        alpha: { start: 0.95, end: 0 },
        tint: [0xff3b1f, 0xff6b00, 0xffb703, 0xffe08a],
        blendMode: Phaser.BlendModes.ADD,
        gravityY: -20,
        maxAliveParticles: 12,
        emitting: true,
      })
      .setDepth(y + 3);
    const smoke = this.add
      .particles(x, y - 18, SMOKE_PARTICLE_TEXTURE_KEY, {
        speed: { min: 5, max: 18 },
        angle: { min: 252, max: 288 },
        lifespan: { min: 1500, max: 3000 },
        quantity: 1,
        frequency: 260,
        scale: { start: 0.6, end: 1.9 },
        alpha: { start: 0.4, end: 0 },
        tint: [0x2f3742, 0x59636f, 0x8a939e],
        blendMode: Phaser.BlendModes.NORMAL,
        maxAliveParticles: 14,
        emitting: true,
      })
      .setDepth(y + 4);

    const activeFire =
      frame === 12 || frame === 13 || frame === 15 || frame === 16 || frame === 22;
    flames.emitting = activeFire;
    smoke.emitting = activeFire || frame === 14 || frame === 17;
    const prop: ActionProp = {
      sprite,
      kind: 'grate',
      hp: 9999,
      maxHp: 9999,
      frame,
      flames,
      smoke,
      leaking: false,
      activeFire,
      sparksUntil: 0,
      lastDamageAt: 0,
      nextBurnAt: 0,
    };
    sprite.setData('actionProp', prop);
    this.actionProps.push(prop);
  }

  /** Farolas, hidrantes, complementos y alcantarillas en los bordes de la manzana. */
  private placeBlockProps(layout: CityBlockLayout): void {
    const { outer, row, col } = layout;
    const centerX = outer.x + outer.width / 2;
    const centerY = outer.y + outer.height / 2;
    const left = outer.x - SIDEWALK_MARGIN + 8;
    const right = outer.x + outer.width + SIDEWALK_MARGIN - 8;
    const bottom = outer.y + outer.height + SIDEWALK_MARGIN - 8;
    const placementIndex = this.actionPropPlacementIndex;
    this.actionPropPlacementIndex += 1;

    // Un poste por manzana, rotando todas las variantes intactas.
    const lampFrames = [0, 1, 2, 3];
    this.createLampProp(
      left,
      centerY - 34,
      lampFrames[this.lampPropCount++ % lampFrames.length]!,
    );

    // Hidrante en la mayoría de manzanas; las variantes 10/11 ya fugan.
    if ((row + col) % 3 !== 0) {
      const hydrantFrames = [6, 7, 8, 9, 10, 11];
      this.createHydrantProp(
        right,
        centerY + 44,
        hydrantFrames[this.hydrantPropCount++ % hydrantFrames.length]!,
      );
    }

    // Un complemento urbano por manzana sobre la acera sur/lateral (nunca
    // en el borde norte, desde donde el sprite se proyecta a la vía).
    // La barrera (21) rota para seguir la dirección del bordillo.
    const decorFrames = [19, 20, 21, 23];
    const decorFrame = decorFrames[this.decorPropCount++ % decorFrames.length]!;
    const decorEdge = this.decorPropCount % 3;
    if (decorEdge === 0) {
      this.createDecorProp(centerX + 26, outer.y + outer.height + 11, decorFrame, 0);
    } else if (decorEdge === 1) {
      this.createDecorProp(
        outer.x + outer.width + 11,
        centerY - 20,
        decorFrame,
        decorFrame === 21 ? Math.PI / 2 : 0,
      );
    } else {
      this.createDecorProp(
        outer.x - 11,
        centerY - 20,
        decorFrame,
        decorFrame === 21 ? Math.PI / 2 : 0,
      );
    }

    // Semáforo táctico solo en la esquina de acera orientada a la
    // intersección sureste de la manzana (dentro de la banda de acera,
    // nunca sobre el asfalto; una por intersección).
    this.createDecorProp(outer.x + outer.width + 14, outer.y + outer.height + 14, 18);

    const shouldPlaceGrate =
      this.buildingChaosLevel === 'stable'
        ? placementIndex % 5 === 0
        : placementIndex % 2 === 0;
    if (shouldPlaceGrate) {
      const grateFrames = [12, 13, 14, 15, 16, 17];
      const grateFrame =
        grateFrames[this.gratePropCount++ % grateFrames.length]!;
      // Alterna acera (borde inferior) y vía junto al bordillo inferior.
      if (this.gratePropCount % 2 === 1) {
        this.createFireGrateProp(centerX + 54, bottom + 6, grateFrame);
      } else {
        this.createFireGrateProp(
          centerX + 54,
          outer.y + outer.height + SIDEWALK_MARGIN + 26,
          grateFrame,
        );
      }
    }

    // Rejilla de desagüe (frame 22): siempre en la vía, muy cerca de la
    // acera y girada para alinearse con el bordillo (horizontal o vertical).
    if (placementIndex % 3 === 0) {
      if (placementIndex % 2 === 0) {
        this.createFireGrateProp(
          centerX,
          outer.y + outer.height + SIDEWALK_MARGIN + 26,
          22,
          0,
        );
      } else {
        this.createFireGrateProp(
          outer.x + outer.width + SIDEWALK_MARGIN + 26,
          centerY,
          22,
          Math.PI / 2,
        );
      }
    }
  }

  /** Ajusta el cuerpo estático de un prop a su parte sólida visible. */
  private setActionPropBodySize(
    sprite: Phaser.GameObjects.Image,
    width: number,
    height: number,
  ): void {
    const body = sprite.body as Phaser.Physics.Arcade.StaticBody | null;
    if (body) {
      body.setSize(width, height, true);
      body.updateCenter();
    }
  }

  /** Desactiva solo el cuerpo físico de un prop derribado/roto. */
  private disableActionPropBody(prop: ActionProp): void {
    const body = prop.sprite.body as Phaser.Physics.Arcade.StaticBody | null;
    if (body) {
      body.enable = false;
    }
  }

  /** Daño a postes/hidrantes por balas o atropello: cambian de frame/estado. */
  private damageActionProp(target: Phaser.GameObjects.GameObject, damage: number): void {
    const prop = target.getData('actionProp') as ActionProp | undefined;
    if (!prop || !Number.isFinite(damage) || damage <= 0) {
      return;
    }

    const now = this.time.now;
    if (now - prop.lastDamageAt < 250 || prop.hp <= 0) {
      return;
    }
    prop.lastDamageAt = now;
    prop.hp = Math.max(0, prop.hp - damage);

    if (prop.kind === 'lamp') {
      if (prop.hp <= 0) {
        if (this.hasActionPropsSheet()) {
          prop.sprite.setFrame(5);
        }
        this.disableActionPropBody(prop);
        prop.cone?.setVisible(false);
        prop.glow?.setVisible(false);
        if (prop.sparks) prop.sparks.emitting = false;
        prop.sprite.setTint(0x64748b);
      } else if (prop.hp <= prop.maxHp / 2) {
        if (this.hasActionPropsSheet()) {
          prop.sprite.setFrame(4);
        }
        prop.sparksUntil = now + 2500;
        if (prop.sparks) prop.sparks.emitting = true;
      }
      return;
    }

    if (prop.kind === 'decor' && prop.frame === 21) {
      if (prop.hp <= 0) {
        prop.sprite.setTint(0x64748b);
        prop.sprite.setAlpha(0.55);
        prop.sprite.setScale(prop.sprite.scaleX, prop.sprite.scaleY * 0.55);
        this.disableActionPropBody(prop);
      }
      return;
    }

    if (prop.kind === 'hydrant') {
      if (prop.hp <= 0) {
        this.startHydrantLeak(prop, true);
      } else if (prop.hp <= prop.maxHp / 2 && !prop.leaking) {
        this.startHydrantLeak(prop, false);
      }
    }
  }

  private startHydrantLeak(prop: ActionProp, broken: boolean): void {
    prop.leaking = true;
    if (broken) {
      this.disableActionPropBody(prop);
    }
    if (this.hasActionPropsSheet()) {
      prop.sprite.setFrame(broken ? 11 : 10);
    }
    if (prop.water) {
      prop.water.emitting = true;
    }
    this.extinguishNearbyFires(prop.sprite.x, prop.sprite.y, 220);
  }

  /** El agua del hidrante apaga las alcantarillas cercanas. */
  private extinguishNearbyFires(x: number, y: number, radius: number): void {
    for (const prop of this.actionProps) {
      if (prop.kind !== 'grate' || !prop.activeFire) {
        continue;
      }
      if (Phaser.Math.Distance.Between(x, y, prop.sprite.x, prop.sprite.y) > radius) {
        continue;
      }
      prop.activeFire = false;
      if (this.hasActionPropsSheet()) {
        prop.sprite.setFrame(14);
      }
      if (prop.flames) prop.flames.emitting = false;
      if (prop.smoke) prop.smoke.emitting = false;
    }
  }

  /** Quemaduras periódicas y apagado de chispas de postes dañados. */
  private updateActionProps(time: number): void {
    for (const prop of this.actionProps) {
      if (prop.sparks && prop.sparksUntil > 0 && time >= prop.sparksUntil) {
        prop.sparks.emitting = false;
        prop.sparksUntil = 0;
      }
      if (prop.kind !== 'grate' || !prop.activeFire || time < prop.nextBurnAt) {
        continue;
      }
      prop.nextBurnAt = time + 650;

      const radiusX = Math.max(18, prop.sprite.displayWidth * 0.32);
      const radiusY = Math.max(10, prop.sprite.displayHeight * 0.22);
      const inside = (x: number, y: number): boolean => {
        const dx = (x - prop.sprite.x) / radiusX;
        const dy = (y - prop.sprite.y) / radiusY;
        return dx * dx + dy * dy <= 1;
      };

      if (
        !this.vehicleSystem.isDriving &&
        inside(this.player.x, this.player.y)
      ) {
        this.player.takeDamage(6);
      }
      if (
        this.vehicleSystem.isDriving &&
        inside(this.vehicleSystem.sprite.x, this.vehicleSystem.sprite.y)
      ) {
        this.vehicleSystem.takeDamage(5);
      }
      for (const child of this.enemyAiSystem.enemyGroup.getChildren()) {
        const enemy = child as Phaser.GameObjects.Image;
        if (inside(enemy.x, enemy.y)) {
          this.enemyAiSystem.applyBulletDamage(enemy, 6, false);
        }
      }
    }
  }

  /**
   * Selecciona una variante ilustrada al azar del pool del distrito, sin
   * repetir la anterior si hay al menos dos candidatos.
   */
  private pickBuildingTextureKey(): string | null {
    if (this.buildingTexturePool.length === 0) {
      return null;
    }

    const candidates =
      this.buildingTexturePool.length > 1
        ? this.buildingTexturePool.filter(
            (candidate) => candidate !== this.lastBuildingTextureKey,
          )
        : this.buildingTexturePool;
    const key = Phaser.Utils.Array.GetRandom(candidates);

    this.lastBuildingTextureKey = key;
    return key;
  }

  /**
   * Crea los emisores nativos de humo/fuego y el resplandor pulsante para un
   * edificio dañado o en ruinas. Los emisores nacen apagados y se activan
   * según cercanía al viewport en updateBuildingFireEffects().
   */
  private addBuildingFireEffect(
    x: number,
    baseY: number,
    visibleWidth: number,
    visibleHeight: number,
    column: number,
  ): void {
    const focusRatio =
      column >= 9 ? 0.12 : column === 8 ? 0.2 : column === 7 ? 0.34 : 0.58;
    const focusY = baseY - visibleHeight * focusRatio;

    const glow = this.add
      .image(x, focusY, FLAME_PARTICLE_TEXTURE_KEY)
      .setDisplaySize(visibleWidth * 0.55, Math.max(visibleHeight * 0.3, 18))
      .setAlpha(0.18)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(this.districtPersonality.palette.neonColors[0]!)
      .setDepth(baseY + 1)
      .setVisible(false);
    this.tweens.add({
      targets: glow,
      alpha: { from: 0.1, to: 0.3 },
      duration: Phaser.Math.Between(480, 860),
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    const smokeFocusRatio =
      column >= 9 ? 0.16 : column === 8 ? 0.24 : column === 7 ? 0.42 : 0.8;
    const smokeY = baseY - visibleHeight * smokeFocusRatio;
    const smokeSpeedMax = Phaser.Math.Clamp(visibleHeight * 0.2, 26, 58);
    const smoke = this.add
      .particles(x, smokeY, SMOKE_PARTICLE_TEXTURE_KEY, {
        speed: { min: smokeSpeedMax * 0.45, max: smokeSpeedMax },
        angle: { min: 250, max: 290 },
        lifespan: { min: 2200, max: 3800 },
        quantity: 1,
        frequency: column >= 9 ? 380 : column === 8 ? 300 : column === 7 ? 240 : 170,
        scale: { start: 0.7, end: 2.3 },
        alpha: { start: 0.58, end: 0 },
        tint: [...this.districtPersonality.smokeTints],
        blendMode: Phaser.BlendModes.NORMAL,
        maxAliveParticles: 20,
        emitting: false,
      })
      .setDepth(baseY + 3);

    const flames = this.add
      .particles(x, focusY + 4, FLAME_PARTICLE_TEXTURE_KEY, {
        speed: { min: 14, max: 48 },
        angle: { min: 250, max: 290 },
        lifespan: { min: 280, max: 700 },
        quantity: 1,
        frequency: column >= 9 ? 520 : column === 8 ? 280 : column === 7 ? 130 : 70,
        scale: { start: 0.85, end: 0.12 },
        alpha: { start: 0.95, end: 0 },
        tint: [...this.districtPersonality.flameTints],
        blendMode: Phaser.BlendModes.ADD,
        gravityY: -18,
        maxAliveParticles: 16,
        emitting: false,
      })
      .setDepth(baseY + 2);

    this.buildingFireEffects.push({
      x,
      y: smokeY,
      baseY,
      column,
      smoke,
      flames,
      glow,
    });
  }

  /**
   * Activa los emisores de los edificios dañados cercanos al viewport,
   * limitando el número simultáneo para mantener el rendimiento. Se ejecuta
   * de forma periódica, no en cada frame.
   */
  private updateBuildingFireEffects(time: number): void {
    if (time < this.nextBuildingFireEffectsAt) {
      return;
    }
    this.nextBuildingFireEffectsAt = time + BUILDING_FIRE_UPDATE_INTERVAL_MS;

    const view = this.cameras.main.worldView;
    const left = view.x - BUILDING_FIRE_VIEW_MARGIN;
    const right = view.right + BUILDING_FIRE_VIEW_MARGIN;
    const top = view.y - BUILDING_FIRE_VIEW_MARGIN;
    const bottom = view.bottom + BUILDING_FIRE_VIEW_MARGIN;
    const centerX = view.x + view.width / 2;
    const centerY = view.y + view.height / 2;

    const nearby = this.buildingFireEffects
      .filter(
        (effect) =>
          effect.x >= left &&
          effect.x <= right &&
          effect.y >= top &&
          effect.y <= bottom,
      )
      .sort((a, b) => {
        const distA = (a.x - centerX) ** 2 + (a.y - centerY) ** 2;
        const distB = (b.x - centerX) ** 2 + (b.y - centerY) ** 2;
        return distA - distB;
      });
    const active = new Set(nearby.slice(0, MAX_ACTIVE_BUILDING_FIRE_EFFECTS));

    for (const effect of this.buildingFireEffects) {
      const isActive = active.has(effect);
      effect.smoke.emitting = isActive;
      effect.flames.emitting = isActive;
      effect.glow.setVisible(isActive);
      effect.smoke.setDepth(effect.baseY + 3);
      effect.flames.setDepth(effect.baseY + 2);
      effect.glow.setDepth(effect.baseY + 1);
    }
  }

  /**
   * Añade un edificio en un lote. La colisión estática se crea únicamente
   * para este edificio y solo cubre su base inferior (nunca el lote ni la
   * manzana completa), de modo que callejones, patios, plazas y aceras
   * alrededor queden transitables.
   *
   * Si hay una textura ilustrada disponible en el pool del distrito, se
   * dibuja el sprite 2.5D anclado en la base; si no, se usa el respaldo
   * procedural (azotea, fachada y letrero neón).
   */
  private addBuilding(
    x: number,
    y: number,
    width: number,
    height: number,
    color: number,
  ): void {
    const baseY = y + height / 2;
    const textureKey = this.pickBuildingTextureKey();

    let collisionWidth: number;
    let collisionHeight: number;

    if (textureKey) {
      const frame = this.textures.get(textureKey).get();
      const bounds = getGridSpriteBounds(textureKey);
      const sourceWidth = bounds?.width ?? frame.width;
      const sourceHeight = bounds?.height ?? frame.height;
      // Escala proporcional a la huella, con tope de altura para que las
      // torres altas no invadan en exceso el espacio vertical.
      const maxHeight = Phaser.Math.Clamp(height * 1.5, 110, 300);
      const scale = Math.min(
        width / sourceWidth,
        maxHeight / sourceHeight,
      );
      const visibleWidth = sourceWidth * scale;
      const visibleHeight = sourceHeight * scale;
      const column = Number(
        /^building_row\d+_col(\d+)$/.exec(textureKey)?.[1] ?? 0,
      );
      // La hitbox sigue la progresión visual: intactos ~45% de la altura,
      // dañados ~40%, colapsados ~30% y escombros/cenizas casi planos.
      let widthRatio = 0.86;
      let heightRatio = 0.45;
      if (column >= 9) {
        widthRatio = 0.45;
        heightRatio = 0.12;
      } else if (column === 8) {
        widthRatio = 0.6;
        heightRatio = 0.2;
      } else if (column === 7) {
        widthRatio = 0.72;
        heightRatio = 0.3;
      } else if (column >= 4) {
        widthRatio = 0.82;
        heightRatio = 0.4;
      }
      collisionWidth = visibleWidth * widthRatio;
      collisionHeight = Math.min(visibleHeight * heightRatio, height * 0.95);

      const collision = this.add
        .rectangle(
          x,
          baseY - collisionHeight / 2,
          collisionWidth,
          collisionHeight,
          0x000000,
          0,
        )
        .setDepth(baseY - 0.01);
      this.buildings.add(collision);
      const collisionBody = collision.body as Phaser.Physics.Arcade.StaticBody | null;
      collisionBody?.setSize(collisionWidth, collisionHeight, true);
      collisionBody?.updateCenter();

      this.add
        .image(x, baseY, textureKey)
        .setOrigin(0.5, 1)
        .setRotation(0)
        .setScale(scale)
        .setTint(this.districtPersonality.buildingTint)
        .setDepth(baseY);

      if (column >= 4) {
        this.addBuildingFireEffect(
          x,
          baseY,
          visibleWidth,
          visibleHeight,
          column,
        );
      }
      return;
    }

    // Respaldo procedural: la colisión también se limita a la base.
    collisionWidth = width * 0.9;
    collisionHeight = height * 0.45;
    const collision = this.add
      .rectangle(
        x,
        baseY - collisionHeight / 2,
        collisionWidth,
        collisionHeight,
        0x000000,
        0,
      )
      .setDepth(baseY - 0.01);
    this.buildings.add(collision);
    const collisionBody = collision.body as Phaser.Physics.Arcade.StaticBody | null;
    collisionBody?.setSize(collisionWidth, collisionHeight, true);
    collisionBody?.updateCenter();

    // Halo neón exterior (solo visual).
    this.add
      .rectangle(x, y, width + 14, height + 14, color, 0.07)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(1);

    // Cuerpo visual procedural del lote completo (sin cuerpo físico).
    this.add
      .rectangle(x, y, width, height, 0x0d1524, 1)
      .setStrokeStyle(2, color, 0.92)
      .setDepth(2);

    this.add
      .rectangle(
        x,
        y,
        Math.max(width - 18, 0),
        Math.max(height - 18, 0),
        0x000000,
        0,
      )
      .setStrokeStyle(1, color, 0.18)
      .setDepth(3);

    const stripWidth = Math.min(56, width * 0.35);
    this.add
      .rectangle(
        x - width / 2 + 14,
        y - height / 2 + 14,
        stripWidth,
        3,
        color,
        0.65,
      )
      .setOrigin(0, 0.5)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(4);

    this.addBuildingFacade(x, baseY, width, color);
    this.addRooftopDetails(x, y, width, height, color);
  }

  /** Fachada frontal con cornisa neón, ventanas y letrero comercial. */
  private addBuildingFacade(
    x: number,
    bottom: number,
    width: number,
    color: number,
  ): void {
    const facadeHeight = 26;

    // Muro frontal en ligera perspectiva.
    this.add
      .rectangle(x, bottom + 11, width, facadeHeight, 0x070c16, 1)
      .setStrokeStyle(1, 0x1e293b, 0.9)
      .setDepth(3.4);

    // Cornisa neón bajo el techo.
    this.add
      .rectangle(x, bottom + 1, width, 3, color, 0.9)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(4.2);

    // Ventanas iluminadas de la fachada.
    const columns = Math.max(3, Math.floor(width / 24));
    const step = width / columns;
    const seed = Math.round(Math.abs(x) + Math.abs(bottom));

    for (let i = 0; i < columns; i += 1) {
      const wx = x - width / 2 + step * (i + 0.5);
      const lit = (seed + i * 7) % 4 !== 0;
      const windowColor =
        (seed + i) % 5 === 0
          ? 0xffd166
          : (seed + i) % 3 === 0
            ? 0xff2bd6
            : 0x7dd3fc;

      this.add
        .rectangle(
          wx,
          bottom + 20,
          Math.min(9, step - 8),
          6,
          lit ? windowColor : 0x0f172a,
          lit ? 0.9 : 0.55,
        )
        .setDepth(4.3);
    }

    // Letrero neón bajo el techo.
    if (width >= 100) {
      const sign =
        this.districtPersonality.signs[
          Math.abs(
            Math.round(x / 100) + Math.round(bottom / 100),
          ) % this.districtPersonality.signs.length
        ]!;
      const cssColor = `#${color.toString(16).padStart(6, '0')}`;

      this.add
        .rectangle(
          x,
          bottom + 10,
          Math.min(width - 12, 70),
          11,
          0x050912,
          0.92,
        )
        .setDepth(4.35);

      this.add
        .text(x, bottom + 10, sign, {
          fontFamily: 'monospace',
          fontSize: '9px',
          color: cssColor,
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setDepth(4.4)
        .setShadow(0, 0, cssColor, 6, true, true);
    }
  }

  /** Pequeños detalles de azotea para reforzar el volumen de los edificios. */
  private addRooftopDetails(
    x: number,
    y: number,
    width: number,
    height: number,
    color: number,
  ): void {
    const seed = Math.round(Math.abs(x) + Math.abs(y));

    if (width >= 150 && height >= 120) {
      const unitWidth = 26;
      const unitHeight = 18;
      const ux = x + ((seed % 3) - 1) * width * 0.18;
      const uy = y - height * 0.12;

      this.add
        .rectangle(ux, uy, unitWidth, unitHeight, 0x111827, 1)
        .setStrokeStyle(1, 0x334155, 0.9)
        .setDepth(3.5);
      this.add
        .rectangle(
          ux,
          uy,
          unitWidth - 8,
          unitHeight - 8,
          color,
          0.18,
        )
        .setDepth(3.6);
    }

    if (seed % 5 === 0) {
      const antennaX = x - width * 0.28;
      const antennaY = y - height * 0.28;

      this.add
        .rectangle(antennaX, antennaY, 2, 22, 0x475569, 0.9)
        .setOrigin(0.5, 1)
        .setDepth(3.5);
      this.add
        .circle(antennaX, antennaY - 22, 2, 0xff2bd6, 0.9)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(3.6);
    }
  }

  /**
   * Coloca tres dummies en calles despejadas cerca del punto de partida.
   */
  private createDummyTargets(): void {
    DummyTarget.ensureTexture(this);
    this.dummies = this.physics.add.staticGroup();

    const preferredPositions = [
      { x: 800, y: 450 },
      { x: 800, y: 800 },
      { x: 450, y: 800 },
    ];
    const positions = preferredPositions.map((position) =>
      this.findOpenWorldPosition(position, 36),
    );

    for (const position of positions) {
      const dummy = new DummyTarget(this, position.x, position.y);
      this.dummies.add(dummy);

      // El StaticGroup crea el cuerpo al añadirlo: lo refrescamos y lo
      // dejamos explícitamente habilitado mientras el dummy está vivo.
      dummy.refreshBody();
      const body = dummy.body as Phaser.Physics.Arcade.StaticBody | null;
      if (body) {
        body.enable = true;
      }
    }
  }

  /** Conecta jugador, balas y vehículo con los dummies. */
  private connectDummyCollisions(): void {
    this.weaponSystem.registerTargetCollisions(
      this.dummies,
      (target, hit) => {
        const dummy = target as DummyTarget;
        this.emitDamage(dummy.x, dummy.y, hit.damage, hit.crit);
        dummy.applyDamage(hit.damage);
      },
    );

    // El jugador a pie no puede atravesar ni caminar sobre un dummy vivo.
    this.physics.add.collider(
      this.player,
      this.dummies,
      undefined,
      (_player, target) =>
        !this.vehicleSystem.isDriving && this.isDummyAlive(target),
    );

    // El vehículo choca con los dummies vivos y los atropella según su
    // velocidad, sin importar el lado del impacto.
    this.physics.add.collider(
      this.vehicleSystem.sprite,
      this.dummies,
      (_vehicle, target) => {
        if (this.isDummyAlive(target)) {
          this.handleVehicleRam(target as DummyTarget);
        }
      },
      (_vehicle, target) => this.isDummyAlive(target),
    );
  }

  /** Comprueba si el objetivo es un dummy vivo. */
  private isDummyAlive(target: unknown): boolean {
    return target instanceof DummyTarget && target.isAlive;
  }

  /** Aplica daño de atropello proporcional a la velocidad del vehículo. */
  private handleVehicleRam(dummy: DummyTarget): void {
    const speed = this.vehicleSystem.speed;

    if (
      speed <= VEHICLE_RAM_MIN_SPEED ||
      !dummy.isAlive ||
      !dummy.canRam(this.time.now)
    ) {
      return;
    }

    dummy.markRam(this.time.now);

    const damage =
      speed >= VEHICLE_RAM_INSTANT_SPEED
        ? dummy.hp
        : Math.max(1, Math.round(speed * VEHICLE_RAM_DAMAGE_PER_SPEED));

    this.emitDamage(
      dummy.x,
      dummy.y,
      damage,
      speed >= VEHICLE_RAM_INSTANT_SPEED,
    );
    dummy.applyDamage(damage);
  }

  /** Solicita un número flotante de daño a través del evento de escena. */
  private emitDamage(
    x: number,
    y: number,
    amount: number,
    crit: boolean,
  ): void {
    this.events.emit(COMBAT_DAMAGE_EVENT, {
      x,
      y,
      amount,
      crit,
    });
  }

  /** Número de daño que asciende y se desvanece sobre el impacto. */
  private spawnDamageText(event: CombatDamageEvent): void {
    const amount = Math.max(1, Math.round(event.amount));
    const label = event.crit ? `-${amount} CRIT` : `-${amount}`;
    const text = this.add
      .text(
        event.x + Phaser.Math.Between(-6, 6),
        event.y - 28,
        label,
        {
          fontFamily: 'monospace',
          fontSize: event.crit ? '18px' : '15px',
          color: event.crit ? '#fbbf24' : '#ff6b6b',
          fontStyle: 'bold',
          stroke: '#1a0505',
          strokeThickness: 3,
        },
      )
      .setOrigin(0.5)
      .setDepth(DEPTH_FLOATING_TEXT)
      .setScale(0.6);

    text.setShadow(
      0,
      0,
      event.crit ? '#fbbf24' : '#ef4444',
      event.crit ? 8 : 5,
      true,
      true,
    );

    this.tweens.add({
      targets: text,
      y: event.y - 78,
      scale: event.crit ? 1.15 : 1,
      duration: 720,
      ease: 'Cubic.easeOut',
      onComplete: () => text.destroy(),
    });

    this.tweens.add({
      targets: text,
      alpha: 0,
      delay: 360,
      duration: 360,
      ease: 'Cubic.easeIn',
    });
  }

  /** Vuelca el estado del juego en el HUD táctico. */
  private updateHud(): void {
    const now = this.time.now;

    this.hud.update({
      runners: this.player.allProfiles.map((profile, index) => {
        const state = this.player.allStates[index]!;
        const ability = this.player.getAbilityStatusFor(index, now);

        return {
          index,
          name: profile.name.toUpperCase(),
          role: profile.roleLabel.toUpperCase(),
          color: `#${profile.color.toString(16).padStart(6, '0')}`,
          active: index === this.player.activeRunnerNumber - 1,
          down: this.player.isRunnerDown(index),
          hp: state.hp,
          maxHp: profile.maxHp,
          shield: state.shield,
          maxShield: profile.maxShield,
          abilityReady: ability.ready,
          abilityName: ability.name.toUpperCase(),
          abilityCooldown: ability.cooldownRemaining,
        };
      }),
      ammo: this.weaponSystem.state.ammo,
      magazineSize: this.weaponSystem.config.magazineSize,
      reloading: this.weaponSystem.state.isReloading,
      driving: this.vehicleSystem.isDriving,
      vehicleHp: this.vehicleSystem.integrity,
      vehicleMaxHp: this.vehicleSystem.maxIntegrity,
      enemiesRemaining: this.enemyAiSystem.remaining,
      heat:
        this.enemyAiSystem.initial > 0
          ? Phaser.Math.Clamp(
              1 -
                this.enemyAiSystem.remaining /
                  this.enemyAiSystem.initial,
              0,
              1,
            )
          : 0,
      weaponName: this.weaponSystem.config.name,
      districtName: this.incursionData?.districtName ?? 'Sector 07 // Calle',
    });
  }

  /** Etiqueta fija sobre la cámara para identificar la escena. */
  private createSceneLabel(): void {
    const { width } = this.scale;

    this.sceneTitleText = this.add
      .text(width / 2, 56, 'NEO-DISTRICT CONQUEST', {
        fontFamily: 'monospace',
        fontSize: '22px',
        color: this.districtPersonality.palette.accentCss,
        align: 'center',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setShadow(0, 0, this.districtPersonality.palette.accentCss, 8, true, true)
      .setDepth(DEPTH_SCENE_LABEL);

    this.sceneSubtitleText = this.add
      .text(width / 2, 80, this.districtPersonality.tagline, {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#475569',
        align: 'center',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH_SCENE_LABEL);
  }
}
