import Phaser from 'phaser';

/**
 * TextureGenerator
 *
 * Genera todas las texturas procedurales del MVP con `Graphics` +
 * `generateTexture`: runners 2.5D, enemigos, vehículos, props urbanos y
 * destello de disparo. Es idempotente: puede llamarse en cada `create`.
 */

/** Claves de textura de los runners. */
export const RUNNER_TEXTURE_KEYS = {
  rex: 'runner_rex',
  val: 'runner_val',
  kai: 'runner_kai',
  chip: 'runner_chip',
  fallback: 'runner_default',
} as const;

/** Texturas de enemigos, alternadas por EnemyAISystem. */
export const ENEMY_TEXTURES = ['enemy_grunt', 'enemy_heavy'] as const;

/** Textura del vehículo conducido. */
export const VEHICLE_TEXTURE_KEYS = {
  armored: 'vehicle_armored',
  police: 'vehicle_police',
  sedan: 'vehicle_sedan',
  armoredDamaged: 'vehicle_armored_damaged',
  policeDamaged: 'vehicle_police_damaged',
  sedanDamaged: 'vehicle_sedan_damaged',
  armoredDirS: 'vehicle_armored_dir_s',
  armoredDirSE: 'vehicle_armored_dir_se',
  armoredDirE: 'vehicle_armored_dir_e',
  armoredDirNE: 'vehicle_armored_dir_ne',
  armoredDirN: 'vehicle_armored_dir_n',
  armoredDirNW: 'vehicle_armored_dir_nw',
  armoredDirW: 'vehicle_armored_dir_w',
  policeDirS: 'vehicle_police_dir_s',
  policeDirSE: 'vehicle_police_dir_se',
  policeDirE: 'vehicle_police_dir_e',
  policeDirNE: 'vehicle_police_dir_ne',
  policeDirN: 'vehicle_police_dir_n',
  policeDirNW: 'vehicle_police_dir_nw',
  policeDirW: 'vehicle_police_dir_w',
  sedanDirS: 'vehicle_sedan_dir_s',
  sedanDirSE: 'vehicle_sedan_dir_se',
  sedanDirE: 'vehicle_sedan_dir_e',
  sedanDirNE: 'vehicle_sedan_dir_ne',
  sedanDirN: 'vehicle_sedan_dir_n',
  sedanDirNW: 'vehicle_sedan_dir_nw',
  sedanDirW: 'vehicle_sedan_dir_w',
  armoredWrecked: 'vehicle_armored_wrecked',
  policeWrecked: 'vehicle_police_wrecked',
  sedanWrecked: 'vehicle_sedan_wrecked',
} as const;

export const VEHICLE_TEXTURE_KEY = VEHICLE_TEXTURE_KEYS.armored;

/** Modelos de helicóptero de las filas 4-6 de `vehicle_grid.png`. */
export const HELICOPTER_MODELS = ['attack', 'police', 'transport'] as const;

export type HelicopterModel = (typeof HELICOPTER_MODELS)[number];

/** Claves direccionales y de estado por modelo de helicóptero. */
export const HELICOPTER_TEXTURE_KEYS: Readonly<
  Record<HelicopterModel, readonly string[]>
> = {
  attack: [
    'heli_attack_dir_s',
    'heli_attack_dir_se',
    'heli_attack_dir_e',
    'heli_attack_dir_ne',
    'heli_attack_dir_n',
    'heli_attack_dir_nw',
    'heli_attack_dir_w',
    'heli_attack_damaged',
    'heli_attack_wrecked',
  ],
  police: [
    'heli_police_dir_s',
    'heli_police_dir_se',
    'heli_police_dir_e',
    'heli_police_dir_ne',
    'heli_police_dir_n',
    'heli_police_dir_nw',
    'heli_police_dir_w',
    'heli_police_damaged',
    'heli_police_wrecked',
  ],
  transport: [
    'heli_transport_dir_s',
    'heli_transport_dir_se',
    'heli_transport_dir_e',
    'heli_transport_dir_ne',
    'heli_transport_dir_n',
    'heli_transport_dir_nw',
    'heli_transport_dir_w',
    'heli_transport_damaged',
    'heli_transport_wrecked',
  ],
};

/**
 * Sprites ilustrados opcionales de `public/assets/images`. Cada clave es una
 * imagen individual; la rejilla de enemigos se carga como una sola imagen y
 * luego se recorta en texturas individuales. Si el archivo no existe,
 * `TextureGenerator` dibuja el respaldo procedural.
 */
export const EXTERNAL_SPRITE_BASE = 'assets/images';

/** Rejilla ilustrada con todos los runners. */
export const RUNNER_GRID_KEY = 'runner_grid';

/** Rejilla ilustrada con todos los enemigos. */
export const ENEMY_GRID_KEY = 'enemy_grid';

/** Rejilla ilustrada con todos los edificios. */
export const BUILDING_GRID_KEY = 'building_grid';

/** Rejilla ilustrada con personajes secundarios y animales. */
export const SECONDARY_GRID_KEY = 'secondary_grid';

/** Rejilla ilustrada con todos los vehículos. */
export const VEHICLE_GRID_KEY = 'vehicle_grid';

export const EXTERNAL_SPRITE_FILES: Readonly<Record<string, string>> = {
  [RUNNER_GRID_KEY]: 'runner_grid.png',
  [ENEMY_GRID_KEY]: 'enemy_grid.png',
  [VEHICLE_GRID_KEY]: 'vehicle_grid.png',
  [BUILDING_GRID_KEY]: 'building_grid.png',
  [SECONDARY_GRID_KEY]: 'secondary_grid.png',
};

/** Región rectangular dentro de una textura, en píxeles de origen. */
export interface SpriteRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Regiones de `enemy_grid.png` (2688x1512): cuatro filas de 10 cuadros.
 * Cada tipo tiene su ciclo de caminata y su ciclo de disparo:
 * - `enemy_grunt_walk0-9` / `enemy_grunt_fire0-9`
 * - `enemy_heavy_walk0-9` / `enemy_heavy_fire0-9`
 * En las filas de disparo algunos cuadros se tocan por las armas y se
 * separan en los puntos medios entre centros consecutivos.
 * Las claves base `enemy_grunt` y `enemy_heavy` apuntan a walk0.
 */
export const ENEMY_GRID_REGIONS: Readonly<Record<string, SpriteRegion>> = {
  ['enemy_grunt_walk0']: { x: 83, y: 149, width: 201, height: 266 },
  ['enemy_grunt_walk1']: { x: 351, y: 144, width: 201, height: 271 },
  ['enemy_grunt_walk2']: { x: 613, y: 144, width: 189, height: 271 },
  ['enemy_grunt_walk3']: { x: 862, y: 148, width: 203, height: 267 },
  ['enemy_grunt_walk4']: { x: 1116, y: 149, width: 201, height: 266 },
  ['enemy_grunt_walk5']: { x: 1384, y: 148, width: 198, height: 267 },
  ['enemy_grunt_walk6']: { x: 1648, y: 144, width: 200, height: 271 },
  ['enemy_grunt_walk7']: { x: 1910, y: 144, width: 188, height: 271 },
  ['enemy_grunt_walk8']: { x: 2158, y: 148, width: 165, height: 267 },
  ['enemy_grunt_walk9']: { x: 2417, y: 149, width: 165, height: 266 },
  ['enemy_heavy_walk0']: { x: 86, y: 874, width: 229, height: 268 },
  ['enemy_heavy_walk1']: { x: 350, y: 874, width: 233, height: 267 },
  ['enemy_heavy_walk2']: { x: 612, y: 874, width: 226, height: 267 },
  ['enemy_heavy_walk3']: { x: 862, y: 874, width: 232, height: 267 },
  ['enemy_heavy_walk4']: { x: 1118, y: 873, width: 232, height: 269 },
  ['enemy_heavy_walk5']: { x: 1384, y: 874, width: 232, height: 268 },
  ['enemy_heavy_walk6']: { x: 1646, y: 877, width: 234, height: 264 },
  ['enemy_heavy_walk7']: { x: 1909, y: 875, width: 228, height: 266 },
  ['enemy_heavy_walk8']: { x: 2159, y: 873, width: 233, height: 269 },
  ['enemy_heavy_walk9']: { x: 2417, y: 873, width: 231, height: 269 },
  ['enemy_grunt_fire0']: { x: 87, y: 476, width: 217, height: 268 },
  ['enemy_grunt_fire1']: { x: 347, y: 476, width: 232, height: 268 },
  ['enemy_grunt_fire2']: { x: 579, y: 476, width: 256, height: 268 },
  ['enemy_grunt_fire3']: { x: 835, y: 476, width: 282, height: 268 },
  ['enemy_grunt_fire4']: { x: 1121, y: 476, width: 245, height: 268 },
  ['enemy_grunt_fire5']: { x: 1366, y: 476, width: 236, height: 268 },
  ['enemy_grunt_fire6']: { x: 1648, y: 476, width: 218, height: 268 },
  ['enemy_grunt_fire7']: { x: 1904, y: 476, width: 232, height: 268 },
  ['enemy_grunt_fire8']: { x: 2159, y: 471, width: 237, height: 273 },
  ['enemy_grunt_fire9']: { x: 2418, y: 476, width: 215, height: 268 },
  ['enemy_heavy_fire0']: { x: 92, y: 1204, width: 222, height: 269 },
  ['enemy_heavy_fire1']: { x: 348, y: 1204, width: 247, height: 269 },
  ['enemy_heavy_fire2']: { x: 595, y: 1204, width: 244, height: 269 },
  ['enemy_heavy_fire3']: { x: 866, y: 1204, width: 240, height: 269 },
  ['enemy_heavy_fire4']: { x: 1106, y: 1204, width: 247, height: 269 },
  ['enemy_heavy_fire5']: { x: 1388, y: 1204, width: 227, height: 269 },
  ['enemy_heavy_fire6']: { x: 1649, y: 1207, width: 228, height: 266 },
  ['enemy_heavy_fire7']: { x: 1908, y: 1205, width: 240, height: 268 },
  ['enemy_heavy_fire8']: { x: 2166, y: 1207, width: 237, height: 266 },
  ['enemy_heavy_fire9']: { x: 2438, y: 1208, width: 144, height: 265 },
  [ENEMY_TEXTURES[0]]: { x: 83, y: 149, width: 201, height: 266 },
  [ENEMY_TEXTURES[1]]: { x: 86, y: 874, width: 229, height: 268 },
};

/** Tipo de enemigo usado por las claves de animación. */
export type EnemyKind = 'grunt' | 'heavy';

/** Clave de un cuadro de enemigo. */
export function enemyFrameKey(
  kind: EnemyKind,
  mode: 'walk' | 'fire',
  frame: number,
): string {
  return `enemy_${kind}_${mode}${frame}`;
}

/** Clave de animación nativa de un enemigo. */
export function enemyAnimationKey(
  kind: EnemyKind,
  mode: 'walk' | 'fire',
): string {
  return `enemy_${kind}_${mode}`;
}

/** Poses extraídas de cada fila de `runner_grid.png`. */
export interface RunnerPoseLayout {
  idle: SpriteRegion;
  run: readonly SpriteRegion[];
  fire: SpriteRegion;
  hit: SpriteRegion;
  skill: SpriteRegion;
}

/**
 * Mapeo explícito por runner de las celdas de `runner_grid.png` (2688x1512).
 * Cada fila es un runner (rex, val, kai, chip) y cada estado tiene su región:
 * - idle: pose base (reposo), por ejemplo rex en (94, 134).
 * - run[] (>= 2 frames): ciclo de caminata/carrera (move).
 * - fire: pose de disparo frontal/lateral con la arma apuntando hacia
 *   adelante (nunca vista de espalda ni recorte desplazado).
 * - hit: pose de daño/retroceso.
 * - skill: pose de habilidad/dash/escudo.
 * Las regiones se recortan a texturas individuales (base + run1..n + fire +
 * hit + skill por runner) y cada sprite base mira a la derecha en la hoja
 * original; el espejado horizontal (setFlipX en PlayerController) se
 * controla con facingSign (dirX < 0 -> flipX). Ajusta estas coordenadas o
 * intercambia columnas si cambia la ilustración.
 */
