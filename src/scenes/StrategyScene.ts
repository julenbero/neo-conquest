import Phaser from 'phaser';
import districtsData from '../data/districts.json';
import {
  fetchWorldState,
  processFactionTurn,
  publishConquest,
} from '../services/awsService';
import {
  CAMPAIGN_SAVE_KEY,
  SQUAD_SNAPSHOT_KEY,
  type CampaignSave,
  type District,
  type Faction,
  type IncursionData,
  type IncursionResult,
  type StrategyMapData,
} from '../types/strategy';
import { preloadExternalSprites } from '../systems/TextureGenerator';
import { soundEffects } from '../systems/SoundEffectSystem';
import {
  RewardModal,
  generateConquestRewards,
} from '../ui/RewardModal';

/** Marco exterior del teatro de operaciones. */
const MAP_FRAME = { x: 40, y: 96, width: 832, height: 524 };

/** Diseño fijo de referencia que la cámara escala para llenar el viewport. */
const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 720;

/** Límites donde se recortan los territorios (interior del marco). */
const MAP_BOUNDS = { left: 48, top: 104, right: 864, bottom: 612 };

/** Zona donde se proyectan los centros de los distritos. */
const MAP_AREA = { left: 150, right: 780, top: 180, bottom: 560 };

/** Columna lateral de paneles. */
const RAIL_X = 892;
const RAIL_WIDTH = 364;
const DETAIL_PANEL = { y: 96, height: 412 };
const ACTIONS_PANEL = { y: 520, height: 152 };

const FONT_FAMILY = 'monospace';
const PLAYER_FALLBACK_COLOR = '#94a3b8';

/** Puntos de acción que se reparten al entrar al mapa (un turno). */
const REINFORCEMENT_POINTS_PER_TURN = 3;

/**
 * Coste explícito de una incursión estratégica:
 * base + fortaleza × coste por nivel + amenaza × coste por nivel.
 */
const INCURSION_BASE_COST = 50;
const INCURSION_FORTIFICATION_COST = 15;
const INCURSION_THREAT_COST = 10;

/** Umbral de bancarrota: por debajo del coste base no se financia nada. */
const MIN_OPERATION_COST = INCURSION_BASE_COST;

const AUDIO_MUTED_KEY = 'ndc-audio-muted';
const CREDITS_REGISTRY_KEY = 'ndc-campaign-credits';
const LOOT_REGISTRY_KEY = 'ndc-pickup-credits';
const LOOT_TRANSFERRED_REGISTRY_KEY = 'ndc-loot-transferred';

/** Guarnición inicial al conquistar un distrito. */
const CONQUERED_GARRISON = 4;

/** Retícula de calles/manzanas dibujada dentro de cada territorio. */
const CITY_STEP = 26;

/** Desglose auditado de los ingresos de un ciclo de TURN CYCLE. */
interface TurnIncomeBreakdown {
  districtsIncome: number;
  bonuses: number;
  factionBaseIncome: number;
  total: number;
}

interface DistrictView {
  district: District;
  color: number;
  points: Phaser.Math.Vector2[];
  polygon: Phaser.Geom.Polygon;
  center: Phaser.Math.Vector2;
  territory: Phaser.GameObjects.Graphics;
  outline: Phaser.GameObjects.Graphics;
  illustration: Phaser.GameObjects.Image;
  illustrationGlow: Phaser.GameObjects.Graphics;
  illustrationWash: Phaser.GameObjects.Graphics;
  illustrationBaseScale: number;
  troops: Phaser.GameObjects.Text;
  name: Phaser.GameObjects.Text;
  hovered: boolean;
}

interface ActionButton {
  background: Phaser.GameObjects.Rectangle;
  label: Phaser.GameObjects.Text;
}

function toColor(cssColor: string): number {
  return Phaser.Display.Color.HexStringToColor(cssColor).color;
}

