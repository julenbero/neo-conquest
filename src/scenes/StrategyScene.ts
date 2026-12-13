import Phaser from 'phaser';
import districtsData from '../data/districts.json';
import {
  fetchWorldState,
  processFactionTurn,
  type WorldStateSource,
} from '../services/awsService';
import {
  SQUAD_SNAPSHOT_KEY,
  type District,
  type DistrictRoute,
  type Faction,
  type IncursionData,
  type IncursionResult,
  type StrategyMapData,
} from '../types/strategy';

/** Zona del mapa donde se proyectan las coordenadas de los distritos. */
const MAP_AREA = { left: 120, right: 820, top: 200, bottom: 590 };

/** Panel lateral fijo de detalles. */
const PANEL_X = 916;
const PANEL_WIDTH = 348;
const PANEL_TOP = 104;
const PANEL_BOTTOM = 676;

const NODE_RADIUS = 24;
const NODE_GLOW_RADIUS = 34;

const FONT_FAMILY = 'monospace';
const PLAYER_FALLBACK_COLOR = '#94a3b8';

/** Puntos de acción que se reparten al entrar al mapa (un turno). */
const REINFORCEMENT_POINTS_PER_TURN = 3;

/** Guarnición inicial al conquistar un distrito. */
const CONQUERED_GARRISON = 4;

interface DistrictView {
  district: District;
  color: number;
  glow: Phaser.GameObjects.Arc;
  core: Phaser.GameObjects.Arc;
  innerRing: Phaser.GameObjects.Arc;
  badge: Phaser.GameObjects.Arc;
  name: Phaser.GameObjects.Text;
  garrison: Phaser.GameObjects.Text;
}

interface ActionButton {
  background: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
}

function toColor(cssColor: string): number {
  return Phaser.Display.Color.HexStringToColor(cssColor).color;
}

/** Copia un distrito para conservar intacto el estado inicial del JSON. */
function cloneDistrict(district: District): District {
  return {
    ...district,
    neighbors: [...district.neighbors],
    coordinates: { ...district.coordinates },
    commander: { ...district.commander },
  };
}

const strategyData = districtsData as unknown as StrategyMapData;

/**
 * Copia prístina del JSON tomada al cargar el módulo. La campaña muta
 * `strategyData`, pero «Reiniciar Campaña» siempre parte de esta base.
 */
const INITIAL_DISTRICTS: District[] = strategyData.districts.map(cloneDistrict);

/**
 * StrategyScene
 *
 * Mapa estratégico de Neo-Andes Megacity: distritos interactivos conectados
 * por rutas, coloreados por facción y con panel lateral de detalles.
 */
export class StrategyScene extends Phaser.Scene {
  private mapData!: StrategyMapData;
  private readonly factionsById = new Map<string, Faction>();
  private readonly districtsById = new Map<string, District>();
  private readonly positions = new Map<string, Phaser.Math.Vector2>();
  private routes: DistrictRoute[] = [];
  private districtViews: DistrictView[] = [];
  private routesGraphics!: Phaser.GameObjects.Graphics;
  private selectionRing!: Phaser.GameObjects.Arc;
  private selectedId: string | null = null;

  private panelName!: Phaser.GameObjects.Text;
  private panelOwnerChip!: Phaser.GameObjects.Rectangle;
  private panelOwner!: Phaser.GameObjects.Text;
  private panelTroops!: Phaser.GameObjects.Text;
  private panelFort!: Phaser.GameObjects.Text;
  private panelIncome!: Phaser.GameObjects.Text;
  private panelBonus!: Phaser.GameObjects.Text;
  private panelThreatValue!: Phaser.GameObjects.Text;
  private panelConnections!: Phaser.GameObjects.Text;
  private panelCommanderName!: Phaser.GameObjects.Text;
  private panelCommanderDetail!: Phaser.GameObjects.Text;
  private panelFactionBonus!: Phaser.GameObjects.Text;
  private panelHint!: Phaser.GameObjects.Text;
  private readonly threatPips: Phaser.GameObjects.Rectangle[] = [];
  private reinforcementPoints = REINFORCEMENT_POINTS_PER_TURN;
  private pointsText!: Phaser.GameObjects.Text;
  private incursionResult?: IncursionResult;
  private initialDistricts: District[] = [];
  private intelText!: Phaser.GameObjects.Text;
  private turnButton!: ActionButton;
  private factionTurnPending = false;
  private lastAction = 'inicio de campaña';

  constructor() {
    super({ key: 'StrategyScene' });
  }