export const RUNNER_GRID_LAYOUT: Readonly<Record<string, RunnerPoseLayout>> = {
  [RUNNER_TEXTURE_KEYS.rex]: {
    idle: { x: 94, y: 134, width: 252, height: 260 },
    run: [
      { x: 362, y: 134, width: 250, height: 260 },
      { x: 616, y: 134, width: 232, height: 260 },
      { x: 876, y: 136, width: 222, height: 258 },
    ],
    fire: { x: 1640, y: 134, width: 250, height: 260 },
    hit: { x: 2418, y: 150, width: 192, height: 244 },
    skill: { x: 2142, y: 134, width: 290, height: 260 },
  },
  [RUNNER_TEXTURE_KEYS.val]: {
    idle: { x: 122, y: 512, width: 156, height: 256 },
    run: [
      { x: 374, y: 512, width: 162, height: 256 },
      { x: 620, y: 514, width: 192, height: 254 },
      { x: 882, y: 512, width: 170, height: 256 },
    ],
    fire: { x: 1660, y: 514, width: 225, height: 254 },
    hit: { x: 2400, y: 536, width: 214, height: 230 },
    skill: { x: 2164, y: 514, width: 206, height: 254 },
  },
  [RUNNER_TEXTURE_KEYS.kai]: {
    idle: { x: 118, y: 882, width: 180, height: 260 },
    run: [
      { x: 370, y: 884, width: 192, height: 258 },
      { x: 618, y: 888, width: 208, height: 254 },
      { x: 882, y: 884, width: 182, height: 258 },
    ],
    fire: { x: 1640, y: 886, width: 245, height: 256 },
    hit: { x: 2414, y: 900, width: 186, height: 240 },
    skill: { x: 2158, y: 884, width: 248, height: 258 },
  },
  [RUNNER_TEXTURE_KEYS.chip]: {
    idle: { x: 92, y: 1274, width: 200, height: 162 },
    run: [
      { x: 342, y: 1264, width: 206, height: 172 },
      { x: 600, y: 1258, width: 208, height: 178 },
      { x: 848, y: 1264, width: 218, height: 164 },
    ],
    fire: { x: 1370, y: 1266, width: 216, height: 164 },
    hit: { x: 2362, y: 1264, width: 254, height: 164 },
    skill: { x: 2132, y: 1248, width: 222, height: 184 },
  },
};

/** Clave de un fotograma del ciclo de carrera de un runner. */
export function runnerRunTextureKey(baseKey: string, frame: number): string {
  return `${baseKey}_run${frame + 1}`;
}

/** Clave de la pose de disparo de un runner. */
export function runnerFireTextureKey(baseKey: string): string {
  return `${baseKey}_fire`;
}

/** Clave de la pose de impacto/retroceso de un runner. */
export function runnerHitTextureKey(baseKey: string): string {
  return `${baseKey}_hit`;
}

/** Clave de la pose de habilidad/dash de un runner. */
export function runnerSkillTextureKey(baseKey: string): string {
  return `${baseKey}_skill`;
}

/** Aplana la configuración por runner a un mapa clave -> región. */
function buildRunnerGridRegions(): Record<string, SpriteRegion> {
  const regions: Record<string, SpriteRegion> = {};

  for (const [baseKey, poses] of Object.entries(RUNNER_GRID_LAYOUT)) {
    regions[baseKey] = poses.idle;
    poses.run.forEach((region, index) => {
      regions[runnerRunTextureKey(baseKey, index)] = region;
    });
    regions[runnerFireTextureKey(baseKey)] = poses.fire;
    regions[runnerHitTextureKey(baseKey)] = poses.hit;
    regions[runnerSkillTextureKey(baseKey)] = poses.skill;
  }

  return regions;
}

/**
 * Regiones individuales que consume el extractor de la rejilla. Cada pose se
 * registra como textura propia; nunca se usa la hoja multi-pose como sprite.
 */
export const RUNNER_GRID_REGIONS: Readonly<Record<string, SpriteRegion>> =
  buildRunnerGridRegions();

/**
 * Regiones de `vehicle_grid.png` (2688x1512): seis filas de nueve celdas.
 * Filas 0-2: blindado, policía y sedán (7 direcciones + dañado + destruido).
 * Filas 3-5: helicópteros de ataque, policía y transporte con la misma
 * progresión direccional. Las claves base apuntan a la vista este.
 */
export const VEHICLE_GRID_REGIONS: Readonly<Record<string, SpriteRegion>> = {
  [VEHICLE_TEXTURE_KEYS.armoredDirS]: { x: 79, y: 75, width: 171, height: 266 },
  [VEHICLE_TEXTURE_KEYS.armoredDirSE]: { x: 289, y: 95, width: 285, height: 239 },
  [VEHICLE_TEXTURE_KEYS.armoredDirE]: { x: 607, y: 111, width: 309, height: 185 },
  [VEHICLE_TEXTURE_KEYS.armoredDirNE]: { x: 947, y: 96, width: 271, height: 238 },
  [VEHICLE_TEXTURE_KEYS.armoredDirN]: { x: 1254, y: 63, width: 163, height: 278 },
  [VEHICLE_TEXTURE_KEYS.armoredDirNW]: { x: 1449, y: 96, width: 260, height: 234 },
  [VEHICLE_TEXTURE_KEYS.armoredDirW]: { x: 1729, y: 112, width: 289, height: 184 },
  [VEHICLE_TEXTURE_KEYS.armoredDamaged]: { x: 2045, y: 73, width: 279, height: 268 },
  [VEHICLE_TEXTURE_KEYS.armoredWrecked]: { x: 2349, y: 35, width: 283, height: 306 },
  [VEHICLE_TEXTURE_KEYS.policeDirS]: { x: 79, y: 360, width: 170, height: 190 },
  [VEHICLE_TEXTURE_KEYS.policeDirSE]: { x: 290, y: 362, width: 285, height: 188 },
  [VEHICLE_TEXTURE_KEYS.policeDirE]: { x: 607, y: 370, width: 313, height: 141 },
  [VEHICLE_TEXTURE_KEYS.policeDirNE]: { x: 949, y: 360, width: 266, height: 189 },
  [VEHICLE_TEXTURE_KEYS.policeDirN]: { x: 1256, y: 360, width: 158, height: 187 },
  [VEHICLE_TEXTURE_KEYS.policeDirNW]: { x: 1450, y: 360, width: 257, height: 188 },
  [VEHICLE_TEXTURE_KEYS.policeDirW]: { x: 1729, y: 370, width: 288, height: 141 },
  [VEHICLE_TEXTURE_KEYS.policeDamaged]: { x: 2045, y: 360, width: 276, height: 190 },
  [VEHICLE_TEXTURE_KEYS.policeWrecked]: { x: 2347, y: 360, width: 283, height: 201 },
  [VEHICLE_TEXTURE_KEYS.sedanDirS]: { x: 80, y: 580, width: 169, height: 192 },
  [VEHICLE_TEXTURE_KEYS.sedanDirSE]: { x: 290, y: 588, width: 279, height: 183 },
  [VEHICLE_TEXTURE_KEYS.sedanDirE]: { x: 608, y: 602, width: 309, height: 133 },
  [VEHICLE_TEXTURE_KEYS.sedanDirNE]: { x: 950, y: 588, width: 265, height: 183 },
  [VEHICLE_TEXTURE_KEYS.sedanDirN]: { x: 1256, y: 580, width: 160, height: 192 },
  [VEHICLE_TEXTURE_KEYS.sedanDirNW]: { x: 1451, y: 588, width: 255, height: 183 },
  [VEHICLE_TEXTURE_KEYS.sedanDirW]: { x: 1730, y: 602, width: 286, height: 133 },
  [VEHICLE_TEXTURE_KEYS.sedanDamaged]: { x: 2049, y: 588, width: 274, height: 183 },
  [VEHICLE_TEXTURE_KEYS.sedanWrecked]: { x: 2346, y: 580, width: 275, height: 190 },
  ['heli_attack_dir_s']: { x: 52, y: 789, width: 223, height: 208 },
  ['heli_attack_dir_se']: { x: 291, y: 790, width: 273, height: 203 },
  ['heli_attack_dir_e']: { x: 596, y: 822, width: 325, height: 152 },
  ['heli_attack_dir_ne']: { x: 947, y: 808, width: 259, height: 185 },
  ['heli_attack_dir_n']: { x: 1230, y: 806, width: 208, height: 191 },
  ['heli_attack_dir_nw']: { x: 1460, y: 809, width: 257, height: 184 },
  ['heli_attack_dir_w']: { x: 1733, y: 822, width: 318, height: 152 },
  ['heli_attack_damaged']: { x: 2072, y: 798, width: 271, height: 196 },
  ['heli_attack_wrecked']: { x: 2359, y: 786, width: 273, height: 211 },
  ['heli_police_dir_s']: { x: 59, y: 1023, width: 207, height: 207 },
  ['heli_police_dir_se']: { x: 298, y: 1023, width: 260, height: 205 },
  ['heli_police_dir_e']: { x: 600, y: 1052, width: 303, height: 151 },
  ['heli_police_dir_ne']: { x: 951, y: 1040, width: 257, height: 187 },
  ['heli_police_dir_n']: { x: 1231, y: 1041, width: 206, height: 189 },
  ['heli_police_dir_nw']: { x: 1457, y: 1041, width: 255, height: 186 },
  ['heli_police_dir_w']: { x: 1748, y: 1053, width: 297, height: 150 },
  ['heli_police_damaged']: { x: 2077, y: 1023, width: 260, height: 206 },
  ['heli_police_wrecked']: { x: 2373, y: 1018, width: 261, height: 212 },
  ['heli_transport_dir_s']: { x: 51, y: 1252, width: 225, height: 209 },
  ['heli_transport_dir_se']: { x: 290, y: 1252, width: 279, height: 207 },
  ['heli_transport_dir_e']: { x: 581, y: 1292, width: 332, height: 146 },
  ['heli_transport_dir_ne']: { x: 945, y: 1271, width: 265, height: 189 },
  ['heli_transport_dir_n']: { x: 1227, y: 1271, width: 213, height: 190 },
  ['heli_transport_dir_nw']: { x: 1456, y: 1272, width: 262, height: 188 },
  ['heli_transport_dir_w']: { x: 1741, y: 1293, width: 317, height: 145 },
  ['heli_transport_damaged']: { x: 2064, y: 1253, width: 281, height: 207 },
  ['heli_transport_wrecked']: { x: 2348, y: 1243, width: 295, height: 218 },
  [VEHICLE_TEXTURE_KEYS.armored]: { x: 607, y: 111, width: 309, height: 185 },
  [VEHICLE_TEXTURE_KEYS.police]: { x: 607, y: 370, width: 313, height: 141 },
  [VEHICLE_TEXTURE_KEYS.sedan]: { x: 608, y: 602, width: 309, height: 133 },
};

/**
 * Regiones de `building_grid.png` (5 filas × 10 columnas), extraídas como
 * texturas individuales `building_row<row>_col<col>`.
 *
 * La progresión visual de izquierda a derecha es:
 * - Columnas 0-3: edificios intactos.
 * - Columnas 4-6: dañados, incendiados o con impactos.
 * - Columnas 7-9: ruinas, estructuras colapsadas y escombros.
 *
 * Filas:
 * - 0 `ramen`: puestos de ramen y comida callejera.
 * - 1 `diner`: locales y diners neón.
 * - 2 `tower`: torres corporativas / nexus.
 * - 3 `bunker`: búnkeres y puestos tácticos.
 * - 4 `urban_ruins`: bloques residenciales, almacenes y complejos urbanos.
 */
export const BUILDING_GRID_REGIONS: Readonly<Record<string, SpriteRegion>> = {
  ['building_row0_col0']: { x: 71, y: 52, width: 217, height: 271 },
  ['building_row0_col1']: { x: 316, y: 65, width: 249, height: 263 },
  ['building_row0_col2']: { x: 610, y: 52, width: 181, height: 275 },
  ['building_row0_col3']: { x: 832, y: 74, width: 233, height: 254 },
  ['building_row0_col4']: { x: 1107, y: 64, width: 233, height: 268 },
  ['building_row0_col5']: { x: 1365, y: 63, width: 223, height: 270 },
  ['building_row0_col6']: { x: 1624, y: 83, width: 228, height: 243 },
  ['building_row0_col7']: { x: 1898, y: 84, width: 198, height: 252 },
  ['building_row0_col8']: { x: 2131, y: 77, width: 246, height: 251 },
  ['building_row0_col9']: { x: 2398, y: 79, width: 228, height: 250 },
  ['building_row1_col0']: { x: 69, y: 369, width: 221, height: 217 },
  ['building_row1_col1']: { x: 330, y: 394, width: 219, height: 193 },
  ['building_row1_col2']: { x: 604, y: 364, width: 180, height: 225 },
  ['building_row1_col3']: { x: 844, y: 384, width: 221, height: 206 },
  ['building_row1_col4']: { x: 1106, y: 409, width: 219, height: 180 },
  ['building_row1_col5']: { x: 1374, y: 372, width: 209, height: 224 },
  ['building_row1_col6']: { x: 1625, y: 383, width: 219, height: 213 },
  ['building_row1_col7']: { x: 1884, y: 364, width: 202, height: 229 },
  ['building_row1_col8']: { x: 2131, y: 371, width: 236, height: 220 },
  ['building_row1_col9']: { x: 2397, y: 378, width: 230, height: 212 },
  ['building_row2_col0']: { x: 97, y: 627, width: 188, height: 279 },
  ['building_row2_col1']: { x: 342, y: 619, width: 197, height: 283 },
  ['building_row2_col2']: { x: 606, y: 617, width: 173, height: 284 },
  ['building_row2_col3']: { x: 858, y: 634, width: 193, height: 267 },
  ['building_row2_col4']: { x: 1110, y: 627, width: 220, height: 282 },
  ['building_row2_col5']: { x: 1367, y: 628, width: 232, height: 281 },
  ['building_row2_col6']: { x: 1637, y: 634, width: 191, height: 270 },
  ['building_row2_col7']: { x: 1912, y: 618, width: 186, height: 282 },
  ['building_row2_col8']: { x: 2143, y: 666, width: 210, height: 241 },
  ['building_row2_col9']: { x: 2397, y: 654, width: 229, height: 251 },
  ['building_row3_col0']: { x: 72, y: 945, width: 214, height: 231 },
  ['building_row3_col1']: { x: 324, y: 933, width: 231, height: 238 },
  ['building_row3_col2']: { x: 597, y: 934, width: 198, height: 238 },
  ['building_row3_col3']: { x: 839, y: 950, width: 230, height: 221 },
  ['building_row3_col4']: { x: 1107, y: 952, width: 240, height: 223 },
  ['building_row3_col5']: { x: 1366, y: 951, width: 223, height: 223 },
  ['building_row3_col6']: { x: 1619, y: 951, width: 229, height: 219 },
  ['building_row3_col7']: { x: 1880, y: 952, width: 219, height: 229 },
  ['building_row3_col8']: { x: 2124, y: 948, width: 242, height: 232 },
  ['building_row3_col9']: { x: 2398, y: 978, width: 228, height: 196 },
  ['building_row4_col0']: { x: 92, y: 1217, width: 190, height: 225 },
  ['building_row4_col1']: { x: 342, y: 1219, width: 193, height: 232 },
  ['building_row4_col2']: { x: 587, y: 1249, width: 222, height: 194 },
  ['building_row4_col3']: { x: 847, y: 1265, width: 225, height: 177 },
  ['building_row4_col4']: { x: 1111, y: 1217, width: 215, height: 238 },
  ['building_row4_col5']: { x: 1366, y: 1212, width: 222, height: 240 },
  ['building_row4_col6']: { x: 1621, y: 1245, width: 224, height: 208 },
  ['building_row4_col7']: { x: 1876, y: 1222, width: 225, height: 234 },
  ['building_row4_col8']: { x: 2134, y: 1228, width: 232, height: 221 },
  ['building_row4_col9']: { x: 2396, y: 1249, width: 230, height: 195 },
};

