import {
  DISTRICT_BUILDING_CATEGORIES,
  DISTRICT_BUILDING_CHAOS,
  getBuildingCategoriesForDistrict,
  getBuildingChaosLevel,
  type BuildingCategory,
  type BuildingChaosLevel,
} from './TextureGenerator';

/** Paleta visual completa de un distrito. */
export interface DistrictPalette {
  background: number;
  asphalt: number;
  road: number;
  sidewalk: number;
  plaza: number;
  sidewalkBorder: number;
  lotLine: number;
  laneEdge: number;
  laneCenter: number;
  neonColors: readonly number[];
  accentCss: string;
}

/**
 * Personalidad visual y ambiental de un distrito: colores, categorías de
 * edificios, letreros, mezcla de multitud y ritmo de desplazamiento.
 */
export interface DistrictPersonality {
  id: string;
  displayName: string;
  tagline: string;
  chaos: BuildingChaosLevel;
  categories: readonly BuildingCategory[];
  signs: readonly string[];
  palette: DistrictPalette;
  buildingTint: number;
  smokeTints: readonly number[];
  flameTints: readonly number[];
  crowdRows: readonly number[];
  animalChance: number;
  crowdCount: readonly [number, number];
  walkSpeedScale: number;
  panicSpeedScale: number;
  parkedVehicles: readonly [string, string];
}

