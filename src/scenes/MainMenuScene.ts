import Phaser from 'phaser';
import {
  CAMPAIGN_SAVE_KEY,
  SQUAD_SNAPSHOT_KEY,
  type CampaignSave,
} from '../types/strategy';

const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 720;
const BACKGROUND_SIZE = 3200;
const BACKGROUND_LEFT = DESIGN_WIDTH / 2 - BACKGROUND_SIZE / 2;
const BACKGROUND_RIGHT = DESIGN_WIDTH / 2 + BACKGROUND_SIZE / 2;
const BACKGROUND_TOP = DESIGN_HEIGHT / 2 - BACKGROUND_SIZE / 2;
const BACKGROUND_BOTTOM = DESIGN_HEIGHT / 2 + BACKGROUND_SIZE / 2;
const FONT_FAMILY = 'monospace';
const FONT_SANS = "Arial, 'Segoe UI', sans-serif";
const FONT_TITLE = "'Arial Black', Arial, sans-serif";
const AUDIO_MUTED_KEY = 'ndc-audio-muted';
const CREDITS_REGISTRY_KEY = 'ndc-campaign-credits';

type MenuView = 'main' | 'rules' | 'controls';

interface MenuButton {
  container: Phaser.GameObjects.Container;
  visual: Phaser.GameObjects.Graphics;
  hitArea: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
  markerLeft: Phaser.GameObjects.Graphics;
  markerRight: Phaser.GameObjects.Graphics;
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  filled: boolean;
  view: MenuView;
  action: () => void;
}

interface ControlSection {
  title: string;
  rows: Array<[string, string]>;
}

const CONTROL_SECTIONS: ControlSection[] = [
  {
    title: 'EN LA CALLE / EN EL VEHÍCULO',
    rows: [
      ['W · A · S · D', 'Moverse a pie o conducir el vehículo'],
      ['Ratón', 'Apuntar hacia el cursor'],
      ['Clic izquierdo', 'Disparar (mantener para seguir disparando)'],
      ['R', 'Recargar el arma equipada'],
      ['Espacio / Q', 'Usar la habilidad especial del runner activo'],
      ['1 · 2 · 3 · 4', 'Controlar a Rex, Val, Kai o Chip'],
      ['E', 'Entrar o salir del blindado con la llave recogida'],
      ['Clic en tarjeta HUD', 'También cambia al runner seleccionado'],
    ],
  },
  {
    title: 'MAPA ESTRATÉGICO',
    rows: [
      ['Clic en un distrito', 'Seleccionarlo y ver sus datos'],
      ['Clic en botones', 'Reforzar, Incursionar, Turn Cycle o Launch Raid'],
    ],
  },
  {
    title: 'MENÚ PRINCIPAL',
    rows: [
      ['Flechas + Enter', 'Moverse por el menú y confirmar'],
      ['Esc', 'Volver al menú principal'],
    ],
  },
];

const RULES_TEXT = `OBJETIVO
Conquista los 15 distritos de Neo-Andes para Syndicate Zero. Cada sector controlado aporta ingresos y refuerza tu posición.

MAPA ESTRATÉGICO
• Haz clic en un distrito para ver propietario, tropas [XX], fortaleza y amenaza.
• REFORZAR suma 1 tropa a un distrito propio y consume 1 punto de acción.
• INCURSIONAR resuelve un ataque automático: consume 1 punto y créditos según fortaleza y amenaza.
• TURN CYCLE repone tus puntos, paga ingresos y mueve a las facciones rivales.

MODO ACCIÓN
LAUNCH RAID (ACTION MODE) despliega a tus 4 runners en un distrito rival.
Elimina a todos los hostiles para conquistarlo. Si caen los 4, la misión fracasa.
Recoge créditos, escudos, armas y la llave del vehículo para obtener ventajas.

ECONOMÍA
Si tus créditos bajan del mínimo operativo, entrarás en bancarrota y tendrás que reiniciar la campaña.`;

export class MainMenuScene extends Phaser.Scene {
  private mainContainer!: Phaser.GameObjects.Container;
  private rulesContainer!: Phaser.GameObjects.Container;
  private controlsContainer!: Phaser.GameObjects.Container;
  private readonly allButtons: MenuButton[] = [];
  private readonly buttonsByView: Record<MenuView, MenuButton[]> = {
    main: [],
    rules: [],
    controls: [],
  };
  private currentView: MenuView = 'main';
  private selectedButton: MenuButton | null = null;
  private starting = false;
  private viewportFrame: Phaser.GameObjects.Graphics | null = null;
  private audioButton: MenuButton | null = null;
  private audioMuted = false;
  private titleTop: Phaser.GameObjects.Text | null = null;
  private titleBottom: Phaser.GameObjects.Text | null = null;
  private hudTopLeftText: Phaser.GameObjects.Text | null = null;
  private hudTopRightText: Phaser.GameObjects.Text | null = null;
  private hudBottomRightText: Phaser.GameObjects.Text | null = null;
  private lastViewportKey = '';
  private keyUp!: Phaser.Input.Keyboard.Key;
  private keyDown!: Phaser.Input.Keyboard.Key;
  private keyW!: Phaser.Input.Keyboard.Key;
  private keyS!: Phaser.Input.Keyboard.Key;
  private keyEnter!: Phaser.Input.Keyboard.Key;
  private keyEscape!: Phaser.Input.Keyboard.Key;

  private readonly handleResize = (gameSize: Phaser.Structs.Size): void => {
    this.applyResponsiveCamera(gameSize.width, gameSize.height);
  };

  constructor() {
    super({ key: 'MainMenuScene' });
  }