/**
 * Regiones de `secondary_grid.png` (22 filas × 10 columnas).
 * Cada fila es el ciclo completo de un único personaje o animal y cada
 * celda se registra como `crowd_row<row>_frame<frame>`:
 * - filas 0-19: civiles distintos (hombres, mujeres, trabajadores,
 *   médicos, ancianos, mensajeros, etc.).
 * - fila 20: perro callejero marrón.
 * - fila 21: sabueso cibernético.
 * Las celdas usan el tamaño fijo de la rejilla para que la animación no
 * cambie de tamaño entre cuadros.
 */
export const SECONDARY_GRID_REGIONS: Readonly<Record<string, SpriteRegion>> = {
  ['crowd_row0_frame0']: { x: 0, y: 0, width: 173, height: 105 },
  ['crowd_row0_frame1']: { x: 173, y: 0, width: 173, height: 105 },
  ['crowd_row0_frame2']: { x: 346, y: 0, width: 172, height: 105 },
  ['crowd_row0_frame3']: { x: 518, y: 0, width: 173, height: 105 },
  ['crowd_row0_frame4']: { x: 691, y: 0, width: 173, height: 105 },
  ['crowd_row0_frame5']: { x: 864, y: 0, width: 173, height: 105 },
  ['crowd_row0_frame6']: { x: 1037, y: 0, width: 173, height: 105 },
  ['crowd_row0_frame7']: { x: 1210, y: 0, width: 172, height: 105 },
  ['crowd_row0_frame8']: { x: 1382, y: 0, width: 173, height: 105 },
  ['crowd_row0_frame9']: { x: 1555, y: 0, width: 173, height: 105 },
  ['crowd_row1_frame0']: { x: 0, y: 105, width: 173, height: 104 },
  ['crowd_row1_frame1']: { x: 173, y: 105, width: 173, height: 104 },
  ['crowd_row1_frame2']: { x: 346, y: 105, width: 172, height: 104 },
  ['crowd_row1_frame3']: { x: 518, y: 105, width: 173, height: 104 },
  ['crowd_row1_frame4']: { x: 691, y: 105, width: 173, height: 104 },
  ['crowd_row1_frame5']: { x: 864, y: 105, width: 173, height: 104 },
  ['crowd_row1_frame6']: { x: 1037, y: 105, width: 173, height: 104 },
  ['crowd_row1_frame7']: { x: 1210, y: 105, width: 172, height: 104 },
  ['crowd_row1_frame8']: { x: 1382, y: 105, width: 173, height: 104 },
  ['crowd_row1_frame9']: { x: 1555, y: 105, width: 173, height: 104 },
  ['crowd_row2_frame0']: { x: 0, y: 209, width: 173, height: 105 },
  ['crowd_row2_frame1']: { x: 173, y: 209, width: 173, height: 105 },
  ['crowd_row2_frame2']: { x: 346, y: 209, width: 172, height: 105 },
  ['crowd_row2_frame3']: { x: 518, y: 209, width: 173, height: 105 },
  ['crowd_row2_frame4']: { x: 691, y: 209, width: 173, height: 105 },
  ['crowd_row2_frame5']: { x: 864, y: 209, width: 173, height: 105 },
  ['crowd_row2_frame6']: { x: 1037, y: 209, width: 173, height: 105 },
  ['crowd_row2_frame7']: { x: 1210, y: 209, width: 172, height: 105 },
  ['crowd_row2_frame8']: { x: 1382, y: 209, width: 173, height: 105 },
  ['crowd_row2_frame9']: { x: 1555, y: 209, width: 173, height: 105 },
  ['crowd_row3_frame0']: { x: 0, y: 314, width: 173, height: 105 },
  ['crowd_row3_frame1']: { x: 173, y: 314, width: 173, height: 105 },
  ['crowd_row3_frame2']: { x: 346, y: 314, width: 172, height: 105 },
  ['crowd_row3_frame3']: { x: 518, y: 314, width: 173, height: 105 },
  ['crowd_row3_frame4']: { x: 691, y: 314, width: 173, height: 105 },
  ['crowd_row3_frame5']: { x: 864, y: 314, width: 173, height: 105 },
  ['crowd_row3_frame6']: { x: 1037, y: 314, width: 173, height: 105 },
  ['crowd_row3_frame7']: { x: 1210, y: 314, width: 172, height: 105 },
  ['crowd_row3_frame8']: { x: 1382, y: 314, width: 173, height: 105 },
  ['crowd_row3_frame9']: { x: 1555, y: 314, width: 173, height: 105 },
  ['crowd_row4_frame0']: { x: 0, y: 419, width: 173, height: 105 },
  ['crowd_row4_frame1']: { x: 173, y: 419, width: 173, height: 105 },
  ['crowd_row4_frame2']: { x: 346, y: 419, width: 172, height: 105 },
  ['crowd_row4_frame3']: { x: 518, y: 419, width: 173, height: 105 },
  ['crowd_row4_frame4']: { x: 691, y: 419, width: 173, height: 105 },
  ['crowd_row4_frame5']: { x: 864, y: 419, width: 173, height: 105 },
  ['crowd_row4_frame6']: { x: 1037, y: 419, width: 173, height: 105 },
  ['crowd_row4_frame7']: { x: 1210, y: 419, width: 172, height: 105 },
  ['crowd_row4_frame8']: { x: 1382, y: 419, width: 173, height: 105 },
  ['crowd_row4_frame9']: { x: 1555, y: 419, width: 173, height: 105 },
  ['crowd_row5_frame0']: { x: 0, y: 524, width: 173, height: 104 },
  ['crowd_row5_frame1']: { x: 173, y: 524, width: 173, height: 104 },
  ['crowd_row5_frame2']: { x: 346, y: 524, width: 172, height: 104 },
  ['crowd_row5_frame3']: { x: 518, y: 524, width: 173, height: 104 },
  ['crowd_row5_frame4']: { x: 691, y: 524, width: 173, height: 104 },
  ['crowd_row5_frame5']: { x: 864, y: 524, width: 173, height: 104 },
  ['crowd_row5_frame6']: { x: 1037, y: 524, width: 173, height: 104 },
  ['crowd_row5_frame7']: { x: 1210, y: 524, width: 172, height: 104 },
  ['crowd_row5_frame8']: { x: 1382, y: 524, width: 173, height: 104 },
  ['crowd_row5_frame9']: { x: 1555, y: 524, width: 173, height: 104 },
  ['crowd_row6_frame0']: { x: 0, y: 628, width: 173, height: 105 },
  ['crowd_row6_frame1']: { x: 173, y: 628, width: 173, height: 105 },
  ['crowd_row6_frame2']: { x: 346, y: 628, width: 172, height: 105 },
  ['crowd_row6_frame3']: { x: 518, y: 628, width: 173, height: 105 },
  ['crowd_row6_frame4']: { x: 691, y: 628, width: 173, height: 105 },
  ['crowd_row6_frame5']: { x: 864, y: 628, width: 173, height: 105 },
  ['crowd_row6_frame6']: { x: 1037, y: 628, width: 173, height: 105 },
  ['crowd_row6_frame7']: { x: 1210, y: 628, width: 172, height: 105 },
  ['crowd_row6_frame8']: { x: 1382, y: 628, width: 173, height: 105 },
  ['crowd_row6_frame9']: { x: 1555, y: 628, width: 173, height: 105 },
  ['crowd_row7_frame0']: { x: 0, y: 733, width: 173, height: 105 },
  ['crowd_row7_frame1']: { x: 173, y: 733, width: 173, height: 105 },
  ['crowd_row7_frame2']: { x: 346, y: 733, width: 172, height: 105 },
  ['crowd_row7_frame3']: { x: 518, y: 733, width: 173, height: 105 },
  ['crowd_row7_frame4']: { x: 691, y: 733, width: 173, height: 105 },
  ['crowd_row7_frame5']: { x: 864, y: 733, width: 173, height: 105 },
  ['crowd_row7_frame6']: { x: 1037, y: 733, width: 173, height: 105 },
  ['crowd_row7_frame7']: { x: 1210, y: 733, width: 172, height: 105 },
  ['crowd_row7_frame8']: { x: 1382, y: 733, width: 173, height: 105 },
  ['crowd_row7_frame9']: { x: 1555, y: 733, width: 173, height: 105 },
  ['crowd_row8_frame0']: { x: 0, y: 838, width: 173, height: 105 },
  ['crowd_row8_frame1']: { x: 173, y: 838, width: 173, height: 105 },
  ['crowd_row8_frame2']: { x: 346, y: 838, width: 172, height: 105 },
  ['crowd_row8_frame3']: { x: 518, y: 838, width: 173, height: 105 },
  ['crowd_row8_frame4']: { x: 691, y: 838, width: 173, height: 105 },
  ['crowd_row8_frame5']: { x: 864, y: 838, width: 173, height: 105 },
  ['crowd_row8_frame6']: { x: 1037, y: 838, width: 173, height: 105 },
  ['crowd_row8_frame7']: { x: 1210, y: 838, width: 172, height: 105 },
  ['crowd_row8_frame8']: { x: 1382, y: 838, width: 173, height: 105 },
  ['crowd_row8_frame9']: { x: 1555, y: 838, width: 173, height: 105 },
  ['crowd_row9_frame0']: { x: 0, y: 943, width: 173, height: 104 },
  ['crowd_row9_frame1']: { x: 173, y: 943, width: 173, height: 104 },
  ['crowd_row9_frame2']: { x: 346, y: 943, width: 172, height: 104 },
  ['crowd_row9_frame3']: { x: 518, y: 943, width: 173, height: 104 },
  ['crowd_row9_frame4']: { x: 691, y: 943, width: 173, height: 104 },
  ['crowd_row9_frame5']: { x: 864, y: 943, width: 173, height: 104 },
  ['crowd_row9_frame6']: { x: 1037, y: 943, width: 173, height: 104 },
  ['crowd_row9_frame7']: { x: 1210, y: 943, width: 172, height: 104 },
  ['crowd_row9_frame8']: { x: 1382, y: 943, width: 173, height: 104 },
  ['crowd_row9_frame9']: { x: 1555, y: 943, width: 173, height: 104 },
  ['crowd_row10_frame0']: { x: 0, y: 1047, width: 173, height: 105 },
  ['crowd_row10_frame1']: { x: 173, y: 1047, width: 173, height: 105 },
  ['crowd_row10_frame2']: { x: 346, y: 1047, width: 172, height: 105 },
  ['crowd_row10_frame3']: { x: 518, y: 1047, width: 173, height: 105 },
  ['crowd_row10_frame4']: { x: 691, y: 1047, width: 173, height: 105 },
  ['crowd_row10_frame5']: { x: 864, y: 1047, width: 173, height: 105 },
  ['crowd_row10_frame6']: { x: 1037, y: 1047, width: 173, height: 105 },
  ['crowd_row10_frame7']: { x: 1210, y: 1047, width: 172, height: 105 },
  ['crowd_row10_frame8']: { x: 1382, y: 1047, width: 173, height: 105 },
  ['crowd_row10_frame9']: { x: 1555, y: 1047, width: 173, height: 105 },
  ['crowd_row11_frame0']: { x: 0, y: 1152, width: 173, height: 105 },
  ['crowd_row11_frame1']: { x: 173, y: 1152, width: 173, height: 105 },
  ['crowd_row11_frame2']: { x: 346, y: 1152, width: 172, height: 105 },
  ['crowd_row11_frame3']: { x: 518, y: 1152, width: 173, height: 105 },
  ['crowd_row11_frame4']: { x: 691, y: 1152, width: 173, height: 105 },
  ['crowd_row11_frame5']: { x: 864, y: 1152, width: 173, height: 105 },
  ['crowd_row11_frame6']: { x: 1037, y: 1152, width: 173, height: 105 },
  ['crowd_row11_frame7']: { x: 1210, y: 1152, width: 172, height: 105 },
  ['crowd_row11_frame8']: { x: 1382, y: 1152, width: 173, height: 105 },
  ['crowd_row11_frame9']: { x: 1555, y: 1152, width: 173, height: 105 },
  ['crowd_row12_frame0']: { x: 0, y: 1257, width: 173, height: 104 },
  ['crowd_row12_frame1']: { x: 173, y: 1257, width: 173, height: 104 },
  ['crowd_row12_frame2']: { x: 346, y: 1257, width: 172, height: 104 },
  ['crowd_row12_frame3']: { x: 518, y: 1257, width: 173, height: 104 },
  ['crowd_row12_frame4']: { x: 691, y: 1257, width: 173, height: 104 },
  ['crowd_row12_frame5']: { x: 864, y: 1257, width: 173, height: 104 },
  ['crowd_row12_frame6']: { x: 1037, y: 1257, width: 173, height: 104 },
  ['crowd_row12_frame7']: { x: 1210, y: 1257, width: 172, height: 104 },
  ['crowd_row12_frame8']: { x: 1382, y: 1257, width: 173, height: 104 },
  ['crowd_row12_frame9']: { x: 1555, y: 1257, width: 173, height: 104 },
  ['crowd_row13_frame0']: { x: 0, y: 1361, width: 173, height: 105 },
  ['crowd_row13_frame1']: { x: 173, y: 1361, width: 173, height: 105 },
  ['crowd_row13_frame2']: { x: 346, y: 1361, width: 172, height: 105 },
  ['crowd_row13_frame3']: { x: 518, y: 1361, width: 173, height: 105 },
  ['crowd_row13_frame4']: { x: 691, y: 1361, width: 173, height: 105 },
  ['crowd_row13_frame5']: { x: 864, y: 1361, width: 173, height: 105 },
  ['crowd_row13_frame6']: { x: 1037, y: 1361, width: 173, height: 105 },
  ['crowd_row13_frame7']: { x: 1210, y: 1361, width: 172, height: 105 },
  ['crowd_row13_frame8']: { x: 1382, y: 1361, width: 173, height: 105 },
  ['crowd_row13_frame9']: { x: 1555, y: 1361, width: 173, height: 105 },
  ['crowd_row14_frame0']: { x: 0, y: 1466, width: 173, height: 105 },
  ['crowd_row14_frame1']: { x: 173, y: 1466, width: 173, height: 105 },
  ['crowd_row14_frame2']: { x: 346, y: 1466, width: 172, height: 105 },
  ['crowd_row14_frame3']: { x: 518, y: 1466, width: 173, height: 105 },
  ['crowd_row14_frame4']: { x: 691, y: 1466, width: 173, height: 105 },
  ['crowd_row14_frame5']: { x: 864, y: 1466, width: 173, height: 105 },
  ['crowd_row14_frame6']: { x: 1037, y: 1466, width: 173, height: 105 },
  ['crowd_row14_frame7']: { x: 1210, y: 1466, width: 172, height: 105 },
  ['crowd_row14_frame8']: { x: 1382, y: 1466, width: 173, height: 105 },
  ['crowd_row14_frame9']: { x: 1555, y: 1466, width: 173, height: 105 },
  ['crowd_row15_frame0']: { x: 0, y: 1571, width: 173, height: 105 },
  ['crowd_row15_frame1']: { x: 173, y: 1571, width: 173, height: 105 },
  ['crowd_row15_frame2']: { x: 346, y: 1571, width: 172, height: 105 },
  ['crowd_row15_frame3']: { x: 518, y: 1571, width: 173, height: 105 },
  ['crowd_row15_frame4']: { x: 691, y: 1571, width: 173, height: 105 },
  ['crowd_row15_frame5']: { x: 864, y: 1571, width: 173, height: 105 },
  ['crowd_row15_frame6']: { x: 1037, y: 1571, width: 173, height: 105 },
  ['crowd_row15_frame7']: { x: 1210, y: 1571, width: 172, height: 105 },
  ['crowd_row15_frame8']: { x: 1382, y: 1571, width: 173, height: 105 },
  ['crowd_row15_frame9']: { x: 1555, y: 1571, width: 173, height: 105 },
  ['crowd_row16_frame0']: { x: 0, y: 1676, width: 173, height: 104 },
  ['crowd_row16_frame1']: { x: 173, y: 1676, width: 173, height: 104 },
  ['crowd_row16_frame2']: { x: 346, y: 1676, width: 172, height: 104 },
  ['crowd_row16_frame3']: { x: 518, y: 1676, width: 173, height: 104 },
  ['crowd_row16_frame4']: { x: 691, y: 1676, width: 173, height: 104 },
  ['crowd_row16_frame5']: { x: 864, y: 1676, width: 173, height: 104 },
  ['crowd_row16_frame6']: { x: 1037, y: 1676, width: 173, height: 104 },
  ['crowd_row16_frame7']: { x: 1210, y: 1676, width: 172, height: 104 },
  ['crowd_row16_frame8']: { x: 1382, y: 1676, width: 173, height: 104 },
  ['crowd_row16_frame9']: { x: 1555, y: 1676, width: 173, height: 104 },
  ['crowd_row17_frame0']: { x: 0, y: 1780, width: 173, height: 105 },
  ['crowd_row17_frame1']: { x: 173, y: 1780, width: 173, height: 105 },
  ['crowd_row17_frame2']: { x: 346, y: 1780, width: 172, height: 105 },
  ['crowd_row17_frame3']: { x: 518, y: 1780, width: 173, height: 105 },
  ['crowd_row17_frame4']: { x: 691, y: 1780, width: 173, height: 105 },
  ['crowd_row17_frame5']: { x: 864, y: 1780, width: 173, height: 105 },
  ['crowd_row17_frame6']: { x: 1037, y: 1780, width: 173, height: 105 },
  ['crowd_row17_frame7']: { x: 1210, y: 1780, width: 172, height: 105 },
  ['crowd_row17_frame8']: { x: 1382, y: 1780, width: 173, height: 105 },
  ['crowd_row17_frame9']: { x: 1555, y: 1780, width: 173, height: 105 },
  ['crowd_row18_frame0']: { x: 0, y: 1885, width: 173, height: 105 },
  ['crowd_row18_frame1']: { x: 173, y: 1885, width: 173, height: 105 },
  ['crowd_row18_frame2']: { x: 346, y: 1885, width: 172, height: 105 },
  ['crowd_row18_frame3']: { x: 518, y: 1885, width: 173, height: 105 },
  ['crowd_row18_frame4']: { x: 691, y: 1885, width: 173, height: 105 },
  ['crowd_row18_frame5']: { x: 864, y: 1885, width: 173, height: 105 },
  ['crowd_row18_frame6']: { x: 1037, y: 1885, width: 173, height: 105 },
  ['crowd_row18_frame7']: { x: 1210, y: 1885, width: 172, height: 105 },
  ['crowd_row18_frame8']: { x: 1382, y: 1885, width: 173, height: 105 },
  ['crowd_row18_frame9']: { x: 1555, y: 1885, width: 173, height: 105 },
  ['crowd_row19_frame0']: { x: 0, y: 1990, width: 173, height: 105 },
  ['crowd_row19_frame1']: { x: 173, y: 1990, width: 173, height: 105 },
  ['crowd_row19_frame2']: { x: 346, y: 1990, width: 172, height: 105 },
  ['crowd_row19_frame3']: { x: 518, y: 1990, width: 173, height: 105 },
  ['crowd_row19_frame4']: { x: 691, y: 1990, width: 173, height: 105 },
  ['crowd_row19_frame5']: { x: 864, y: 1990, width: 173, height: 105 },
  ['crowd_row19_frame6']: { x: 1037, y: 1990, width: 173, height: 105 },
  ['crowd_row19_frame7']: { x: 1210, y: 1990, width: 172, height: 105 },
  ['crowd_row19_frame8']: { x: 1382, y: 1990, width: 173, height: 105 },
  ['crowd_row19_frame9']: { x: 1555, y: 1990, width: 173, height: 105 },
  ['crowd_row20_frame0']: { x: 0, y: 2095, width: 173, height: 104 },
  ['crowd_row20_frame1']: { x: 173, y: 2095, width: 173, height: 104 },
  ['crowd_row20_frame2']: { x: 346, y: 2095, width: 172, height: 104 },
  ['crowd_row20_frame3']: { x: 518, y: 2095, width: 173, height: 104 },
  ['crowd_row20_frame4']: { x: 691, y: 2095, width: 173, height: 104 },
  ['crowd_row20_frame5']: { x: 864, y: 2095, width: 173, height: 104 },
  ['crowd_row20_frame6']: { x: 1037, y: 2095, width: 173, height: 104 },
  ['crowd_row20_frame7']: { x: 1210, y: 2095, width: 172, height: 104 },
  ['crowd_row20_frame8']: { x: 1382, y: 2095, width: 173, height: 104 },
  ['crowd_row20_frame9']: { x: 1555, y: 2095, width: 173, height: 104 },
  ['crowd_row21_frame0']: { x: 0, y: 2199, width: 173, height: 105 },
  ['crowd_row21_frame1']: { x: 173, y: 2199, width: 173, height: 105 },
  ['crowd_row21_frame2']: { x: 346, y: 2199, width: 172, height: 105 },
  ['crowd_row21_frame3']: { x: 518, y: 2199, width: 173, height: 105 },
  ['crowd_row21_frame4']: { x: 691, y: 2199, width: 173, height: 105 },
  ['crowd_row21_frame5']: { x: 864, y: 2199, width: 173, height: 105 },
  ['crowd_row21_frame6']: { x: 1037, y: 2199, width: 173, height: 105 },
  ['crowd_row21_frame7']: { x: 1210, y: 2199, width: 172, height: 105 },
  ['crowd_row21_frame8']: { x: 1382, y: 2199, width: 173, height: 105 },
  ['crowd_row21_frame9']: { x: 1555, y: 2199, width: 173, height: 105 },
};

