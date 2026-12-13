import Phaser from 'phaser';
import {
  PlayerController,
  type RunnerProfile,
} from '../systems/PlayerController';
import { VehicleSystem } from '../systems/VehicleSystem';
import { WeaponSystem } from '../systems/WeaponSystem';
import { EnemyAISystem } from '../systems/EnemyAISystem';
import { TextureGenerator } from '../systems/TextureGenerator';
import { HudOverlay } from '../ui/HudOverlay';
import {
  SQUAD_SNAPSHOT_KEY,
  type IncursionData,
  type SquadSnapshot,
} from '../types/strategy';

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

/** Dummies de prueba: objetivo estático con barra de vida. */
const DUMMY_TEXTURE_KEY = 'dummy-target';
const DUMMY_SIZE = 26;
const DUMMY_HP = 140;
const DUMMY_BAR_WIDTH = 34;
const DUMMY_BAR_HEIGHT = 5;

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

    this.setDepth(9);

    this.barBack = scene.add
      .rectangle(x, y - 24, DUMMY_BAR_WIDTH, DUMMY_BAR_HEIGHT, 0x0b0f19, 0.92)
      .setStrokeStyle(1, 0x64748b, 0.9)
      .setDepth(11);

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
      .setDepth(12);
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
      (target) => {
        this.enemyAiSystem.applyBulletDamage(
          target,
          this.weaponSystem.config.damage,
        );
      },
    );

    this.createAbilityVisuals();
    this.createSceneLabel();
    this.createResolutionNotice();
    this.hud = new HudOverlay(this.game.canvas);

    // El HUD es DOM y el escuadrón persiste: se guarda y se limpia al salir.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.saveSquadSnapshot();
      this.hud.destroy();
    });
  }

  update(_time: number, delta: number): void {
    this.updateRunnerSwitch();
    this.updateAbilityInput();
    this.updateAbilityEffects(delta);
    this.weaponSystem.setFiringEnabled(!this.vehicleSystem.isDriving);
    this.player.update(delta);
    this.vehicleSystem.update(delta);
    this.weaponSystem.update(delta);
    this.enemyAiSystem.update();
    this.updateHud();
    this.checkIncursionResolution();
  }

  /** Aviso central para el desenlace de la incursión. */
  private createResolutionNotice(): void {
    const { width, height } = this.scale;

    this.resolutionNoticeBack = this.add
      .rectangle(width / 2, height / 2, 560, 92, 0x020617, 0.92)
      .setStrokeStyle(1, 0x22d3ee, 0.6)
      .setScrollFactor(0)
      .setDepth(198)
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
      .setDepth(200)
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
      .setDepth(20)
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
      .setDepth(11)
      .setBlendMode(Phaser.BlendModes.ADD);

    this.sprintAura = this.add
      .circle(0, 0, 24, 0xa855f7, 0)
      .setStrokeStyle(2, 0xa855f7, 0.85)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(9)
      .setVisible(false);

    this.chipAura = this.add
      .circle(0, 0, 34, 0x22c55e, 0.14)
      .setStrokeStyle(2, 0x22c55e, 0.75)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(9)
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
      const start = origin.rotation - halfArc;
      const end = origin.rotation + halfArc;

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
    this.weaponSystem.registerTargetCollisions(this.dummies, (target) => {
      const dummy = target as DummyTarget;
      dummy.applyDamage(this.weaponSystem.config.damage);
    });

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

    dummy.applyDamage(damage);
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
          color: `#${profile.color.toString(16).padStart(6, '0')}`,
          active: index === this.player.activeRunnerNumber - 1,
          hp: state.hp,
          maxHp: profile.maxHp,
          shield: state.shield,
          maxShield: profile.maxShield,
          abilityReady: ability.ready,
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
      weaponName: this.weaponSystem.config.name,
      districtName: this.incursionData?.districtName ?? 'Sector 07 // Calle',
    });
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
