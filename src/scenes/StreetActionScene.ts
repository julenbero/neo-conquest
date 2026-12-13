import Phaser from 'phaser';
import {
  PlayerController,
  type RunnerProfile,
} from '../systems/PlayerController';
import { VehicleSystem } from '../systems/VehicleSystem';
import { WeaponSystem } from '../systems/WeaponSystem';
import { EnemyAISystem } from '../systems/EnemyAISystem';
import {
  PROP_TEXTURE_KEYS,
  TextureGenerator,
  VEHICLE_TEXTURE_KEYS,
  getBuildingTexturePool,
  getGridSpriteBounds,
  preloadExternalSprites,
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

/** Tamaño de la manzana (deja 70px de acera/calle a cada lado). */
const BLOCK_SIZE = 260;

/** Número de manzanas por eje (6 x 6 = 36 manzanas). */
const CITY_GRID = 6;

const NEON_COLORS = [0x22d3ee, 0xff2bd6, 0xa855f7];

/** Ancho de la acera que invade la calzada en cada manzana. */
const SIDEWALK_MARGIN = 22;

/** Medidas de los pasos de cebra en las intersecciones. */
const CROSSWALK_BAND = 30;
const CROSSWALK_STRIPE = 6;
const CROSSWALK_GAP = 5;

/** Letreros neón que se reparten entre las fachadas. */
const BUILDING_SIGNS = ['DINER', 'TACTICAL', 'NEXUS', 'RAMEN', 'HOTEL'];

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
  private buildingTexturePool: string[] = [];
  private lastBuildingTextureKey: string | null = null;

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

    this.resolutionPending = false;
  }

  /**
   * Precarga los sprites ilustrados externos también aquí, de modo que la
   * escena de acción funcione aunque se inicie sin pasar por StrategyScene.
   * Si ya están cargados, no se vuelven a descargar.
   */
  preload(): void {
    preloadExternalSprites(this);
  }

  create(): void {
    // Genera todas las texturas 2.5D antes de crear sprites.
    TextureGenerator.generateAll(this);

    this.physics.world.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    this.drawGround();
    this.buildings = this.physics.add.staticGroup();
    this.createCityBlocks();

    // Jugador en una intersección despejada de la ciudad.
    this.player = new PlayerController(this, 450, 450);
    this.registerRunnerKeys();
    this.registerAbilityKeys();
    this.physics.add.collider(this.player, this.buildings);
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);

    // El pool de balas y los edificios ya existen: registramos el collider aquí.
    this.weaponSystem = new WeaponSystem(this, this.player);
    this.weaponSystem.registerBuildingCollisions(this.buildings);

    // Recupera HP/escudo/munición de la incursión anterior, si la hay.
    this.applySquadSnapshot();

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

    // Patrulla policial aparcada: usa la variante `vehicle_police`.
    const parkedPolice = VehicleSystem.createParked(this, 400, 800);
    this.physics.add.collider(this.player, parkedPolice);
    this.physics.add.collider(this.vehicleSystem.sprite, parkedPolice);

    // Sedán civil aparcado: usa la variante `vehicle_sedan` de la rejilla.
    const parkedSedan = VehicleSystem.createParked(
      this,
      800,
      800,
      VEHICLE_TEXTURE_KEYS.sedan,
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
    );
    this.weaponSystem.registerTargetCollisions(
      this.enemyAiSystem.enemyGroup,
      (target, hit) => {
        this.enemyAiSystem.applyBulletDamage(target, hit.damage, hit.crit);
      },
    );

    this.physics.add.collider(this.enemyAiSystem.enemyGroup, parkedPolice);

    this.createAbilityVisuals();
    this.createSceneLabel();
    this.createResolutionNotice();
    this.hud = new HudOverlay(this.game.canvas);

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
    };
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, syncDepths);

    // El HUD es DOM y el escuadrón persiste: se guarda y se limpia al salir.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(COMBAT_DAMAGE_EVENT, handleDamage);
      this.events.off(PLAYER_FIRED_EVENT, handlePlayerFired);
      this.events.off(Phaser.Scenes.Events.POST_UPDATE, syncDepths);
      this.saveSquadSnapshot();
      this.hud.destroy();
    });
  }

  update(_time: number, delta: number): void {
    this.updateRunnerSwitch();
    this.updateAbilityInput();
    this.updateAbilityEffects(delta);
    // El arma dispara también desde el cañón del vehículo mientras el
    // jugador conduce; la fuente de disparo se actualiza cada frame.
    this.weaponSystem.setFiringEnabled(true);
    this.player.update(delta);
    this.vehicleSystem.update(delta);
    this.weaponSystem.setShooterOverride(
      this.vehicleSystem.isDriving
        ? { x: this.vehicleSystem.sprite.x, y: this.vehicleSystem.sprite.y }
        : null,
    );
    this.weaponSystem.update(delta);
    this.enemyAiSystem.update();
    this.updateHud();
    this.checkIncursionResolution();
    this.updateMovementDebug();
  }

  /** Muestra en pantalla qué teclas de movimiento se están pulsando. */
  private updateMovementDebug(): void {
    const runnerKeys = this.player.getPressedMovementKeys().join(' ');
    const vehicleKeys = this.vehicleSystem.isDriving
      ? this.vehicleSystem.getPressedMovementKeys().join(' ')
      : '-';
    this.movementDebugText.setText(
      `Runner: ${runnerKeys || '-'} | Vehicle: ${vehicleKeys}`,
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
      // Restaura al escuadrón para poder reintentar la incursión.
      this.player.restoreSquadHealth();
      this.showResolutionNotice('ESCUDRÓN CAÍDO', '#f87171');
      this.time.delayedCall(1600, () => {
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

    if (activeIndex > 0 && this.player.activateRunner(activeIndex)) {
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
    if (!this.player.activateRunner(index)) {
      return;
    }

    this.weaponSystem.equipWeapon(this.player.activeProfile.weaponId);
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
    ground.fillStyle(0x070b14, 1);
    ground.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Calzada algo más clara en las calles interiores.
    ground.fillStyle(0x0f172a, 0.6);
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
    const sidewalk = BLOCK_SIZE + SIDEWALK_MARGIN * 2;
    const half = sidewalk / 2;
    const inner = BLOCK_SIZE / 2;

    for (let row = 0; row < CITY_GRID; row++) {
      for (let col = 0; col < CITY_GRID; col++) {
        const cx = BLOCK_PITCH / 2 + col * BLOCK_PITCH;
        const cy = BLOCK_PITCH / 2 + row * BLOCK_PITCH;
        const left = cx - half;
        const top = cy - half;

        // Solera de la acera.
        ground.fillStyle(0x1b2434, 1);
        ground.fillRoundedRect(left, top, sidewalk, sidewalk, 12);

        // Bordillo exterior, filo neón y junta con el edificio.
        ground.lineStyle(2, 0x334155, 0.9);
        ground.strokeRoundedRect(left, top, sidewalk, sidewalk, 12);
        ground.lineStyle(1, 0x22d3ee, 0.1);
        ground.strokeRoundedRect(
          left + 4,
          top + 4,
          sidewalk - 8,
          sidewalk - 8,
          9,
        );
        ground.lineStyle(1, 0x0b1220, 0.85);
        ground.strokeRoundedRect(
          cx - inner,
          cy - inner,
          BLOCK_SIZE,
          BLOCK_SIZE,
          6,
        );

        // Losas de la acera en las cuatro bandas perimetrales.
        ground.lineStyle(1, 0x0b1220, 0.45);
        for (let seam = -half + 14; seam < half; seam += 24) {
          if (seam > -inner && seam < inner) {
            continue;
          }

          ground.lineBetween(cx + seam, top + 3, cx + seam, cy - inner - 3);
          ground.lineBetween(
            cx + seam,
            cy + inner + 3,
            cx + seam,
            top + sidewalk - 3,
          );
          ground.lineBetween(left + 3, cy + seam, cx - inner - 3, cy + seam);
          ground.lineBetween(
            cx + inner + 3,
            cy + seam,
            left + sidewalk - 3,
            cy + seam,
          );
        }
      }
    }
  }

  /** Pintura vial: bordes de calzada sólidos y línea central discontinua. */
  private drawLaneMarkings(ground: Phaser.GameObjects.Graphics): void {
    const asphaltHalf = ROAD_WIDTH / 2 - SIDEWALK_MARGIN;

    for (let i = 1; i <= CITY_GRID - 1; i++) {
      const axis = i * BLOCK_PITCH;

      for (const offset of [-asphaltHalf + 5, asphaltHalf - 5]) {
        this.drawRoadPaint(ground, true, axis, offset, 0xe2e8f0, 0.16, false);
        this.drawRoadPaint(ground, false, axis, offset, 0xe2e8f0, 0.16, false);
      }

      this.drawRoadPaint(ground, true, axis, 0, 0x22d3ee, 0.24, true);
      this.drawRoadPaint(ground, false, axis, 0, 0x22d3ee, 0.24, true);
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

  /** Recorre la cuadrícula y genera una variante de manzana en cada celda. */
  private createCityBlocks(): void {
    // Pool por distrito: intactas (0-8) y, solo en una incursión/en disputa,
    // también la dañada (9). Se filtra por texturas realmente extraídas.
    this.buildingTexturePool = getBuildingTexturePool(
      this.incursionData?.districtId,
      this.incursionData?.districtName,
      Boolean(this.incursionData),
    ).filter((key) => this.textures.exists(key));
    this.lastBuildingTextureKey = null;

    for (let row = 0; row < CITY_GRID; row++) {
      for (let col = 0; col < CITY_GRID; col++) {
        const centerX = BLOCK_PITCH / 2 + col * BLOCK_PITCH;
        const centerY = BLOCK_PITCH / 2 + row * BLOCK_PITCH;
        const color = NEON_COLORS[(col + row * 2) % NEON_COLORS.length]!;
        const variant = (col * 3 + row * 5 + col * row) % 5;

        this.createBlockVariant(centerX, centerY, variant, color);
        this.placeBlockProps(centerX, centerY, row, col);
      }
    }
  }

  /** Farolas, hidrantes y señales repartidos por las aceras de la manzana. */
  private placeBlockProps(
    centerX: number,
    centerY: number,
    row: number,
    col: number,
  ): void {
    const edge = BLOCK_SIZE / 2 + SIDEWALK_MARGIN - 8;

    if ((row + col) % 2 === 0) {
      const x = centerX - edge;
      const y = centerY - 34;
      this.addProp(PROP_TEXTURE_KEYS.farola, x, y);
      this.add
        .ellipse(x, y + 2, 78, 50, 0xffd166, 0.05)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(1);
    }

    if ((row + col) % 3 === 0) {
      this.addProp(
        PROP_TEXTURE_KEYS.hidrante,
        centerX + edge,
        centerY + 44,
      );
    }

    if ((row * 2 + col) % 4 === 0) {
      this.addProp(
        PROP_TEXTURE_KEYS.senal,
        centerX + 26,
        centerY - edge,
      );
    }

    if ((row * 5 + col * 3) % 13 === 4) {
      const x = centerX + 54;
      const y = centerY + edge + 6;
      this.add
        .image(x, y, PROP_TEXTURE_KEYS.crater)
        .setOrigin(0.5)
        .setDepth(1);

      const flame = this.addProp(
        PROP_TEXTURE_KEYS.fuego,
        x + 8,
        y - 4,
        0.9,
      );
      this.tweens.add({
        targets: flame,
        alpha: { from: 0.6, to: 1 },
        scaleX: { from: 0.8, to: 1.05 },
        scaleY: { from: 0.85, to: 1.12 },
        duration: 520,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }
  }

  /** Añade un prop anclado por la base y ordenado por su posición Y. */
  private addProp(
    key: string,
    x: number,
    y: number,
    scale = 1,
  ): Phaser.GameObjects.Image {
    return this.add
      .image(x, y, key)
      .setOrigin(0.5, 0.9)
      .setScale(scale)
      .setDepth(y);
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
   * Añade un edificio con colisión en su huella. Si hay una textura ilustrada
   * disponible en el pool del distrito, dibuja el sprite 2.5D anclado en la
   * base, con escala proporcional y profundidad según esa base; si no, usa
   * el respaldo procedural (azotea, fachada y letrero neón).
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

    // La colisión siempre ocupa la huella de la manzana.
    const building = this.add
      .rectangle(x, y, width, height, 0x0d1524, textureKey ? 0 : 1)
      .setDepth(textureKey ? baseY - 0.01 : 2);
    if (!textureKey) {
      building.setStrokeStyle(2, color, 0.92);
    }
    this.buildings.add(building);

    if (textureKey) {
      const frame = this.textures.get(textureKey).get();
      const bounds = getGridSpriteBounds(textureKey);
      const sourceWidth = bounds?.width ?? frame.width;
      const sourceHeight = bounds?.height ?? frame.height;
      // Escala proporcional a la huella, con tope de altura para que las
      // torres altas no invadan en exceso el espacio vertical.
      const maxHeight = Math.min(300, Math.max(170, height * 1.5));
      const scale = Math.min(
        width / sourceWidth,
        maxHeight / sourceHeight,
      );
      this.add
        .image(x, baseY, textureKey)
        .setOrigin(0.5, 1)
        .setRotation(0)
        .setScale(scale)
        .setDepth(baseY);
      return;
    }

    // Respaldo procedural cuando la rejilla no está disponible.
    this.add
      .rectangle(x, y, width + 14, height + 14, color, 0.07)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(1);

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
        BUILDING_SIGNS[
          Math.abs(
            Math.round(x / 100) + Math.round(bottom / 100),
          ) % BUILDING_SIGNS.length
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

    const positions = [
      { x: 800, y: 450 },
      { x: 800, y: 800 },
      { x: 450, y: 800 },
    ];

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

    this.add
      .text(width / 2, 56, 'NEO-DISTRICT CONQUEST', {
        fontFamily: 'monospace',
        fontSize: '22px',
        color: '#22d3ee',
        align: 'center',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setShadow(0, 0, '#22d3ee', 8, true, true)
      .setDepth(DEPTH_SCENE_LABEL);

    this.add
      .text(width / 2, 80, 'COMBATE URBANO // 2.5D', {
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