/** Número de filas (personajes/animales) de la rejilla secundaria. */
export const CROWD_ROW_COUNT = 22;

/** Número de cuadros por ciclo de carrera. */
export const CROWD_FRAMES_PER_ROW = 10;

/** Las primeras 20 filas son civiles; las dos últimas, animales. */
export const CROWD_CIVILIAN_ROW_COUNT = 20;

/** Clave de textura de un cuadro de la multitud. */
export function crowdTextureKey(row: number, frame: number): string {
  return `crowd_row${row}_frame${frame}`;
}

/** Clave de la animación nativa de una fila de la multitud. */
export function crowdAnimationKey(row: number): string {
  return `crowd_anim_row_${row}`;
}

/** Categoría de edificio correspondiente a cada fila de la rejilla. */
export const BUILDING_CATEGORY_BY_ROW = [
  'ramen',
  'diner',
  'tower',
  'bunker',
  'urban_ruins',
] as const;

export type BuildingCategory =
  (typeof BUILDING_CATEGORY_BY_ROW)[number];

/** Columnas intactas (0-3) de `building_grid.png`. */
export const BUILDING_INTACT_COLUMNS = [0, 1, 2, 3] as const;

/** Columnas dañadas/incendiadas (4-6) de `building_grid.png`. */
export const BUILDING_DAMAGED_COLUMNS = [4, 5, 6] as const;

/** Columnas en ruinas/colapsadas/escombros (7-9) de `building_grid.png`. */
export const BUILDING_RUIN_COLUMNS = [7, 8, 9] as const;

/** Nivel de caos visual asociado a un distrito. */
export type BuildingChaosLevel = 'stable' | 'chaotic' | 'warzone';

/**
 * Mapeo explícito de los distritos reales del juego a categorías permitidas.
 * Los distritos no listados se resuelven por palabras clave de id/nombre.
 */
export const DISTRICT_BUILDING_CATEGORIES: Readonly<
  Record<string, readonly BuildingCategory[]>
> = {
  d01_slums: ['ramen', 'diner', 'urban_ruins'],
  d02_industrial: ['bunker', 'tower', 'urban_ruins'],
  d03_port: ['bunker', 'tower', 'urban_ruins'],
  d04_market: ['ramen', 'diner', 'urban_ruins'],
  d05_core: ['tower', 'diner'],
  d06_cyberhub: ['tower', 'diner'],
  d07_financial: ['tower', 'diner'],
  d08_pneumatic_clinic: ['tower', 'diner'],
  d09_orbital_port: ['bunker', 'tower', 'urban_ruins'],
  d10_solar_refinery: ['bunker', 'tower', 'urban_ruins'],
  d11_sunken_gardens: ['ramen', 'diner', 'urban_ruins'],
  d12_salt_boilers: ['bunker', 'tower', 'urban_ruins'],
  d13_star_lookout: ['tower', 'diner'],
  d14_wind_pass: ['ramen', 'diner', 'urban_ruins'],
  d15_central_dome: ['tower', 'diner'],
};