  /** Recibe el desenlace de la incursión al volver de StreetActionScene. */
  init(data?: Partial<IncursionResult>): void {
    if (
      data &&
      typeof data.districtId === 'string' &&
      typeof data.conquered === 'boolean'
    ) {
      this.incursionResult = {
        districtId: data.districtId,
        conquered: data.conquered,
      };
    } else {
      this.incursionResult = undefined;
    }
  }

  create(): void {
    this.mapData = districtsData as unknown as StrategyMapData;
    this.factionsById.clear();
    this.districtsById.clear();
    this.positions.clear();
    this.districtViews = [];
    this.threatPips.length = 0;
    this.selectedId = null;

    for (const faction of this.mapData.factions) {
      this.factionsById.set(faction.id, faction);
    }
    for (const district of this.mapData.districts) {
      this.districtsById.set(district.id, district);
    }

    // Copia intacta para poder reiniciar la campaña.
    this.initialDistricts = INITIAL_DISTRICTS;

    this.drawBackground();
    this.createHeader();
    this.createLegend();

    this.computeDistrictPositions();
    this.routes = this.buildRoutes();

    this.routesGraphics = this.add.graphics().setDepth(2);
    this.drawRoutes();

    this.selectionRing = this.add
      .circle(0, 0, NODE_GLOW_RADIUS + 4)
      .setStrokeStyle(2, 0xffffff, 0.9)
      .setDepth(4)
      .setVisible(false);

    this.createDistrictNodes();
    this.createPanel();
    this.createFooter();

    const initial =
      this.mapData.districts.find((district) =>
        this.getFaction(district.owner).isPlayer,
      ) ?? this.mapData.districts[0];

    if (initial) {
      this.selectDistrict(initial.id);
    }

    this.reinforcementPoints = REINFORCEMENT_POINTS_PER_TURN;
    this.updatePointsDisplay();
    this.applyIncursionResult();
    void this.syncWorldState();
  }

  private drawBackground(): void {
    const bg = this.add.graphics().setDepth(0);

    bg.fillStyle(0x050914, 1);
    bg.fillRect(0, 0, 1280, 720);

    // Halo suave detrás de la zona del mapa.
    bg.fillStyle(0x0e7490, 0.05);
    bg.fillCircle(460, 400, 380);

    // Cuadrícula menor.
    bg.lineStyle(1, 0x22d3ee, 0.05);
    for (let x = 0; x <= 1280; x += 32) {
      bg.lineBetween(x, 0, x, 720);
    }
    for (let y = 0; y <= 720; y += 32) {
      bg.lineBetween(0, y, 1280, y);
    }

    // Cuadrícula mayor.
    bg.lineStyle(1, 0x22d3ee, 0.11);
    for (let x = 0; x <= 1280; x += 160) {
      bg.lineBetween(x, 0, x, 720);
    }
    for (let y = 0; y <= 720; y += 160) {
      bg.lineBetween(0, y, 1280, y);
    }

    // Marco del mapa táctico.
    bg.lineStyle(1, 0x1e3a4a, 0.9);
    bg.strokeRoundedRect(40, 126, 852, 524, 10);
    bg.lineStyle(1, 0x22d3ee, 0.12);
    bg.strokeRoundedRect(44, 130, 844, 516, 9);

    // Separadores superior e inferior.
    bg.lineStyle(1, 0x22d3ee, 0.3);
    bg.lineBetween(24, 84, 1256, 84);
    bg.lineBetween(24, 684, 1256, 684);

    // Esquinas tácticas.
    bg.lineStyle(2, 0x22d3ee, 0.45);
    const corner = 18;
    bg.lineBetween(12, 12, 12 + corner, 12);
    bg.lineBetween(12, 12, 12, 12 + corner);
    bg.lineBetween(1268, 12, 1268 - corner, 12);
    bg.lineBetween(1268, 12, 1268, 12 + corner);
    bg.lineBetween(12, 708, 12 + corner, 708);
    bg.lineBetween(12, 708, 12, 708 - corner);
    bg.lineBetween(1268, 708, 1268 - corner, 708);
    bg.lineBetween(1268, 708, 1268, 708 - corner);
  }