function toCss(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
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

/** Hash estable para que la irregularidad de los territorios no cambie. */
function hashString(value: string): number {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

function polygonArea(points: Phaser.Math.Vector2[]): number {
  let area = 0;

  for (let index = 0; index < points.length; index += 1) {
    const current = points[index]!;
    const next = points[(index + 1) % points.length]!;
    area += current.x * next.y - next.x * current.y;
  }

  return area / 2;
}

/** Recorta un polígono convexo por el semiplano `nx*x + ny*y <= c`. */
function clipHalfPlane(
  points: Phaser.Math.Vector2[],
  nx: number,
  ny: number,
  c: number,
): Phaser.Math.Vector2[] {
  if (points.length === 0) {
    return [];
  }

  const result: Phaser.Math.Vector2[] = [];
  const inside = (point: Phaser.Math.Vector2): boolean =>
    nx * point.x + ny * point.y <= c + 1e-6;

  for (let index = 0; index < points.length; index += 1) {
    const current = points[index]!;
    const next = points[(index + 1) % points.length]!;
    const currentInside = inside(current);
    const nextInside = inside(next);

    if (currentInside) {
      result.push(current);
    }

    if (currentInside !== nextInside) {
      const dx = next.x - current.x;
      const dy = next.y - current.y;
      const denominator = nx * dx + ny * dy;

      if (Math.abs(denominator) > 1e-9) {
        const t = (c - nx * current.x - ny * current.y) / denominator;
        result.push(
          new Phaser.Math.Vector2(current.x + dx * t, current.y + dy * t),
        );
      }
    }
  }

  return result;
}

/**
 * Celda de Voronoi del distrito recortada al marco del mapa: así los
 * territorios encajan entre sí como un tablero tipo Risk.
 */
function computeVoronoiCell(
  site: Phaser.Math.Vector2,
  sites: Phaser.Math.Vector2[],
  bounds: { left: number; top: number; right: number; bottom: number },
): Phaser.Math.Vector2[] {
  let cell: Phaser.Math.Vector2[] = [
    new Phaser.Math.Vector2(bounds.left, bounds.top),
    new Phaser.Math.Vector2(bounds.right, bounds.top),
    new Phaser.Math.Vector2(bounds.right, bounds.bottom),
    new Phaser.Math.Vector2(bounds.left, bounds.bottom),
  ];

  for (const other of sites) {
    if (other.x === site.x && other.y === site.y) {
      continue;
    }

    const nx = 2 * (other.x - site.x);
    const ny = 2 * (other.y - site.y);
    const c =
      other.x * other.x +
      other.y * other.y -
      site.x * site.x -
      site.y * site.y;

    cell = clipHalfPlane(cell, nx, ny, c);

    if (cell.length < 3) {
      break;
    }
  }

  return cell;
}

/**
 * Encoge la celda hacia su centro con una pequeña variación por vértice:
 * crea la sensación de territorios irregulares con juntas oscuras.
 */
function buildTerritoryPolygon(
  cell: Phaser.Math.Vector2[],
  districtId: string,
): Phaser.Math.Vector2[] {
  if (cell.length < 3) {
    return cell;
  }

  let centerX = 0;
  let centerY = 0;

  for (const point of cell) {
    centerX += point.x;
    centerY += point.y;
  }

  centerX /= cell.length;
  centerY /= cell.length;

  const hash = hashString(districtId);
  const points = cell.map((point, index) => {
    const wobble = ((hash >>> ((index * 3) % 24)) & 0x7) / 7;
    const factor = 0.93 + wobble * 0.035;
    return new Phaser.Math.Vector2(
      centerX + (point.x - centerX) * factor,
      centerY + (point.y - centerY) * factor,
    );
  });

  if (polygonArea(points) < 0) {
    points.reverse();
  }

  return points;
}

/** Recorta un segmento contra un polígono convexo en sentido antihorario. */
function clipSegmentToPolygon(
  points: Phaser.Math.Vector2[],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): [number, number, number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;

  for (let index = 0; index < points.length; index += 1) {
    const a = points[index]!;
    const b = points[(index + 1) % points.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const numerator = ex * (y1 - a.y) - ey * (x1 - a.x);
    const denominator = ex * dy - ey * dx;

    if (Math.abs(denominator) < 1e-9) {
      if (numerator < -1e-6) {
        return null;
      }
      continue;
    }

    const t = -numerator / denominator;

    if (denominator > 0) {
      if (t > t0) {
        t0 = t;
      }
    } else if (t < t1) {
      t1 = t;
    }

    if (t0 > t1) {
      return null;
    }
  }

  return [x1 + dx * t0, y1 + dy * t0, x1 + dx * t1, y1 + dy * t1];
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
 * Mapa estratégico de Neo-Andes Megacity: los distritos se dibujan como
 * territorios irregulares encajados (estilo tablero Risk) con borde neón,
 * ilustraciones isométricas y un HUD táctico de campaña.
 */
export class StrategyScene extends Phaser.Scene {
  private mapData!: StrategyMapData;
  private readonly factionsById = new Map<string, Faction>();
  private readonly districtsById = new Map<string, District>();
  private readonly positions = new Map<string, Phaser.Math.Vector2>();
  private districtViews: DistrictView[] = [];
  private selectionOutline!: Phaser.GameObjects.Graphics;
  private selectedId: string | null = null;

  private panelIllustration!: Phaser.GameObjects.Image;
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
  private troopsText!: Phaser.GameObjects.Text;
  private creditsText!: Phaser.GameObjects.Text;
  private campaignCredits = 5000;
  private transferredLootCredits = 0;
  private bankruptcyActive = false;
  private bankruptcyBack!: Phaser.GameObjects.Rectangle;
  private bankruptcyTitle!: Phaser.GameObjects.Text;
  private bankruptcySummary!: Phaser.GameObjects.Text;
  private bankruptcyRestartButton!: ActionButton;
  private incursionResult?: IncursionResult;
  private initialDistricts: District[] = [];
  private intelText!: Phaser.GameObjects.Text;
  private turnButton!: ActionButton;
  private audioButton: ActionButton | null = null;
  private audioMuted = false;
  private factionTurnPending = false;
  private lastAction = 'inicio de campaña';
  private pendingNewCampaign = false;
  private lastCampaignSignature = '';
  private inventory: string[] = [];
  private rewardModal: RewardModal | null = null;

  private readonly handleResize = (gameSize: Phaser.Structs.Size): void => {
    this.applyResponsiveCamera(gameSize.width, gameSize.height);
  };

  /** Escala y centra el diseño fijo 1280×720 en el viewport actual. */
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

  constructor() {
    super({ key: 'StrategyScene' });
  }

  /** Recibe el desenlace de la incursión al volver de StreetActionScene. */
  init(data?: Partial<IncursionResult> & { newCampaign?: boolean }): void {
    this.pendingNewCampaign = data?.newCampaign === true;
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

  /**
   * Carga los sprites ilustrados externos. Si alguna imagen falta, el loader
   * avisa y `TextureGenerator` dibuja la textura procedural de reserva.
   */
  preload(): void {
    preloadExternalSprites(this);
    this.load.spritesheet(
      'district_illustrations',
      'assets/images/district_illustrations.png',
      { frameWidth: 537, frameHeight: 504 },
    );
    if (!this.textures.exists('rewards')) {
      this.load.spritesheet('rewards', 'assets/images/rewards_grid.png', {
        frameWidth: 448,
        frameHeight: 378,
      });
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
    this.rewardModal?.destroy();
    this.rewardModal = null;
    this.inventory = [];

    for (const faction of this.mapData.factions) {
      this.factionsById.set(faction.id, faction);
    }
    for (const district of this.mapData.districts) {
      this.districtsById.set(district.id, district);
    }

    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize);
    this.applyResponsiveCamera(this.scale.width, this.scale.height);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize);
    });

    soundEffects.startWarMusic(0.5);

    // Copia intacta para poder reiniciar la campaña.
    this.initialDistricts = INITIAL_DISTRICTS;
    const startNewCampaign = this.pendingNewCampaign;
    this.pendingNewCampaign = false;
    const savedCampaign = startNewCampaign ? null : this.loadSavedCampaign();

    if (startNewCampaign) {
      this.resetDistrictsToInitial();
      this.clearSavedCampaign();
      this.registry.remove(CREDITS_REGISTRY_KEY);
      this.registry.remove(LOOT_REGISTRY_KEY);
      this.registry.remove(LOOT_TRANSFERRED_REGISTRY_KEY);
      this.registry.remove(SQUAD_SNAPSHOT_KEY);
    } else if (savedCampaign) {
      this.applySavedCampaign(savedCampaign);
      this.inventory = [...(savedCampaign.inventory ?? [])];
    }

    const savedCredits = this.registry.get(CREDITS_REGISTRY_KEY) as unknown;
    this.campaignCredits =
      savedCampaign !== null
        ? savedCampaign.credits
        : typeof savedCredits === 'number' && Number.isFinite(savedCredits)
          ? Math.max(0, Math.floor(savedCredits))
          : this.mapData.meta.startingCredits;
    const transferredLoot = this.registry.get(LOOT_TRANSFERRED_REGISTRY_KEY) as unknown;
    this.transferredLootCredits =
      typeof transferredLoot === 'number' && Number.isFinite(transferredLoot)
        ? Math.max(0, Math.floor(transferredLoot))
        : 0;

    this.drawBackground();
    this.createHeader();

    this.computeDistrictPositions();
    this.createTerritories();

    this.selectionOutline = this.add
      .graphics()
      .setDepth(6)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setVisible(false);

    this.createPanel();
    this.createActionsPanel();
    this.createLegend();
    this.createFooter();
    this.createBankruptcyPanel();

    const initial =
      this.mapData.districts.find((district) =>
        this.getFaction(district.owner).isPlayer,
      ) ?? this.mapData.districts[0];

    if (initial) {
      this.selectDistrict(initial.id);
    }

    this.reinforcementPoints =
      savedCampaign?.reinforcementPoints ?? REINFORCEMENT_POINTS_PER_TURN;
    this.updatePointsDisplay();
    this.applyIncursionResult();
    this.saveCampaignProgress(true);
    void this.syncWorldState();
  }

  update(): void {
    this.saveCampaignProgress();
  }

  // ---------------------------------------------------------------------
  // Fondo táctico
  // ---------------------------------------------------------------------

  private drawBackground(): void {
    const bg = this.add.graphics().setDepth(0);
    const { width, height } = this.scale;

    bg.fillStyle(0x04070f, 1);
    bg.fillRect(0, 0, width, height);

    // Halo suave detrás de la zona del mapa.
    bg.fillStyle(0x0e7490, 0.06);
    bg.fillCircle(456, 358, 310);

    // Cuadrícula menor.
    bg.lineStyle(1, 0x22d3ee, 0.045);
    for (let x = 0; x <= width; x += 32) {
      bg.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += 32) {
      bg.lineBetween(0, y, width, y);
    }

    // Cuadrícula mayor.
    bg.lineStyle(1, 0x22d3ee, 0.09);
    for (let x = 0; x <= width; x += 160) {
      bg.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += 160) {
      bg.lineBetween(0, y, width, y);
    }

    // Marco del mapa táctico.
    bg.fillStyle(0x050a14, 0.55);
    bg.fillRoundedRect(
      MAP_FRAME.x,
      MAP_FRAME.y,
      MAP_FRAME.width,
      MAP_FRAME.height,
      10,
    );
    bg.lineStyle(1, 0x1e3a4a, 0.95);
    bg.strokeRoundedRect(
      MAP_FRAME.x,
      MAP_FRAME.y,
      MAP_FRAME.width,
      MAP_FRAME.height,
      10,
    );
    bg.lineStyle(1, 0x22d3ee, 0.12);
    bg.strokeRoundedRect(
      MAP_FRAME.x + 4,
      MAP_FRAME.y + 4,
      MAP_FRAME.width - 8,
      MAP_FRAME.height - 8,
      9,
    );

    // Esquinas interiores del mapa.
    bg.lineStyle(2, 0x22d3ee, 0.5);
    const corner = 16;
    const right = MAP_FRAME.x + MAP_FRAME.width;
    const bottom = MAP_FRAME.y + MAP_FRAME.height;
    bg.lineBetween(MAP_FRAME.x, MAP_FRAME.y, MAP_FRAME.x + corner, MAP_FRAME.y);
    bg.lineBetween(MAP_FRAME.x, MAP_FRAME.y, MAP_FRAME.x, MAP_FRAME.y + corner);
    bg.lineBetween(right, MAP_FRAME.y, right - corner, MAP_FRAME.y);
    bg.lineBetween(right, MAP_FRAME.y, right, MAP_FRAME.y + corner);
    bg.lineBetween(MAP_FRAME.x, bottom, MAP_FRAME.x + corner, bottom);
    bg.lineBetween(MAP_FRAME.x, bottom, MAP_FRAME.x, bottom - corner);
    bg.lineBetween(right, bottom, right - corner, bottom);
    bg.lineBetween(right, bottom, right, bottom - corner);

    this.add
      .text(MAP_FRAME.x + 16, MAP_FRAME.y + 12, 'TEATRO DE OPERACIONES', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        letterSpacing: 2,
        color: '#334155',
      })
      .setDepth(1);

    // Esquinas tácticas de la pantalla.
    bg.lineStyle(2, 0x22d3ee, 0.45);
    const screenCorner = 18;
    bg.lineBetween(12, 12, 12 + screenCorner, 12);
    bg.lineBetween(12, 12, 12, 12 + screenCorner);
    bg.lineBetween(1268, 12, 1268 - screenCorner, 12);
    bg.lineBetween(1268, 12, 1268, 12 + screenCorner);
    bg.lineBetween(12, 708, 12 + screenCorner, 708);
    bg.lineBetween(12, 708, 12, 708 - screenCorner);
    bg.lineBetween(1268, 708, 1268 - screenCorner, 708);
    bg.lineBetween(1268, 708, 1268, 708 - screenCorner);
  }

  /** Marco de panel con filo neón y esquinas técnicas. */
  private drawPanelFrame(
    graphics: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    width: number,
    height: number,
    accent: number,
  ): void {
    graphics.fillStyle(0x07101d, 0.96);
    graphics.fillRoundedRect(x, y, width, height, 10);
    graphics.lineStyle(1, accent, 0.24);
    graphics.strokeRoundedRect(x, y, width, height, 10);
    graphics.lineStyle(1, accent, 0.08);
    graphics.strokeRoundedRect(x + 3, y + 3, width - 6, height - 6, 8);
    graphics.lineStyle(2, accent, 0.65);
    graphics.lineBetween(x + 16, y + 4, x + width - 16, y + 4);

    const tick = 10;
    graphics.lineStyle(2, accent, 0.5);
    graphics.lineBetween(x, y, x + tick, y);
    graphics.lineBetween(x, y, x, y + tick);
    graphics.lineBetween(x + width, y, x + width - tick, y);
    graphics.lineBetween(x + width, y, x + width, y + tick);
    graphics.lineBetween(x, y + height, x + tick, y + height);
    graphics.lineBetween(x, y + height, x, y + height - tick);
    graphics.lineBetween(x + width, y + height, x + width - tick, y + height);
    graphics.lineBetween(x + width, y + height, x + width, y + height - tick);
  }

  // ---------------------------------------------------------------------
  // Barra superior
  // ---------------------------------------------------------------------

  private createHeader(): void {
    const frame = this.add.graphics().setDepth(10);
    this.drawPanelFrame(frame, 24, 12, 1232, 68, 0x22d3ee);

    this.add
      .text(40, 20, 'NEO-DISTRICT CONQUEST', {
        fontFamily: FONT_FAMILY,
        fontSize: '18px',
        color: '#22d3ee',
        fontStyle: 'bold',
      })
      .setShadow(0, 0, '#22d3ee', 8, true, true)
      .setDepth(11);

    this.add
      .text(
        40,
        44,
        `MAPA ESTRATÉGICO // ${this.mapData.meta.cityName.toUpperCase()}`,
        {
          fontFamily: FONT_FAMILY,
          fontSize: '9px',
          letterSpacing: 1,
          color: '#64748b',
        },
      )
      .setDepth(11);

    // Botón de ciclo de turno.
    this.turnButton = this.createButton(
      438,
      46,
      168,
      32,
      'TURN CYCLE',
      0xfbbf24,
      true,
      () => {
        void this.endTurn();
      },
      '12px',
    );

    // Recursos, puntos y tropas desplegadas.
    this.creditsText = this.createHeaderStat(548, 26, 'CRÉDITOS', '#e2e8f0');
    this.updateCreditsDisplay();
    this.pointsText = this.createHeaderStat(676, 26, 'PUNTOS', '#fbbf24');
    this.troopsText = this.createHeaderStat(788, 26, 'TROPAS', '#7dd3fc');

    this.audioMuted = this.loadAudioMuted();
    soundEffects.setMuted(this.audioMuted);
    this.audioButton = this.createButton(
      1158,
      29,
      164,
      24,
      this.audioMuted ? 'SFX OFF' : 'SFX ON',
      0x22d3ee,
      false,
      () => this.toggleAudio(),
      '10px',
    );

    this.add
      .text(1240, 60, `${this.mapData.districts.length} SECTORES · ALERTA MÁX ${this.mapData.meta.maxHeatLevel}`, {
        fontFamily: FONT_FAMILY,
        fontSize: '8px',
        letterSpacing: 1,
        color: '#475569',
      })
      .setOrigin(1, 0.5)
      .setDepth(11);
  }

  private createHeaderStat(
    x: number,
    y: number,
    label: string,
    valueColor: string,
  ): Phaser.GameObjects.Text {
    this.add
      .text(x, y, label, {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        letterSpacing: 1.5,
        color: '#64748b',
      })
      .setDepth(11);

    return this.add
      .text(x, y + 14, '—', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        fontStyle: 'bold',
        color: valueColor,
      })
      .setDepth(11);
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
    this.audioButton?.label.setText(this.audioMuted ? 'SFX OFF' : 'SFX ON');
    if (!this.audioMuted) {
      soundEffects.play('uiClick');
    }
  }

  // ---------------------------------------------------------------------
  // Proyección de distritos y rutas
  // ---------------------------------------------------------------------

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

  // ---------------------------------------------------------------------
  // Territorios
  // ---------------------------------------------------------------------

  private createTerritories(): void {
    const sites = this.mapData.districts
      .map((district) => this.positions.get(district.id))
      .filter((position): position is Phaser.Math.Vector2 =>
        position !== undefined,
      );

    for (const district of this.mapData.districts) {
      const center = this.positions.get(district.id);

      if (!center) {
        continue;
      }

      const cell = computeVoronoiCell(center, sites, MAP_BOUNDS);
      const points = buildTerritoryPolygon(cell, district.id);

      if (points.length < 3) {
        continue;
      }

      const faction = this.getFaction(district.owner);
      const color = toColor(faction.color);
      const polygon = new Phaser.Geom.Polygon(
        points.flatMap((point) => [point.x, point.y]),
      );

      const territory = this.add.graphics().setDepth(0);
      const outline = this.add
        .graphics()
        .setDepth(5)
        .setBlendMode(Phaser.BlendModes.ADD);

      const centroidX =
        points.reduce((sum, point) => sum + point.x, 0) / points.length;
      const centroidY =
        points.reduce((sum, point) => sum + point.y, 0) / points.length;
      const bboxWidth = Math.max(...points.map((point) => point.x)) - Math.min(...points.map((point) => point.x));
      const bboxHeight = Math.max(...points.map((point) => point.y)) - Math.min(...points.map((point) => point.y));
      const sectorFrame = Phaser.Math.Clamp(this.getSectorNumber(district) - 1, 0, 14);
      const hasIllustration =
        this.textures.exists('district_illustrations') &&
        this.textures.get('district_illustrations').has(String(sectorFrame));
      const illustrationGlow = this.add.graphics().setDepth(1);
      const illustrationWash = this.add.graphics().setDepth(2);
      const illustration = this.add
        .image(centroidX, centroidY, 'district_illustrations', sectorFrame)
        .setDepth(1)
        .setAlpha(hasIllustration ? 0.5 : 0)
        .setVisible(hasIllustration);
      let illustrationBaseScale = 0;
      if (hasIllustration) {
        const frame = this.textures.get('district_illustrations').get(String(sectorFrame));
        // Cover-fit: la ilustración cubre todo el bounding box del sector;
        // la máscara poligonal recorta lo que sobresale.
        illustrationBaseScale = Math.max(
          (bboxWidth * 1.04) / frame.width,
          (bboxHeight * 1.04) / frame.height,
        );
        illustration.setScale(illustrationBaseScale);

        const insetPoints = points.map((point) => {
          const dx = centroidX - point.x;
          const dy = centroidY - point.y;
          const length = Math.hypot(dx, dy);
          if (length < 0.001) {
            return point;
          }
          const inset = Math.min(3, length * 0.2);
          return new Phaser.Math.Vector2(
            point.x + (dx / length) * inset,
            point.y + (dy / length) * inset,
          );
        });
        const maskGraphics = this.add.graphics().setDepth(1);
        maskGraphics.fillPoints(insetPoints, true);
        illustration.setMask(maskGraphics.createGeometryMask());
        maskGraphics.setVisible(false);
      }

      const troops = this.add
        .text(
          center.x,
          center.y - 6,
          this.formatGarrison(district.garrison),
          {
            fontFamily: FONT_FAMILY,
            fontSize: '15px',
            fontStyle: 'bold',
            color: '#f8fafc',
          },
        )
        .setOrigin(0.5)
        .setDepth(8)
        .setShadow(0, 0, toCss(color), 8, true, true);

      const name = this.add
        .text(center.x, center.y + 12, this.shortName(district), {
          fontFamily: FONT_FAMILY,
          fontSize: '9px',
          color: '#94a3b8',
          align: 'center',
          wordWrap: { width: 130 },
        })
        .setOrigin(0.5, 0)
        .setDepth(8);

      const view: DistrictView = {
        district,
        color,
        points,
        polygon,
        center,
        territory,
        outline,
        illustration,
        illustrationGlow,
        illustrationWash,
        illustrationBaseScale,
        troops,
        name,
        hovered: false,
      };

      territory.setInteractive(polygon, Phaser.Geom.Polygon.Contains);

      territory.on('pointerover', () => {
        if (!view.hovered) {
          soundEffects.play('uiHover');
        }
        view.hovered = true;
        this.paintTerritory(view);
      });

      territory.on('pointerout', () => {
        view.hovered = false;
        this.paintTerritory(view);
      });

      territory.on('pointerdown', () => {
        soundEffects.play('uiClick');
        this.selectDistrict(district.id);
      });

      this.districtViews.push(view);
      this.paintTerritory(view);
    }
  }

  /** Rellena el territorio, dibuja su trama urbana y su borde neón. */
  private paintTerritory(view: DistrictView): void {
    const selected = this.selectedId === view.district.id;
    const graphics = view.territory;
    graphics.clear();

    graphics.fillStyle(0x050a14, 0.55);
    graphics.fillPoints(view.points, true);
    graphics.fillStyle(
      view.color,
      selected ? 0.22 : view.hovered ? 0.17 : 0.12,
    );
    graphics.fillPoints(view.points, true);

    this.drawTerritoryStreets(graphics, view);

    const highlighted = selected || view.hovered;
    view.illustration
      .setAlpha(highlighted ? 0.72 : 0.5)
      .setScale(view.illustrationBaseScale * (highlighted ? 1.04 : 1));
    // Resplandor de facción y lavado oscuro recortados al propio polígono.
    view.illustrationGlow.clear();
    view.illustrationGlow.fillStyle(
      view.color,
      selected ? 0.18 : view.hovered ? 0.12 : 0.05,
    );
    view.illustrationGlow.fillPoints(view.points, true);
    view.illustrationWash.clear();
    view.illustrationWash.fillStyle(0x050a14, highlighted ? 0.12 : 0.28);
    view.illustrationWash.fillPoints(view.points, true);

    const outline = view.outline;
    outline.clear();
    outline.lineStyle(10, view.color, selected ? 0.09 : 0.04);
    outline.strokePoints(view.points, true);
    outline.lineStyle(4, view.color, selected ? 0.24 : 0.13);
    outline.strokePoints(view.points, true);
    outline.lineStyle(1.5, view.color, selected ? 1 : 0.78);
    outline.strokePoints(view.points, true);
  }

  /** Trama sutil de calles y manzanas recortada al polígono. */
  private drawTerritoryStreets(
    graphics: Phaser.GameObjects.Graphics,
    view: DistrictView,
  ): void {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const point of view.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }

    const startX = Math.floor(minX / CITY_STEP) * CITY_STEP;
    const startY = Math.floor(minY / CITY_STEP) * CITY_STEP;

    graphics.lineStyle(1, 0x02040a, 0.5);

    for (let x = startX; x <= maxX; x += CITY_STEP) {
      const segment = clipSegmentToPolygon(
        view.points,
        x,
        minY - CITY_STEP,
        x,
        maxY + CITY_STEP,
      );

      if (segment) {
        graphics.lineBetween(segment[0], segment[1], segment[2], segment[3]);
      }
    }

    for (let y = startY; y <= maxY; y += CITY_STEP) {
      const segment = clipSegmentToPolygon(
        view.points,
        minX - CITY_STEP,
        y,
        maxX + CITY_STEP,
        y,
      );

      if (segment) {
        graphics.lineBetween(segment[0], segment[1], segment[2], segment[3]);
      }
    }

    graphics.fillStyle(view.color, 0.11);

    for (let x = startX; x <= maxX; x += CITY_STEP) {
      for (let y = startY; y <= maxY; y += CITY_STEP) {
        const blockX = x + CITY_STEP / 2;
        const blockY = y + CITY_STEP / 2;

        if (!Phaser.Geom.Polygon.Contains(view.polygon, blockX, blockY)) {
          continue;
        }

        graphics.fillRect(blockX - 5, blockY - 3, 10, 6);
      }
    }
  }

  private selectDistrict(id: string): void {
    const district = this.districtsById.get(id);
    const view = this.districtViews.find((entry) => entry.district.id === id);

    if (!district || !view) {
      return;
    }

    this.selectedId = id;
    const faction = this.getFaction(district.owner);
    const color = toColor(faction.color);

    for (const entry of this.districtViews) {
      const selected = entry.district.id === id;
      entry.name.setColor(selected ? '#e2e8f0' : '#94a3b8');
      this.paintTerritory(entry);
    }

    this.drawSelectionOutline(view, color);
    this.updatePanel(district);
  }

  private drawSelectionOutline(view: DistrictView, color: number): void {
    this.tweens.killTweensOf(this.selectionOutline);
    this.selectionOutline.clear();
    this.selectionOutline.lineStyle(9, color, 0.16);
    this.selectionOutline.strokePoints(view.points, true);
    this.selectionOutline.lineStyle(2, 0xffffff, 0.92);
    this.selectionOutline.strokePoints(view.points, true);
    this.selectionOutline.setAlpha(1).setVisible(true);

    this.tweens.add({
      targets: this.selectionOutline,
      alpha: 0.4,
      duration: 700,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  // ---------------------------------------------------------------------
  // Panel de detalle
  // ---------------------------------------------------------------------

  private createPanel(): void {
    const bg = this.add.graphics().setDepth(20);
    this.drawPanelFrame(
      bg,
      RAIL_X,
      DETAIL_PANEL.y,
      RAIL_WIDTH,
      DETAIL_PANEL.height,
      0x22d3ee,
    );

    const x = RAIL_X + 18;
    const contentWidth = RAIL_WIDTH - 36;

    this.add
      .text(x, DETAIL_PANEL.y + 12, 'DETALLE DEL DISTRITO', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        letterSpacing: 1.5,
        color: '#64748b',
      })
      .setDepth(21);

    this.panelIllustration = this.add
      .image(x + contentWidth / 2, DETAIL_PANEL.y + 24, 'district_illustrations', 0)
      .setOrigin(0.5, 0)
      .setDepth(21);
    if (this.textures.exists('district_illustrations')) {
      this.panelIllustration.setCrop(0, 177, 537, 150);
      this.panelIllustration.setDisplaySize(200, 56);
    } else {
      this.panelIllustration.setVisible(false);
    }

    this.panelName = this.add
      .text(x, DETAIL_PANEL.y + 86, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: '#e2e8f0',
        fontStyle: 'bold',
        wordWrap: { width: contentWidth },
      })
      .setDepth(21);

    const chipY = DETAIL_PANEL.y + 114;
    this.panelOwnerChip = this.add
      .rectangle(x, chipY, contentWidth, 22, 0x22d3ee, 0.14)
      .setOrigin(0, 0.5)
      .setStrokeStyle(1, 0x22d3ee, 0.7)
      .setDepth(21);
    this.panelOwner = this.add
      .text(x + 10, chipY, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#22d3ee',
      })
      .setOrigin(0, 0.5)
      .setDepth(22);

    const statTop = DETAIL_PANEL.y + 142;
    const rowGap = 20;
    const valueX = x + 118;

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
          .rectangle(
            valueX + index * 19,
            statTop + rowGap * 4,
            14,
            6,
            0x1e293b,
          )
          .setOrigin(0, 0.5)
          .setDepth(22),
      );
    }
    this.panelThreatValue = this.add
      .text(valueX + 5 * 19 + 8, statTop + rowGap * 4, '0/5', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#e2e8f0',
      })
      .setOrigin(0, 0.5)
      .setDepth(22);

    this.createStatLabel(x, statTop + rowGap * 5, 'CONEXIONES');
    this.panelConnections = this.add
      .text(valueX, statTop + rowGap * 5, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: '#e2e8f0',
        wordWrap: { width: contentWidth - 118 },
      })
      .setOrigin(0, 0.5)
      .setDepth(22);

    // Bloque del comandante.
    const commanderY = DETAIL_PANEL.y + 260;
    this.add
      .rectangle(x, commanderY, contentWidth, 1, 0x1e293b, 1)
      .setOrigin(0, 0.5)
      .setDepth(21);
    this.add
      .text(x, commanderY + 9, 'COMANDANTE', {
        fontFamily: FONT_FAMILY,
        fontSize: '8px',
        letterSpacing: 1.5,
        color: '#64748b',
      })
      .setDepth(21);

    this.panelCommanderName = this.add
      .text(x, commanderY + 24, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#e2e8f0',
        fontStyle: 'bold',
      })
      .setDepth(21);

    this.panelCommanderDetail = this.add
      .text(x, commanderY + 40, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        color: '#94a3b8',
        wordWrap: { width: contentWidth },
      })
      .setDepth(21);

    // Bloque del bonus de facción.
    const bonusY = DETAIL_PANEL.y + 336;
    this.add
      .rectangle(x, bonusY, contentWidth, 1, 0x1e293b, 1)
      .setOrigin(0, 0.5)
      .setDepth(21);
    this.add
      .text(x, bonusY + 9, 'BONUS DE FACCIÓN', {
        fontFamily: FONT_FAMILY,
        fontSize: '8px',
        letterSpacing: 1.5,
        color: '#64748b',
      })
      .setDepth(21);

    this.panelFactionBonus = this.add
      .text(x, bonusY + 24, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        color: '#94a3b8',
        wordWrap: { width: contentWidth },
      })
      .setDepth(21);

    this.panelHint = this.add
      .text(RAIL_X + RAIL_WIDTH / 2, DETAIL_PANEL.y + 392, 'Selecciona un distrito del mapa.', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        color: '#64748b',
        align: 'center',
        wordWrap: { width: contentWidth },
      })
      .setOrigin(0.5, 0)
      .setDepth(21);
  }

  // ---------------------------------------------------------------------
  // Panel de acciones
  // ---------------------------------------------------------------------

  private createActionsPanel(): void {
    const bg = this.add.graphics().setDepth(20);
    this.drawPanelFrame(
      bg,
      RAIL_X,
      ACTIONS_PANEL.y,
      RAIL_WIDTH,
      ACTIONS_PANEL.height,
      0xff2bd6,
    );

    this.add
      .text(RAIL_X + 18, ACTIONS_PANEL.y + 12, 'ACCIONES TÁCTICAS', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        letterSpacing: 1.5,
        color: '#64748b',
      })
      .setDepth(21);

    this.createButton(
      989,
      566,
      158,
      30,
      'REFORZAR',
      0x22d3ee,
      false,
      () => this.reinforceSelected(),
    );
    this.createButton(
      1159,
      566,
      158,
      30,
      'INCURSIONAR',
      0xff2bd6,
      false,
      () => this.strategicIncursionSelected(),
    );
    this.createButton(
      1074,
      602,
      328,
      26,
      'REINICIAR CAMPAÑA',
      0xf87171,
      false,
      () => this.restartCampaign(),
    );
    this.createButton(
      1074,
      640,
      328,
      36,
      'LAUNCH RAID (ACTION MODE)',
      0xff2bd6,
      true,
      () => this.launchActionRaid(),
      '12px',
    );
  }

  // ---------------------------------------------------------------------
  // Leyenda y pie
  // ---------------------------------------------------------------------

  private createLegend(): void {
    let cursor = 48;

    for (const faction of this.mapData.factions) {
      const color = toColor(faction.color);

      this.add.circle(cursor, 638, 4, color, 1).setDepth(10);
      this.add
        .circle(cursor, 638, 8, color, 0.12)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(10);

      const label = this.add
        .text(cursor + 12, 633, faction.name.toUpperCase(), {
          fontFamily: FONT_FAMILY,
          fontSize: '8px',
          letterSpacing: 1,
          color: faction.isPlayer ? '#e2e8f0' : '#64748b',
        })
        .setDepth(10);

      cursor += label.width + 30;
    }
  }

  private createFooter(): void {
    // Informe del turno rival (AWS o respaldo local).
    this.intelText = this.add
      .text(48, 660, 'SIN INFORMES DEL TURNO RIVAL.', {
        fontFamily: FONT_FAMILY,
        fontSize: '9px',
        color: '#475569',
        wordWrap: { width: 800 },
      })
      .setDepth(10);
  }

  // ---------------------------------------------------------------------
  // Lógica de campaña (sin cambios)
  // ---------------------------------------------------------------------

  private updatePanel(district: District): void {
    const faction = this.getFaction(district.owner);
    const color = toColor(faction.color);
    const threat = this.getThreatLevel(district);

    if (this.textures.exists('district_illustrations')) {
      const frameIndex = Phaser.Math.Clamp(this.getSectorNumber(district) - 1, 0, 14);
      this.panelIllustration.setFrame(frameIndex);
      this.panelIllustration.setCrop(0, 177, 537, 150);
      this.panelIllustration.setDisplaySize(200, 56);
      this.panelIllustration.setVisible(true);
    } else {
      this.panelIllustration.setVisible(false);
    }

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
        .map((neighborId) => {
          const neighbor = this.districtsById.get(neighborId);
          return neighbor ? this.shortName(neighbor) : neighborId;
        })
        .join(' · ') || '—',
    );

    this.panelCommanderName.setText(district.commander.name);
    this.panelCommanderDetail.setText(
      `${district.commander.archetype} · ${district.commander.hp} HP · ${district.commander.weaponId}`,
    );

    this.panelFactionBonus.setText(faction.bonus || 'Sin bonificación registrada.');
    if (!faction.isPlayer) {
      const incursionCost = this.calculateStrategicIncursionCost(district);
      const affordable = this.campaignCredits >= incursionCost;
      this.panelHint
        .setText(
          `Coste INCURSIONAR: ${incursionCost}¢ (base ${INCURSION_BASE_COST}¢ + fortaleza ${district.fortificationLevel * INCURSION_FORTIFICATION_COST}¢ + amenaza ${threat * INCURSION_THREAT_COST}¢)` +
            (affordable ? '' : ' · Fondos insuficientes'),
        )
        .setColor(affordable ? '#fbbf24' : '#f87171');
    } else {
      this.panelHint
        .setText('Habilidad táctica disponible en este sector.')
        .setColor('#64748b');
    }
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
      soundEffects.play('uiError');
      return;
    }

    if (this.reinforcementPoints <= 0) {
      this.panelHint
        .setText('Sin puntos de acción este turno.')
        .setColor('#f59e0b');
      soundEffects.play('uiError');
      return;
    }

    this.reinforcementPoints -= 1;
    district.garrison += 1;
    this.updatePointsDisplay();
    this.lastAction = `refuerzo ${this.shortName(district)}`;

    const view = this.districtViews.find(
      (entry) => entry.district.id === district.id,
    );
    view?.troops.setText(this.formatGarrison(district.garrison));

    this.updatePanel(district);
    this.panelHint
      .setText(
        `Guarnición reforzada (+1 tropa) · ${this.reinforcementPoints} puntos restantes.`,
      )
      .setColor('#34d399');
    soundEffects.play('pickup');
  }

  private updateCreditsDisplay(): void {
    this.campaignCredits = Math.max(0, Math.floor(this.campaignCredits));
    this.registry.set(CREDITS_REGISTRY_KEY, this.campaignCredits);
    this.creditsText?.setText(this.campaignCredits.toLocaleString('es-ES'));
  }

  /** Muestra el botín de una conquista y lo aplica al reclamarlo. */
  private showConquestRewards(district: District): void {
    const rewards = generateConquestRewards({
      fortificationLevel: district.fortificationLevel,
      income: district.income,
    });
    const playerFaction = this.mapData.factions.find(
      (faction) => faction.isPlayer,
    );
    const ownedDistricts = playerFaction
      ? this.mapData.districts.filter(
          (entry) => entry.owner === playerFaction.id,
        ).length
      : 0;
    const unlockedNeighbors = district.neighbors
      .map((neighborId) => this.districtsById.get(neighborId))
      .filter(
        (neighbor): neighbor is District =>
          neighbor !== undefined && neighbor.owner !== playerFaction?.id,
      )
      .map((neighbor) => this.shortName(neighbor));

    this.rewardModal?.destroy();
    this.rewardModal = new RewardModal(this, {
      districtName: this.shortName(district),
      rewards,
      ownedDistricts,
      unlockedNeighbors,
      onClaim: () => {
        let credits = 0;
        for (const reward of rewards) {
          if (reward.credits) {
            credits += reward.credits;
          }
          this.inventory.push(reward.id);
        }
        if (credits > 0) {
          this.campaignCredits += credits;
          this.updateCreditsDisplay();
        }
        this.updatePointsDisplay();
        this.saveCampaignProgress(true);
        this.rewardModal = null;
      },
    });
  }

  /** Lee y valida el progreso persistido en el navegador. */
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
        reinforcementPoints: Phaser.Math.Clamp(
          Math.round(
            typeof parsed.reinforcementPoints === 'number'
              ? parsed.reinforcementPoints
              : REINFORCEMENT_POINTS_PER_TURN,
          ),
          0,
          REINFORCEMENT_POINTS_PER_TURN,
        ),
        districts: parsed.districts.filter(
          (district) =>
            typeof district?.id === 'string' &&
            typeof district?.owner === 'string' &&
            typeof district?.garrison === 'number' &&
            Number.isFinite(district.garrison) &&
            typeof district?.fortificationLevel === 'number' &&
            Number.isFinite(district.fortificationLevel),
        ),
        inventory: Array.isArray(parsed.inventory)
          ? parsed.inventory.filter(
              (item): item is string => typeof item === 'string',
            )
          : [],
        savedAt:
          typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt)
            ? parsed.savedAt
            : 0,
      };
    } catch {
      return null;
    }
  }

  /** Aplica propietario, guarnición y fortaleza de una partida guardada. */
  private applySavedCampaign(save: CampaignSave): void {
    for (const savedDistrict of save.districts) {
      const district = this.districtsById.get(savedDistrict.id);
      if (!district || !this.factionsById.has(savedDistrict.owner)) {
        continue;
      }
      district.owner = savedDistrict.owner;
      district.garrison = Math.max(0, Math.round(savedDistrict.garrison));
      district.fortificationLevel = Phaser.Math.Clamp(
        Math.round(savedDistrict.fortificationLevel),
        1,
        3,
      );
    }
  }

  /** Restaura los valores iniciales del JSON en los distritos cargados. */
  private resetDistrictsToInitial(): void {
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
  }

  private campaignSignature(): string {
    return JSON.stringify({
      credits: Math.max(0, Math.floor(this.campaignCredits)),
      reinforcementPoints: this.reinforcementPoints,
      inventory: [...this.inventory],
      districts: this.mapData.districts.map((district) => ({
        id: district.id,
        owner: district.owner,
        garrison: district.garrison,
        fortificationLevel: district.fortificationLevel,
      })),
    });
  }

  /** Guarda el progreso solo cuando el estado estratégico cambia. */
  private saveCampaignProgress(force = false): void {
    if (!this.mapData?.districts?.length) {
      return;
    }
    const signature = this.campaignSignature();
    if (!force && signature === this.lastCampaignSignature) {
      return;
    }
    this.lastCampaignSignature = signature;
    const save: CampaignSave = {
      version: 1,
      credits: Math.max(0, Math.floor(this.campaignCredits)),
      reinforcementPoints: this.reinforcementPoints,
      inventory: [...this.inventory],
      districts: this.mapData.districts.map((district) => ({
        id: district.id,
        owner: district.owner,
        garrison: district.garrison,
        fortificationLevel: district.fortificationLevel,
      })),
      savedAt: Date.now(),
    };
    try {
      window.localStorage.setItem(CAMPAIGN_SAVE_KEY, JSON.stringify(save));
    } catch {
      // Sin almacenamiento disponible, la campaña sigue en memoria.
    }
  }

  private clearSavedCampaign(): void {
    this.lastCampaignSignature = '';
    try {
      window.localStorage.removeItem(CAMPAIGN_SAVE_KEY);
    } catch {
      // Sin almacenamiento disponible no hay nada que limpiar.
    }
  }

  /**
   * Incursión estratégica automática en el mapa: no abre StreetActionScene.
   * Consume 1 punto de acción, despliega tropas desde el distrito propio
   * más fuerte y resuelve captura/avance/fracaso según fuerzas.
   */
  private strategicIncursionSelected(): void {
    const district = this.selectedId
      ? this.districtsById.get(this.selectedId)
      : undefined;

    if (!district) {
      return;
    }

    if (this.getFaction(district.owner).isPlayer) {
      this.panelHint
        .setText('Selecciona un distrito rival para la incursión estratégica.')
        .setColor('#f59e0b');
      return;
    }

    if (this.reinforcementPoints <= 0) {
      this.panelHint
        .setText('Sin puntos de acción: completa el turno rival para reponerlos.')
        .setColor('#f59e0b');
      return;
    }

    const playerFaction = this.mapData.factions.find((faction) => faction.isPlayer);
    const donor = this.mapData.districts
      .filter((entry) => playerFaction && entry.owner === playerFaction.id)
      .sort((a, b) => b.garrison - a.garrison)[0];
    if (!playerFaction || !donor) {
      this.panelHint.setText('No tienes distritos propios con tropas desplegadas.').setColor('#f59e0b');
      return;
    }

    const threat = this.getThreatLevel(district);
    const deploymentCost = this.calculateStrategicIncursionCost(district);
    if (this.campaignCredits < deploymentCost) {
      this.panelHint
        .setText(
          `Fondos insuficientes para INCURSIONAR: necesitas ${deploymentCost}¢ y tienes ${this.campaignCredits}¢. Completa TURN CYCLE o recoge botín en LAUNCH RAID.`,
        )
        .setColor('#f87171');
      return;
    }

    this.reinforcementPoints -= 1;
    this.campaignCredits -= deploymentCost;

    const playerTroops = this.mapData.districts
      .filter((entry) => entry.owner === playerFaction.id)
      .reduce((sum, entry) => sum + Math.max(0, entry.garrison), 0);
    const attackPower =
      playerTroops * 9 + this.reinforcementPoints * 6 + Phaser.Math.Between(0, 30);
    const defensePower =
      district.garrison * 10 +
      district.fortificationLevel * 16 +
      threat * 8 +
      Math.ceil(district.commander.hp / 30) +
      Phaser.Math.Between(0, 30);

    let outcome: 'capture' | 'partial' | 'failure';
    let enemyLoss = 0;
    let reward = 0;
    if (attackPower >= defensePower + 30) {
      outcome = 'capture';
      reward = Math.round(district.income * 0.35);
    } else if (attackPower >= defensePower) {
      outcome = 'partial';
      enemyLoss = Phaser.Math.Between(2, 4);
      reward = Math.round(district.income * 0.2);
    } else {
      outcome = 'failure';
      enemyLoss = 1;
      reward = 50;
    }

    const playerLosses =
      outcome === 'failure'
        ? Phaser.Math.Between(3, 6)
        : Phaser.Math.Between(1, 3);
    donor.garrison = Math.max(1, donor.garrison - playerLosses);
    this.campaignCredits += reward;

    if (outcome === 'capture') {
      district.owner = playerFaction.id;
      district.garrison = CONQUERED_GARRISON;
    } else {
      district.garrison = Math.max(1, district.garrison - enemyLoss);
      if (outcome === 'partial') {
        district.fortificationLevel = Math.max(1, district.fortificationLevel - 1);
      }
    }

    this.refreshDistrictVisuals(donor);
    this.refreshDistrictVisuals(district);
    this.updatePointsDisplay();
    this.updateCreditsDisplay();
    this.selectDistrict(district.id);

    const net = reward - deploymentCost;
    const summary =
      outcome === 'capture'
        ? `CAPTURA · ${this.shortName(district)} | Poder ${attackPower} vs ${defensePower} | Bajas ${playerLosses} | Coste -${deploymentCost}¢ +${reward}¢ (neto ${net >= 0 ? '+' : ''}${net}¢)`
        : outcome === 'partial'
          ? `AVANCE · ${this.shortName(district)} | Poder ${attackPower} vs ${defensePower} | Enemigo -${enemyLoss} tropas, fortaleza reducida | Bajas ${playerLosses} | Coste -${deploymentCost}¢ +${reward}¢ (neto ${net >= 0 ? '+' : ''}${net}¢)`
          : `FRACASO · ${this.shortName(district)} | Poder ${attackPower} vs ${defensePower} | Enemigo -1 tropa | Bajas ${playerLosses} | Coste -${deploymentCost}¢ Botín +${reward}¢ (neto ${net >= 0 ? '+' : ''}${net}¢)`;
    this.panelHint.setText(summary).setColor(
      outcome === 'capture' ? '#34d399' : outcome === 'partial' ? '#fbbf24' : '#f87171',
    );
    this.showBanner(
      outcome === 'capture'
        ? `DISTRITO CAPTURADO · ${this.shortName(district)}`
        : outcome === 'partial'
          ? `AVANCE ESTRATÉGICO · ${this.shortName(district)}`
          : `INCURSIÓN FALLIDA · ${this.shortName(district)}`,
      outcome === 'capture' ? '#34d399' : outcome === 'partial' ? '#fbbf24' : '#f87171',
    );
    soundEffects.play(
      outcome === 'capture'
        ? 'capture'
        : outcome === 'partial'
          ? 'turnCycle'
          : 'failure',
    );
    this.lastAction = `incursión estratégica ${this.shortName(district)} ${outcome}`;
    if (outcome === 'capture') {
      void publishConquest(this.mapData.districts, district.id);
      this.showConquestRewards(district);
    }
  }

  /** Incursión jugable en tiempo real: único acceso a StreetActionScene. */
  private launchActionRaid(): void {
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
      .setText(`Desplegando escuadrón en ${this.shortName(district)}...`)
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

  /** Refresca puntos de acción y total de tropas desplegadas. */
  private updatePointsDisplay(): void {
    if (!this.pointsText || !this.troopsText) {
      return;
    }

    this.pointsText
      .setText(String(this.reinforcementPoints))
      .setColor(this.reinforcementPoints > 0 ? '#fbbf24' : '#64748b');

    let totalTroops = 0;
    for (const district of this.mapData.districts) {
      totalTroops += Math.max(0, district.garrison);
    }
    this.troopsText.setText(String(totalTroops).padStart(2, '0'));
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

    // Transfiere una sola vez el botín recogido en la raid de acción.
    const lootTotalRaw = this.registry.get(LOOT_REGISTRY_KEY) as unknown;
    const lootTotal =
      typeof lootTotalRaw === 'number' && Number.isFinite(lootTotalRaw)
        ? Math.max(0, Math.floor(lootTotalRaw))
        : 0;
    const lootDelta = Math.max(0, lootTotal - this.transferredLootCredits);
    if (lootDelta > 0) {
      this.campaignCredits += lootDelta;
      this.transferredLootCredits = lootTotal;
      this.registry.set(LOOT_TRANSFERRED_REGISTRY_KEY, lootTotal);
      this.updateCreditsDisplay();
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
        `DISTRITO CONQUISTADO · ${this.shortName(district)}`,
        '#34d399',
      );
    } else {
      district.garrison = Math.max(1, district.garrison - 1);

      this.refreshDistrictVisuals(district);
      if (this.selectedId === district.id) {
        this.selectDistrict(district.id);
      }
      this.showBanner(
        `INCURSIÓN FALLIDA · ${this.shortName(district)}`,
        '#f87171',
      );
    }

    this.lastAction = `incursión ${this.shortName(district)} ${
      result.conquered ? 'victoriosa' : 'fallida'
    }`;

    if (lootDelta > 0) {
      this.panelHint
        .setText(`Botín de raid transferido: +${lootDelta}¢`)
        .setColor('#4ade80');
    }
    if (result.conquered) {
      void publishConquest(this.mapData.districts, district.id);
      this.showConquestRewards(district);
    }
    this.checkBankruptcy();
  }

  /** Restaura distritos, puntos y escuadrón al estado inicial del JSON. */
  private restartCampaign(): void {
    this.hideBankruptcyPanel();
    this.transferredLootCredits = 0;
    this.registry.remove(LOOT_REGISTRY_KEY);
    this.registry.remove(LOOT_TRANSFERRED_REGISTRY_KEY);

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
    this.campaignCredits = this.mapData.meta.startingCredits;
    this.inventory = [];
    this.updateCreditsDisplay();
    this.updatePointsDisplay();
    this.lastAction = 'reinicio de campaña';
    this.incursionResult = undefined;

    // El escuadrón vuelve a nacer con HP, escudo y munición completos.
    this.registry.remove(SQUAD_SNAPSHOT_KEY);
    this.clearSavedCampaign();
    this.lastCampaignSignature = this.campaignSignature();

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

  /** Repinta un territorio tras cambiar de dueño o de guarnición. */
  private refreshDistrictVisuals(district: District): void {
    const view = this.districtViews.find(
      (entry) => entry.district.id === district.id,
    );

    if (!view) {
      return;
    }

    const color = toColor(this.getFaction(district.owner).color);

    view.color = color;
    view.troops
      .setText(this.formatGarrison(district.garrison))
      .setShadow(0, 0, toCss(color), 8, true, true);

    this.paintTerritory(view);
    this.updatePointsDisplay();

    if (this.selectedId === district.id) {
      this.drawSelectionOutline(view, color);
    }

  }

  private showBanner(message: string, color: string): void {
    const banner = this.add
      .text(456, 118, message, {
        fontFamily: FONT_FAMILY,
        fontSize: '16px',
        color,
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(50)
      .setShadow(0, 0, color, 10, true, true);

    this.tweens.add({
      targets: banner,
      alpha: 0,
      y: 102,
      delay: 2200,
      duration: 600,
      ease: 'Cubic.easeIn',
      onComplete: () => banner.destroy(),
    });
  }

  /** Coste explícito de INCURSIONAR según fortaleza y amenaza del objetivo. */
  private calculateStrategicIncursionCost(district: District): number {
    const threat = this.getThreatLevel(district);
    return (
      INCURSION_BASE_COST +
      district.fortificationLevel * INCURSION_FORTIFICATION_COST +
      threat * INCURSION_THREAT_COST
    );
  }

  /**
   * Desglose de ingresos del ciclo. La base de facción es 0: no existe
   * ninguna suma oculta; solo cuentan los ingresos de los distritos
   * propios y la bonificación porcentual de cada uno.
   */
  private calculateTurnIncomeBreakdown(): TurnIncomeBreakdown {
    const playerFaction = this.mapData.factions.find((faction) => faction.isPlayer);
    if (!playerFaction) {
      return { districtsIncome: 0, bonuses: 0, factionBaseIncome: 0, total: 0 };
    }

    let districtsIncome = 0;
    let bonuses = 0;
    for (const district of this.mapData.districts) {
      if (district.owner !== playerFaction.id) {
        continue;
      }
      districtsIncome += district.income;
      bonuses += Math.round(district.income * Math.max(0, district.bonusValue));
    }

    return {
      districtsIncome,
      bonuses,
      factionBaseIncome: 0,
      total: districtsIncome + bonuses,
    };
  }

  private calculateTurnIncome(): number {
    return this.calculateTurnIncomeBreakdown().total;
  }

  /** Derrota solo si no hay fondos ni ingresos/fuerzas capaces de recuperarlos. */
  private evaluateBankruptcy(): boolean {
    if (this.campaignCredits >= MIN_OPERATION_COST) {
      return false;
    }

    const playerFaction = this.mapData.factions.find((faction) => faction.isPlayer);
    const ownedDistricts = playerFaction
      ? this.mapData.districts.filter((district) => district.owner === playerFaction.id)
      : [];
    const projectedIncome = this.calculateTurnIncome();

    return ownedDistricts.length === 0 || projectedIncome <= MIN_OPERATION_COST;
  }

  private checkBankruptcy(): boolean {
    if (this.bankruptcyActive) {
      return true;
    }
    if (!this.evaluateBankruptcy()) {
      return false;
    }

    this.bankruptcyActive = true;
    soundEffects.play('alarm');
    const playerFaction = this.mapData.factions.find((faction) => faction.isPlayer);
    const ownedDistricts = playerFaction
      ? this.mapData.districts.filter((district) => district.owner === playerFaction.id)
      : [];
    const projectedIncome = this.calculateTurnIncome();
    this.bankruptcySummary.setText(
      `Fondos: ${this.campaignCredits}¢ · Ingreso por ciclo: ${projectedIncome}¢ · Distritos propios: ${ownedDistricts.length}\n` +
        'Sin créditos para financiar incursiones ni ingresos suficientes para recuperarse.',
    );
    this.bankruptcyBack.setVisible(true);
    this.bankruptcyTitle.setVisible(true);
    this.bankruptcySummary.setVisible(true);
    this.bankruptcyRestartButton.background.setVisible(true);
    this.bankruptcyRestartButton.label.setVisible(true);
    return true;
  }

  private hideBankruptcyPanel(): void {
    this.bankruptcyActive = false;
    this.bankruptcyBack?.setVisible(false);
    this.bankruptcyTitle?.setVisible(false);
    this.bankruptcySummary?.setVisible(false);
    this.bankruptcyRestartButton?.background.setVisible(false);
    this.bankruptcyRestartButton?.label.setVisible(false);
  }

  /** Panel de fin de campaña por bancarrota, con reinicio directo. */
  private createBankruptcyPanel(): void {
    this.bankruptcyBack = this.add
      .rectangle(640, 360, 620, 250, 0x0b1220, 0.97)
      .setStrokeStyle(2, 0xef4444, 0.95)
      .setDepth(90)
      .setInteractive();
    this.bankruptcyBack.setVisible(false);

    this.bankruptcyTitle = this.add
      .text(640, 272, 'CAMPAÑA FINALIZADA — SIN FONDOS OPERATIVOS', {
        fontFamily: FONT_FAMILY,
        fontSize: '17px',
        color: '#f87171',
        fontStyle: 'bold',
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(91)
      .setVisible(false);

    this.bankruptcySummary = this.add
      .text(640, 318, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#e2e8f0',
        align: 'center',
        wordWrap: { width: 540 },
      })
      .setOrigin(0.5, 0)
      .setDepth(91)
      .setVisible(false);

    this.bankruptcyRestartButton = this.createButton(
      640,
      438,
      300,
      42,
      'REINICIAR CAMPAÑA',
      0xef4444,
      true,
      () => this.restartCampaign(),
      '13px',
    );
    this.bankruptcyRestartButton.background.setDepth(92).setVisible(false);
    this.bankruptcyRestartButton.label.setDepth(93).setVisible(false);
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

    const incomeBreakdown = this.calculateTurnIncomeBreakdown();
    const income = incomeBreakdown.total;
    this.campaignCredits += income;
    this.updateCreditsDisplay();

    try {
      const result = await processFactionTurn(
        this.mapData.districts,
        this.lastAction,
      );

      this.applyDistrictUpdates(result.districts);
      this.reinforcementPoints = REINFORCEMENT_POINTS_PER_TURN;
      this.updatePointsDisplay();
      this.setIntel(result.intelMessage);
      this.panelHint
        .setText(
          `Distritos +${incomeBreakdown.districtsIncome.toLocaleString('es-ES')}¢ · Bonificaciones +${incomeBreakdown.bonuses.toLocaleString('es-ES')}¢ · Base facción +${incomeBreakdown.factionBaseIncome}¢ | Total ciclo: +${income.toLocaleString('es-ES')}¢`,
        )
        .setColor('#34d399');
      soundEffects.play('turnCycle');
    } catch {
      this.panelHint
        .setText('No se pudo procesar el turno rival.')
        .setColor('#f87171');
      soundEffects.play('uiError');
    } finally {
      this.factionTurnPending = false;
      this.turnButton.label.setText('TURN CYCLE');
      this.checkBankruptcy();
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
    this.setIntel(result.intelMessage);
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

    this.updatePointsDisplay();
  }

  /** Muestra el resumen del turno rival sin exponer detalles técnicos. */
  private setIntel(message: string): void {
    this.intelText.setText(message).setColor('#94a3b8');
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
    fontSize = '11px',
  ): ActionButton {
    const background = this.add
      .rectangle(x, y, width, height, filled ? color : 0x0b1220, filled ? 0.2 : 1)
      .setStrokeStyle(1, color, 0.9)
      .setDepth(21)
      .setInteractive({ useHandCursor: true });

    const text = this.add
      .text(x, y, label, {
        fontFamily: FONT_FAMILY,
        fontSize,
        color: filled ? '#fdf2ff' : '#e2e8f0',
        fontStyle: 'bold',
        letterSpacing: 0.5,
      })
      .setOrigin(0.5)
      .setDepth(22);

    background.on('pointerover', () => {
      soundEffects.play('uiHover');
      background.setFillStyle(color, filled ? 0.35 : 0.14);
    });
    background.on('pointerout', () => {
      background.setFillStyle(filled ? color : 0x0b1220, filled ? 0.2 : 1);
    });
    background.on('pointerdown', () => {
      soundEffects.play('uiClick');
      onClick();
    });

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
        fontSize: '9px',
        letterSpacing: 0.5,
        color: '#64748b',
      })
      .setOrigin(0, 0.5)
      .setDepth(21);
  }

  private createStatValue(x: number, y: number): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, '—', {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: '#e2e8f0',
      })
      .setOrigin(0, 0.5)
      .setDepth(22);
  }

  // ---------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------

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

  private getSectorNumber(district: District): number {
    const sectorMatch = /Sector\s*(\d+)/i.exec(district.name);
    const idMatch = /^d(\d+)_/i.exec(district.id);
    const parsed = Number.parseInt(sectorMatch?.[1] ?? idMatch?.[1] ?? '1', 10);
    return Number.isFinite(parsed) ? parsed : 1;
  }

  private shortName(district: District): string {
    const parts = district.name.split(':');
    return (parts.length > 1 ? parts.slice(1).join(':') : district.name).trim();
  }

  /** Conteo de tropas con dos dígitos entre corchetes: `[12]`, `[08]`. */
  private formatGarrison(value: number): string {
    return `[${String(Math.max(0, Math.round(value))).padStart(2, '0')}]`;
  }
}
