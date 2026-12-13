import Phaser from 'phaser';
import { getGridSpriteBounds } from './TextureGenerator';

/**
 * Ajuste visual de los sprites ilustrados importados desde
 * `public/assets/sprites`.
 *
 * Los PNG externos son mucho mayores que las texturas procedurales (2048px
 * frente a 48px) y llevan margen transparente. Para que se vean
 * proporcionados en la calle 2.5D calculamos la escala a partir de la caja
 * visible de cada ilustración y recolocamos el origen y el cuerpo físico en
 * píxeles de origen, de modo que las colisiones sigan midiendo lo mismo que
 * con el fallback procedural.
 */

/** Altura visible de los runners en píxeles de mundo. */
const RUNNER_VISIBLE_HEIGHT = 48;

/** Radio del cuerpo circular de los runners en píxeles de mundo. */
const RUNNER_BODY_RADIUS = 11;

/** Tamaño nativo de las texturas procedurales de reserva. */
const FALLBACK_CHARACTER_SIZE = 48;

/** Anchura visible de los vehículos en píxeles de mundo. */
const VEHICLE_VISIBLE_WIDTH = 80;

/** Altura máxima visible de los vehículos en píxeles de mundo, para que
 * todas las vistas (direccionales, dañado, destruido) mantengan el mismo
 * tamaño visual y no cambien de proporción al pasar de una vista a otra. */
const VEHICLE_VISIBLE_HEIGHT = 44;

/** Cuerpo físico común de los vehículos en píxeles de mundo. */
const VEHICLE_BODY_WIDTH = 52;
const VEHICLE_BODY_HEIGHT = 26;

interface AlphaBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CharacterSizing {
  visibleHeight: number;
  bodyRadius: number;
  bounds: AlphaBounds;
}

/**
 * Caja de píxeles opacos dentro de cada PNG, medida con el canal alfa.
 * Solo se usa cuando el archivo externo está cargado; si falta, la textura
 * procedural se dibuja a 48x48 y se aplica el camino de reserva.
 */
const RUNNER_ALPHA_BOUNDS: Readonly<Record<string, AlphaBounds>> = {
  runner_rex: { x: 20, y: 24, width: 1248, height: 656 },
  runner_val: { x: 16, y: 12, width: 1120, height: 656 },
  runner_kai: { x: 18, y: 22, width: 1184, height: 656 },
  runner_chip: { x: 16, y: 28, width: 704, height: 608 },
};

/**
 * Medidas de los enemigos. La caja visible no se fija aquí: se mide al
 * recortar `enemy_grid`, de modo que ajustar las regiones de la rejilla no
 * obliga a tocar esta tabla.
 */
type EnemySizing = Omit<CharacterSizing, 'bounds'>;

const ENEMY_SIZING: Readonly<Record<string, EnemySizing>> = {
  enemy_grunt: { visibleHeight: 48, bodyRadius: 11 },
  enemy_heavy: { visibleHeight: 54, bodyRadius: 14 },
};

const DEFAULT_BOUNDS: AlphaBounds = {
  x: 0,
  y: 0,
  width: FALLBACK_CHARACTER_SIZE,
  height: FALLBACK_CHARACTER_SIZE,
};

const DEFAULT_ENEMY_SIZING: EnemySizing = {
  visibleHeight: 48,
  bodyRadius: 11,
};

const VEHICLE_ALPHA_BOUNDS: Readonly<Record<string, AlphaBounds>> = {
  vehicle_armored: { x: 250, y: 182, width: 1808, height: 1392 },
  vehicle_police: { x: 18, y: 22, width: 432, height: 256 },
};

function getFrameSize(
  sprite: Phaser.Physics.Arcade.Sprite,
  textureKey: string,
): { width: number; height: number } {
  const frame = sprite.scene.textures.get(textureKey).get();
  return { width: frame.width, height: frame.height };
}

/** Una textura es externa cuando supera con creces el tamaño del fallback. */
function isExternalTexture(width: number, height: number): boolean {
  return (
    width > FALLBACK_CHARACTER_SIZE * 2 ||
    height > FALLBACK_CHARACTER_SIZE * 2
  );
}

function asBody(
  sprite: Phaser.Physics.Arcade.Sprite,
): Phaser.Physics.Arcade.Body {
  return sprite.body as Phaser.Physics.Arcade.Body;
}

/**
 * Aplica tamaño visible, origen y cuerpo circular a un personaje.
 * Funciona tanto con los PNG externos como con la textura procedural 48x48.
 * Devuelve la altura visible resultante en píxeles de mundo.
 */