const PROFILES: Readonly<Record<string, DistrictPersonality>> = {
  d01_slums: {
    id: 'd01_slums',
    displayName: 'Bajos de Neón',
    tagline: 'CALLEJONES NEÓN // SUPERVIVENCIA',
    chaos: 'warzone',
    categories: ['ramen', 'diner', 'urban_ruins'],
    signs: ['RAMEN', 'BAJOS', 'HOTEL', 'NOODLE'],
    palette: {
      background: 0x120716,
      asphalt: 0x140a18,
      road: 0x241126,
      sidewalk: 0x2b1830,
      plaza: 0x1d1026,
      sidewalkBorder: 0x6d4c7d,
      lotLine: 0x120812,
      laneEdge: 0xf9a8d4,
      laneCenter: 0xff2bd6,
      neonColors: [0xff2bd6, 0x22d3ee, 0xfacc15],
      accentCss: '#ff2bd6',
    },
    buildingTint: 0xffd7f2,
    smokeTints: [0x8a95a3, 0xb6bfc8, 0xe2e8f0],
    flameTints: [0xff3b1f, 0xff6b00, 0xffb703, 0xffe08a],
    crowdRows: [0, 1, 2, 3, 18, 19],
    animalChance: 0.38,
    crowdCount: [22, 30],
    walkSpeedScale: 1.05,
    panicSpeedScale: 1.1,
    parkedVehicles: ['vehicle_sedan', 'vehicle_police'],
  },
  d02_industrial: {
    id: 'd02_industrial',
    displayName: 'Fundición Pesada',
    tagline: 'FORJA INDUSTRIAL // SECTOR 02',
    chaos: 'chaotic',
    categories: ['bunker', 'tower', 'urban_ruins'],
    signs: ['FOUNDRY', 'FORGE', 'CRANE-9', 'SECTOR 02'],
    palette: {
      background: 0x140b06,
      asphalt: 0x1a120b,
      road: 0x2a1c11,
      sidewalk: 0x33241a,
      plaza: 0x24170f,
      sidewalkBorder: 0x8a5a33,
      lotLine: 0x140d08,
      laneEdge: 0xfcd9b6,
      laneCenter: 0xff8a1e,
      neonColors: [0xff8a1e, 0xffb703, 0x78716c],
      accentCss: '#ff8a1e',
    },
    buildingTint: 0xffe2bd,
    smokeTints: [0x5b4a3a, 0x8a7968, 0xb8a08a],
    flameTints: [0xff3b1f, 0xff6b00, 0xffb703, 0xffe08a],
    crowdRows: [10, 11, 12, 13, 14],
    animalChance: 0.18,
    crowdCount: [16, 24],
    walkSpeedScale: 0.9,
    panicSpeedScale: 1,
    parkedVehicles: ['vehicle_armored', 'vehicle_sedan'],
  },
  d03_port: {
    id: 'd03_port',
    displayName: 'Puerto de Carga',
    tagline: 'MUELLES Y GRÚAS // SECTOR 03',
    chaos: 'chaotic',
    categories: ['bunker', 'tower', 'urban_ruins'],
    signs: ['PORT', 'CARGO', 'DOCKS', 'CRANE'],
    palette: {
      background: 0x06131a,
      asphalt: 0x0a1a22,
      road: 0x122b36,
      sidewalk: 0x1b3542,
      plaza: 0x10242f,
      sidewalkBorder: 0x4d7a8a,
      lotLine: 0x08141b,
      laneEdge: 0xbae6fd,
      laneCenter: 0x2dd4bf,
      neonColors: [0x2dd4bf, 0x38bdf8, 0xf59e0b],
      accentCss: '#2dd4bf',
    },
    buildingTint: 0xd9efff,
    smokeTints: [0x72808b, 0xa7b6c0, 0xd7e3ea],
    flameTints: [0xff6b00, 0xffb703, 0xffe08a],
    crowdRows: [15, 16, 17, 18, 19],
    animalChance: 0.3,
    crowdCount: [18, 26],
    walkSpeedScale: 1,
    panicSpeedScale: 1.05,
    parkedVehicles: ['vehicle_sedan', 'vehicle_armored'],
  },
  d04_market: {
    id: 'd04_market',
    displayName: 'Mercado Negro',
    tagline: 'INTERCAMBIOS ILEGALES // SECTOR 04',
    chaos: 'warzone',
    categories: ['ramen', 'diner', 'urban_ruins'],
    signs: ['BLACK MKT', 'DEAL', 'HOTEL', 'RAMEN'],
    palette: {
      background: 0x12081f,
      asphalt: 0x180b22,
      road: 0x2a1238,
      sidewalk: 0x311a3d,
      plaza: 0x20102c,
      sidewalkBorder: 0x8b5cf6,
      lotLine: 0x12081c,
      laneEdge: 0xfde68a,
      laneCenter: 0xa855f7,
      neonColors: [0xa855f7, 0xf59e0b, 0xff2bd6],
      accentCss: '#a855f7',
    },
    buildingTint: 0xffe6bd,
    smokeTints: [0x8a95a3, 0xb6bfc8, 0xe2e8f0],
    flameTints: [0xff3b1f, 0xff6b00, 0xffb703, 0xffe08a],
    crowdRows: [4, 5, 6, 7, 8, 9],
    animalChance: 0.28,
    crowdCount: [24, 30],
    walkSpeedScale: 1.1,
    panicSpeedScale: 1.15,
    parkedVehicles: ['vehicle_sedan', 'vehicle_police'],
  },
  d05_core: {
    id: 'd05_core',
    displayName: 'Nodo Central',
    tagline: 'CONTROL CORPORATIVO // SECTOR 05',
    chaos: 'stable',
    categories: ['tower', 'diner'],
    signs: ['NEXUS', 'CORE', 'AEGIS', 'NODE'],
    palette: {
      background: 0x050d18,
      asphalt: 0x0a1626,
      road: 0x12243a,
      sidewalk: 0x1d334d,
      plaza: 0x14283d,
      sidewalkBorder: 0x5b7fa6,
      lotLine: 0x08111f,
      laneEdge: 0xdbeafe,
      laneCenter: 0x22d3ee,
      neonColors: [0x22d3ee, 0xe2e8f0, 0x60a5fa],
      accentCss: '#22d3ee',
    },
    buildingTint: 0xeaf6ff,
    smokeTints: [0xaeb9c4, 0xcdd6df, 0xe8eef3],
    flameTints: [0xff8a1e, 0xffb703, 0xffe08a],
    crowdRows: [12, 13, 14, 15, 16],
    animalChance: 0.08,
    crowdCount: [15, 22],
    walkSpeedScale: 0.95,
    panicSpeedScale: 0.95,
    parkedVehicles: ['vehicle_police', 'vehicle_police'],
  },
  d06_cyberhub: {
    id: 'd06_cyberhub',
    displayName: 'Torre Cibernética',
    tagline: 'HACKERS Y NEÓN // SECTOR 06',
    chaos: 'stable',
    categories: ['tower', 'diner'],
    signs: ['CYBER', 'NEXUS', 'HACK', 'TOWER'],
    palette: {
      background: 0x0d0618,
      asphalt: 0x120a24,
      road: 0x1e1240,
      sidewalk: 0x281a4d,
      plaza: 0x180f33,
      sidewalkBorder: 0x7c5cff,
      lotLine: 0x0d071d,
      laneEdge: 0xddd6fe,
      laneCenter: 0xa855f7,
      neonColors: [0xa855f7, 0xff2bd6, 0x22d3ee],
      accentCss: '#a855f7',
    },
    buildingTint: 0xe9d5ff,
    smokeTints: [0x9aa3b8, 0xc2c9d9, 0xe2e8f0],
    flameTints: [0xff2bd6, 0xa855f7, 0xffb703, 0xffe08a],
    crowdRows: [5, 6, 7, 8, 9, 17, 18],
    animalChance: 0.16,
    crowdCount: [18, 26],
    walkSpeedScale: 1.05,
    panicSpeedScale: 1.1,
    parkedVehicles: ['vehicle_police', 'vehicle_sedan'],
  },
  d07_financial: {
    id: 'd07_financial',
    displayName: 'Distrito Financiero',
    tagline: 'BÓVEDAS Y CAPITAL // SECTOR 07',
    chaos: 'stable',
    categories: ['tower', 'diner'],
    signs: ['FINANCE', 'VAULT', 'AEGIS', 'CENTRAL'],
    palette: {
      background: 0x070f1c,
      asphalt: 0x0c1828,
      road: 0x16263c,
      sidewalk: 0x22344d,
      plaza: 0x182a40,
      sidewalkBorder: 0x6b87ad,
      lotLine: 0x0a1424,
      laneEdge: 0xe2e8f0,
      laneCenter: 0xf59e0b,
      neonColors: [0xf59e0b, 0x60a5fa, 0xe2e8f0],
      accentCss: '#f59e0b',
    },
    buildingTint: 0xf5f9ff,
    smokeTints: [0xaeb9c4, 0xcdd6df, 0xe8eef3],
    flameTints: [0xff8a1e, 0xffb703, 0xffe08a],
    crowdRows: [12, 13, 16, 17, 18, 19],
    animalChance: 0.06,
    crowdCount: [14, 20],
    walkSpeedScale: 0.9,
    panicSpeedScale: 0.9,
    parkedVehicles: ['vehicle_police', 'vehicle_sedan'],
  },
  d08_pneumatic_clinic: {
    id: 'd08_pneumatic_clinic',
    displayName: 'Clínica Neumática',
    tagline: 'SALUD Y REPARACIÓN // SECTOR 08',
    chaos: 'stable',
    categories: ['tower', 'diner'],
    signs: ['CLINIC', 'MED+', 'SALUD', 'PNEU-08'],
    palette: {
      background: 0x061512,
      asphalt: 0x0a1f1b,
      road: 0x14332c,
      sidewalk: 0x1f4a3f,
      plaza: 0x173a32,
      sidewalkBorder: 0x5ea88f,
      lotLine: 0x081915,
      laneEdge: 0xd1fae5,
      laneCenter: 0x34d399,
      neonColors: [0x34d399, 0x99f6e4, 0xe2e8f0],
      accentCss: '#34d399',
    },
    buildingTint: 0xe6fffa,
    smokeTints: [0xaeb9c4, 0xcdd6df, 0xe8eef3],
    flameTints: [0xff8a1e, 0xffb703, 0xffe08a],
    crowdRows: [3, 4, 12, 13],
    animalChance: 0.05,
    crowdCount: [15, 21],
    walkSpeedScale: 0.9,
    panicSpeedScale: 0.9,
    parkedVehicles: ['vehicle_police', 'vehicle_sedan'],
  },
  d09_orbital_port: {
    id: 'd09_orbital_port',
    displayName: 'Puerto Orbital',
    tagline: 'BAHÍAS ORBITALES // SECTOR 09',
    chaos: 'chaotic',
    categories: ['bunker', 'tower', 'urban_ruins'],
    signs: ['ORBITAL', 'BAY-09', 'LAUNCH', 'CARGO'],
    palette: {
      background: 0x050914,
      asphalt: 0x0a1424,
      road: 0x16263e,
      sidewalk: 0x21344f,
      plaza: 0x182a42,
      sidewalkBorder: 0x64748b,
      lotLine: 0x08111e,
      laneEdge: 0xbae6fd,
      laneCenter: 0xfb923c,
      neonColors: [0xfb923c, 0x38bdf8, 0xe2e8f0],
      accentCss: '#fb923c',
    },
    buildingTint: 0xdbeafe,
    smokeTints: [0x72808b, 0xa7b6c0, 0xd7e3ea],
    flameTints: [0xff6b00, 0xffb703, 0xffe08a],
    crowdRows: [15, 16, 17, 18, 19],
    animalChance: 0.22,
    crowdCount: [18, 25],
    walkSpeedScale: 1,
    panicSpeedScale: 1.05,
    parkedVehicles: ['vehicle_armored', 'vehicle_sedan'],
  },
  d10_solar_refinery: {
    id: 'd10_solar_refinery',
    displayName: 'Refinería Solar',
    tagline: 'ENERGÍA SOLAR // SECTOR 11',
    chaos: 'chaotic',
    categories: ['bunker', 'tower', 'urban_ruins'],
    signs: ['SOLAR', 'REFINERY', 'FORGE', 'ARRAY-10'],
    palette: {
      background: 0x140d03,
      asphalt: 0x1c1408,
      road: 0x2e2010,
      sidewalk: 0x3d2c17,
      plaza: 0x2a1e0f,
      sidewalkBorder: 0xa16207,
      lotLine: 0x171006,
      laneEdge: 0xfef3c7,
      laneCenter: 0xf59e0b,
      neonColors: [0xf59e0b, 0xfacc15, 0xb45309],
      accentCss: '#f59e0b',
    },
    buildingTint: 0xfff2cc,
    smokeTints: [0x8a7968, 0xb8a08a, 0xd9c6a5],
    flameTints: [0xff3b1f, 0xff6b00, 0xffb703, 0xffe08a],
    crowdRows: [10, 11, 12, 13, 14],
    animalChance: 0.12,
    crowdCount: [16, 24],
    walkSpeedScale: 0.95,
    panicSpeedScale: 1.05,
    parkedVehicles: ['vehicle_armored', 'vehicle_sedan'],
  },
  d11_sunken_gardens: {
    id: 'd11_sunken_gardens',
    displayName: 'Jardines Sumergidos',
    tagline: 'DISTRICTO ANEGADO // SECTOR 12',
    chaos: 'chaotic',
    categories: ['ramen', 'diner', 'urban_ruins'],
    signs: ['GARDENS', 'LAGOON', 'BAZAAR', 'WET-11'],
    palette: {
      background: 0x04141c,
      asphalt: 0x08202b,
      road: 0x11333c,
      sidewalk: 0x1b474f,
      plaza: 0x14333b,
      sidewalkBorder: 0x2dd4bf,
      lotLine: 0x06161c,
      laneEdge: 0xccfbf1,
      laneCenter: 0x2dd4bf,
      neonColors: [0x2dd4bf, 0x7dd3fc, 0xa3e635],
      accentCss: '#2dd4bf',
    },
    buildingTint: 0xd9fbf3,
    smokeTints: [0x8fb8c4, 0xb9d2dc, 0xe2f2f5],
    flameTints: [0xff8a1e, 0xffb703, 0xffe08a],
    crowdRows: [1, 2, 3, 18, 19],
    animalChance: 0.34,
    crowdCount: [18, 26],
    walkSpeedScale: 1,
    panicSpeedScale: 1.05,
    parkedVehicles: ['vehicle_sedan', 'vehicle_police'],
  },
};

function fallbackPersonality(
  districtId?: string,
  districtName?: string,
): DistrictPersonality {
  const chaos = getBuildingChaosLevel(districtId, districtName);
  const base =
    chaos === 'warzone'
      ? PROFILES.d04_market!
      : chaos === 'chaotic'
        ? PROFILES.d02_industrial!
        : PROFILES.d05_core!;

  return {
    ...base,
    id: districtId ?? 'free-play',
    displayName: districtName ?? 'Sector libre',
    categories: getBuildingCategoriesForDistrict(districtId, districtName),
    chaos,
  };
}

/**
 * Personalidad visual/ambiental de un distrito. Los perfiles explícitos usan
 * el mapa de categorías y caos de TextureGenerator como fuente de verdad.
 */
export function getDistrictPersonality(
  districtId?: string,
  districtName?: string,
): DistrictPersonality {
  const profile = districtId ? PROFILES[districtId] : undefined;
  if (!profile) {
    return fallbackPersonality(districtId, districtName);
  }

  const id = districtId as string;
  return {
    ...profile,
    categories: DISTRICT_BUILDING_CATEGORIES[id] ?? profile.categories,
    chaos: DISTRICT_BUILDING_CHAOS[id] ?? profile.chaos,
  };
}
