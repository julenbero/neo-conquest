import Phaser from 'phaser';
import districtsData from '../data/districts.json';
import {
  CAMPAIGN_SAVE_KEY,
  SQUAD_SNAPSHOT_KEY,
  type CampaignSave,
  type StrategyMapData,
} from '../types/strategy';
import { fetchWorldState } from '../services/awsService';
import { soundEffects } from '../systems/SoundEffectSystem';
import {
  DISTRICT_PICKUP_TEXTURE_KEYS,
  TextureGenerator,
  getGridSpriteBounds,
} from '../systems/TextureGenerator';
import {
  clearRankingSession,
  confirmSignUp,
  fetchRanking,
  getRankingSession,
  isRankingConfigured,
  resendConfirmationCode,
  signInWithEmail,
  signUpWithEmail,
  submitRankingScore,
  type RankingEntry,
  type RankingSession,
} from '../services/rankingService';

const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 720;
const FONT_FAMILY = 'monospace';
const FONT_SANS = "Arial, 'Segoe UI', sans-serif";
const FONT_TITLE = "'Arial Black', Arial, sans-serif";
const AUDIO_MUTED_KEY = 'ndc-audio-muted';
const CREDITS_REGISTRY_KEY = 'ndc-campaign-credits';

type MenuView = 'main' | 'rules' | 'controls' | 'ranking' | 'loginPrompt';
type RankingFieldName = 'email' | 'password' | 'code';