  create(): void {
    this.allButtons.length = 0;
    this.buttonsByView.main.length = 0;
    this.buttonsByView.rules.length = 0;
    this.buttonsByView.controls.length = 0;
    this.currentView = 'main';
    this.selectedButton = null;
    this.starting = false;
    this.audioButton = null;
    this.titleTop = null;
    this.titleBottom = null;
    this.hudTopLeftText = null;
    this.hudTopRightText = null;
    this.hudBottomRightText = null;
    this.lastViewportKey = '';
    this.audioMuted = this.loadAudioMuted();
    this.sound.setMute(this.audioMuted);
    this.registry.set(AUDIO_MUTED_KEY, this.audioMuted);

    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize);
    this.applyResponsiveCamera(this.scale.width, this.scale.height);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize);
    });

    this.drawBackground();
    this.viewportFrame = this.add.graphics().setDepth(45);
    const hudTextStyle = {
      fontFamily: FONT_FAMILY,
      fontSize: '11px',
      color: '#67e8f9',
    };
    this.hudTopLeftText = this.add
      .text(24, 22, '[SYS.ONLINE // v1.2.0]', hudTextStyle)
      .setDepth(46)
      .setAlpha(0.82);
    this.hudTopRightText = this.add
      .text(DESIGN_WIDTH - 24, 22, '[SYS.ONLINE // v1.2.0]', hudTextStyle)
      .setOrigin(1, 0)
      .setDepth(46)
      .setAlpha(0.82);
    this.hudBottomRightText = this.add
      .text(DESIGN_WIDTH - 24, DESIGN_HEIGHT - 20, 'v1.2 // SYNDICATE ZERO CORP', hudTextStyle)
      .setOrigin(1, 1)
      .setDepth(46)
      .setAlpha(0.72);
    this.drawViewportFrame();

    this.mainContainer = this.add.container(0, 0).setDepth(10);
    this.rulesContainer = this.add.container(0, 0).setDepth(30);
    this.controlsContainer = this.add.container(0, 0).setDepth(30);

    this.createMainMenu();
    this.createRulesPanel();
    this.createControlsPanel();
    this.registerMenuKeys();
    this.showView('main');
  }

  update(time: number): void {
    this.updateViewportFrameIfNeeded();

    if (this.selectedButton) {
      const pulse = Math.sin(time / 220) * 3;
      const markerOffset = this.selectedButton.width / 2 + 18;
      this.selectedButton.markerLeft.x = -markerOffset + pulse;
      this.selectedButton.markerRight.x = markerOffset - pulse;
    }

    if (
      Phaser.Input.Keyboard.JustDown(this.keyUp) ||
      Phaser.Input.Keyboard.JustDown(this.keyW)
    ) {
      this.moveSelection(-1);
    }
    if (
      Phaser.Input.Keyboard.JustDown(this.keyDown) ||
      Phaser.Input.Keyboard.JustDown(this.keyS)
    ) {
      this.moveSelection(1);
    }
    if (Phaser.Input.Keyboard.JustDown(this.keyEnter)) {
      this.selectedButton?.action();
    }
    if (
      Phaser.Input.Keyboard.JustDown(this.keyEscape) &&
      this.currentView !== 'main'
    ) {
      this.showView('main');
    }
  }

  private applyResponsiveCamera(width: number, height: number): void {
    const camera = this.cameras.main;
    const zoom = Phaser.Math.Clamp(
      Math.min(width / DESIGN_WIDTH, height / DESIGN_HEIGHT),
      0.6,
      2,
    );
    camera.setBackgroundColor(0x04070f);
    camera.setZoom(zoom);
    camera.centerOn(DESIGN_WIDTH / 2, DESIGN_HEIGHT / 2);
    this.drawViewportFrame();
  }

  /**
   * Redibuja el marco cuando la cámara ya calculó su vista real.
   * En create() worldView puede estar vacío hasta el primer render.
   */
  private updateViewportFrameIfNeeded(): void {
    const view = this.cameras.main.worldView;
    const key = `${view.x}|${view.y}|${view.width}|${view.height}`;
    if (key !== this.lastViewportKey) {
      this.drawViewportFrame();
    }
  }

  /** Viñeta y marcos HUD alineados con los bordes reales del viewport. */
  private drawViewportFrame(): void {
    if (!this.viewportFrame) {
      return;
    }
    const view = this.cameras.main.worldView;
    this.lastViewportKey = `${view.x}|${view.y}|${view.width}|${view.height}`;
    const frame = this.viewportFrame;
    frame.clear();

    for (let index = 0; index < 18; index += 1) {
      const inset = index * 7;
      frame.lineStyle(8, 0x000000, 0.13 * (1 - index / 18));
      frame.strokeRect(
        view.x + inset,
        view.y + inset,
        Math.max(0, view.width - inset * 2),
        Math.max(0, view.height - inset * 2),
      );
    }

    const inset = 18;
    const horizontalLength = 190;
    const verticalLength = 122;
    const left = view.x + inset;
    const right = view.x + view.width - inset;
    const top = view.y + inset;
    const bottom = view.y + view.height - inset;
    frame.lineStyle(2, 0x22d3ee, 0.72);
    frame.lineBetween(left, top, left + horizontalLength, top);
    frame.lineBetween(left, top, left, top + verticalLength);
    frame.lineBetween(right, top, right - horizontalLength, top);
    frame.lineBetween(right, top, right, top + verticalLength);
    frame.lineBetween(left, bottom, left + horizontalLength, bottom);
    frame.lineBetween(left, bottom, left, bottom - verticalLength);
    frame.lineBetween(right, bottom, right - horizontalLength, bottom);
    frame.lineBetween(right, bottom, right, bottom - verticalLength);

    // Barras y marcas de telemetría junto a los textos de esquina.
    frame.fillStyle(0x67e8f9, 0.32);
    frame.fillRect(left + 2, top + 25, 92, 3);
    frame.fillRect(left + 2, top + 33, 64, 3);
    frame.fillRect(left + 2, top + 41, 38, 3);
    frame.fillRect(right - 94, top + 25, 92, 3);
    frame.fillRect(right - 66, top + 33, 64, 3);
    frame.fillRect(right - 40, top + 41, 38, 3);
    frame.lineStyle(1, 0x22d3ee, 0.45);
    for (let index = 0; index < 8; index += 1) {
      const tickY = top + 54 + index * 12;
      if (tickY < bottom - 30) {
        frame.lineBetween(left, tickY, left + (index % 2 === 0 ? 12 : 7), tickY);
        frame.lineBetween(right, tickY, right - (index % 2 === 0 ? 12 : 7), tickY);
      }
    }
    frame.lineStyle(1, 0xff2bd6, 0.5);
    frame.lineBetween(left + 8, top + 8, left + 24, top + 8);
    frame.lineBetween(right - 8, bottom - 8, right - 24, bottom - 8);

    this.hudTopLeftText?.setPosition(view.x + 24, view.y + 22);
    this.hudTopRightText?.setPosition(view.x + view.width - 24, view.y + 22);
    this.hudBottomRightText?.setPosition(view.x + view.width - 24, view.y + view.height - 20);
    this.audioButton?.container.setPosition(view.x + 86, view.y + view.height - 38);
  }

  private drawBackground(): void {
    const background = this.add.graphics().setDepth(0);
    background.fillGradientStyle(0x020617, 0x020617, 0x0a2436, 0x0a2436, 1, 1, 1, 1);
    background.fillRect(
      BACKGROUND_LEFT,
      BACKGROUND_TOP,
      BACKGROUND_SIZE,
      BACKGROUND_SIZE,
    );

    // Halos simétricos y nubes nocturnas tenues alrededor del centro.
    background.fillStyle(0x0e7490, 0.07);
    background.fillCircle(DESIGN_WIDTH / 2, 245, 330);
    background.fillStyle(0xff2bd6, 0.03);
    background.fillCircle(250, 150, 215);
    background.fillCircle(DESIGN_WIDTH - 250, 150, 215);
    background.fillStyle(0x7dd3fc, 0.018);
    background.fillEllipse(330, 120, 620, 92);
    background.fillEllipse(DESIGN_WIDTH - 330, 120, 620, 92);
    background.fillEllipse(180, 255, 430, 70);
    background.fillEllipse(DESIGN_WIDTH - 180, 255, 430, 70);

    background.lineStyle(1, 0x22d3ee, 0.025);
    for (let x = BACKGROUND_LEFT; x <= BACKGROUND_RIGHT; x += 32) {
      background.lineBetween(x, BACKGROUND_TOP, x, BACKGROUND_BOTTOM);
    }
    for (let y = BACKGROUND_TOP; y <= BACKGROUND_BOTTOM; y += 32) {
      background.lineBetween(BACKGROUND_LEFT, y, BACKGROUND_RIGHT, y);
    }
    background.lineStyle(1, 0x22d3ee, 0.045);
    for (let x = BACKGROUND_LEFT; x <= BACKGROUND_RIGHT; x += 160) {
      background.lineBetween(x, BACKGROUND_TOP, x, BACKGROUND_BOTTOM);
    }
    for (let y = BACKGROUND_TOP; y <= BACKGROUND_BOTTOM; y += 160) {
      background.lineBetween(BACKGROUND_LEFT, y, BACKGROUND_RIGHT, y);
    }

    const antennaTips: Array<{ x: number; y: number; color: number }> = [];

    // Capa lejana: edificios difusos y ventanas tenues.
    let farX = BACKGROUND_LEFT - 20;
    let farIndex = 0;
    while (farX < BACKGROUND_RIGHT + 20) {
      const farWidth = 92 + ((farIndex * 53) % 72);
      const farCenterX = farX + farWidth / 2;
      const farEdgeBoost =
        Math.pow(Math.abs(farCenterX - DESIGN_WIDTH / 2) / (DESIGN_WIDTH / 2), 2) *
        150;
      const farHeight = 118 + ((farIndex * 61) % 176) + farEdgeBoost;
      const farTop = 622 - farHeight;
      background.fillStyle(0x0a1728, 0.48);
      background.fillRect(farX, farTop, farWidth, farHeight);
      background.lineStyle(1, 0x164e63, 0.2);
      background.strokeRect(farX, farTop, farWidth, farHeight);

      if (farIndex % 3 === 1) {
        const antennaX = farX + farWidth / 2;
        background.lineStyle(1, 0x155e75, 0.55);
        background.lineBetween(antennaX, farTop, antennaX, farTop - 26);
        background.lineBetween(antennaX - 7, farTop - 20, antennaX + 7, farTop - 20);
        antennaTips.push({
          x: antennaX,
          y: farTop - 28,
          color: farIndex % 6 === 1 ? 0xff3355 : 0x22d3ee,
        });
      }

      for (let wy = farTop + 24; wy < 610; wy += 24) {
        for (let wx = farX + 12; wx < farX + farWidth - 12; wx += 22) {
          if (Math.abs(wx * 13 + wy * 7 + farIndex * 17) % 9 < 2) {
            background.fillStyle(
              wx % 44 === 12 ? 0x67e8f9 : 0xfacc15,
              0.1,
            );
            background.fillRect(wx, wy, 4, 6);
          }
        }
      }
      farX += farWidth + 16;
      farIndex += 1;
    }

    // Silueta urbana cercana determinista, extendida por ambos lados.
    let buildingX = BACKGROUND_LEFT - 16;
    const heights = [92, 148, 112, 184, 126, 160, 104, 196, 138, 118, 172, 98, 150, 128, 186, 112];
    let index = 0;
    while (buildingX < BACKGROUND_RIGHT + 16) {
      const width = 68 + ((index * 37) % 52);
      const centerX = buildingX + width / 2;
      const edgeBoost =
        Math.pow(Math.abs(centerX - DESIGN_WIDTH / 2) / (DESIGN_WIDTH / 2), 2) *
        120;
      const height = heights[index % heights.length]! + edgeBoost;
      const top = 622 - height;
      background.fillStyle(0x071120, 0.96);
      background.fillRect(buildingX, top, width, height);
      background.lineStyle(1, 0x164e63, 0.65);
      background.strokeRect(buildingX, top, width, height);
      background.fillStyle(index % 3 === 0 ? 0x22d3ee : 0xff2bd6, 0.55);
      background.fillRect(buildingX + 10, top + 14, width - 20, 3);

      if (index % 4 === 1) {
        const antennaX = buildingX + width * 0.62;
        background.lineStyle(1, 0x0e7490, 0.75);
        background.lineBetween(antennaX, top, antennaX, top - 30);
        background.lineBetween(antennaX - 8, top - 22, antennaX + 8, top - 22);
        antennaTips.push({
          x: antennaX,
          y: top - 32,
          color: index % 8 === 1 ? 0xff3355 : 0x22d3ee,
        });
      }

      for (let wy = top + 30; wy < 610; wy += 18) {
        for (let wx = buildingX + 10; wx < buildingX + width - 10; wx += 16) {
          const hash = Math.abs(wx * 31 + wy * 17 + index * 13) % 11;
          if (hash < 3) {
            background.fillStyle(
              hash === 0 ? 0x67e8f9 : hash === 1 ? 0xfacc15 : 0xff7ad9,
              hash === 0 ? 0.3 : 0.18,
            );
            background.fillRect(wx, wy, 5, 7);
          }
        }
      }
      buildingX += width + 12;
      index += 1;
    }

    // Torre faro principal a la izquierda, con bordes de neón convergentes.
    const spireX = 185;
    background.fillStyle(0x082033, 0.92);
    background.fillPoints(
      [
        new Phaser.Math.Vector2(spireX - 34, 622),
        new Phaser.Math.Vector2(spireX - 18, 360),
        new Phaser.Math.Vector2(spireX, 248),
        new Phaser.Math.Vector2(spireX + 18, 360),
        new Phaser.Math.Vector2(spireX + 34, 622),
      ],
      true,
    );
    background.lineStyle(2, 0x22d3ee, 0.72);
    background.lineBetween(spireX - 18, 360, spireX, 248);
    background.lineBetween(spireX, 248, spireX + 18, 360);
    background.lineBetween(spireX - 26, 500, spireX - 18, 360);
    background.lineBetween(spireX + 26, 500, spireX + 18, 360);
    background.lineBetween(spireX, 248, spireX, 150);
    antennaTips.push({ x: spireX, y: 146, color: 0xff3355 });

    // Azoteas en primer plano a lo largo de todo el ancho visible.
    let foregroundX = BACKGROUND_LEFT - 20;
    let foregroundIndex = 0;
    while (foregroundX < BACKGROUND_RIGHT + 20) {
      const foregroundWidth = 180 + ((foregroundIndex * 67) % 140);
      const foregroundCenterX = foregroundX + foregroundWidth / 2;
      const foregroundEdgeBoost =
        Math.pow(
          Math.abs(foregroundCenterX - DESIGN_WIDTH / 2) / (DESIGN_WIDTH / 2),
          2,
        ) *
        90;
      const foregroundHeight =
        72 + ((foregroundIndex * 41) % 92) + foregroundEdgeBoost;
      const foregroundTop = 760 - foregroundHeight;
      background.fillStyle(0x020617, 0.96);
      background.fillRect(foregroundX, foregroundTop, foregroundWidth, foregroundHeight);
      background.lineStyle(1, 0x164e63, 0.28);
      background.lineBetween(
        foregroundX,
        foregroundTop,
        foregroundX + foregroundWidth,
        foregroundTop,
      );
      background.fillStyle(0x0b1220, 0.9);
      background.fillRect(
        foregroundX + 18,
        foregroundTop - 14,
        Math.min(64, foregroundWidth * 0.3),
        14,
      );
      for (let wy = foregroundTop + 22; wy < 752; wy += 24) {
        for (let wx = foregroundX + 16; wx < foregroundX + foregroundWidth - 16; wx += 24) {
          if (Math.abs(wx * 19 + wy * 11 + foregroundIndex * 23) % 8 < 2) {
            background.fillStyle(0xf59e0b, 0.22);
            background.fillRect(wx, wy, 6, 9);
          }
        }
      }
      foregroundX += foregroundWidth + 18;
      foregroundIndex += 1;
    }

    // Torre de comunicaciones en primer plano, a la izquierda.
    background.lineStyle(2, 0x0f3b4d, 0.95);
    background.lineBetween(78, 720, 104, 356);
    background.lineBetween(132, 720, 104, 356);
    background.lineStyle(1, 0x155e75, 0.8);
    for (let y = 690; y > 370; y -= 36) {
      const halfWidth = 5 + (720 - y) * 0.055;
      background.lineBetween(104 - halfWidth, y, 104 + halfWidth, y);
      background.lineBetween(104 - halfWidth, y, 104 + halfWidth, y - 18);
      background.lineBetween(104 + halfWidth, y, 104 - halfWidth, y - 18);
    }
    background.lineStyle(1.5, 0x22d3ee, 0.55);
    background.strokeCircle(88, 468, 11);
    background.strokeCircle(122, 520, 9);
    background.lineBetween(104, 356, 104, 318);
    antennaTips.push({ x: 104, y: 314, color: 0xff3355 });

    background.lineStyle(2, 0x22d3ee, 0.5);
    background.lineBetween(BACKGROUND_LEFT, 622, BACKGROUND_RIGHT, 622);
    background.fillStyle(0x020617, 0.62);
    background.fillRect(BACKGROUND_LEFT, 622, BACKGROUND_SIZE, BACKGROUND_BOTTOM - 622);

    for (const tip of antennaTips) {
      const beacon = this.add
        .circle(tip.x, tip.y, 2.4, tip.color, 0.85)
        .setDepth(3)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({
        targets: beacon,
        alpha: 0.08,
        duration: 700 + ((tip.x + 2000) % 700),
        yoyo: true,
        repeat: -1,
      });
    }

    for (let index = 0; index < 26; index += 1) {
      const star = this.add
        .circle(
          DESIGN_WIDTH / 2 +
            (((index * 173) % BACKGROUND_SIZE) - BACKGROUND_SIZE / 2),
          DESIGN_HEIGHT / 2 +
            (((index * 97) % BACKGROUND_SIZE) - BACKGROUND_SIZE / 2) * 0.35,
          index % 3 === 0 ? 2 : 1.2,
          index % 4 === 0 ? 0xa8fff3 : 0x7dd3fc,
          0.45,
        )
        .setDepth(1)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({
        targets: star,
        alpha: 0.08,
        duration: 1100 + (index % 5) * 180,
        yoyo: true,
        repeat: -1,
      });
      this.tweens.add({
        targets: star,
        x: star.x + ((index % 3) - 1) * 18,
        y: star.y - 10,
        duration: 2600 + (index % 4) * 450,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }

    const scanline = this.add
      .rectangle(DESIGN_WIDTH / 2, 70, BACKGROUND_SIZE, 2, 0x22d3ee, 0.09)
      .setDepth(2)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({
      targets: scanline,
      y: 665,
      duration: 7000,
      repeat: -1,
    });

    const rain = this.add.graphics().setDepth(2).setBlendMode(Phaser.BlendModes.ADD);
    rain.lineStyle(1, 0xa5f3fc, 0.14);
    for (let index = 0; index < 170; index += 1) {
      const rainX =
        BACKGROUND_LEFT + ((index * 173) % BACKGROUND_SIZE);
      const rainY =
        BACKGROUND_TOP + ((index * 97) % BACKGROUND_SIZE);
      rain.lineBetween(rainX, rainY, rainX - 7, rainY + 24);
    }
    this.tweens.add({
      targets: rain,
      x: -14,
      y: 36,
      duration: 850,
      repeat: -1,
      ease: 'None',
    });

    this.createAerialPatrols();
  }

  /** Patrullas aéreas tenues que cruzan el cielo en sentidos opuestos. */
  private createAerialPatrols(): void {
    const first = this.createAerialPatrol();
    first.setPosition(-600, 225).setScale(1, 1);
    this.tweens.add({
      targets: first,
      x: 2380,
      duration: 42000,
      repeat: -1,
      ease: 'None',
    });
    this.tweens.add({
      targets: first,
      y: 242,
      duration: 2800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    const second = this.createAerialPatrol();
    second.setPosition(2380, 128).setScale(-0.72, 0.72);
    this.tweens.add({
      targets: second,
      x: -1100,
      duration: 52000,
      delay: 7000,
      repeat: -1,
      ease: 'None',
    });
    this.tweens.add({
      targets: second,
      y: 142,
      duration: 3400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  private createAerialPatrol(): Phaser.GameObjects.Container {
    const container = this.add.container(-1100, 150).setDepth(3);

    const light = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    light.fillStyle(0x67e8f9, 0.045);
    light.fillTriangle(10, 10, 86, 210, 190, 210);
    light.fillStyle(0xa5f3fc, 0.03);
    light.fillTriangle(12, 10, 60, 180, 124, 180);

    const body = this.add.graphics();
    body.fillStyle(0x020617, 0.84);
    body.fillEllipse(0, 0, 92, 26);
    body.fillTriangle(-36, -2, -80, -9, -74, 8);
    body.fillCircle(31, 1, 13);
    body.lineStyle(1.5, 0x67e8f9, 0.42);
    body.strokeEllipse(0, 0, 92, 26);
    body.lineBetween(0, -8, 0, -15);
    body.lineBetween(-30, 11, 36, 13);
    body.lineBetween(-18, 13, -18, 20);
    body.lineBetween(26, 13, 26, 20);
    body.lineBetween(-26, 20, 36, 20);

    const rotor = this.add.rectangle(0, -15, 98, 2, 0x67e8f9, 0.45);
    const tailRotor = this.add.rectangle(-76, 0, 2, 18, 0xa5f3fc, 0.4);
    const beacon = this.add
      .circle(37, -8, 3, 0xff3355, 0.9)
      .setBlendMode(Phaser.BlendModes.ADD);

    container.add([light, body, rotor, tailRotor, beacon]);
    this.tweens.add({
      targets: rotor,
      scaleX: 0.55,
      duration: 180,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.tweens.add({
      targets: beacon,
      alpha: 0.1,
      duration: 520,
      yoyo: true,
      repeat: -1,
    });
    return container;
  }

  private createMainMenu(): void {
    const badge = this.add.graphics();
    const badgePoints = [
      new Phaser.Math.Vector2(374, 64),
      new Phaser.Math.Vector2(906, 64),
      new Phaser.Math.Vector2(920, 78),
      new Phaser.Math.Vector2(920, 90),
      new Phaser.Math.Vector2(906, 104),
      new Phaser.Math.Vector2(374, 104),
      new Phaser.Math.Vector2(360, 90),
      new Phaser.Math.Vector2(360, 78),
    ];
    badge.fillStyle(0x04121f, 0.86);
    badge.fillPoints(badgePoints, true);
    badge.lineStyle(2, 0x22d3ee, 0.85);
    badge.strokePoints(badgePoints, true);
    badge.lineStyle(1, 0xff2bd6, 0.38);
    badge.strokePoints(
      badgePoints.map((point) =>
        new Phaser.Math.Vector2(
          Phaser.Math.Linear(point.x, DESIGN_WIDTH / 2, 0.018),
          Phaser.Math.Linear(point.y, 84, 0.12),
        ),
      ),
      true,
    );
    badge.lineStyle(2, 0x22d3ee, 0.7);
    badge.lineBetween(346, 72, 360, 72);
    badge.lineBetween(346, 96, 360, 96);
    badge.lineBetween(920, 72, 934, 72);
    badge.lineBetween(920, 96, 934, 96);
    badge.fillStyle(0x22d3ee, 0.9);
    badge.fillTriangle(386, 74, 400, 74, 393, 88);
    badge.fillStyle(0xff2bd6, 0.9);
    badge.fillTriangle(880, 74, 894, 74, 887, 88);
    this.mainContainer.add(badge);

    const warningLeft = this.add
      .text(393, 82, '!', {
        fontFamily: FONT_SANS,
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#04121f',
      })
      .setOrigin(0.5);
    const warningRight = this.add
      .text(887, 82, '!', {
        fontFamily: FONT_SANS,
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#04121f',
      })
      .setOrigin(0.5);
    this.mainContainer.add([warningLeft, warningRight]);

    const kicker = this.add
      .text(DESIGN_WIDTH / 2, 84, 'SYNDICATE ZERO // NEO-ANDES MEGACITY', {
        fontFamily: FONT_SANS,
        fontSize: '14px',
        fontStyle: 'bold',
        letterSpacing: 1,
        color: '#a5f3fc',
      })
      .setOrigin(0.5);
    kicker.setShadow(0, 0, '#22d3ee', 8, true, true);

    const sectors = this.add
      .text(DESIGN_WIDTH / 2, 116, 'SECTORS: 15 / 15 DETECTED', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        letterSpacing: 2,
        color: '#67e8f9',
      })
      .setOrigin(0.5);

    const titleTop = this.add
      .text(DESIGN_WIDTH / 2, 150, 'NEO-DISTRICT', {
        fontFamily: FONT_TITLE,
        fontSize: '68px',
        fontStyle: 'bold',
        letterSpacing: 0,
        color: '#67e8f9',
      })
      .setOrigin(0.5);
    titleTop.setShadow(0, 0, '#22d3ee', 16, true, true);

    const titleBottom = this.add
      .text(DESIGN_WIDTH / 2, 216, 'CONQUEST', {
        fontFamily: FONT_TITLE,
        fontSize: '68px',
        fontStyle: 'bold',
        letterSpacing: 1,
        color: '#ff2bd6',
      })
      .setOrigin(0.5);
    titleBottom.setShadow(0, 0, '#ff2bd6', 12, true, true);
    this.titleTop = titleTop;
    this.titleBottom = titleBottom;

    const divider = this.add.graphics();
    divider.lineStyle(2, 0x22d3ee, 0.75);
    divider.lineBetween(430, 322, 608, 322);
    divider.lineBetween(672, 322, 850, 322);
    divider.lineStyle(2, 0xff2bd6, 0.8);
    divider.lineBetween(430, 314, 430, 330);
    divider.lineBetween(850, 314, 850, 330);
    divider.fillStyle(0xff2bd6, 0.95);
    divider.fillPoints(
      [
        new Phaser.Math.Vector2(640, 314),
        new Phaser.Math.Vector2(648, 322),
        new Phaser.Math.Vector2(640, 330),
        new Phaser.Math.Vector2(632, 322),
      ],
      true,
    );
    this.mainContainer.add(divider);

    this.tweens.add({
      targets: [titleTop, titleBottom],
      scale: 1.015,
      duration: 1900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.tweens.add({
      targets: [titleTop, titleBottom],
      alpha: 0.94,
      duration: 1500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.scheduleTitleGlitch();

    const subtitle = this.add
      .text(
        DESIGN_WIDTH / 2,
        266,
        'Conquista los 15 distritos de Neo-Andes compaginando estrategia por turnos e incursiones de acción en tiempo real.',
        {
          fontFamily: FONT_SANS,
          fontSize: '17px',
          color: '#cbd5e1',
          align: 'center',
          wordWrap: { width: 780 },
          lineSpacing: 4,
        },
      )
      .setOrigin(0.5, 0);

    const savedCampaign = this.loadSavedCampaign();
    const hasSave =
      savedCampaign !== null ||
      this.registry.get(CREDITS_REGISTRY_KEY) !== undefined ||
      this.registry.get(SQUAD_SNAPSHOT_KEY) !== undefined;
    divider.setVisible(!hasSave);
    let nextButtonY = hasSave ? 352 : 376;

    if (hasSave) {
      const ownedDistricts = savedCampaign
        ? savedCampaign.districts.filter(
            (district) => district.owner === 'player_runners',
          ).length
        : 0;
      const saveStatus = this.add
        .text(
          DESIGN_WIDTH / 2,
          312,
          savedCampaign
            ? `PROGRESO DETECTADO · ${savedCampaign.credits.toLocaleString('es-ES')}¢ · ${ownedDistricts}/15 DISTRITOS`
            : 'PROGRESO DETECTADO EN ESTA SESIÓN',
          {
            fontFamily: FONT_FAMILY,
            fontSize: '11px',
            fontStyle: 'bold',
            letterSpacing: 1,
            color: '#4ef2d8',
          },
        )
        .setOrigin(0.5);
      this.mainContainer.add(saveStatus);

      this.createButton(
        this.mainContainer,
        DESIGN_WIDTH / 2,
        nextButtonY,
        380,
        48,
        '[ CONTINUAR CAMPAÑA ]',
        0x22d3ee,
        true,
        () => this.startGame(false),
        'main',
        '16px',
      );
      nextButtonY += 62;
      this.createButton(
        this.mainContainer,
        DESIGN_WIDTH / 2,
        nextButtonY,
        380,
        48,
        '[ INICIAR JUEGO ]',
        0xff2bd6,
        false,
        () => this.startGame(true),
        'main',
        '15px',
      );
      nextButtonY += 62;
    } else {
      this.createButton(
        this.mainContainer,
        DESIGN_WIDTH / 2,
        nextButtonY,
        380,
        48,
        '[ INICIAR JUEGO ]',
        0xff2bd6,
        true,
        () => this.startGame(true),
        'main',
        '17px',
      );
      nextButtonY += 62;
    }

    this.createButton(
      this.mainContainer,
      DESIGN_WIDTH / 2,
      nextButtonY,
      380,
      48,
      '[ REGLAS DEL JUEGO ]',
      0x22d3ee,
      false,
      () => this.showView('rules'),
      'main',
      '15px',
    );
    nextButtonY += 62;
    this.createButton(
      this.mainContainer,
      DESIGN_WIDTH / 2,
      nextButtonY,
      380,
      48,
      '[ CONTROLES ]',
      0x4ef2d8,
      false,
      () => this.showView('controls'),
      'main',
      '15px',
    );

    this.audioButton = this.createButton(
      this.mainContainer,
      86,
      682,
      112,
      36,
      this.audioMuted ? 'SFX OFF' : 'SFX ON',
      0x22d3ee,
      false,
      () => this.toggleAudio(),
      'main',
      '11px',
    );

    const footer = this.add
      .text(
        DESIGN_WIDTH / 2,
        654,
        'HAZ CLIC EN UNA OPCIÓN O USA LAS FLECHAS Y ENTER PARA NAVEGAR',
        {
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          letterSpacing: 1,
          color: '#67e8f9',
        },
      )
      .setOrigin(0.5);

    this.mainContainer.add([kicker, sectors, titleTop, titleBottom, subtitle, footer]);
  }

  /** Micro-desplazamiento ocasional del título, sin perder legibilidad. */
  private scheduleTitleGlitch(): void {
    this.time.delayedCall(Phaser.Math.Between(2600, 5200), () => {
      if (!this.titleTop || !this.titleBottom) {
        return;
      }
      const topX = DESIGN_WIDTH / 2;
      const bottomX = DESIGN_WIDTH / 2;
      this.titleTop.setX(topX + 3).setTint(0x67e8f9);
      this.titleBottom.setX(bottomX - 2).setTint(0xff7ad9);
      this.time.delayedCall(75, () => {
        this.titleTop?.setX(topX).clearTint();
        this.titleBottom?.setX(bottomX).clearTint();
        this.scheduleTitleGlitch();
      });
    });
  }

  private loadSavedCampaign(): CampaignSave | null {
    try {
      const raw = window.localStorage.getItem(CAMPAIGN_SAVE_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<CampaignSave>;
      if (
        parsed.version !== 1 ||
        typeof parsed.credits !== 'number' ||
        !Number.isFinite(parsed.credits) ||
        !Array.isArray(parsed.districts)
      ) {
        return null;
      }
      return {
        version: 1,
        credits: Math.max(0, Math.floor(parsed.credits)),
        reinforcementPoints:
          typeof parsed.reinforcementPoints === 'number'
            ? parsed.reinforcementPoints
            : 3,
        districts: parsed.districts.filter(
          (district) =>
            typeof district?.id === 'string' &&
            typeof district?.owner === 'string' &&
            typeof district?.garrison === 'number' &&
            Number.isFinite(district.garrison) &&
            typeof district?.fortificationLevel === 'number' &&
            Number.isFinite(district.fortificationLevel),
        ),
        savedAt:
          typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
      };
    } catch {
      return null;
    }
  }

  private loadAudioMuted(): boolean {
    try {
      const stored = window.localStorage.getItem(AUDIO_MUTED_KEY);
      if (stored !== null) {
        return stored === '1';
      }
    } catch {
      // Se usa el registro de Phaser como respaldo.
    }
    return this.registry.get(AUDIO_MUTED_KEY) === true;
  }

  private toggleAudio(): void {
    this.audioMuted = !this.audioMuted;
    this.sound.setMute(this.audioMuted);
    this.registry.set(AUDIO_MUTED_KEY, this.audioMuted);
    try {
      window.localStorage.setItem(AUDIO_MUTED_KEY, this.audioMuted ? '1' : '0');
    } catch {
      // El registro conserva la preferencia durante la sesión.
    }
    this.audioButton?.label.setText(
      this.audioMuted ? 'SFX OFF' : 'SFX ON',
    );
    this.refreshButtonStates();
  }

  private createRulesPanel(): void {
    this.createPanel(
      this.rulesContainer,
      'REGLAS DEL JUEGO',
      'Campaña por turnos + incursiones en tiempo real',
    );

    const body = this.add.text(232, 176, RULES_TEXT, {
      fontFamily: FONT_FAMILY,
      fontSize: '14px',
      color: '#dbeafe',
      wordWrap: { width: 816 },
      lineSpacing: 3,
    });

    this.rulesContainer.add(body);
    this.createButton(
      this.rulesContainer,
      DESIGN_WIDTH / 2,
      610,
      300,
      44,
      'VOLVER',
      0x22d3ee,
      false,
      () => this.showView('main'),
      'rules',
      '13px',
    );
  }

  private createControlsPanel(): void {
    this.createPanel(
      this.controlsContainer,
      'CONTROLES',
      'Teclas y acciones disponibles en cada modo',
    );

    let y = 182;
    for (const section of CONTROL_SECTIONS) {
      const heading = this.add
        .text(232, y, section.title, {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          fontStyle: 'bold',
          letterSpacing: 2,
          color: '#22d3ee',
        })
        .setOrigin(0, 0.5);
      this.controlsContainer.add(heading);
      y += 24;

      for (const [key, action] of section.rows) {
        const keyText = this.add
          .text(248, y, key, {
            fontFamily: FONT_FAMILY,
            fontSize: '14px',
            fontStyle: 'bold',
            color: '#facc15',
          })
          .setOrigin(0, 0.5);
        const actionText = this.add
          .text(548, y, action, {
            fontFamily: FONT_FAMILY,
            fontSize: '15px',
            color: '#dbeafe',
          })
          .setOrigin(0, 0.5);
        this.controlsContainer.add([keyText, actionText]);
        y += 24;
      }
      y += 8;
    }

    this.createButton(
      this.controlsContainer,
      DESIGN_WIDTH / 2,
      610,
      300,
      44,
      'VOLVER',
      0x22d3ee,
      false,
      () => this.showView('main'),
      'controls',
      '13px',
    );
  }

  private createPanel(
    container: Phaser.GameObjects.Container,
    title: string,
    subtitle: string,
  ): Phaser.GameObjects.Graphics {
    const backdrop = this.add
      .rectangle(DESIGN_WIDTH / 2, DESIGN_HEIGHT / 2, DESIGN_WIDTH, DESIGN_HEIGHT, 0x020617, 0.74)
      .setInteractive({ useHandCursor: false });
    backdrop.disableInteractive();

    const panel = this.add.graphics();
    panel.fillStyle(0x081120, 0.98);
    panel.fillRoundedRect(170, 64, 940, 592, 18);
    panel.lineStyle(2, 0x22d3ee, 0.9);
    panel.strokeRoundedRect(170, 64, 940, 592, 18);
    panel.lineStyle(1, 0xff2bd6, 0.45);
    panel.strokeRoundedRect(178, 72, 924, 576, 15);

    const titleText = this.add
      .text(DESIGN_WIDTH / 2, 108, title, {
        fontFamily: FONT_FAMILY,
        fontSize: '30px',
        fontStyle: 'bold',
        letterSpacing: 2,
        color: '#f8fbff',
      })
      .setOrigin(0.5);
    titleText.setShadow(0, 0, '#22d3ee', 10, true, true);

    const subtitleText = this.add
      .text(DESIGN_WIDTH / 2, 140, subtitle, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        letterSpacing: 1,
        color: '#94a3b8',
      })
      .setOrigin(0.5);

    container.add([backdrop, panel, titleText, subtitleText]);
    return panel;
  }

  private createButton(
    parent: Phaser.GameObjects.Container,
    x: number,
    y: number,
    width: number,
    height: number,
    label: string,
    color: number,
    filled: boolean,
    action: () => void,
    view: MenuView,
    fontSize = '14px',
  ): MenuButton {
    const buttonContainer = this.add.container(x, y);
    const visual = this.add.graphics();
    const markerOffset = width / 2 + 18;
    const markerLeft = this.add.graphics().setPosition(-markerOffset, 0);
    const markerRight = this.add.graphics().setPosition(markerOffset, 0);
    const hitArea = this.add
      .rectangle(0, 0, width, height, 0x000000, 0)
      .setInteractive({ useHandCursor: true });

    const text = this.add
      .text(0, 0, label, {
        fontFamily: FONT_SANS,
        fontSize,
        fontStyle: 'bold',
        letterSpacing: 1,
        color: filled ? '#fdf2ff' : '#e2e8f0',
      })
      .setOrigin(0.5);

    buttonContainer.add([visual, markerLeft, markerRight, hitArea, text]);
    parent.add(buttonContainer);

    const button: MenuButton = {
      container: buttonContainer,
      visual,
      hitArea,
      label: text,
      markerLeft,
      markerRight,
      x,
      y,
      width,
      height,
      color,
      filled,
      view,
      action,
    };
    this.allButtons.push(button);
    this.buttonsByView[view].push(button);
    this.drawButtonVisual(button, false);

    hitArea.on('pointerover', () => {
      this.selectedButton = button;
      this.refreshButtonStates();
    });
    hitArea.on('pointerdown', () => {
      this.selectedButton = button;
      this.refreshButtonStates();
      action();
    });

    return button;
  }

  private drawButtonVisual(button: MenuButton, selected: boolean): void {
    const halfWidth = button.width / 2;
    const halfHeight = button.height / 2;
    const cut = button.width >= 300 ? 18 : 10;
    const points = [
      new Phaser.Math.Vector2(-halfWidth + cut, -halfHeight),
      new Phaser.Math.Vector2(halfWidth - cut, -halfHeight),
      new Phaser.Math.Vector2(halfWidth, -halfHeight + cut),
      new Phaser.Math.Vector2(halfWidth, halfHeight - cut),
      new Phaser.Math.Vector2(halfWidth - cut, halfHeight),
      new Phaser.Math.Vector2(-halfWidth + cut, halfHeight),
      new Phaser.Math.Vector2(-halfWidth, halfHeight - cut),
      new Phaser.Math.Vector2(-halfWidth, -halfHeight + cut),
    ];
    const visual = button.visual;
    visual.clear();
    visual.fillStyle(
      button.filled ? button.color : 0x0b1220,
      button.filled ? (selected ? 0.34 : 0.18) : selected ? 0.16 : 0.94,
    );
    visual.fillPoints(points, true);
    if (!button.filled && selected) {
      visual.fillStyle(button.color, 0.16);
      visual.fillPoints(points, true);
    }
    visual.lineStyle(selected ? 3 : 1.5, button.color, selected ? 1 : 0.78);
    visual.strokePoints(points, true);
    const innerCut = cut + 5;
    const innerPoints = [
      new Phaser.Math.Vector2(-halfWidth + 5 + innerCut, -halfHeight + 5),
      new Phaser.Math.Vector2(halfWidth - 5 - innerCut, -halfHeight + 5),
      new Phaser.Math.Vector2(halfWidth - 5, -halfHeight + 5 + innerCut),
      new Phaser.Math.Vector2(halfWidth - 5, halfHeight - 5 - innerCut),
      new Phaser.Math.Vector2(halfWidth - 5 - innerCut, halfHeight - 5),
      new Phaser.Math.Vector2(-halfWidth + 5 + innerCut, halfHeight - 5),
      new Phaser.Math.Vector2(-halfWidth + 5, halfHeight - 5 - innerCut),
      new Phaser.Math.Vector2(-halfWidth + 5, -halfHeight + 5 + innerCut),
    ];
    visual.lineStyle(1, 0xffffff, selected ? 0.2 : 0.08);
    visual.strokePoints(innerPoints, true);

    visual.lineStyle(1, 0xffffff, selected ? 0.22 : 0.08);
    visual.lineBetween(-halfWidth + cut + 4, -halfHeight + 4, halfWidth - cut - 4, -halfHeight + 4);
    visual.lineStyle(3, button.color, selected ? 0.95 : 0.32);
    visual.lineBetween(-halfWidth, -halfHeight + cut + 3, -halfWidth, halfHeight - cut - 3);
    visual.lineBetween(halfWidth, -halfHeight + cut + 3, halfWidth, halfHeight - cut - 3);

    button.markerLeft.clear();
    button.markerRight.clear();
    if (selected) {
      button.markerLeft.fillStyle(button.color, 0.95);
      button.markerLeft.fillTriangle(-8, -9, 9, 0, -8, 9);
      button.markerRight.fillStyle(button.color, 0.95);
      button.markerRight.fillTriangle(8, -9, -9, 0, 8, 9);
    }
  }

  private registerMenuKeys(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('El plugin de teclado no está disponible.');
    }
    this.keyUp = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.UP);
    this.keyDown = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN);
    this.keyW = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W);
    this.keyS = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S);
    this.keyEnter = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER);
    this.keyEscape = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
  }

  private showView(view: MenuView): void {
    this.currentView = view;
    this.mainContainer.setVisible(view === 'main');
    this.rulesContainer.setVisible(view === 'rules');
    this.controlsContainer.setVisible(view === 'controls');
    this.selectedButton = this.buttonsByView[view][0] ?? null;
    this.refreshButtonStates();
  }

  private moveSelection(direction: number): void {
    const buttons = this.buttonsByView[this.currentView];
    if (buttons.length === 0) {
      return;
    }
    const currentIndex = this.selectedButton
      ? buttons.indexOf(this.selectedButton)
      : 0;
    const nextIndex =
      (currentIndex + direction + buttons.length) % buttons.length;
    this.selectedButton = buttons[nextIndex]!;
    this.refreshButtonStates();
  }

  private refreshButtonStates(): void {
    for (const button of this.allButtons) {
      const selected = button === this.selectedButton;
      this.drawButtonVisual(button, selected);
      button.label.setColor(
        selected
          ? '#ffffff'
          : button.filled
            ? '#fdf2ff'
            : '#cbd5e1',
      );
      const markerOffset = button.width / 2 + 18;
      button.markerLeft.setPosition(-markerOffset, 0).setAlpha(selected ? 1 : 0);
      button.markerRight.setPosition(markerOffset, 0).setAlpha(selected ? 1 : 0);
      this.tweens.add({
        targets: button.container,
        scaleX: selected ? 1.025 : 1,
        scaleY: selected ? 1.06 : 1,
        duration: 160,
        ease: 'Sine.easeOut',
        overwrite: 'auto',
      });
    }
  }

  private startGame(newCampaign: boolean): void {
    if (this.starting) {
      return;
    }
    this.starting = true;

    if (newCampaign) {
      try {
        window.localStorage.removeItem(CAMPAIGN_SAVE_KEY);
      } catch {
        // La escena estratégica también limpia el respaldo en memoria.
      }
      this.registry.remove(CREDITS_REGISTRY_KEY);
      this.registry.remove('ndc-pickup-credits');
      this.registry.remove('ndc-loot-transferred');
      this.registry.remove(SQUAD_SNAPSHOT_KEY);
    }

    this.scene.start(
      'StrategyScene',
      newCampaign ? { newCampaign: true } : undefined,
    );
  }
}
