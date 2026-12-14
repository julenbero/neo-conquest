import Phaser from 'phaser';

const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 720;
const BACKGROUND_SIZE = 3200;
const BACKGROUND_LEFT = DESIGN_WIDTH / 2 - BACKGROUND_SIZE / 2;
const BACKGROUND_RIGHT = DESIGN_WIDTH / 2 + BACKGROUND_SIZE / 2;
const BACKGROUND_TOP = DESIGN_HEIGHT / 2 - BACKGROUND_SIZE / 2;
const BACKGROUND_BOTTOM = DESIGN_HEIGHT / 2 + BACKGROUND_SIZE / 2;
const FONT_FAMILY = 'monospace';

type MenuView = 'main' | 'rules' | 'controls';

interface MenuButton {
  background: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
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

    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize);
    this.applyResponsiveCamera(this.scale.width, this.scale.height);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize);
    });

    this.drawBackground();

    this.mainContainer = this.add.container(0, 0).setDepth(10);
    this.rulesContainer = this.add.container(0, 0).setDepth(30);
    this.controlsContainer = this.add.container(0, 0).setDepth(30);

    this.createMainMenu();
    this.createRulesPanel();
    this.createControlsPanel();
    this.registerMenuKeys();
    this.showView('main');
  }

  update(): void {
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
  }

  private drawBackground(): void {
    const background = this.add.graphics().setDepth(0);
    background.fillStyle(0x04070f, 1);
    background.fillRect(
      BACKGROUND_LEFT,
      BACKGROUND_TOP,
      BACKGROUND_SIZE,
      BACKGROUND_SIZE,
    );

    // Halos simétricos alrededor del centro de diseño (640, 360).
    background.fillStyle(0x0e7490, 0.07);
    background.fillCircle(DESIGN_WIDTH / 2, 245, 330);
    background.fillStyle(0xff2bd6, 0.03);
    background.fillCircle(250, 150, 215);
    background.fillCircle(DESIGN_WIDTH - 250, 150, 215);

    background.lineStyle(1, 0x22d3ee, 0.05);
    for (let x = BACKGROUND_LEFT; x <= BACKGROUND_RIGHT; x += 32) {
      background.lineBetween(x, BACKGROUND_TOP, x, BACKGROUND_BOTTOM);
    }
    for (let y = BACKGROUND_TOP; y <= BACKGROUND_BOTTOM; y += 32) {
      background.lineBetween(BACKGROUND_LEFT, y, BACKGROUND_RIGHT, y);
    }
    background.lineStyle(1, 0x22d3ee, 0.09);
    for (let x = BACKGROUND_LEFT; x <= BACKGROUND_RIGHT; x += 160) {
      background.lineBetween(x, BACKGROUND_TOP, x, BACKGROUND_BOTTOM);
    }
    for (let y = BACKGROUND_TOP; y <= BACKGROUND_BOTTOM; y += 160) {
      background.lineBetween(BACKGROUND_LEFT, y, BACKGROUND_RIGHT, y);
    }

    // Silueta urbana determinista extendida simétricamente por ambos lados.
    let buildingX = BACKGROUND_LEFT - 16;
    const heights = [92, 148, 112, 184, 126, 160, 104, 196, 138, 118, 172, 98, 150, 128, 186, 112];
    let index = 0;
    while (buildingX < BACKGROUND_RIGHT + 16) {
      const width = 68 + ((index * 37) % 52);
      const height = heights[index % heights.length]!;
      const top = 622 - height;
      background.fillStyle(0x071120, 0.96);
      background.fillRect(buildingX, top, width, height);
      background.lineStyle(1, 0x164e63, 0.65);
      background.strokeRect(buildingX, top, width, height);
      background.fillStyle(index % 3 === 0 ? 0x22d3ee : 0xff2bd6, 0.55);
      background.fillRect(buildingX + 10, top + 14, width - 20, 3);

      for (let wy = top + 30; wy < 610; wy += 18) {
        for (let wx = buildingX + 10; wx < buildingX + width - 10; wx += 16) {
          if ((wx * 7 + wy * 3 + index * 11) % 5 !== 0) {
            background.fillStyle(0xfacc15, 0.28);
            background.fillRect(wx, wy, 5, 7);
          }
        }
      }
      buildingX += width + 12;
      index += 1;
    }

    background.lineStyle(2, 0x22d3ee, 0.5);
    background.lineBetween(BACKGROUND_LEFT, 622, BACKGROUND_RIGHT, 622);
    background.fillStyle(0x020617, 0.62);
    background.fillRect(BACKGROUND_LEFT, 622, BACKGROUND_SIZE, BACKGROUND_BOTTOM - 622);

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
  }

  private createMainMenu(): void {
    const kicker = this.add
      .text(DESIGN_WIDTH / 2, 86, 'SYNDICATE ZERO // NEO-ANDES MEGACITY', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        letterSpacing: 3,
        color: '#22d3ee',
      })
      .setOrigin(0.5);
    kicker.setShadow(0, 0, '#22d3ee', 8, true, true);

    const titleTop = this.add
      .text(DESIGN_WIDTH / 2, 142, 'NEO-DISTRICT', {
        fontFamily: FONT_FAMILY,
        fontSize: '66px',
        fontStyle: 'bold',
        letterSpacing: 2,
        color: '#f8fbff',
      })
      .setOrigin(0.5);
    titleTop.setShadow(0, 0, '#22d3ee', 14, true, true);

    const titleBottom = this.add
      .text(DESIGN_WIDTH / 2, 208, 'CONQUEST', {
        fontFamily: FONT_FAMILY,
        fontSize: '66px',
        fontStyle: 'bold',
        letterSpacing: 10,
        color: '#22d3ee',
      })
      .setOrigin(0.5);
    titleBottom.setShadow(0, 0, '#ff2bd6', 12, true, true);
    this.tweens.add({
      targets: [titleTop, titleBottom],
      scale: 1.015,
      duration: 1900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    const subtitle = this.add
      .text(
        DESIGN_WIDTH / 2,
        272,
        'Conquista los 15 distritos de Neo-Andes compaginando estrategia por turnos e incursiones de acción en tiempo real.',
        {
          fontFamily: FONT_FAMILY,
          fontSize: '16px',
          color: '#94a3b8',
          align: 'center',
          wordWrap: { width: 780 },
          lineSpacing: 4,
        },
      )
      .setOrigin(0.5, 0);

    const startButton = this.createButton(
      this.mainContainer,
      DESIGN_WIDTH / 2,
      368,
      440,
      58,
      'INICIAR JUEGO',
      0xff2bd6,
      true,
      () => this.startGame(),
      'main',
      '17px',
    );
    void startButton;
    this.createButton(
      this.mainContainer,
      DESIGN_WIDTH / 2,
      442,
      440,
      54,
      'REGLAS DEL JUEGO',
      0x22d3ee,
      false,
      () => this.showView('rules'),
      'main',
      '15px',
    );
    this.createButton(
      this.mainContainer,
      DESIGN_WIDTH / 2,
      514,
      440,
      54,
      'CONTROLES',
      0x4ef2d8,
      false,
      () => this.showView('controls'),
      'main',
      '15px',
    );

    const footer = this.add
      .text(
        DESIGN_WIDTH / 2,
        654,
        'Haz clic en una opción o usa las flechas y Enter para moverte por el menú.',
        {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: '#64748b',
        },
      )
      .setOrigin(0.5);

    this.mainContainer.add([kicker, titleTop, titleBottom, subtitle, footer]);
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
    container: Phaser.GameObjects.Container,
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
    const background = this.add
      .rectangle(x, y, width, height, filled ? color : 0x0b1220, filled ? 0.2 : 1)
      .setStrokeStyle(1, color, 0.85)
      .setInteractive({ useHandCursor: true });

    const text = this.add
      .text(x, y, label, {
        fontFamily: FONT_FAMILY,
        fontSize,
        fontStyle: 'bold',
        letterSpacing: 1,
        color: filled ? '#fdf2ff' : '#e2e8f0',
      })
      .setOrigin(0.5);

    container.add([background, text]);

    const button: MenuButton = { background, label: text, color, filled, view, action };
    this.allButtons.push(button);
    this.buttonsByView[view].push(button);

    background.on('pointerover', () => {
      this.selectedButton = button;
      this.refreshButtonStates();
    });
    background.on('pointerdown', () => {
      this.selectedButton = button;
      this.refreshButtonStates();
      action();
    });

    return button;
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
      button.background.setFillStyle(
        button.filled ? button.color : 0x0b1220,
        button.filled ? (selected ? 0.38 : 0.2) : selected ? 0.16 : 1,
      );
      if (!button.filled && selected) {
        button.background.setFillStyle(button.color, 0.16);
      }
      button.background.setStrokeStyle(
        selected ? 3 : 1,
        button.color,
        selected ? 1 : 0.75,
      );
      button.label.setColor(
        selected
          ? '#ffffff'
          : button.filled
            ? '#fdf2ff'
            : '#cbd5e1',
      );
      button.label.setScale(selected ? 1.05 : 1);
    }
  }

  private startGame(): void {
    if (this.starting) {
      return;
    }
    this.starting = true;
    this.scene.start('StrategyScene');
  }
}