  private createHeader(): void {
    this.add
      .text(24, 20, 'NEO-DISTRICT CONQUEST', {
        fontFamily: FONT_FAMILY,
        fontSize: '20px',
        color: '#22d3ee',
        fontStyle: 'bold',
      })
      .setShadow(0, 0, '#22d3ee', 8, true, true)
      .setDepth(10);

    this.add
      .text(24, 48, `MAPA ESTRATÉGICO // ${this.mapData.meta.cityName.toUpperCase()}`, {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#64748b',
      })
      .setDepth(10);

    this.add
      .text(
        1256,
        20,
        `CRÉDITOS ${this.mapData.meta.startingCredits.toLocaleString('es-ES')}`,
        {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          color: '#e2e8f0',
        },
      )
      .setOrigin(1, 0)
      .setDepth(10);

    this.add
      .text(
        1256,
        44,
        `${this.mapData.districts.length} SECTORES · ALERTA MÁX ${this.mapData.meta.maxHeatLevel}`,
        {
          fontFamily: FONT_FAMILY,
          fontSize: '10px',
          color: '#64748b',
        },
      )
      .setOrigin(1, 0)
      .setDepth(10);

    this.pointsText = this.add
      .text(1256, 60, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: '#fbbf24',
      })
      .setOrigin(1, 0)
      .setDepth(10);
  }

  private createLegend(): void {
    let cursor = 24;

    for (const faction of this.mapData.factions) {
      const color = toColor(faction.color);

      this.add
        .circle(cursor, 105, 4, color, 1)
        .setDepth(10);
      this.add
        .circle(cursor, 105, 8, color, 0.12)
        .setDepth(10);

      const label = this.add
        .text(cursor + 12, 100, faction.name.toUpperCase(), {
          fontFamily: FONT_FAMILY,
          fontSize: '9px',
          color: faction.isPlayer ? '#e2e8f0' : '#64748b',
        })
        .setDepth(10);

      cursor += label.width + 34;
    }
  }

  /** Proyecta las coordenadas (x, z) de los distritos a la pantalla. */
  private computeDistrictPositions(): void {
    const tissues = this.mapData.districts;
    const xs = tissues.map((district) => district.coordinates.x);
    const zs = tissues.map((district) => district.coordinates.z);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    const spanX = maxX - minX || 1;
    const spanZ = maxZ - minZ || 1;

    for (const district of tissues) {
      const tx = (district.coordinates.x - minX) / spanX;
      // La z crece hacia el norte: se invierte para la pantalla.
      const tz = (district.coordinates.z - minZ) / spanZ;

      this.positions.set(
        district.id,
        new Phaser.Math.Vector2(
          Phaser.Math.Linear(MAP_AREA.left, MAP_AREA.right, tx),
          Phaser.Math.Linear(MAP_AREA.bottom, MAP_AREA.top, tz),
        ),
      );
    }
  }

  /** Rutas únicas derivadas de los `neighbors` (cada par una sola vez). */
  private buildRoutes(): DistrictRoute[] {
    const routes: DistrictRoute[] = [];
    const seen = new Set<string>();

    for (const district of this.mapData.districts) {
      for (const neighborId of district.neighbors) {
        if (!this.districtsById.has(neighborId)) {
          continue;
        }

        const key = [district.id, neighborId].sort().join('|');
        if (seen.has(key)) {
          continue;
        }

        seen.add(key);
        routes.push({ from: district.id, to: neighborId });
      }
    }

    return routes;
  }

  private drawRoutes(highlightId?: string): void {
    this.routesGraphics.clear();

    for (const route of this.routes) {
      const from = this.positions.get(route.from);
      const to = this.positions.get(route.to);
      if (!from || !to) {
        continue;
      }

      const highlighted =
        highlightId !== undefined &&
        (route.from === highlightId || route.to === highlightId);

      if (highlighted) {
        this.routesGraphics.lineStyle(4, 0x22d3ee, 0.16);
        this.routesGraphics.lineBetween(from.x, from.y, to.x, to.y);
        this.routesGraphics.lineStyle(2, 0x7dd3fc, 0.9);
        this.routesGraphics.lineBetween(from.x, from.y, to.x, to.y);
      } else {
        const district = this.districtsById.get(route.from);
        const color = district
          ? toColor(this.getFaction(district.owner).color)
          : 0x334155;
        this.routesGraphics.lineStyle(1.5, color, 0.22);
        this.routesGraphics.lineBetween(from.x, from.y, to.x, to.y);
      }
    }
  }

  private createDistrictNodes(): void {
    for (const district of this.mapData.districts) {
      const position = this.positions.get(district.id);
      if (!position) {
        continue;
      }

      const faction = this.getFaction(district.owner);
      const color = toColor(faction.color);
      const { x, y } = position;

      const glow = this.add
        .circle(x, y, NODE_GLOW_RADIUS, color, 0.12)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(3);

      const core = this.add
        .circle(x, y, NODE_RADIUS, 0x081120, 1)
        .setStrokeStyle(2, color, 0.95)
        .setDepth(5);

      const innerRing = this.add
        .circle(x, y, NODE_RADIUS - 8, 0x000000, 0)
        .setStrokeStyle(1, color, 0.4)
        .setDepth(5);

      this.add
        .text(x, y, this.shortCode(district), {
          fontFamily: FONT_FAMILY,
          fontSize: '10px',
          color: '#e2e8f0',
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setDepth(6);

      const badge = this.add
        .circle(x + 20, y - 20, 10, 0x0b1220, 1)
        .setStrokeStyle(1, color, 0.9)
        .setDepth(6);

      const garrison = this.add
        .text(x + 20, y - 20, String(district.garrison), {
          fontFamily: FONT_FAMILY,
          fontSize: '10px',
          color: '#ffffff',
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setDepth(7);

      const name = this.add
        .text(x, y + NODE_RADIUS + 6, this.shortName(district), {
          fontFamily: FONT_FAMILY,
          fontSize: '9px',
          color: '#94a3b8',
          align: 'center',
          wordWrap: { width: 130 },
        })
        .setOrigin(0.5, 0)
        .setDepth(6);

      const hit = this.add
        .circle(x, y, NODE_GLOW_RADIUS, 0xffffff, 0)
        .setDepth(8)
        .setInteractive({ useHandCursor: true });

      hit.on('pointerover', () => {
        if (this.selectedId !== district.id) {
          glow.setFillStyle(color, 0.3);
          core.setStrokeStyle(3, color, 1);
        }
      });

      hit.on('pointerout', () => {
        if (this.selectedId !== district.id) {
          glow.setFillStyle(color, 0.12);
          core.setStrokeStyle(2, color, 0.95);
        }
      });

      hit.on('pointerdown', () => this.selectDistrict(district.id));

      this.districtViews.push({
        district,
        color,
        glow,
        core,
        innerRing,
        badge,
        name,
        garrison,
      });
    }
  }

  private selectDistrict(id: string): void {
    const district = this.districtsById.get(id);
    const position = this.positions.get(id);

    if (!district || !position) {
      return;
    }

    this.selectedId = id;
    const faction = this.getFaction(district.owner);
    const color = toColor(faction.color);

    for (const view of this.districtViews) {
      const selected = view.district.id === id;
      view.glow.setFillStyle(view.color, selected ? 0.35 : 0.12);
      view.core.setStrokeStyle(selected ? 3 : 2, view.color, selected ? 1 : 0.95);
      view.name.setColor(selected ? '#e2e8f0' : '#94a3b8');
    }

    this.drawRoutes(id);

    this.tweens.killTweensOf(this.selectionRing);
    this.selectionRing
      .setPosition(position.x, position.y)
      .setStrokeStyle(2, color, 0.95)
      .setAlpha(1)
      .setScale(1)
      .setVisible(true);

    this.tweens.add({
      targets: this.selectionRing,
      scale: 1.15,
      alpha: 0.35,
      duration: 700,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    this.updatePanel(district);
  }

  private createPanel(): void {
    const bg = this.add.graphics().setDepth(20);

    bg.fillStyle(0x07101d, 0.94);
    bg.fillRoundedRect(
      PANEL_X,
      PANEL_TOP,
      PANEL_WIDTH,
      PANEL_BOTTOM - PANEL_TOP,
      10,
    );
    bg.lineStyle(1, 0x22d3ee, 0.22);
    bg.strokeRoundedRect(
      PANEL_X,
      PANEL_TOP,
      PANEL_WIDTH,
      PANEL_BOTTOM - PANEL_TOP,
      10,
    );
    bg.lineStyle(2, 0x22d3ee, 0.55);
    bg.lineBetween(PANEL_X + 18, PANEL_TOP + 4, PANEL_X + PANEL_WIDTH - 18, PANEL_TOP + 4);

    const x = PANEL_X + 18;
    const contentWidth = PANEL_WIDTH - 36;

    this.add
      .text(x, PANEL_TOP + 14, 'DETALLE DEL DISTRITO', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#64748b',
      })
      .setDepth(21);

    this.panelName = this.add
      .text(x, PANEL_TOP + 32, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '16px',
        color: '#e2e8f0',
        fontStyle: 'bold',
        wordWrap: { width: contentWidth },
      })
      .setDepth(21);

    const chipY = PANEL_TOP + 80;
    this.panelOwnerChip = this.add
      .rectangle(x, chipY, contentWidth, 24, 0x22d3ee, 0.14)
      .setOrigin(0, 0.5)
      .setStrokeStyle(1, 0x22d3ee, 0.7)
      .setDepth(21);
    this.panelOwner = this.add
      .text(x + 10, chipY, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: '#22d3ee',
      })
      .setOrigin(0, 0.5)
      .setDepth(22);

    const statTop = PANEL_TOP + 106;
    const rowGap = 27;
    const valueX = x + 100;

    this.createStatLabel(x, statTop, 'TROPAS');
    this.panelTroops = this.createStatValue(valueX, statTop);

    this.createStatLabel(x, statTop + rowGap, 'FORTALEZA');
    this.panelFort = this.createStatValue(valueX, statTop + rowGap);

    this.createStatLabel(x, statTop + rowGap * 2, 'INGRESOS');
    this.panelIncome = this.createStatValue(valueX, statTop + rowGap * 2);

    this.createStatLabel(x, statTop + rowGap * 3, 'BONUS');
    this.panelBonus = this.createStatValue(valueX, statTop + rowGap * 3);

    this.createStatLabel(x, statTop + rowGap * 4, 'AMENAZA');
    for (let index = 0; index < 5; index += 1) {
      this.threatPips.push(
        this.add
          .rectangle(valueX + index * 21, statTop + rowGap * 4, 16, 7, 0x1e293b)
          .setOrigin(0, 0.5)
          .setDepth(22),
      );
    }
    this.panelThreatValue = this.add
      .text(valueX + 5 * 21 + 8, statTop + rowGap * 4, '0/5', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: '#e2e8f0',
      })
      .setOrigin(0, 0.5)
      .setDepth(22);

    this.createStatLabel(x, statTop + rowGap * 5, 'CONEXIONES');
    this.panelConnections = this.add
      .text(valueX, statTop + rowGap * 5, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: '#e2e8f0',
        wordWrap: { width: contentWidth - 100 },
      })
      .setOrigin(0, 0.5)
      .setDepth(22);

    // Bloque del comandante.
    const commanderY = statTop + rowGap * 6 + 12;
    this.add
      .rectangle(x, commanderY, contentWidth, 1, 0x1e293b, 1)
      .setOrigin(0, 0.5)
      .setDepth(21);
    this.add
      .text(x, commanderY + 10, 'COMANDANTE', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        color: '#64748b',
      })
      .setDepth(21);

    this.panelCommanderName = this.add
      .text(x, commanderY + 26, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: '#e2e8f0',
        fontStyle: 'bold',
      })
      .setDepth(21);

    this.panelCommanderDetail = this.add
      .text(x, commanderY + 44, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#94a3b8',
        wordWrap: { width: contentWidth },
      })
      .setDepth(21);

    // Bloque del bonus de facción.
    const bonusY = commanderY + 78;
    this.add
      .rectangle(x, bonusY, contentWidth, 1, 0x1e293b, 1)
      .setOrigin(0, 0.5)
      .setDepth(21);
    this.add
      .text(x, bonusY + 10, 'BONUS DE FACCIÓN', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        color: '#64748b',
      })
      .setDepth(21);

    this.panelFactionBonus = this.add
      .text(x, bonusY + 26, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#94a3b8',
        wordWrap: { width: contentWidth },
      })
      .setDepth(21);

    const buttonX = PANEL_X + PANEL_WIDTH / 2;
    this.createButton(
      buttonX,
      540,
      contentWidth,
      26,
      'REFORZAR',
      0x22d3ee,
      false,
      () => this.reinforceSelected(),
    );
    this.createButton(
      buttonX,
      572,
      contentWidth,
      26,
      'INCURSIONAR',
      0xff2bd6,
      true,
      () => this.incursionSelected(),
    );
    this.turnButton = this.createButton(
      buttonX,
      604,
      contentWidth,
      26,
      'FIN DE TURNO',
      0xfbbf24,
      false,
      () => {
        void this.endTurn();
      },
    );
    this.createButton(
      buttonX,
      636,
      contentWidth,
      26,
      'REINICIAR CAMPAÑA',
      0xf87171,
      false,
      () => this.restartCampaign(),
    );

    this.panelHint = this.add
      .text(buttonX, 656, 'Selecciona un distrito del mapa.', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        color: '#64748b',
        align: 'center',
        wordWrap: { width: contentWidth },
      })
      .setOrigin(0.5)
      .setDepth(21);
  }

  private createFooter(): void {
    // Informe del turno rival (AWS o respaldo local).
    this.intelText = this.add
      .text(24, 658, 'SIN INFORMES DEL TURNO RIVAL.', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        color: '#475569',
        wordWrap: { width: 860 },
      })
      .setDepth(10);

    this.add
      .text(
        24,
        696,
        'CLIC: SELECCIONAR · REFORZAR: +1 GUARNICIÓN · INCURSIONAR: DESPLIEGUE · FIN DE TURNO: IA RIVAL · REINICIAR: CAMPAÑA NUEVA',
        {
          fontFamily: FONT_FAMILY,
          fontSize: '9px',
          color: '#475569',
        },
      )
      .setDepth(10);
  }

  private updatePanel(district: District): void {
    const faction = this.getFaction(district.owner);
    const color = toColor(faction.color);
    const threat = this.getThreatLevel(district);

    this.panelName.setText(district.name);
    this.panelOwnerChip
      .setFillStyle(color, 0.14)
      .setStrokeStyle(1, color, 0.75);
    this.panelOwner.setText(faction.name).setColor(faction.color);

    this.panelTroops.setText(String(district.garrison));
    this.panelFort.setText(`${district.fortificationLevel}/3`);
    this.panelIncome.setText(`${district.income} ¢`);
    this.panelBonus.setText(
      `${district.bonusType} +${Math.round(district.bonusValue * 100)}%`,
    );

    this.threatPips.forEach((pip, index) => {
      const filled = index < threat;
      pip.setFillStyle(filled ? this.threatColor(threat) : 0x1e293b, 1);
    });
    this.panelThreatValue.setText(`${threat}/5`);

    this.panelConnections.setText(
      district.neighbors
        .map((neighborId) => this.shortCodeById(neighborId))
        .join(' · ') || '—',
    );

    this.panelCommanderName.setText(district.commander.name);
    this.panelCommanderDetail.setText(
      `${district.commander.archetype} · ${district.commander.hp} HP · ${district.commander.weaponId}`,
    );

    this.panelFactionBonus.setText(faction.bonus || 'Sin bonificación registrada.');
    this.panelHint
      .setText('Habilidad táctica disponible en este sector.')
      .setColor('#64748b');
  }

  private reinforceSelected(): void {
    const district = this.selectedId
      ? this.districtsById.get(this.selectedId)
      : undefined;

    if (!district) {
      return;
    }

    if (!this.getFaction(district.owner).isPlayer) {
      this.panelHint
        .setText('Solo puedes reforzar distritos bajo tu control.')
        .setColor('#f59e0b');
      return;
    }

    if (this.reinforcementPoints <= 0) {
      this.panelHint
        .setText('Sin puntos de acción este turno.')
        .setColor('#f59e0b');
      return;
    }

    this.reinforcementPoints -= 1;
    this.updatePointsDisplay();

    district.garrison += 1;
    this.lastAction = `refuerzo ${this.shortCode(district)}`;

    const view = this.districtViews.find(
      (entry) => entry.district.id === district.id,
    );
    view?.garrison.setText(String(district.garrison));

    this.updatePanel(district);
    this.panelHint
      .setText(
        `Guarnición reforzada (+1 tropa) · ${this.reinforcementPoints} puntos restantes.`,
      )
      .setColor('#34d399');
  }

  private incursionSelected(): void {
    const district = this.selectedId
      ? this.districtsById.get(this.selectedId)
      : undefined;

    if (!district) {
      return;
    }

    if (this.getFaction(district.owner).isPlayer) {
      this.panelHint
        .setText('Elige un distrito rival para incursionar.')
        .setColor('#f59e0b');
      return;
    }

    this.panelHint
      .setText(`Desplegando escuadrón en ${this.shortCode(district)}...`)
      .setColor('#22d3ee');

    const payload: IncursionData = {
      districtId: district.id,
      districtName: district.name,
      enemyTroops: district.garrison,
      faction: district.owner,
      returnScene: 'StrategyScene',
    };

    this.time.delayedCall(180, () => {
      this.scene.start('StreetActionScene', payload);
    });
  }

  private updatePointsDisplay(): void {
    if (!this.pointsText) {
      return;
    }

    this.pointsText
      .setText(`PUNTOS DE ACCIÓN ${this.reinforcementPoints}`)
      .setColor(this.reinforcementPoints > 0 ? '#fbbf24' : '#64748b');
  }

  /** Aplica el desenlace de la última incursión al mapa. */
  private applyIncursionResult(): void {
    const result = this.incursionResult;
    this.incursionResult = undefined;

    if (!result) {
      return;
    }

    const district = this.districtsById.get(result.districtId);
    if (!district) {
      return;
    }

    if (result.conquered) {
      const playerFaction = this.mapData.factions.find(
        (faction) => faction.isPlayer,
      );

      if (playerFaction) {
        district.owner = playerFaction.id;
      }
      district.garrison = CONQUERED_GARRISON;

      this.refreshDistrictVisuals(district);
      this.selectDistrict(district.id);
      this.showBanner(
        `DISTRITO CONQUISTADO · ${this.shortCode(district)}`,
        '#34d399',
      );
    } else {
      district.garrison = Math.max(1, district.garrison - 1);

      this.refreshDistrictVisuals(district);
      if (this.selectedId === district.id) {
        this.selectDistrict(district.id);
      }
      this.showBanner(
        `INCURSIÓN FALLIDA · ${this.shortCode(district)}`,
        '#f87171',
      );
    }

    this.lastAction = `incursión ${this.shortCode(district)} ${
      result.conquered ? 'victoriosa' : 'fallida'
    }`;
  }

  /** Restaura distritos, puntos y escuadrón al estado inicial del JSON. */
  private restartCampaign(): void {
    const initialById = new Map(
      this.initialDistricts.map((district) => [district.id, district]),
    );

    for (const district of this.mapData.districts) {
      const source = initialById.get(district.id);

      if (!source) {
        continue;
      }

      district.owner = source.owner;
      district.garrison = source.garrison;
      district.fortificationLevel = source.fortificationLevel;
    }

    for (const view of this.districtViews) {
      this.refreshDistrictVisuals(view.district);
    }

    this.reinforcementPoints = REINFORCEMENT_POINTS_PER_TURN;
    this.updatePointsDisplay();
    this.lastAction = 'reinicio de campaña';
    this.incursionResult = undefined;

    // El escuadrón vuelve a nacer con HP, escudo y munición completos.
    this.registry.remove(SQUAD_SNAPSHOT_KEY);

    const initial =
      this.mapData.districts.find((district) =>
        this.getFaction(district.owner).isPlayer,
      ) ?? this.mapData.districts[0];

    if (initial) {
      this.selectDistrict(initial.id);
    }

    this.intelText
      .setText('SIN INFORMES DEL TURNO RIVAL.')
      .setColor('#475569');
    this.showBanner('CAMPAÑA REINICIADA', '#22d3ee');
    this.panelHint
      .setText('Distritos, puntos y escuadrón restaurados.')
      .setColor('#34d399');
  }

  /** Repinta un nodo tras cambiar de dueño o de guarnición. */
  private refreshDistrictVisuals(district: District): void {
    const view = this.districtViews.find(
      (entry) => entry.district.id === district.id,
    );

    if (!view) {
      return;
    }

    const color = toColor(this.getFaction(district.owner).color);
    const selected = this.selectedId === district.id;

    view.color = color;
    view.glow.setFillStyle(color, selected ? 0.35 : 0.12);
    view.core.setStrokeStyle(selected ? 3 : 2, color, selected ? 1 : 0.95);
    view.innerRing.setStrokeStyle(1, color, 0.4);
    view.badge.setStrokeStyle(1, color, 0.9);
    view.garrison.setText(String(district.garrison));

    this.drawRoutes(this.selectedId ?? undefined);
  }

  private showBanner(message: string, color: string): void {
    const banner = this.add
      .text(480, 116, message, {
        fontFamily: FONT_FAMILY,
        fontSize: '17px',
        color,
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(50)
      .setShadow(0, 0, color, 10, true, true);

    this.tweens.add({
      targets: banner,
      alpha: 0,
      y: 100,
      delay: 2200,
      duration: 600,
      ease: 'Cubic.easeIn',
      onComplete: () => banner.destroy(),
    });
  }

  /** Procesa el turno rival y refresca el mapa y los puntos de acción. */
  private async endTurn(): Promise<void> {
    if (this.factionTurnPending) {
      return;
    }

    this.factionTurnPending = true;
    this.turnButton.label.setText('PROCESANDO...');
    this.panelHint
      .setText('Consultando a las facciones rivales...')
      .setColor('#fbbf24');

    try {
      const result = await processFactionTurn(
        this.mapData.districts,
        this.lastAction,
      );

      this.applyDistrictUpdates(result.districts);
      this.reinforcementPoints = REINFORCEMENT_POINTS_PER_TURN;
      this.updatePointsDisplay();
      this.setIntel(result.intelMessage, result.source);
      this.panelHint
        .setText('Turno rival completado · puntos restaurados.')
        .setColor('#34d399');
    } catch {
      this.panelHint
        .setText('No se pudo procesar el turno rival.')
        .setColor('#f87171');
    } finally {
      this.factionTurnPending = false;
      this.turnButton.label.setText('FIN DE TURNO');
    }
  }

  /** Sincroniza el estado del mundo con AWS al entrar al mapa. */
  private async syncWorldState(): Promise<void> {
    const result = await fetchWorldState(this.mapData.districts);

    if (result.source !== 'AWS') {
      // El respaldo local equivale al estado ya cargado desde JSON.
      return;
    }

    this.applyDistrictUpdates(result.districts);
    this.setIntel(result.intelMessage, result.source);
  }

  /** Aplica los distritos devueltos por el servicio conservando identidad. */
  private applyDistrictUpdates(districts: District[]): void {
    for (const updated of districts) {
      const current = this.districtsById.get(updated.id);
      if (!current) {
        continue;
      }

      current.owner = updated.owner;
      current.garrison = Math.max(0, Math.round(updated.garrison));

      if (typeof updated.fortificationLevel === 'number') {
        current.fortificationLevel = updated.fortificationLevel;
      }

      this.refreshDistrictVisuals(current);
    }

    const selected = this.selectedId
      ? this.districtsById.get(this.selectedId)
      : undefined;

    if (selected) {
      this.updatePanel(selected);
    }
  }

  /** Muestra el origen (AWS o local) y el resumen del turno rival. */
  private setIntel(message: string, source: WorldStateSource): void {
    const tag = source === 'AWS' ? 'AWS' : 'LOCAL FALLBACK';

    this.intelText
      .setText(`[${tag}] ${message}`)
      .setColor(source === 'AWS' ? '#34d399' : '#fbbf24');
  }

  private createButton(
    x: number,
    y: number,
    width: number,
    height: number,
    label: string,
    color: number,
    filled: boolean,
    onClick: () => void,
  ): ActionButton {
    const background = this.add
      .rectangle(x, y, width, height, filled ? color : 0x0b1220, filled ? 0.2 : 1)
      .setStrokeStyle(1, color, 0.9)
      .setDepth(21)
      .setInteractive({ useHandCursor: true });

    const text = this.add
      .text(x, y, label, {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: filled ? '#fdf2ff' : '#e2e8f0',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(22);

    background.on('pointerover', () => {
      background.setFillStyle(color, filled ? 0.35 : 0.14);
    });
    background.on('pointerout', () => {
      background.setFillStyle(filled ? color : 0x0b1220, filled ? 0.2 : 1);
    });
    background.on('pointerdown', onClick);

    return { background, label: text };
  }

  private createStatLabel(
    x: number,
    y: number,
    label: string,
  ): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, label, {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#64748b',
      })
      .setOrigin(0, 0.5)
      .setDepth(21);
  }

  private createStatValue(x: number, y: number): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, '—', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#e2e8f0',
      })
      .setOrigin(0, 0.5)
      .setDepth(22);
  }

  /** Amenaza combinada de guarnición, fortaleza y vecinos hostiles (1-5). */
  private getThreatLevel(district: District): number {
    const hostileNeighbors = district.neighbors.filter((neighborId) => {
      const neighbor = this.districtsById.get(neighborId);
      return neighbor !== undefined && neighbor.owner !== district.owner;
    }).length;

    const score =
      district.garrison +
      district.fortificationLevel * 2 +
      hostileNeighbors * 2;

    return Phaser.Math.Clamp(Math.ceil(score / 5), 1, 5);
  }

  private threatColor(level: number): number {
    if (level >= 5) {
      return 0xef4444;
    }
    if (level >= 3) {
      return 0xf59e0b;
    }
    return 0x22c55e;
  }

  private getFaction(id: string): Faction {
    return (
      this.factionsById.get(id) ?? {
        id,
        name: id,
        color: PLAYER_FALLBACK_COLOR,
        isPlayer: false,
        bonus: '',
      }
    );
  }

  private shortCode(district: District): string {
    const match = /^d(\d+)_/i.exec(district.id);
    return match ? `D${match[1]}` : district.id.slice(0, 3).toUpperCase();
  }

  private shortCodeById(id: string): string {
    const district = this.districtsById.get(id);
    return district ? this.shortCode(district) : id.slice(0, 3).toUpperCase();
  }

  private shortName(district: District): string {
    const parts = district.name.split(':');
    return (parts.length > 1 ? parts.slice(1).join(':') : district.name).trim();
  }
}