/** Nivel de caos visual por distrito real. */
export const DISTRICT_BUILDING_CHAOS: Readonly<
  Record<string, BuildingChaosLevel>
> = {
  d01_slums: 'warzone',
  d02_industrial: 'chaotic',
  d03_port: 'chaotic',
  d04_market: 'warzone',
  d05_core: 'stable',
  d06_cyberhub: 'stable',
  d07_financial: 'stable',
  d08_pneumatic_clinic: 'stable',
  d09_orbital_port: 'chaotic',
  d10_solar_refinery: 'chaotic',
  d11_sunken_gardens: 'chaotic',
  d12_salt_boilers: 'chaotic',
  d13_star_lookout: 'stable',
  d14_wind_pass: 'chaotic',
  d15_central_dome: 'stable',
};

/** Normaliza un id/nombre para comparar palabras clave sin acentos. */
function normalizeDistrictText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Categorías de edificio para un distrito: primero el mapeo por id y, si no
 * existe, por palabras clave de comida/ocio, corporativo o industrial.
 */
export function getBuildingCategoriesForDistrict(
  districtId?: string,
  districtName?: string,
): readonly BuildingCategory[] {
  const byId = districtId
    ? DISTRICT_BUILDING_CATEGORIES[districtId]
    : undefined;
  if (byId) {
    return byId;
  }

  const text = normalizeDistrictText(`${districtId ?? ''} ${districtName ?? ''}`);

  if (
    /(ramen|diner|market|mercado|comida|ocio|slum|bajos|neon)/.test(text)
  ) {
    return ['ramen', 'diner'];
  }
  if (
    /(corporate|corp|nexus|downtown|financial|financiero|cyberhub|core|nodo|torre|centro)/.test(
      text,
    )
  ) {
    return ['tower', 'diner'];
  }
  if (
    /(industrial|fundicion|port|puerto|bunker|tactical|tactico|fortific|tower)/.test(
      text,
    )
  ) {
    return ['bunker', 'tower'];
  }

  return BUILDING_CATEGORY_BY_ROW;
}

/**
 * Nivel de caos visual de un distrito. Se detectan primero los distritos
 * explícitos y después etiquetas como mercado negro, zona de guerra o
 * suburbio dañado; los industriales quedan como caóticos y el resto,
 * estable.
 */
export function getBuildingChaosLevel(
  districtId?: string,
  districtName?: string,
): BuildingChaosLevel {
  const byId = districtId ? DISTRICT_BUILDING_CHAOS[districtId] : undefined;
  if (byId) {
    return byId;
  }

  const text = normalizeDistrictText(`${districtId ?? ''} ${districtName ?? ''}`);
  if (
    /(mercado negro|zona de guerra|suburbio|warzone|slums?|bajos|hostil|invasion|caos|destruido|dano|ruina)/.test(
      text,
    )
  ) {
    return 'warzone';
  }
  if (
    /(industrial|fundicion|puerto|port|tactico|tactical|bunker|militar|fortific)/.test(
      text,
    )
  ) {
    return 'chaotic';
  }
  return 'stable';
}

/**
 * Pool ponderado de claves de `BUILDING_GRID_REGIONS` para un distrito.
 *
 * - Estable: categorías del distrito, columnas 0-3 y daño puntual en la 4.
 * - Caótico: categorías del distrito más `urban_ruins`; todas las columnas,
 *   con las ruinas (7-9) duplicadas.
 * - Zona de guerra: todas las filas, columnas intactas una vez, dañadas
 *   duplicadas y ruinas triplicadas, especialmente `urban_ruins`.
 *
 * Las repeticiones del pool son pesos de selección aleatoria.
 */
export function getBuildingTexturePool(
  districtId?: string,
  districtName?: string,
  chaosLevel: BuildingChaosLevel = getBuildingChaosLevel(
    districtId,
    districtName,
  ),
): readonly string[] {
  const categories =
    chaosLevel === 'warzone'
      ? BUILDING_CATEGORY_BY_ROW
      : getBuildingCategoriesForDistrict(districtId, districtName);
  const activeCategories: readonly BuildingCategory[] =
    chaosLevel === 'stable'
      ? categories
      : Array.from(new Set([...categories, 'urban_ruins'] as const));
  const pool: string[] = [];

  const addKey = (row: number, column: number, times: number): void => {
    const key = `building_row${row}_col${column}`;
    if (key in BUILDING_GRID_REGIONS) {
      for (let i = 0; i < times; i += 1) {
        pool.push(key);
      }
    }
  };

  for (const [row, category] of BUILDING_CATEGORY_BY_ROW.entries()) {
    if (!activeCategories.includes(category)) {
      continue;
    }

    if (chaosLevel === 'stable') {
      for (const column of BUILDING_INTACT_COLUMNS) {
        addKey(row, column, 1);
      }
      addKey(row, 4, 1);
    } else if (chaosLevel === 'chaotic') {
      for (const column of BUILDING_INTACT_COLUMNS) {
        addKey(row, column, 1);
      }
      for (const column of BUILDING_DAMAGED_COLUMNS) {
        addKey(row, column, 1);
      }
      for (const column of BUILDING_RUIN_COLUMNS) {
        addKey(row, column, 2);
      }
      if (category === 'urban_ruins') {
        for (const column of BUILDING_RUIN_COLUMNS) {
          addKey(row, column, 1);
        }
      }
    } else {
      for (const column of BUILDING_INTACT_COLUMNS) {
        addKey(row, column, 1);
      }
      for (const column of BUILDING_DAMAGED_COLUMNS) {
        addKey(row, column, 2);
      }
      for (const column of BUILDING_RUIN_COLUMNS) {
        addKey(row, column, 3);
      }
      if (category === 'urban_ruins') {
        for (const column of BUILDING_RUIN_COLUMNS) {
          addKey(row, column, 1);
        }
      }
    }
  }

  return pool;
}

/**
 * Distancia de color máxima (canales RGB) para considerar que un píxel del
 * borde pertenece al fondo claro de la rejilla.
 */
const GRID_BACKGROUND_TOLERANCE = 48;

/** Tamaño mínimo de la caja visible para aceptar una región extraída. */
const GRID_MIN_VISIBLE_SIZE = 24;

/**
 * Cajas visibles de los sprites extraídos de la rejilla, medidas al recortar
 * el fondo. `TextureSizing` las usa para escalar y centrar el cuerpo sin
 * tablas de medidas acopladas a una imagen concreta.
 */
const gridSpriteBounds = new Map<string, SpriteRegion>();

/** Caja visible de un sprite extraído de la rejilla, si ya se recortó. */
export function getGridSpriteBounds(key: string): SpriteRegion | undefined {
  return gridSpriteBounds.get(key);
}

/**
 * Encola con `load.image` los sprites externos que aún no existan. Se llama
 * desde `preload()` de cualquier escena: si otra escena ya los cargó, no se
 * vuelven a descargar. Los archivos ausentes se avisan y quedan cubiertos por
 * las texturas procedurales.
 */
export function preloadExternalSprites(scene: Phaser.Scene): void {
  for (const [key, file] of Object.entries(EXTERNAL_SPRITE_FILES)) {
    if (!scene.textures.exists(key)) {
      scene.load.image(key, `${EXTERNAL_SPRITE_BASE}/${file}`);
    }
  }

  scene.load.on(
    Phaser.Loader.Events.FILE_LOAD_ERROR,
    (file: Phaser.Loader.File) => {
      console.warn(
        `[assets] ${file.src} no disponible; se usará la textura procedural.`,
      );
    },
  );
}

/** Props urbanos decorativos. */
export const PROP_TEXTURE_KEYS = {
  farola: 'farola',
  hidrante: 'hidrante',
  senal: 'señal',
  crater: 'crater',
  fuego: 'fuego',
} as const;

/** Destello de boca de cañón. */
export const MUZZLE_FLASH_TEXTURE_KEY = 'muzzle-flash';

/** Partícula procedural suave para el humo de los edificios. */
export const SMOKE_PARTICLE_TEXTURE_KEY = 'smoke-particle';

/** Partícula procedural cálida para llamas y chispas. */
export const FLAME_PARTICLE_TEXTURE_KEY = 'flame-particle';

/** Partícula procedural de polvo para los pies al correr. */
export const DUST_PARTICLE_TEXTURE_KEY = 'dust-particle';

/** Texturas procedurales de las recompensas recogibles del distrito. */
export const PICKUP_TEXTURE_KEYS = {
  shield: 'pickup-shield',
  weapon: 'pickup-weapon',
  vehicle: 'pickup-vehicle',
  money: 'pickup-money',
} as const;

/** Claves individuales extraídas de `district_pickups_grid.png` (frames 0-11). */
export const DISTRICT_PICKUP_TEXTURE_KEYS: readonly string[] = Array.from(
  { length: 12 },
  (_, index) => `district_pickup_${index}`,
);

export const DISTRICT_PICKUP_REGIONS: Readonly<Record<string, SpriteRegion>> =
  Object.fromEntries(
    DISTRICT_PICKUP_TEXTURE_KEYS.map((key, index) => [
      key,
      {
        x: (index % 6) * 448,
        y: Math.floor(index / 6) * 756,
        width: 448,
        height: 756,
      },
    ]),
  );

const CHARACTER_SIZE = 48;
const VEHICLE_WIDTH = 76;
const VEHICLE_HEIGHT = 44;

type RunnerWeapon = 'rotary' | 'smg' | 'shotgun' | 'drone';
type RunnerHead = 'helmet' | 'hair' | 'drone';

interface RunnerStyle {
  key: string;
  primary: number;
  primaryDark: number;
  secondary: number;
  neon: number;
  helmet: number;
  helmetDark: number;
  boots: number;
  weapon: RunnerWeapon;
  head: RunnerHead;
  hair?: number;
  skin?: number;
}

const RUNNER_STYLES: RunnerStyle[] = [
  {
    key: RUNNER_TEXTURE_KEYS.rex,
    primary: 0x94a3b8,
    primaryDark: 0x334155,
    secondary: 0x64748b,
    neon: 0x22d3ee,
    helmet: 0xcbd5e1,
    helmetDark: 0x1e293b,
    boots: 0x0f172a,
    weapon: 'rotary',
    head: 'helmet',
  },
  {
    key: RUNNER_TEXTURE_KEYS.val,
    primary: 0xa855f7,
    primaryDark: 0x4c1d95,
    secondary: 0xd946ef,
    neon: 0xff2bd6,
    helmet: 0xe9d5ff,
    helmetDark: 0x312e81,
    boots: 0x1e1b4b,
    weapon: 'smg',
    head: 'helmet',
  },
  {
    key: RUNNER_TEXTURE_KEYS.kai,
    primary: 0x8b5e3c,
    primaryDark: 0x4a3524,
    secondary: 0xa16207,
    neon: 0xfbbf24,
    helmet: 0x3f2d20,
    helmetDark: 0x1c1917,
    boots: 0x292524,
    weapon: 'shotgun',
    head: 'hair',
    hair: 0x1f2937,
    skin: 0xd8a07a,
  },
  {
    key: RUNNER_TEXTURE_KEYS.chip,
    primary: 0xe0f2fe,
    primaryDark: 0x0e7490,
    secondary: 0x22d3ee,
    neon: 0x67e8f9,
    helmet: 0xf8fafc,
    helmetDark: 0x0891b2,
    boots: 0x155e75,
    weapon: 'drone',
    head: 'drone',
  },
  {
    key: RUNNER_TEXTURE_KEYS.fallback,
    primary: 0x22d3ee,
    primaryDark: 0x164e63,
    secondary: 0x0ea5e9,
    neon: 0xa5f3fc,
    helmet: 0xcffafe,
    helmetDark: 0x155e75,
    boots: 0x0c4a6e,
    weapon: 'smg',
    head: 'helmet',
  },
];

export class TextureGenerator {
  /** Extrae los 12 pickups de calle con fondo recortado, si la hoja está cargada. */
  static ensureDistrictPickupTextures(scene: Phaser.Scene): void {
    TextureGenerator.extractSpriteGrid(
      scene,
      'district_pickups',
      DISTRICT_PICKUP_REGIONS,
    );
  }

