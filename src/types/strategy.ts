/**
 * Tipos de la capa estratégica, ajustados a la estructura real de
 * `src/data/districts.json`.
 */

/** Coordenadas de diseño del distrito en el mapa de la megaciudad. */
export interface DistrictCoordinates {
  x: number;
  z: number;
}

/** Comandante que defiende un distrito. */
export interface DistrictCommander {
  name: string;
  archetype: string;
  hp: number;
  weaponId: string;
}

/** Distrito del mapa estratégico. */
export interface District {
  id: string;
  name: string;
  /** Id de la facción dueña (ver `Faction.id`). */
  owner: string;
  /** Tropas de guarnición estacionadas. */
  garrison: number;
  /** Nivel de fortificación (1-3). */
  fortificationLevel: number;
  /** Ingresos por turno en créditos. */
  income: number;
  /** Tipo de bonificación pasiva del distrito. */
  bonusType: string;
  /** Magnitud de la bonificación (0-1). */
  bonusValue: number;
  /** Ids de distritos conectados (rutas bidireccionales). */
  neighbors: string[];
  coordinates: DistrictCoordinates;
  commander: DistrictCommander;
}

/** Facción que controla distritos. */
export interface Faction {
  id: string;
  name: string;
  /** Color neón en formato CSS (p. ej. `#00f0ff`). */
  color: string;
  isPlayer: boolean;
  bonus: string;
}

/** Metadatos globales de la campaña. */
export interface StrategyMeta {
  cityName: string;
  startingCredits: number;
  baseIncomePerDistrict: number;
  maxHeatLevel: number;
}

/** Estructura completa de `districts.json`. */
export interface StrategyMapData {
  meta: StrategyMeta;
  factions: Faction[];
  districts: District[];
}

/** Tropas y defensa agregadas de un distrito. */
export interface DistrictTroops {
  garrison: number;
  fortificationLevel: number;
}

/** Ruta bidireccional derivada de los `neighbors` de dos distritos. */
export interface DistrictRoute {
  from: string;
  to: string;
}

/** Datos que StrategyScene envía a StreetActionScene al incursionar. */
export interface IncursionData {
  districtId: string;
  districtName: string;
  enemyTroops: number;
  /** Id de la facción dueña del distrito. */
  faction: string;
  returnScene: string;
}

/** Resultado que StreetActionScene devuelve a StrategyScene. */
export interface IncursionResult {
  conquered: boolean;
  districtId: string;
}

/** Clave del registro de Phaser con la instantánea del escuadrón. */
export const SQUAD_SNAPSHOT_KEY = 'ndc-squad-snapshot';

/** Clave de localStorage con el progreso completo de la campaña. */
export const CAMPAIGN_SAVE_KEY = 'ndc-campaign-save-v1';

/** Estado mínimo persistente de la campaña entre sesiones. */
export interface CampaignSave {
  version: 1;
  credits: number;
  reinforcementPoints: number;
  inventory?: string[];
  districts: Array<{
    id: string;
    owner: string;
    garrison: number;
    fortificationLevel: number;
  }>;
  savedAt: number;
}

/** Instantánea del escuadrón que sobrevive entre incursiones. */
export interface SquadSnapshot {
  runners: Array<{ hp: number; shield: number }>;
  activeRunnerIndex: number;
  /** Munición restante por id de arma. */
  weaponAmmo: Record<string, number>;
}