interface RankingField {
  background: Phaser.GameObjects.Graphics;
  hitArea: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
  text: Phaser.GameObjects.Text;
  placeholder: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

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


export class MainMenuScene extends Phaser.Scene {
  private mainContainer!: Phaser.GameObjects.Container;
  private rulesContainer!: Phaser.GameObjects.Container;
  private controlsContainer!: Phaser.GameObjects.Container;
  private rankingContainer!: Phaser.GameObjects.Container;
  private loginPromptContainer!: Phaser.GameObjects.Container;
  private readonly allButtons: MenuButton[] = [];
  private readonly buttonsByView: Record<MenuView, MenuButton[]> = {
    main: [],
    rules: [],
    controls: [],
    ranking: [],
    loginPrompt: [],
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
  private awsStatusGraphics: Phaser.GameObjects.Graphics | null = null;
  private awsStatusDot: Phaser.GameObjects.Arc | null = null;
  private awsStatusText: Phaser.GameObjects.Text | null = null;
  private awsOnline: boolean | null = null;
  private rankingSession: RankingSession | null = null;
  private rankingEntries: RankingEntry[] = [];
  private rankingPendingConfirmation = false;
  private rankingBusy = false;
  private rankingStatusText: Phaser.GameObjects.Text | null = null;
  private rankingMessageText: Phaser.GameObjects.Text | null = null;
  private rankingAuthButton: MenuButton | null = null;
  private rankingModeButton: MenuButton | null = null;
  private rankingMenuButton: MenuButton | null = null;
  private readonly rankingRowTexts: Array<{
    position: Phaser.GameObjects.Text;
    username: Phaser.GameObjects.Text;
    districts: Phaser.GameObjects.Text;
    credits: Phaser.GameObjects.Text;
    score: Phaser.GameObjects.Text;
  }> = [];
  private readonly rankingFields: Partial<Record<RankingFieldName, RankingField>> = {};
  private readonly rankingFieldValues: Record<RankingFieldName, string> = {
    email: '',
    password: '',
    code: '',
  };
  private activeRankingField: RankingFieldName | null = null;
  private pendingStartAfterLogin: boolean | null = null;
  private lastViewportKey = '';
  private menuBackground: Phaser.GameObjects.Image | null = null;
  private backgroundOverlay: Phaser.GameObjects.Graphics | null = null;
  private keyUp!: Phaser.Input.Keyboard.Key;
  private keyDown!: Phaser.Input.Keyboard.Key;
  private keyW!: Phaser.Input.Keyboard.Key;
  private keyS!: Phaser.Input.Keyboard.Key;
  private keyEnter!: Phaser.Input.Keyboard.Key;
  private keyEscape!: Phaser.Input.Keyboard.Key;

  private readonly handleResize = (gameSize: Phaser.Structs.Size): void => {
    this.applyResponsiveCamera(gameSize.width, gameSize.height);
  };

  /** Ajusta la ilustración del menú como fondo cover del viewport visible. */
  private readonly resizeBackground = (): void => {
    const background = this.menuBackground;
    if (!background) {
      return;
    }
    const camera = this.cameras.main;
    const view = camera.worldView;
    const hasView = view.width > 0 && view.height > 0;
    const viewWidth = hasView
      ? view.width
      : camera.width / Math.max(camera.zoom, 0.001);
    const viewHeight = hasView
      ? view.height
      : camera.height / Math.max(camera.zoom, 0.001);
    const centerX = hasView ? view.x + viewWidth / 2 : DESIGN_WIDTH / 2;
    const centerY = hasView ? view.y + viewHeight / 2 : DESIGN_HEIGHT / 2;
    const coverScale = Math.max(
      viewWidth / background.width,
      viewHeight / background.height,
    );

    background.setPosition(centerX, centerY);
    background.setScale(coverScale);

    if (this.backgroundOverlay) {
      this.backgroundOverlay.clear();
      this.backgroundOverlay.fillStyle(0x000000, 0.4);
      this.backgroundOverlay.fillRect(
        centerX - viewWidth / 2,
        centerY - viewHeight / 2,
        viewWidth,
        viewHeight,
      );
    }
  };

  private readonly handleRankingKeyDown = (event: KeyboardEvent): void => {
    if (this.currentView !== 'ranking' || !this.activeRankingField) {
      return;
    }
    const field = this.activeRankingField;
    if (event.key === 'Tab') {
      event.preventDefault();
      const fields: RankingFieldName[] = this.rankingPendingConfirmation
        ? ['email', 'password', 'code']
        : ['email', 'password'];
      const index = fields.indexOf(field);
      this.activeRankingField = fields[(index + 1) % fields.length]!;
      this.redrawRankingFields();
      return;
    }
    if (event.key === 'Enter') {
      void this.handleRankingPrimary();
      return;
    }
    if (event.key === 'Backspace') {
      this.rankingFieldValues[field] = this.rankingFieldValues[field].slice(0, -1);
      this.redrawRankingFields();
      return;
    }
    if (event.key.length !== 1) {
      return;
    }
    if (field === 'code' && !/^\d$/.test(event.key)) {
      return;
    }
    const maxLength = field === 'password' ? 64 : field === 'code' ? 8 : 48;
    if (this.rankingFieldValues[field].length < maxLength) {
      this.rankingFieldValues[field] += event.key;
      this.redrawRankingFields();
    }
  };

  constructor() {
    super({ key: 'MainMenuScene' });
  }

  preload(): void {
    this.load.image('menu_bg_city', 'assets/images/menu_bg_city.png');
    this.load.spritesheet(
      'district_pickups',
      'assets/images/district_pickups_grid.png',
      { frameWidth: 448, frameHeight: 756 },
    );
    this.load.spritesheet('rewards', 'assets/images/rewards_grid.png', {
      frameWidth: 448,
      frameHeight: 378,
    });
  }

  create(): void {
    this.allButtons.length = 0;
    this.buttonsByView.main.length = 0;
    this.buttonsByView.rules.length = 0;
    this.buttonsByView.controls.length = 0;
    this.buttonsByView.ranking.length = 0;
    this.buttonsByView.loginPrompt.length = 0;
    this.currentView = 'main';
    this.selectedButton = null;
    this.starting = false;
    this.audioButton = null;
    this.titleTop = null;
    this.titleBottom = null;
    this.hudTopLeftText = null;
    this.hudTopRightText = null;
    this.hudBottomRightText = null;
    this.awsStatusGraphics = null;
    this.awsStatusDot = null;
    this.awsStatusText = null;
    this.awsOnline = null;
    this.rankingSession = getRankingSession();
    this.rankingEntries = [];
    this.rankingPendingConfirmation = false;
    this.rankingBusy = false;
    this.rankingStatusText = null;
    this.rankingMessageText = null;
    this.rankingAuthButton = null;
    this.rankingModeButton = null;
    this.rankingMenuButton = null;
    this.rankingRowTexts.length = 0;
    for (const key of Object.keys(this.rankingFields) as RankingFieldName[]) {
      delete this.rankingFields[key];
    }
    this.rankingFieldValues.email = '';
    this.rankingFieldValues.password = '';
    this.rankingFieldValues.code = '';
    this.activeRankingField = null;
    this.pendingStartAfterLogin = null;
    this.lastViewportKey = '';
    this.menuBackground = null;
    this.backgroundOverlay = null;
    this.audioMuted = this.loadAudioMuted();
    this.sound.setMute(this.audioMuted);
    soundEffects.setMuted(this.audioMuted);
    soundEffects.startWarMusic(0.38);
    this.registry.set(AUDIO_MUTED_KEY, this.audioMuted);

    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.resizeBackground);
    this.applyResponsiveCamera(this.scale.width, this.scale.height);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize);
      this.scale.off(Phaser.Scale.Events.RESIZE, this.resizeBackground);
      this.input.keyboard?.off('keydown', this.handleRankingKeyDown);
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
    this.awsStatusGraphics = this.add.graphics().setDepth(46);
    this.awsStatusDot = this.add
      .circle(34, 77, 3, 0xfbbf24, 1)
      .setDepth(47);
    this.awsStatusText = this.add
      .text(46, 77, 'CONECTANDO…', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        letterSpacing: 1,
        color: '#fbbf24',
        fontStyle: 'bold',
      })
      .setOrigin(0, 0.5)
      .setDepth(47);
    this.drawViewportFrame();

    this.mainContainer = this.add.container(0, 0).setDepth(10);
    this.rulesContainer = this.add.container(0, 0).setDepth(30);
    this.controlsContainer = this.add.container(0, 0).setDepth(30);
    this.rankingContainer = this.add.container(0, 0).setDepth(30);
    this.loginPromptContainer = this.add.container(0, 0).setDepth(30);