function applyCharacterSizing(
  sprite: Phaser.Physics.Arcade.Sprite,
  textureKey: string,
  sizing: CharacterSizing,
  hasExternalArt: boolean,
): number {
  const { width, height } = getFrameSize(sprite, textureKey);
  const body = asBody(sprite);

  if (!hasExternalArt || !isExternalTexture(width, height)) {
    sprite.setOrigin(0.5, 0.5);
    sprite.setDisplaySize(FALLBACK_CHARACTER_SIZE, FALLBACK_CHARACTER_SIZE);

    const offset = FALLBACK_CHARACTER_SIZE / 2 - sizing.bodyRadius;
    body.updateBounds();
    body.setCircle(sizing.bodyRadius, offset, offset);
    return FALLBACK_CHARACTER_SIZE;
  }

  const { bounds } = sizing;
  // Escala en píxeles de mundo por píxel de textura.
  const scale = sizing.visibleHeight / bounds.height;
  sprite.setOrigin(
    (bounds.x + bounds.width / 2) / width,
    (bounds.y + bounds.height / 2) / height,
  );
  sprite.setDisplaySize(width * scale, height * scale);

  body.updateBounds();

  // El cuerpo se define en píxeles de textura y Phaser lo multiplica por la
  // escala del sprite; compensamos para mantener su radio en mundo.
  const sourceRadius = sizing.bodyRadius / scale;
  body.setCircle(
    sourceRadius,
    width * sprite.originX - sourceRadius,
    height * sprite.originY - sourceRadius,
  );

  return sizing.visibleHeight;
}

/**
 * Aplica tamaño visible, origen y cuerpo circular a un runner.
 * Funciona tanto con los PNG externos como con la textura procedural 48x48.
 * Devuelve la altura visible resultante en píxeles de mundo.
 */
export function applyRunnerSpriteSize(
  sprite: Phaser.Physics.Arcade.Sprite,
  textureKey: string,
): number {
  const bounds =
    getGridSpriteBounds(textureKey) ?? RUNNER_ALPHA_BOUNDS[textureKey];
  return applyCharacterSizing(
    sprite,
    textureKey,
    {
      visibleHeight: RUNNER_VISIBLE_HEIGHT,
      bodyRadius: RUNNER_BODY_RADIUS,
      bounds: bounds ?? DEFAULT_BOUNDS,
    },
    bounds !== undefined,
  );
}

/**
 * Aplica tamaño visible y cuerpo circular a un enemigo. Los `grunt` miden
 * 48px y los `heavy` 54px, con un cuerpo algo mayor para acompañar su
 * resistencia extra. La caja visible sale del recorte de `enemy_grid`.
 * Devuelve la altura visible para centrar la barra de vida.
 */
export function applyEnemySpriteSize(
  sprite: Phaser.Physics.Arcade.Sprite,
  textureKey: string,
): number {
  const sizing = ENEMY_SIZING[textureKey] ?? DEFAULT_ENEMY_SIZING;
  const bounds = getGridSpriteBounds(textureKey);
  return applyCharacterSizing(
    sprite,
    textureKey,
    { ...sizing, bounds: bounds ?? DEFAULT_BOUNDS },
    bounds !== undefined,
  );
}

/**
 * Aplica tamaño visible, origen y cuerpo rectangular a un vehículo,
 * manteniendo las colisiones en el mismo tamaño de mundo que antes.
 * La caja visible sale del recorte de `vehicle_grid` cuando existe.
 */
export function applyVehicleSpriteSize(
  sprite: Phaser.Physics.Arcade.Sprite,
): void {
  const textureKey = sprite.texture.key;
  const { width, height } = getFrameSize(sprite, textureKey);
  const bounds =
    getGridSpriteBounds(textureKey) ?? VEHICLE_ALPHA_BOUNDS[textureKey];
  const body = asBody(sprite);

  if (!bounds || !isExternalTexture(width, height)) {
    sprite.setOrigin(0.5, 0.5);
    sprite.setDisplaySize(width, height);

    body.updateBounds();
    body.setSize(VEHICLE_BODY_WIDTH, VEHICLE_BODY_HEIGHT, true);
    return;
  }

  // Tamaño uniforme para todas las vistas: 80x44 px de mundo. La proporción
  // natural solo afecta al origen (centro de la caja visible), no al tamaño.
  sprite.setOrigin(
    (bounds.x + bounds.width / 2) / width,
    (bounds.y + bounds.height / 2) / height,
  );
  sprite.setDisplaySize(VEHICLE_VISIBLE_WIDTH, VEHICLE_VISIBLE_HEIGHT);

  body.updateBounds();

  const bodyWidth = VEHICLE_BODY_WIDTH;
  const bodyHeight = VEHICLE_BODY_HEIGHT;
  body.setSize(bodyWidth, bodyHeight, false);
  body.setOffset(
    VEHICLE_VISIBLE_WIDTH * sprite.originX - bodyWidth / 2,
    VEHICLE_VISIBLE_HEIGHT * sprite.originY - bodyHeight / 2,
  );
}