  /** Genera todas las texturas que falten en la escena. */
  static generateAll(scene: Phaser.Scene): void {
    // Primero las rejillas: si existen, sus recortes ocupan las claves de
    // enemigos y vehículos, y las generaciones procedurales de abajo se saltan
    // por `textures.exists`.
    TextureGenerator.extractSpriteGrid(
      scene,
      RUNNER_GRID_KEY,
      RUNNER_GRID_REGIONS,
    );
    TextureGenerator.extractSpriteGrid(
      scene,
      'district_pickups',
      DISTRICT_PICKUP_REGIONS,
    );
    TextureGenerator.extractSpriteGrid(
      scene,
      ENEMY_GRID_KEY,
      ENEMY_GRID_REGIONS,
    );
    TextureGenerator.extractSpriteGrid(
      scene,
      VEHICLE_GRID_KEY,
      VEHICLE_GRID_REGIONS,
    );
    TextureGenerator.extractSpriteGrid(
      scene,
      BUILDING_GRID_KEY,
      BUILDING_GRID_REGIONS,
    );
    TextureGenerator.extractSpriteGrid(
      scene,
      SECONDARY_GRID_KEY,
      SECONDARY_GRID_REGIONS,
    );

    // Respaldo procedural por cuadro si falta la rejilla o un recorte.
    for (let row = 0; row < CROWD_ROW_COUNT; row += 1) {
      for (let frame = 0; frame < CROWD_FRAMES_PER_ROW; frame += 1) {
        TextureGenerator.generateSecondaryFallback(
          scene,
          crowdTextureKey(row, frame),
          row,
          frame,
        );
      }
    }
    TextureGenerator.registerCrowdAnimations(scene);

    for (const style of RUNNER_STYLES) {
      TextureGenerator.generateRunner(scene, style);
    }

    TextureGenerator.generateEnemy(scene, ENEMY_TEXTURES[0], false);
    TextureGenerator.generateEnemy(scene, ENEMY_TEXTURES[1], true);
    TextureGenerator.registerEnemyAnimations(scene);
    TextureGenerator.generateArmoredVehicle(scene);
    TextureGenerator.generatePoliceVehicle(scene);
    TextureGenerator.generateSedan(scene);
    TextureGenerator.generateFarola(scene);
    TextureGenerator.generateHidrante(scene);
    TextureGenerator.generateSenal(scene);
    TextureGenerator.generateCrater(scene);
    TextureGenerator.generateFuego(scene);
    TextureGenerator.generateMuzzleFlash(scene);
    TextureGenerator.generateSmokeParticle(scene);
    TextureGenerator.generateFlameParticle(scene);
    TextureGenerator.generateDustParticle(scene);
    TextureGenerator.generatePickupTextures(scene);
  }

  // -------------------------------------------------------------------------
  // Rejillas de sprites
  // -------------------------------------------------------------------------

  /**
   * Extrae de `gridKey` las regiones indicadas como texturas individuales,
   * recortando el fondo claro. Si la rejilla no está cargada, o una región no
   * deja píxeles visibles, la clave se queda sin textura y su generador
   * procedural dibuja el respaldo.
   */
  private static extractSpriteGrid(
    scene: Phaser.Scene,
    gridKey: string,
    regions: Readonly<Record<string, SpriteRegion>>,
  ): void {
    if (!scene.textures.exists(gridKey)) {
      return;
    }

    const source = scene.textures.get(gridKey).getSourceImage();
    if (
      !(source instanceof HTMLImageElement) &&
      !(source instanceof HTMLCanvasElement)
    ) {
      return;
    }
    const sourceWidth = source.width;
    const sourceHeight = source.height;

    for (const [key, region] of Object.entries(regions)) {
      if (scene.textures.exists(key)) {
        continue;
      }

      // Recorta la región a los límites reales de la hoja.
      const x = Phaser.Math.Clamp(Math.round(region.x), 0, sourceWidth - 1);
      const y = Phaser.Math.Clamp(Math.round(region.y), 0, sourceHeight - 1);
      const width = Math.min(Math.round(region.width), sourceWidth - x);
      const height = Math.min(Math.round(region.height), sourceHeight - y);
      if (width <= 0 || height <= 0) {
        continue;
      }

      const texture = scene.textures.createCanvas(key, width, height);
      if (!texture) {
        continue;
      }

      const context = texture.context;
      context.clearRect(0, 0, width, height);
      context.drawImage(source, x, y, width, height, 0, 0, width, height);

      const imageData = context.getImageData(0, 0, width, height);
      const bounds = TextureGenerator.cutLightBackground(imageData);
      if (!bounds) {
        // Región vacía: se descarta para que se dibuje el respaldo.
        scene.textures.remove(key);
        continue;
      }

      context.putImageData(imageData, 0, 0);
      texture.refresh();
      gridSpriteBounds.set(key, bounds);
    }
  }