    this.createMainMenu();
    this.createRulesPanel();
    this.createControlsPanel();
    this.createRankingPanel();
    this.createLoginPromptPanel();
    this.registerMenuKeys();
    this.input.keyboard?.on('keydown', this.handleRankingKeyDown);
    this.showView('main');
    void this.syncAwsStatus();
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
      !this.activeRankingField &&
      (Phaser.Input.Keyboard.JustDown(this.keyUp) ||
        Phaser.Input.Keyboard.JustDown(this.keyW))
    ) {
      this.moveSelection(-1);
    }
    if (
      !this.activeRankingField &&
      (Phaser.Input.Keyboard.JustDown(this.keyDown) ||
        Phaser.Input.Keyboard.JustDown(this.keyS))
    ) {
      this.moveSelection(1);
    }
    if (
      !this.activeRankingField &&
      Phaser.Input.Keyboard.JustDown(this.keyEnter)
    ) {
      soundEffects.play('uiClick');
      this.selectedButton?.action();
    }
    if (
      Phaser.Input.Keyboard.JustDown(this.keyEscape) &&
      this.currentView !== 'main'
    ) {
      if (this.activeRankingField) {
        this.activeRankingField = null;
        this.redrawRankingFields();
      } else {
        soundEffects.play('uiBack');
        this.showView('main');
      }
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
      this.resizeBackground();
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

    if (this.awsStatusGraphics) {
      const statusColor = this.awsOnline ? 0x22c55e : 0xfbbf24;
      const statusX = view.x + view.width - 190;
      this.awsStatusGraphics.clear();
      this.awsStatusGraphics.fillStyle(statusColor, 0.12);
      this.awsStatusGraphics.fillRect(statusX, view.y + 66, 172, 22);
      this.awsStatusGraphics.lineStyle(1, statusColor, 0.75);
      this.awsStatusGraphics.strokeRect(statusX, view.y + 66, 172, 22);
    }
    this.awsStatusDot?.setPosition(view.x + view.width - 174, view.y + 77);
    this.awsStatusText?.setPosition(view.x + view.width - 162, view.y + 77);
  }

  /** Consulta el servicio estratégico para mostrar su conexión en el menú. */
  private async syncAwsStatus(): Promise<void> {
    try {
      const districts = (districtsData as unknown as StrategyMapData).districts;
      const result = await fetchWorldState(districts);
      this.setAwsStatus(result.source === 'AWS');
    } catch {
      this.setAwsStatus(false);
    }
  }

  private setAwsStatus(online: boolean): void {
    this.awsOnline = online;
    this.rankingMenuButton?.container.setVisible(
      online && isRankingConfigured(),
    );
    const color = online ? 0x22c55e : 0xfbbf24;
    this.awsStatusDot?.setFillStyle(color, 1);
    this.awsStatusText
      ?.setText(online ? 'Services Connected' : 'LOCAL FALLBACK')
      .setColor(online ? '#4ade80' : '#fbbf24');
    this.refreshRankingAuthUI();
    this.drawViewportFrame();
  }

  /** Fondo ilustrado a pantalla completa con overlay de legibilidad. */
  private drawBackground(): void {
    const bg = this.add
      .image(DESIGN_WIDTH / 2, DESIGN_HEIGHT / 2, 'menu_bg_city')
      .setOrigin(0.5, 0.5)
      .setDepth(-100);
    this.menuBackground = bg;

    this.backgroundOverlay = this.add.graphics().setDepth(-99);
    this.resizeBackground();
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
        262,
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
    let nextButtonY = hasSave ? 360 : 376;

    if (hasSave) {
      const ownedDistricts = savedCampaign
        ? savedCampaign.districts.filter(
            (district) => district.owner === 'player_runners',
          ).length
        : 0;
      const saveStatus = this.add
        .text(
          DESIGN_WIDTH / 2,
          318,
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
      nextButtonY += 58;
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
      nextButtonY += 58;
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
      nextButtonY += 58;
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
    nextButtonY += 58;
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
    nextButtonY += 58;
    this.rankingMenuButton = this.createButton(
      this.mainContainer,
      DESIGN_WIDTH / 2,
      nextButtonY,
      380,
      48,
      '[ RANKING ]',
      0xfbbf24,
      false,
      () => this.showView('ranking'),
      'main',
      '15px',
    );
    this.rankingMenuButton.container.setVisible(false);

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
    soundEffects.setMuted(this.audioMuted);
    this.registry.set(AUDIO_MUTED_KEY, this.audioMuted);
    try {
      window.localStorage.setItem(AUDIO_MUTED_KEY, this.audioMuted ? '1' : '0');
    } catch {
      // El registro conserva la preferencia durante la sesión.
    }
    this.audioButton?.label.setText(
      this.audioMuted ? 'SFX OFF' : 'SFX ON',
    );
    if (!this.audioMuted) {
      soundEffects.play('uiClick');
    }
    this.refreshButtonStates();
  }

  private createRulesPanel(): void {
    this.createPanel(
      this.rulesContainer,
      'REGLAS DEL JUEGO',
      'Campaña por turnos + incursiones en tiempo real',
      { x: 80, y: 32, width: 1120, height: 656 },
    );
    TextureGenerator.ensureDistrictPickupTextures(this);

    const heading = (text: string, x: number, y: number): void => {
      const label = this.add
        .text(x, y, text, {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          fontStyle: 'bold',
          letterSpacing: 2,
          color: '#22d3ee',
        })
        .setOrigin(0, 0.5);
      this.rulesContainer.add(label);
    };
    const bodyText = (
      text: string,
      x: number,
      y: number,
      width: number,
      size = '13px',
      color = '#dbeafe',
    ): Phaser.GameObjects.Text => {
      const label = this.add
        .text(x, y, text, {
          fontFamily: FONT_FAMILY,
          fontSize: size,
          color,
          wordWrap: { width },
          lineSpacing: 2,
        })
        .setOrigin(0, 0);
      this.rulesContainer.add(label);
      return label;
    };

    heading('OBJETIVO', 120, 132);
    bodyText(
      'Conquista los 15 distritos de Neo-Andes para Syndicate Zero. Cada sector aporta ingresos y puntuación global.',
      120,
      150,
      1040,
      '13px',
    );

    heading('MAPA ESTRATÉGICO', 120, 186);
    bodyText(
      '• Haz clic en un distrito para ver propietario, tropas [XX], fortaleza y amenaza.\n• REFORZAR: +1 tropa en un distrito propio por 1 punto de acción.\n• INCURSIONAR: ataque automático; cuesta 1 punto y créditos según fortaleza y amenaza.\n• TURN CYCLE: paga ingresos, repone puntos y mueve a las facciones rivales.',
      120,
      204,
      1040,
    );

    heading('MODO ACCIÓN', 120, 282);
    bodyText(
      'LAUNCH RAID despliega a tu escuadrón en un distrito rival. Elimina a todos los hostiles para conquistarlo; si caen los 4 runners, la misión fracasa.',
      120,
      300,
      1040,
    );

    heading('RECOMPENSAS DE DISTRITO', 120, 346);
    heading('RECOMPENSAS GLOBALES', 660, 346);
    const districtRows: Array<{ frame: number; text: string }> = [
      { frame: 5, text: 'Dinero: de 100 a 1800¢ según el icono' },
      { frame: 6, text: 'Escudo: +50 para el runner activo' },
      { frame: 7, text: 'Vida: +35 de salud' },
      { frame: 11, text: 'Energía: +35 escudo y +12 vida' },
      { frame: 9, text: 'Rifle: cambia tu arma al instante' },
      { frame: 8, text: 'Control remoto: entra al blindado' },
    ];
    districtRows.forEach((row, index) => {
      this.createRulesRewardRow(
        row.text,
        120,
        376 + index * 30,
        () => this.createDistrictPickupIcon(row.frame, 138, 376 + index * 30),
      );
    });
    bodyText(
      'Munición: cargador completo y +15 escudo.',
      120,
      558,
      500,
      '11px',
      '#94a3b8',
    );

    const globalRows: Array<{ frame: number; text: string }> = [
      { frame: 1, text: 'Al conquistar: 2–4 recompensas y créditos extra' },
      { frame: 23, text: 'Insignia de Conquista en cada distrito tomado' },
      { frame: 22, text: 'Al reclamar: saldo e inventario persistente' },
    ];
    globalRows.forEach((row, index) => {
      this.createRulesRewardRow(
        row.text,
        660,
        376 + index * 30,
        () => this.createRewardIcon(row.frame, 678, 376 + index * 30),
      );
    });
    bodyText(
      'Puntuación: distritos×1000 + créditos + guarniciones×25 + fortificaciones×100.',
      660,
      466,
      500,
      '12px',
    );
    bodyText(
      'Con sesión iniciada tu puntuación se publica en el RANKING; como invitado, no.',
      660,
      498,
      500,
      '12px',
    );

    heading('ECONOMÍA', 120, 590);
    bodyText(
      'Si tus créditos bajan del mínimo operativo y no puedes recuperarte, entrarás en bancarrota y tendrás que reiniciar la campaña.',
      120,
      608,
      1040,
    );

    this.createButton(
      this.rulesContainer,
      DESIGN_WIDTH / 2,
      650,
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

  private createRulesRewardRow(
    text: string,
    x: number,
    y: number,
    createIcon: () => Phaser.GameObjects.Image,
  ): void {
    const icon = createIcon();
    const label = this.add
      .text(x + 46, y, text, {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#dbeafe',
        wordWrap: { width: 470 },
        lineSpacing: 1,
      })
      .setOrigin(0, 0.5);
    this.rulesContainer.add([icon, label]);
  }

  private createDistrictPickupIcon(
    frame: number,
    x: number,
    y: number,
  ): Phaser.GameObjects.Image {
    const extractedKey = DISTRICT_PICKUP_TEXTURE_KEYS[frame]!;
    const bounds = getGridSpriteBounds(extractedKey);
    if (bounds && this.textures.exists(extractedKey)) {
      const scale = Math.min(34 / bounds.width, 34 / bounds.height);
      const icon = this.add
        .image(x, y, extractedKey)
        .setOrigin(
          (bounds.x + bounds.width / 2) / 448,
          (bounds.y + bounds.height / 2) / 756,
        );
      icon.setDisplaySize(448 * scale, 756 * scale);
      return icon;
    }
    return this.add
      .image(x, y, 'district_pickups', frame)
      .setDisplaySize(25, 42);
  }

  private createRewardIcon(
    frame: number,
    x: number,
    y: number,
  ): Phaser.GameObjects.Image {
    return this.add
      .image(x, y, 'rewards', frame)
      .setDisplaySize(42, 35);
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

  private createLoginPromptPanel(): void {
    this.createPanel(
      this.loginPromptContainer,
      'SESIÓN DE JUGADOR',
      'Conexión disponible',
    );

    const question = this.add
      .text(DESIGN_WIDTH / 2, 190, '¿Cómo quieres entrar a Neo-District Conquest?', {
        fontFamily: FONT_SANS,
        fontSize: '19px',
        fontStyle: 'bold',
        color: '#e2e8f0',
        align: 'center',
        wordWrap: { width: 780 },
      })
      .setOrigin(0.5);
    const hint = this.add
      .text(
        DESIGN_WIDTH / 2,
        224,
        'Inicia sesión para publicar tu progreso en el ranking o juega como invitado.',
        {
          fontFamily: FONT_SANS,
          fontSize: '13px',
          color: '#94a3b8',
          align: 'center',
          wordWrap: { width: 720 },
        },
      )
      .setOrigin(0.5);
    this.loginPromptContainer.add([question, hint]);

    this.createButton(
      this.loginPromptContainer,
      DESIGN_WIDTH / 2,
      282,
      380,
      48,
      '[ INICIAR SESIÓN ]',
      0x22d3ee,
      true,
      () => {
        this.showView('ranking');
        this.activeRankingField = 'email';
        this.redrawRankingFields();
        this.setRankingMessage('Inicia sesión para continuar a la partida.');
      },
      'loginPrompt',
      '15px',
    );
    this.createButton(
      this.loginPromptContainer,
      DESIGN_WIDTH / 2,
      344,
      380,
      48,
      '[ CREAR CUENTA ]',
      0xff2bd6,
      false,
      () => {
        this.showView('ranking');
        this.activeRankingField = 'email';
        this.redrawRankingFields();
        this.setRankingMessage(
          'Completa tus datos y pulsa CREAR CUENTA para registrarte.',
        );
      },
      'loginPrompt',
      '15px',
    );
    this.createButton(
      this.loginPromptContainer,
      DESIGN_WIDTH / 2,
      406,
      380,
      48,
      '[ JUGAR COMO INVITADO ]',
      0xfbbf24,
      false,
      () => {
        const newCampaign = this.pendingStartAfterLogin ?? true;
        this.pendingStartAfterLogin = null;
        this.startGameInternal(newCampaign);
      },
      'loginPrompt',
      '15px',
    );
    this.createButton(
      this.loginPromptContainer,
      DESIGN_WIDTH / 2,
      468,
      380,
      48,
      '[ VOLVER ]',
      0x22d3ee,
      false,
      () => {
        this.pendingStartAfterLogin = null;
        this.showView('main');
      },
      'loginPrompt',
      '15px',
    );
  }

  private createRankingPanel(): void {
    this.createPanel(
      this.rankingContainer,
      'RANKING DE JUGADORES',
      'Inicia sesión y publica tu progreso',
    );

    this.rankingStatusText = this.add
      .text(DESIGN_WIDTH / 2, 166, 'COMPROBANDO CONEXIÓN…', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        letterSpacing: 1,
        color: '#fbbf24',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);
    this.rankingContainer.add(this.rankingStatusText);

    this.createRankingField(
      'email',
      'CORREO ELECTRÓNICO',
      430,
      208,
      360,
      'usuario@correo.com',
    );
    this.createRankingField(
      'password',
      'CONTRASEÑA',
      850,
      208,
      360,
      '••••••••',
    );
    this.createRankingField(
      'code',
      'CÓDIGO DE CONFIRMACIÓN',
      DESIGN_WIDTH / 2,
      262,
      360,
      'Código de 6 dígitos',
    );

    this.rankingAuthButton = this.createButton(
      this.rankingContainer,
      430,
      308,
      300,
      42,
      'INICIAR SESIÓN',
      0x22d3ee,
      true,
      () => {
        void this.handleRankingPrimary();
      },
      'ranking',
      '12px',
    );
    this.rankingModeButton = this.createButton(
      this.rankingContainer,
      850,
      308,
      300,
      42,
      'CREAR CUENTA',
      0xff2bd6,
      false,
      () => {
        void this.handleRankingMode();
      },
      'ranking',
      '12px',
    );

    this.rankingMessageText = this.add
      .text(DESIGN_WIDTH / 2, 340, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#94a3b8',
        align: 'center',
        wordWrap: { width: 820 },
      })
      .setOrigin(0.5, 0);
    this.rankingContainer.add(this.rankingMessageText);

    const rankingColumns = [
      { key: 'position', label: 'POS', x: 270, originX: 0.5 },
      { key: 'username', label: 'JUGADOR', x: 330, originX: 0 },
      { key: 'districts', label: 'DISTRITOS', x: 715, originX: 0.5 },
      { key: 'credits', label: 'CRÉDITOS', x: 885, originX: 1 },
      { key: 'score', label: 'PUNTOS', x: 1040, originX: 1 },
    ] as const;

    for (const column of rankingColumns) {
      const heading = this.add
        .text(column.x, 388, column.label, {
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          letterSpacing: 1,
          color: '#22d3ee',
          fontStyle: 'bold',
        })
        .setOrigin(column.originX, 0.5);
      this.rankingContainer.add(heading);
    }

    for (let index = 0; index < 8; index += 1) {
      const y = 414 + index * 24;
      const makeCell = (x: number, originX: number) =>
        this.add
          .text(x, y, '', {
            fontFamily: FONT_FAMILY,
            fontSize: '12px',
            color: '#dbeafe',
          })
          .setOrigin(originX, 0.5);
      const row = {
        position: makeCell(270, 0.5),
        username: makeCell(330, 0),
        districts: makeCell(715, 0.5),
        credits: makeCell(885, 1),
        score: makeCell(1040, 1),
      };
      this.rankingContainer.add(Object.values(row));
      this.rankingRowTexts.push(row);
    }

    this.createButton(
      this.rankingContainer,
      DESIGN_WIDTH / 2,
      612,
      260,
      42,
      'VOLVER',
      0x22d3ee,
      false,
      () => this.showView('main'),
      'ranking',
      '13px',
    );
    this.redrawRankingFields();
    this.refreshRankingAuthUI();
  }

  private createRankingField(
    type: RankingFieldName,
    label: string,
    x: number,
    y: number,
    width: number,
    placeholder: string,
  ): void {
    const labelText = this.add
      .text(x - width / 2, y - 28, label, {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        letterSpacing: 1,
        color: '#64748b',
        fontStyle: 'bold',
      })
      .setOrigin(0, 0.5);
    const background = this.add.graphics();
    const text = this.add
      .text(x - width / 2 + 12, y, placeholder, {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: '#475569',
      })
      .setOrigin(0, 0.5);
    const hitArea = this.add
      .rectangle(x, y, width, 34, 0x000000, 0)
      .setInteractive({ useHandCursor: true });
    hitArea.on('pointerdown', () => {
      this.activeRankingField = type;
      soundEffects.play('uiHover');
      this.redrawRankingFields();
    });
    this.rankingContainer.add([labelText, background, hitArea, text]);
    this.rankingFields[type] = {
      background,
      hitArea,
      label: labelText,
      text,
      placeholder,
      x,
      y,
      width,
      height: 34,
    };
  }

  private redrawRankingFields(): void {
    for (const type of ['email', 'password', 'code'] as RankingFieldName[]) {
      const field = this.rankingFields[type];
      if (!field) {
        continue;
      }
      const visible = type !== 'code' || this.rankingPendingConfirmation;
      field.background.setVisible(visible);
      field.hitArea.setVisible(visible);
      field.label.setVisible(visible);
      field.text.setVisible(visible);
      if (!visible) {
        continue;
      }
      const active = this.activeRankingField === type;
      const left = field.x - field.width / 2;
      const top = field.y - field.height / 2;
      field.background.clear();
      field.background.fillStyle(0x050a14, 0.94);
      field.background.fillRect(left, top, field.width, field.height);
      field.background.lineStyle(active ? 2 : 1, active ? 0x22d3ee : 0x475569, active ? 0.95 : 0.7);
      field.background.strokeRect(left, top, field.width, field.height);
      const value = this.rankingFieldValues[type];
      const display =
        type === 'password' && value.length > 0
          ? '•'.repeat(Math.min(value.length, 24))
          : value.length > 0
            ? value
            : field.placeholder;
      field.text.setText(display);
      field.text.setColor(value.length > 0 ? '#e2e8f0' : '#475569');
    }
  }

  private setRankingMessage(message: string, isError = false): void {
    this.rankingMessageText
      ?.setText(message)
      .setColor(isError ? '#f87171' : '#94a3b8');
  }

  private refreshRankingAuthUI(): void {
    if (this.awsOnline === null) {
      this.rankingStatusText
        ?.setText('COMPROBANDO CONEXIÓN…')
        .setColor('#fbbf24');
    } else if (!isRankingConfigured()) {
      this.rankingStatusText
        ?.setText('MODO LOCAL · RANKING NO DISPONIBLE')
        .setColor('#fbbf24');
    } else if (this.awsOnline) {
      this.rankingStatusText
        ?.setText(
          this.rankingSession
            ? `Services Connected · ${this.rankingSession.username.toUpperCase()}`
            : 'Services Connected · INICIA SESIÓN PARA PUBLICAR TU PUNTUACIÓN',
        )
        .setColor('#4ade80');
    } else {
      this.rankingStatusText
        ?.setText('LOCAL FALLBACK')
        .setColor('#fbbf24');
    }

    this.rankingAuthButton?.label.setText(
      this.rankingSession
        ? 'CERRAR SESIÓN'
        : this.rankingPendingConfirmation
          ? 'CONFIRMAR CÓDIGO'
          : 'INICIAR SESIÓN',
    );
    this.rankingModeButton?.label.setText(
      this.rankingSession
        ? 'ACTUALIZAR PUNTUACIÓN'
        : this.rankingPendingConfirmation
          ? 'REENVIAR CÓDIGO'
          : 'CREAR CUENTA',
    );
    this.redrawRankingFields();
  }

  private updateRankingTable(): void {
    this.rankingRowTexts.forEach((row, index) => {
      const entry = this.rankingEntries[index];
      if (!entry) {
        row.position.setText('');
        row.username.setText('');
        row.districts.setText('');
        row.credits.setText('');
        row.score.setText('');
        return;
      }
      const color =
        this.rankingSession &&
        entry.username.toLowerCase() === this.rankingSession.username.toLowerCase()
          ? '#facc15'
          : '#dbeafe';
      row.position.setText(String(index + 1).padStart(2, '0')).setColor(color);
      row.username.setText(entry.username.slice(0, 24)).setColor(color);
      row.districts.setText(`${entry.districtsOwned}/15`).setColor(color);
      row.credits
        .setText(`${entry.credits.toLocaleString('es-ES')}¢`)
        .setColor(color);
      row.score.setText(entry.score.toLocaleString('es-ES')).setColor(color);
    });
  }

  private currentScoreSubmission(): { credits: number; districts: CampaignSave['districts'] } {
    const saved = this.loadSavedCampaign();
    if (saved) {
      return { credits: saved.credits, districts: saved.districts };
    }
    const data = districtsData as unknown as StrategyMapData;
    return {
      credits: data.meta.startingCredits,
      districts: data.districts.map((district) => ({
        id: district.id,
        owner: district.owner,
        garrison: district.garrison,
        fortificationLevel: district.fortificationLevel,
      })),
    };
  }

  private async refreshRankingData(): Promise<void> {
    if (this.rankingBusy) {
      return;
    }
    this.rankingBusy = true;
    this.rankingSession = getRankingSession();
    this.refreshRankingAuthUI();
    try {
      if (!isRankingConfigured()) {
        this.rankingEntries = [];
        this.updateRankingTable();
        this.setRankingMessage(
          'El ranking no está disponible en este momento.',
          true,
        );
        return;
      }

      if (this.rankingSession) {
        await submitRankingScore(
          this.rankingSession,
          this.currentScoreSubmission(),
        );
        this.rankingSession = getRankingSession();
      }
      this.rankingEntries = (await fetchRanking()) ?? [];
      this.updateRankingTable();
      this.setRankingMessage(
        this.rankingEntries.length > 0
          ? 'Ranking actualizado.'
          : 'Todavía no hay puntuaciones. Inicia sesión y actualiza la tuya.',
      );
    } finally {
      this.rankingBusy = false;
      this.refreshRankingAuthUI();
    }
  }

  private validateRankingInputs(requirePassword = true): boolean {
    const email = this.rankingFieldValues.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.setRankingMessage('Introduce un correo electrónico válido.', true);
      soundEffects.play('uiError');
      return false;
    }
    this.rankingFieldValues.email = email;
    if (requirePassword && this.rankingFieldValues.password.length < 8) {
      this.setRankingMessage('La contraseña debe tener al menos 8 caracteres.', true);
      soundEffects.play('uiError');
      return false;
    }
    return true;
  }

  private async handleRankingPrimary(): Promise<void> {
    if (this.rankingBusy) {
      return;
    }
    if (this.rankingSession) {
      clearRankingSession();
      this.rankingSession = null;
      this.rankingPendingConfirmation = false;
      this.rankingFieldValues.password = '';
      this.rankingFieldValues.code = '';
      this.activeRankingField = null;
      this.refreshRankingAuthUI();
      this.setRankingMessage('Sesión cerrada.');
      return;
    }

    const needsPassword = !this.rankingPendingConfirmation;
    if (!this.validateRankingInputs(needsPassword)) {
      this.redrawRankingFields();
      return;
    }
    if (this.rankingPendingConfirmation && this.rankingFieldValues.code.length < 6) {
      this.setRankingMessage('Introduce el código de 6 dígitos enviado a tu correo.', true);
      soundEffects.play('uiError');
      return;
    }

    this.rankingBusy = true;
    try {
      const email = this.rankingFieldValues.email.trim().toLowerCase();
      if (this.rankingPendingConfirmation) {
        await confirmSignUp(email, this.rankingFieldValues.code.trim());
        this.rankingPendingConfirmation = false;
        this.rankingFieldValues.code = '';
      }
      this.rankingSession = await signInWithEmail(
        email,
        this.rankingFieldValues.password,
      );
      this.rankingFieldValues.password = '';
      this.activeRankingField = null;
      soundEffects.play('uiConfirm');
      this.refreshRankingAuthUI();
      this.rankingBusy = false;
      if (this.pendingStartAfterLogin !== null) {
        const newCampaign = this.pendingStartAfterLogin;
        this.pendingStartAfterLogin = null;
        this.startGameInternal(newCampaign);
        return;
      }
      await this.refreshRankingData();
    } catch (error) {
      this.rankingBusy = false;
      const errorMessage =
        error instanceof Error ? error.message : 'No se pudo iniciar sesión.';
      if (errorMessage.toLowerCase().includes('not confirmed')) {
        this.rankingPendingConfirmation = true;
        this.activeRankingField = 'code';
        this.setRankingMessage(
          'Tu cuenta aún no está confirmada. Introduce el código de tu correo o pulsa REENVIAR CÓDIGO.',
          true,
        );
      } else {
        this.setRankingMessage(errorMessage, true);
      }
      soundEffects.play('uiError');
      this.refreshRankingAuthUI();
    }
  }

  private async handleRankingMode(): Promise<void> {
    if (this.rankingBusy) {
      return;
    }
    if (this.rankingSession) {
      await this.refreshRankingData();
      this.setRankingMessage('Puntuación actualizada en el ranking.');
      soundEffects.play('pickup');
      return;
    }

    if (!this.validateRankingInputs(!this.rankingPendingConfirmation)) {
      this.redrawRankingFields();
      return;
    }
    this.rankingBusy = true;
    try {
      const email = this.rankingFieldValues.email.trim().toLowerCase();
      if (this.rankingPendingConfirmation) {
        await resendConfirmationCode(email);
        this.setRankingMessage('Código reenviado. Revisa tu correo.');
      } else {
        await signUpWithEmail(email, this.rankingFieldValues.password);
        this.rankingPendingConfirmation = true;
        this.activeRankingField = 'code';
        this.setRankingMessage(
          'Cuenta creada. Introduce el código de confirmación enviado a tu correo.',
        );
      }
      soundEffects.play('uiConfirm');
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'No se pudo completar la operación.';
      if (
        !this.rankingPendingConfirmation &&
        errorMessage.toLowerCase().includes('already exists')
      ) {
        this.rankingPendingConfirmation = true;
        this.activeRankingField = 'code';
        this.setRankingMessage(
          'La cuenta ya existe. Si aún no confirmaste el correo, introduce el código o pulsa REENVIAR CÓDIGO; si ya está confirmada, inicia sesión.',
          true,
        );
      } else {
        this.setRankingMessage(errorMessage, true);
      }
      soundEffects.play('uiError');
    } finally {
      this.rankingBusy = false;
      this.refreshRankingAuthUI();
    }
  }

  private createPanel(
    container: Phaser.GameObjects.Container,
    title: string,
    subtitle: string,
    rect: { x: number; y: number; width: number; height: number } = {
      x: 170,
      y: 64,
      width: 940,
      height: 592,
    },
  ): Phaser.GameObjects.Graphics {
    const backdrop = this.add
      .rectangle(DESIGN_WIDTH / 2, DESIGN_HEIGHT / 2, DESIGN_WIDTH, DESIGN_HEIGHT, 0x020617, 0.74)
      .setInteractive({ useHandCursor: false });
    backdrop.disableInteractive();

    const panel = this.add.graphics();
    panel.fillStyle(0x081120, 0.98);
    panel.fillRoundedRect(rect.x, rect.y, rect.width, rect.height, 18);
    panel.lineStyle(2, 0x22d3ee, 0.9);
    panel.strokeRoundedRect(rect.x, rect.y, rect.width, rect.height, 18);
    panel.lineStyle(1, 0xff2bd6, 0.45);
    panel.strokeRoundedRect(
      rect.x + 8,
      rect.y + 8,
      rect.width - 16,
      rect.height - 16,
      15,
    );

    const titleText = this.add
      .text(DESIGN_WIDTH / 2, rect.y + 44, title, {
        fontFamily: FONT_FAMILY,
        fontSize: '30px',
        fontStyle: 'bold',
        letterSpacing: 2,
        color: '#f8fbff',
      })
      .setOrigin(0.5);
    titleText.setShadow(0, 0, '#22d3ee', 10, true, true);

    const subtitleText = this.add
      .text(DESIGN_WIDTH / 2, rect.y + 76, subtitle, {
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
      if (this.selectedButton !== button) {
        soundEffects.unlock();
        soundEffects.play('uiHover');
      }
      this.selectedButton = button;
      this.refreshButtonStates();
    });
    hitArea.on('pointerdown', () => {
      this.selectedButton = button;
      this.refreshButtonStates();
      if (button !== this.audioButton) {
        soundEffects.play('uiClick');
      }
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
    if (
      view === 'ranking' &&
      !(this.awsOnline && isRankingConfigured())
    ) {
      return;
    }
    this.currentView = view;
    this.mainContainer.setVisible(view === 'main');
    this.rulesContainer.setVisible(view === 'rules');
    this.controlsContainer.setVisible(view === 'controls');
    this.rankingContainer.setVisible(view === 'ranking');
    this.loginPromptContainer.setVisible(view === 'loginPrompt');
    if (view === 'main') {
      this.pendingStartAfterLogin = null;
    }
    if (view !== 'ranking') {
      this.activeRankingField = null;
      this.redrawRankingFields();
    }
    this.selectedButton = this.buttonsByView[view][0] ?? null;
    this.refreshButtonStates();
    if (view === 'ranking') {
      void this.refreshRankingData();
    }
  }

  private moveSelection(direction: number): void {
    const buttons = this.buttonsByView[this.currentView].filter(
      (button) => button.container.visible,
    );
    if (buttons.length === 0) {
      return;
    }
    const selectedIndex = this.selectedButton
      ? buttons.indexOf(this.selectedButton)
      : -1;
    const currentIndex = selectedIndex >= 0 ? selectedIndex : 0;
    const nextIndex =
      (currentIndex + direction + buttons.length) % buttons.length;
    this.selectedButton = buttons[nextIndex]!;
    soundEffects.play('uiHover');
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

    this.rankingSession = getRankingSession();
    if (
      this.awsOnline === true &&
      isRankingConfigured() &&
      !this.rankingSession
    ) {
      this.pendingStartAfterLogin = newCampaign;
      this.showView('loginPrompt');
      return;
    }

    this.startGameInternal(newCampaign);
  }

  private startGameInternal(newCampaign: boolean): void {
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