  /**
   * Hace transparente el fondo claro conectado con el borde de la región y
   * devuelve la caja de píxeles que quedan visibles. Al inundar solo desde el
   * borde no se perforan zonas claras internas del personaje (ojos, brillos o
   * placas de armadura).
   */
  private static cutLightBackground(
    imageData: ImageData,
  ): SpriteRegion | null {
    const { data, width, height } = imageData;
    const [bgR, bgG, bgB] = TextureGenerator.sampleBorderColor(
      data,
      width,
      height,
    );
    const toleranceSq = GRID_BACKGROUND_TOLERANCE ** 2;
    const visited = new Uint8Array(width * height);
    const stack: number[] = [];

    const isBackground = (index: number): boolean => {
      const offset = index * 4;
      if (data[offset + 3] === 0) {
        return true;
      }
      const dr = data[offset]! - bgR;
      const dg = data[offset + 1]! - bgG;
      const db = data[offset + 2]! - bgB;
      return dr * dr + dg * dg + db * db <= toleranceSq;
    };

    const push = (index: number): void => {
      if (visited[index] === 0 && isBackground(index)) {
        visited[index] = 1;
        stack.push(index);
      }
    };

    for (let x = 0; x < width; x += 1) {
      push(x);
      push((height - 1) * width + x);
    }
    for (let y = 0; y < height; y += 1) {
      push(y * width);
      push(y * width + width - 1);
    }

    while (stack.length > 0) {
      const index = stack.pop()!;
      data[index * 4 + 3] = 0;

      const x = index % width;
      const y = (index - x) / width;
      if (x > 0) push(index - 1);
      if (x < width - 1) push(index + 1);
      if (y > 0) push(index - width);
      if (y < height - 1) push(index + width);
    }

    // Caja de los píxeles que siguen visibles.
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[(y * width + x) * 4 + 3] === 0) {
          continue;
        }
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }

    if (
      maxX - minX + 1 < GRID_MIN_VISIBLE_SIZE ||
      maxY - minY + 1 < GRID_MIN_VISIBLE_SIZE
    ) {
      return null;
    }

    return {
      x: minX,
      y: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
    };
  }

  /** Color mediano del borde: el fondo claro de la rejilla, de forma robusta. */
  private static sampleBorderColor(
    data: Uint8ClampedArray,
    width: number,
    height: number,
  ): [number, number, number] {
    const reds: number[] = [];
    const greens: number[] = [];
    const blues: number[] = [];

    const add = (x: number, y: number): void => {
      const offset = (y * width + x) * 4;
      reds.push(data[offset]!);
      greens.push(data[offset + 1]!);
      blues.push(data[offset + 2]!);
    };

    for (let x = 0; x < width; x += 4) {
      add(x, 0);
      add(x, height - 1);
    }
    for (let y = 0; y < height; y += 4) {
      add(0, y);
      add(width - 1, y);
    }

    const median = (values: number[]): number => {
      values.sort((a, b) => a - b);
      return values[Math.floor(values.length / 2)]!;
    };

    return [median(reds), median(greens), median(blues)];
  }

  private static begin(scene: Phaser.Scene): Phaser.GameObjects.Graphics {
    return scene.make.graphics({ x: 0, y: 0 }, false);
  }

  private static finish(
    graphics: Phaser.GameObjects.Graphics,
    key: string,
    width: number,
    height: number,
  ): void {
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  // -------------------------------------------------------------------------
  // Runners
  // -------------------------------------------------------------------------

  private static generateRunner(
    scene: Phaser.Scene,
    style: RunnerStyle,
  ): void {
    if (scene.textures.exists(style.key)) {
      return;
    }

    const graphics = TextureGenerator.begin(scene);

    if (style.head === 'drone') {
      TextureGenerator.drawMedicDrone(graphics);
    } else {
      TextureGenerator.drawHumanoid(graphics, style);
    }

    TextureGenerator.finish(
      graphics,
      style.key,
      CHARACTER_SIZE,
      CHARACTER_SIZE,
    );
  }

  private static drawHumanoid(
    graphics: Phaser.GameObjects.Graphics,
    style: RunnerStyle,
  ): void {
    const g = graphics;

    // Sombra proyectada en el suelo.
    g.fillStyle(0x000000, 0.3);
    g.fillEllipse(24, 40, 30, 9);

    // Botas y piernas.
    g.fillStyle(style.boots, 1);
    g.fillRoundedRect(16, 29, 7, 11, 3);
    g.fillRoundedRect(25, 29, 7, 11, 3);
    g.fillStyle(style.neon, 0.85);
    g.fillRect(17, 31, 5, 1.5);
    g.fillRect(26, 31, 5, 1.5);

    // Mochila / volumen trasero para dar profundidad.
    g.fillStyle(style.primaryDark, 1);
    g.fillRoundedRect(10, 19, 6, 10, 3);

    // Torso.
    g.fillStyle(style.primaryDark, 1);
    g.fillRoundedRect(13, 16, 22, 18, 7);
    g.fillStyle(style.primary, 1);
    g.fillRoundedRect(15, 17, 18, 15, 6);

    // Placa pectoral y línea neón.
    g.fillStyle(style.secondary, 0.95);
    g.fillRoundedRect(19, 19, 10, 10, 4);
    g.lineStyle(1.5, style.neon, 0.9);
    g.lineBetween(17, 27, 32, 27);

    // Hombreras.
    g.fillStyle(style.secondary, 1);
    g.fillCircle(15, 18, 5.5);
    g.fillCircle(33, 18, 5.5);
    g.lineStyle(1, style.neon, 0.55);
    g.strokeCircle(15, 18, 5.5);
    g.strokeCircle(33, 18, 5.5);

    // Brazos.
    g.fillStyle(style.primaryDark, 1);
    g.fillRoundedRect(11, 21, 8, 5, 2.5);
    g.fillRoundedRect(29, 21, 8, 5, 2.5);

    // Cabeza / casco.
    if (style.head === 'hair' && style.hair !== undefined) {
      g.fillStyle(style.hair, 1);
      g.fillCircle(24, 11, 7.5);
      g.fillStyle(style.skin ?? 0xd8a07a, 1);
      g.fillCircle(27.5, 12, 4.5);
      g.fillStyle(style.neon, 0.9);
      g.fillRect(21, 7.5, 8, 1.5);
    } else {
      g.fillStyle(style.helmetDark, 1);
      g.fillCircle(25, 11, 8);
      g.fillStyle(style.helmet, 1);
      g.fillCircle(25, 10.5, 6.5);
      g.fillStyle(style.neon, 1);
      g.fillRoundedRect(25, 8, 7.5, 3.5, 1.75);
      g.lineStyle(1, style.neon, 0.6);
      g.lineBetween(19, 5, 22, 8);
    }

    TextureGenerator.drawRunnerWeapon(g, style);
  }

  private static drawRunnerWeapon(
    graphics: Phaser.GameObjects.Graphics,
    style: RunnerStyle,
  ): void {
    const g = graphics;

    switch (style.weapon) {
      case 'rotary': {
        // Cañón rotativo grande.
        g.fillStyle(0x1f2937, 1);
        g.fillRoundedRect(30, 21, 9, 9, 3);
        g.fillStyle(0x374151, 1);
        g.fillCircle(36, 25.5, 5.5);
        g.lineStyle(1, 0x94a3b8, 1);
        g.strokeCircle(36, 25.5, 5.5);
        g.fillStyle(0x9ca3af, 1);
        g.fillRect(41, 23, 6, 1.4);
        g.fillRect(41, 25, 6, 1.4);
        g.fillRect(41, 27, 6, 1.4);
        g.fillStyle(0xffb703, 0.95);
        g.fillCircle(47, 25.5, 1.5);
        g.fillStyle(0x111827, 1);
        g.fillRoundedRect(30, 28, 6, 4, 1.5);
        break;
      }

      case 'smg': {
        // Subfusil EMP.
        g.fillStyle(0x111827, 1);
        g.fillRoundedRect(30, 23, 12, 5, 2);
        g.fillStyle(0x64748b, 1);
        g.fillRect(42, 24.2, 5, 2);
        g.fillStyle(0x0f172a, 1);
        g.fillRoundedRect(34, 28, 3, 5, 1);
        g.fillStyle(style.neon, 0.95);
        g.fillRect(37, 24, 4, 1.6);
        g.fillStyle(0xff2bd6, 0.35);
        g.fillCircle(40, 25.5, 3);
        break;
      }

      case 'shotgun': {
        // Escopeta de plasma.
        g.fillStyle(0x4a3524, 1);
        g.fillRoundedRect(30, 22.5, 11, 6, 2.5);
        g.fillStyle(0x94a3b8, 1);
        g.fillRect(41, 24, 6, 3);
        g.fillStyle(0x1f2937, 1);
        g.fillRoundedRect(38, 27.5, 5, 2.5, 1);
        g.fillStyle(0xa855f7, 0.35);
        g.fillCircle(35, 25.5, 4);
        g.fillStyle(0xd8b4fe, 1);
        g.fillCircle(35, 25.5, 2.2);
        break;
      }

      case 'drone':
      default:
        break;
    }
  }

  private static drawMedicDrone(
    graphics: Phaser.GameObjects.Graphics,
  ): void {
    const g = graphics;
    const rotors: Array<[number, number]> = [
      [-10, -9],
      [10, -9],
      [-10, 9],
      [10, 9],
    ];

    // Sombra en el suelo, separada del dron.
    g.fillStyle(0x000000, 0.3);
    g.fillEllipse(24, 41, 26, 8);

    // Brazos y rotores.
    for (const [dx, dy] of rotors) {
      g.lineStyle(2, 0x64748b, 0.9);
      g.lineBetween(24, 24, 24 + dx, 24 + dy);
      g.fillStyle(0x0f172a, 0.85);
      g.fillEllipse(24 + dx, 24 + dy, 13, 4.5);
      g.lineStyle(1, 0x22d3ee, 0.8);
      g.strokeEllipse(24 + dx, 24 + dy, 13, 4.5);
      g.fillStyle(0xe0f2fe, 1);
      g.fillCircle(24 + dx, 24 + dy, 1.4);
    }

    // Cuerpo blanco con aro cian.
    g.fillStyle(0xe0f2fe, 1);
    g.fillCircle(24, 24, 9.5);
    g.lineStyle(2, 0x22d3ee, 1);
    g.strokeCircle(24, 24, 9.5);
    g.lineStyle(1, 0xffffff, 0.6);
    g.strokeCircle(24, 24, 6);

    // Cruz médica.
    g.fillStyle(0x06b6d4, 1);
    g.fillRect(22.5, 19, 3, 10);
    g.fillRect(19, 22.5, 10, 3);

    // Núcleo.
    g.fillStyle(0xffffff, 1);
    g.fillCircle(24, 24, 2.4);

    // Antena.
    g.lineStyle(1, 0x67e8f9, 0.9);
    g.lineBetween(24, 15, 24, 9);
    g.fillStyle(0x67e8f9, 1);
    g.fillCircle(24, 8.5, 1.4);
  }

  // -------------------------------------------------------------------------
  // Enemigos
  // -------------------------------------------------------------------------

  /** Registra los ciclos de caminata/disparo de grunt y heavy si existen. */
  private static registerEnemyAnimations(scene: Phaser.Scene): void {
    const cycles: Array<{
      kind: EnemyKind;
      mode: 'walk' | 'fire';
      frameRate: number;
    }> = [
      { kind: 'grunt', mode: 'walk', frameRate: 10 },
      { kind: 'grunt', mode: 'fire', frameRate: 12 },
      { kind: 'heavy', mode: 'walk', frameRate: 8 },
      { kind: 'heavy', mode: 'fire', frameRate: 10 },
    ];

    for (const cycle of cycles) {
      const animationKey = enemyAnimationKey(cycle.kind, cycle.mode);
      if (scene.anims.exists(animationKey)) {
        continue;
      }
      const frameCount = 10;
      const frames = Array.from({ length: frameCount }, (_, frame) =>
        enemyFrameKey(cycle.kind, cycle.mode, frame),
      ).filter((key) => scene.textures.exists(key));
      if (frames.length < 2) {
        continue;
      }
      scene.anims.create({
        key: animationKey,
        frames: frames.map((key) => ({ key })),
        frameRate: cycle.frameRate,
        repeat: -1,
      });
    }
  }

  private static generateEnemy(
    scene: Phaser.Scene,
    key: string,
    heavy: boolean,
  ): void {
    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Sombra.
    g.fillStyle(0x000000, 0.3);
    g.fillEllipse(24, 40, 30, 9);

    // Botas.
    g.fillStyle(0x0b0f19, 1);
    g.fillRoundedRect(16, 30, 7, 10, 3);
    g.fillRoundedRect(25, 30, 7, 10, 3);

    // Torso con uniforme oscuro.
    g.fillStyle(0x111827, 1);
    g.fillRoundedRect(heavy ? 12 : 14, 16, heavy ? 24 : 20, 18, 6);
    g.fillStyle(heavy ? 0x374151 : 0x1f2937, 1);
    g.fillRoundedRect(heavy ? 14 : 16, 17, heavy ? 20 : 16, 15, 5);

    // Chaleco rojo.
    g.fillStyle(0xb91c1c, 0.92);
    g.fillRoundedRect(18, 19, 12, 9, 3);
    g.lineStyle(1, 0xff6b6b, 0.8);
    g.strokeRoundedRect(18, 19, 12, 9, 3);

    // Hombreras.
    g.fillStyle(heavy ? 0x7f1d1d : 0x374151, 1);
    g.fillCircle(heavy ? 13 : 15, 18, heavy ? 6.5 : 5);
    g.fillCircle(heavy ? 35 : 33, 18, heavy ? 6.5 : 5);

    // Brazos.
    g.fillStyle(0x1f2937, 1);
    g.fillRoundedRect(30, 21, 8, 5, 2.5);
    g.fillRoundedRect(11, 21, 7, 5, 2.5);

    // Casco con visor rojo.
    g.fillStyle(0x0b0f19, 1);
    g.fillCircle(25, 11, 8);
    g.fillStyle(0x334155, 1);
    g.fillCircle(25, 10.5, 6.5);
    g.fillStyle(0xef4444, 1);
    g.fillRoundedRect(25, 8.5, 7, 3, 1.5);

    // Rifle.
    g.fillStyle(0x0b0f19, 1);
    g.fillRoundedRect(30, 23, 11, 5, 2);
    g.fillStyle(0x64748b, 1);
    g.fillRect(41, 24, 6, 2);
    g.fillStyle(0x111827, 1);
    g.fillRoundedRect(34, 28, 3, heavy ? 6 : 4, 1);

    if (heavy) {
      g.fillStyle(0x7f1d1d, 1);
      g.fillRoundedRect(30, 20.5, 8, 8, 2);
      g.fillStyle(0xff6b6b, 0.95);
      g.fillCircle(47, 25, 1.6);
    }

    TextureGenerator.finish(g, key, CHARACTER_SIZE, CHARACTER_SIZE);
  }

  // -------------------------------------------------------------------------
  // Vehículos
  // -------------------------------------------------------------------------

  private static generateArmoredVehicle(scene: Phaser.Scene): void {
    const key = VEHICLE_TEXTURE_KEY;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Sombra.
    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(4, 9, 70, 34, 10);

    // Carrocería.
    g.fillStyle(0x1e293b, 1);
    g.fillRoundedRect(2, 5, 72, 34, 9);
    g.fillStyle(0x334155, 1);
    g.fillRoundedRect(5, 8, 66, 28, 7);
    g.lineStyle(1.5, 0x22d3ee, 0.55);
    g.strokeRoundedRect(3, 6, 70, 32, 8);

    // Cabina.
    g.fillStyle(0x0f172a, 1);
    g.fillRoundedRect(20, 11, 30, 22, 6);
    g.lineStyle(1, 0x64748b, 0.7);
    g.strokeRoundedRect(20, 11, 30, 22, 6);
    g.fillStyle(0x0ea5e9, 0.35);
    g.fillRect(47, 13, 3, 18);
    g.fillStyle(0x0ea5e9, 0.2);
    g.fillRect(22, 13, 2, 18);

    // Faros delanteros y pilotos traseros.
    g.fillStyle(0xfff7d6, 1);
    g.fillRoundedRect(68, 9, 5, 5, 2);
    g.fillRoundedRect(68, 30, 5, 5, 2);
    g.fillStyle(0xff2a55, 0.95);
    g.fillRect(3, 10, 3, 4);
    g.fillRect(3, 30, 3, 4);

    // Detalle magenta.
    g.fillStyle(0xff2bd6, 0.8);
    g.fillRect(12, 20, 6, 3);

    // Torreta superior.
    g.fillStyle(0x0b1220, 1);
    g.fillCircle(38, 22, 8);
    g.lineStyle(1.5, 0x94a3b8, 1);
    g.strokeCircle(38, 22, 8);
    g.fillStyle(0x475569, 1);
    g.fillRect(42, 20, 16, 4);
    g.fillStyle(0xffb703, 0.95);
    g.fillCircle(58, 22, 1.6);
    g.fillStyle(0x22d3ee, 0.7);
    g.fillCircle(38, 22, 3);

    TextureGenerator.finish(g, key, VEHICLE_WIDTH, VEHICLE_HEIGHT);
  }

  private static generatePoliceVehicle(scene: Phaser.Scene): void {
    const key = VEHICLE_TEXTURE_KEYS.police;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Sombra.
    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(4, 9, 70, 34, 10);

    // Carrocería blanca.
    g.fillStyle(0xe5e7eb, 1);
    g.fillRoundedRect(2, 6, 72, 32, 10);

    // Morro y maletero negros.
    g.fillStyle(0x0b1220, 1);
    g.fillRoundedRect(2, 6, 18, 32, 9);
    g.fillRoundedRect(56, 6, 18, 32, 9);

    // Franja lateral negra.
    g.fillStyle(0x111827, 1);
    g.fillRect(20, 6, 6, 32);

    // Techo.
    g.fillStyle(0x111827, 1);
    g.fillRoundedRect(26, 12, 24, 20, 6);
    g.fillStyle(0x1d4ed8, 0.25);
    g.fillRect(47, 14, 2, 16);

    // Parabrisas / ventanas.
    g.fillStyle(0x0ea5e9, 0.3);
    g.fillRect(50, 14, 4, 16);
    g.fillRect(22, 14, 3, 16);

    // Luces de sirena en el techo.
    g.fillStyle(0xff2a55, 1);
    g.fillRoundedRect(33, 9, 6, 8, 2);
    g.fillStyle(0x3b82f6, 1);
    g.fillRoundedRect(33, 27, 6, 8, 2);
    g.fillStyle(0xff2a55, 0.22);
    g.fillCircle(36, 13, 11);
    g.fillStyle(0x3b82f6, 0.22);
    g.fillCircle(36, 31, 11);

    // Faros y pilotos.
    g.fillStyle(0xfff7d6, 1);
    g.fillRoundedRect(68, 10, 5, 5, 2);
    g.fillRoundedRect(68, 29, 5, 5, 2);
    g.fillStyle(0xff2a55, 0.95);
    g.fillRect(3, 11, 3, 4);
    g.fillRect(3, 29, 3, 4);

    TextureGenerator.finish(g, key, VEHICLE_WIDTH, VEHICLE_HEIGHT);
  }

  private static generateSedan(scene: Phaser.Scene): void {
    const key = VEHICLE_TEXTURE_KEYS.sedan;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Sombra.
    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(4, 9, 70, 34, 10);

    // Carrocería civil.
    g.fillStyle(0x0f766e, 1);
    g.fillRoundedRect(2, 6, 72, 32, 10);
    g.fillStyle(0x14b8a6, 1);
    g.fillRoundedRect(5, 9, 66, 26, 8);

    // Cabina y ventanas.
    g.fillStyle(0x0b1220, 1);
    g.fillRoundedRect(24, 12, 26, 20, 6);
    g.fillStyle(0x99f6e4, 0.45);
    g.fillRect(44, 14, 3, 16);
    g.fillRect(27, 14, 2, 16);

    // Faros y pilotos.
    g.fillStyle(0xfff7d6, 1);
    g.fillRoundedRect(68, 10, 5, 5, 2);
    g.fillRoundedRect(68, 29, 5, 5, 2);
    g.fillStyle(0xff2a55, 0.95);
    g.fillRect(3, 11, 3, 4);
    g.fillRect(3, 29, 3, 4);

    TextureGenerator.finish(g, key, VEHICLE_WIDTH, VEHICLE_HEIGHT);
  }

  // -------------------------------------------------------------------------
  // Props urbanos
  // -------------------------------------------------------------------------

  private static generateFarola(scene: Phaser.Scene): void {
    const key = PROP_TEXTURE_KEYS.farola;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Cono de luz.
    g.fillStyle(0xffd166, 0.14);
    g.fillTriangle(22, 14, 6, 48, 26, 48);

    // Sombra y base.
    g.fillStyle(0x000000, 0.3);
    g.fillEllipse(14, 49, 18, 5);
    g.fillStyle(0x1f2937, 1);
    g.fillRoundedRect(10, 42, 8, 7, 3);

    // Poste y brazo.
    g.fillStyle(0x475569, 1);
    g.fillRect(12.5, 14, 3, 30);
    g.fillRect(13, 12, 10, 3);

    // Luminaria.
    g.fillStyle(0xfff3c4, 1);
    g.fillCircle(22, 13, 3);
    g.lineStyle(1, 0xffd166, 0.9);
    g.strokeCircle(22, 13, 4.5);

    TextureGenerator.finish(g, key, 28, 52);
  }

  private static generateHidrante(scene: Phaser.Scene): void {
    const key = PROP_TEXTURE_KEYS.hidrante;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    g.fillStyle(0x000000, 0.3);
    g.fillEllipse(9, 24, 13, 4);

    // Cuerpo.
    g.fillStyle(0x7f1d1d, 1);
    g.fillRoundedRect(5, 8, 8, 15, 3);
    g.fillStyle(0xdc2626, 1);
    g.fillRoundedRect(5.5, 8.5, 7, 14, 3);

    // Boquillas laterales.
    g.fillStyle(0x991b1b, 1);
    g.fillRoundedRect(1.5, 12, 4, 3.5, 1.5);
    g.fillRoundedRect(12.5, 12, 4, 3.5, 1.5);

    // Tapa y tuerca.
    g.fillStyle(0xef4444, 1);
    g.fillCircle(9, 8, 4);
    g.fillStyle(0xfca5a5, 1);
    g.fillCircle(9, 5, 2);

    g.fillStyle(0xffd166, 0.7);
    g.fillRect(6.5, 10, 5, 1.2);

    TextureGenerator.finish(g, key, 18, 26);
  }

  private static generateSenal(scene: Phaser.Scene): void {
    const key = PROP_TEXTURE_KEYS.senal;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Sombra, poste y base.
    g.fillStyle(0x000000, 0.3);
    g.fillEllipse(12, 32, 14, 4);
    g.fillStyle(0x475569, 1);
    g.fillRect(11, 9, 2.5, 22);
    g.fillStyle(0x1f2937, 1);
    g.fillRoundedRect(7, 30, 10, 3, 1);

    // Panel.
    g.fillStyle(0x0b1220, 1);
    g.fillRoundedRect(2, 1, 20, 12, 3);
    g.lineStyle(1.5, 0x22d3ee, 0.9);
    g.strokeRoundedRect(2, 1, 20, 12, 3);

    // Triángulo de aviso.
    g.fillStyle(0xfbbf24, 1);
    g.fillTriangle(12, 3.5, 7, 10.5, 17, 10.5);
    g.fillStyle(0x0b1220, 1);
    g.fillRect(11.4, 6, 1.4, 3);
    g.fillRect(11.4, 9.5, 1.4, 1);

    TextureGenerator.finish(g, key, 24, 34);
  }

  private static generateCrater(scene: Phaser.Scene): void {
    const key = PROP_TEXTURE_KEYS.crater;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Halo de calor.
    g.fillStyle(0xff6b00, 0.1);
    g.fillEllipse(20, 13, 40, 24);

    // Cráter.
    g.fillStyle(0x000000, 0.5);
    g.fillEllipse(20, 13, 36, 18);
    g.fillStyle(0x292524, 0.95);
    g.fillEllipse(20, 13, 30, 13);
    g.fillStyle(0x0c0a09, 0.95);
    g.fillEllipse(20, 13, 18, 8);

    // Brasas.
    g.fillStyle(0xff8a3d, 0.9);
    g.fillCircle(14, 11, 1.5);
    g.fillCircle(27, 15, 1.2);
    g.fillCircle(23, 9, 1);
    g.fillStyle(0xffd166, 0.9);
    g.fillCircle(18, 15, 0.9);

    TextureGenerator.finish(g, key, 40, 26);
  }

  private static generateFuego(scene: Phaser.Scene): void {
    const key = PROP_TEXTURE_KEYS.fuego;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Resplandor.
    g.fillStyle(0xff6b00, 0.18);
    g.fillCircle(12, 20, 12);

    // Llamas.
    g.fillStyle(0xff6b00, 1);
    g.fillTriangle(12, 3, 3, 25, 21, 25);
    g.fillStyle(0xffb703, 1);
    g.fillTriangle(12, 9, 6.5, 25, 17.5, 25);
    g.fillStyle(0xfff3c4, 1);
    g.fillTriangle(12, 15, 9.5, 25, 14.5, 25);

    // Chispas.
    g.fillStyle(0xffd166, 0.9);
    g.fillCircle(7, 8, 1);
    g.fillCircle(18, 11, 0.8);

    TextureGenerator.finish(g, key, 24, 32);
  }

  /** Registra una animación nativa de 10 cuadros por cada fila de la multitud. */
  private static registerCrowdAnimations(scene: Phaser.Scene): void {
    for (let row = 0; row < CROWD_ROW_COUNT; row += 1) {
      const animationKey = crowdAnimationKey(row);
      if (scene.anims.exists(animationKey)) {
        continue;
      }

      scene.anims.create({
        key: animationKey,
        frames: Array.from({ length: CROWD_FRAMES_PER_ROW }, (_, frame) => ({
          key: crowdTextureKey(row, frame),
        })),
        frameRate: 16,
        repeat: -1,
      });
    }
  }

  private static generateSecondaryFallback(
    scene: Phaser.Scene,
    key: string,
    row: number,
    _column: number,
  ): void {
    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);
    const palettes = [0x38bdf8, 0xf472b6, 0xfacc15, 0xa3a3a3, 0x86efac];
    // El color es fijo por fila para conservar la identidad en el fallback.
    const accent =
      row === 20 ? 0xb45309 : row === 21 ? 0x64748b : palettes[row % palettes.length]!;

    if (row < CROWD_CIVILIAN_ROW_COUNT) {
      // Persona simplificada corriendo.
      g.fillStyle(0xe7c39a, 1);
      g.fillCircle(34, 14, 6);
      g.fillStyle(accent, 1);
      g.fillRoundedRect(27, 20, 13, 20, 4);
      g.fillStyle(0x1f2937, 1);
      g.fillRoundedRect(27, 39, 5, 16, 2);
      g.fillRoundedRect(36, 39, 5, 16, 2);
      g.fillRoundedRect(19, 23, 7, 15, 3);
      g.fillRoundedRect(41, 23, 7, 15, 3);
    } else {
      // Perro simplificado (marrón en la fila 20, cibernético en la 21).
      g.fillStyle(accent, 1);
      g.fillEllipse(30, 38, 34, 15);
      g.fillCircle(47, 30, 8);
      g.fillTriangle(42, 25, 46, 17, 49, 26);
      g.fillTriangle(50, 25, 55, 18, 56, 27);
      g.fillStyle(0x27272a, 1);
      g.fillRoundedRect(18, 44, 5, 13, 2);
      g.fillRoundedRect(27, 45, 5, 12, 2);
      g.fillRoundedRect(38, 45, 5, 12, 2);
      g.fillRoundedRect(45, 44, 5, 13, 2);
      g.lineStyle(3, accent, 1);
      g.lineBetween(14, 34, 5, 25);
      if (row === 21) {
        g.fillStyle(0x22d3ee, 1);
        g.fillCircle(49, 29, 2.2);
        g.fillRoundedRect(24, 27, 10, 4, 2);
      }
    }

    TextureGenerator.finish(g, key, 64, 64);
  }

  private static generateDustParticle(scene: Phaser.Scene): void {
    const key = DUST_PARTICLE_TEXTURE_KEY;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    g.fillStyle(0xd8c7ab, 0.16);
    g.fillCircle(16, 16, 15);
    g.fillStyle(0xc4ad8a, 0.26);
    g.fillCircle(16, 16, 11);
    g.fillStyle(0xa8906f, 0.36);
    g.fillCircle(16, 16, 7);

    TextureGenerator.finish(g, key, 32, 32);
  }

  /** Genera los iconos de recompensa: escudo, arma y llave del vehículo. */
  private static generatePickupTextures(scene: Phaser.Scene): void {
    // Escudo: escudo azul con una cruz de energía.
    if (!scene.textures.exists(PICKUP_TEXTURE_KEYS.shield)) {
      const shield = TextureGenerator.begin(scene);
      shield.fillStyle(0x22d3ee, 0.18);
      shield.fillCircle(22, 22, 20);
      shield.fillStyle(0x0ea5e9, 1);
      shield.fillPoints(
        [
          { x: 22, y: 4 },
          { x: 36, y: 9 },
          { x: 36, y: 22 },
          { x: 22, y: 40 },
          { x: 8, y: 22 },
          { x: 8, y: 9 },
        ],
        true,
      );
      shield.fillStyle(0xe0f2fe, 1);
      shield.fillRoundedRect(19, 13, 6, 18, 2);
      shield.fillRoundedRect(13, 19, 18, 6, 2);
      TextureGenerator.finish(shield, PICKUP_TEXTURE_KEYS.shield, 44, 44);
    }

    // Arma: caja táctica con la silueta de un fusil.
    if (!scene.textures.exists(PICKUP_TEXTURE_KEYS.weapon)) {
      const weapon = TextureGenerator.begin(scene);
      weapon.fillStyle(0xf59e0b, 0.16);
      weapon.fillCircle(24, 18, 17);
      weapon.fillStyle(0x92400e, 1);
      weapon.fillRoundedRect(4, 10, 40, 20, 3);
      weapon.lineStyle(2, 0xfbbf24, 1);
      weapon.strokeRoundedRect(4, 10, 40, 20, 3);
      weapon.lineStyle(4, 0x111827, 1);
      weapon.lineBetween(10, 21, 36, 21);
      weapon.lineBetween(16, 21, 14, 28);
      weapon.lineBetween(29, 21, 31, 27);
      weapon.fillStyle(0xfde68a, 1);
      weapon.fillCircle(39, 21, 3);
      TextureGenerator.finish(weapon, PICKUP_TEXTURE_KEYS.weapon, 48, 36);
    }

    // Vehículo: mando/llave de coche con carcasa, botones y anilla.
    if (!scene.textures.exists(PICKUP_TEXTURE_KEYS.vehicle)) {
      const vehicle = TextureGenerator.begin(scene);
      vehicle.fillStyle(0xfacc15, 0.16);
      vehicle.fillCircle(24, 20, 21);
      // Anilla metálica.
      vehicle.lineStyle(3, 0xd4d4d8, 1);
      vehicle.strokeCircle(12, 12, 6);
      // Hoja metálica superior.
      vehicle.fillStyle(0xd4d4d8, 1);
      vehicle.fillTriangle(24, 4, 31, 1, 33, 8);
      // Carcasa del mando.
      vehicle.fillStyle(0x1f2937, 1);
      vehicle.fillRoundedRect(18, 8, 24, 32, 8);
      vehicle.lineStyle(2, 0xfacc15, 1);
      vehicle.strokeRoundedRect(18, 8, 24, 32, 8);
      // Botones: candado (amarillo), desbloqueo (verde) y maletero (rojo).
      vehicle.fillStyle(0xfacc15, 1);
      vehicle.fillCircle(30, 17, 4);
      vehicle.fillStyle(0x27272a, 1);
      vehicle.fillRoundedRect(27, 14, 6, 5, 1);
      vehicle.fillStyle(0x4ade80, 1);
      vehicle.fillRoundedRect(24, 24, 12, 5, 2);
      vehicle.fillStyle(0xef4444, 1);
      vehicle.fillRoundedRect(24, 32, 12, 4, 2);
      TextureGenerator.finish(vehicle, PICKUP_TEXTURE_KEYS.vehicle, 48, 40);
    }

    // Dinero: pila de créditos dorados con brillo verde.
    if (!scene.textures.exists(PICKUP_TEXTURE_KEYS.money)) {
      const money = TextureGenerator.begin(scene);
      money.fillStyle(0x4ade80, 0.16);
      money.fillCircle(22, 18, 20);
      money.fillStyle(0xf59e0b, 1);
      money.fillEllipse(22, 27, 34, 13);
      money.fillStyle(0xfbbf24, 1);
      money.fillEllipse(22, 21, 34, 13);
      money.fillStyle(0xfde68a, 1);
      money.fillEllipse(22, 15, 34, 13);
      money.lineStyle(2, 0x92400e, 1);
      money.lineBetween(18, 10, 18, 20);
      money.lineBetween(26, 10, 26, 20);
      money.lineBetween(16, 13, 28, 13);
      money.lineBetween(16, 17, 28, 17);
      TextureGenerator.finish(money, PICKUP_TEXTURE_KEYS.money, 44, 36);
    }
  }

  private static generateSmokeParticle(scene: Phaser.Scene): void {
    const key = SMOKE_PARTICLE_TEXTURE_KEY;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Núcleo gris suave con halo translúcido, suficientemente opaco para
    // que el humo se distinga sobre las fachadas oscuras.
    g.fillStyle(0xc7d0d9, 0.2);
    g.fillCircle(16, 16, 15);
    g.fillStyle(0xaeb9c4, 0.32);
    g.fillCircle(16, 16, 12);
    g.fillStyle(0x8d99a6, 0.46);
    g.fillCircle(16, 16, 9);
    g.fillStyle(0x67727f, 0.6);
    g.fillCircle(16, 16, 6);

    TextureGenerator.finish(g, key, 32, 32);
  }

  private static generateFlameParticle(scene: Phaser.Scene): void {
    const key = FLAME_PARTICLE_TEXTURE_KEY;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Resplandor cálido y núcleo brillante; el tinte del emisor varía el color.
    g.fillStyle(0xff6b00, 0.16);
    g.fillCircle(12, 12, 11);
    g.fillStyle(0xff8a1e, 0.34);
    g.fillCircle(12, 12, 8);
    g.fillStyle(0xffb703, 0.66);
    g.fillCircle(12, 12, 5.5);
    g.fillStyle(0xfff3c4, 0.95);
    g.fillCircle(12, 12, 2.8);

    TextureGenerator.finish(g, key, 24, 24);
  }

  private static generateMuzzleFlash(scene: Phaser.Scene): void {
    const key = MUZZLE_FLASH_TEXTURE_KEY;

    if (scene.textures.exists(key)) {
      return;
    }

    const g = TextureGenerator.begin(scene);

    // Halo.
    g.fillStyle(0xffb703, 0.3);
    g.fillCircle(8, 8, 7.5);

    // Destello principal apuntando a la derecha.
    g.fillStyle(0xffb703, 1);
    g.fillTriangle(16, 8, 4, 1.5, 4, 14.5);
    g.fillStyle(0xfff3c4, 1);
    g.fillTriangle(13, 8, 5, 4, 5, 12);
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(10, 8, 6, 6, 6, 10);

    // Púas laterales.
    g.fillStyle(0xffd166, 0.9);
    g.fillTriangle(6, 8, 0, 3.5, 2.5, 8);
    g.fillTriangle(6, 8, 0, 12.5, 2.5, 8);

    TextureGenerator.finish(g, key, 16, 16);
  }
}
