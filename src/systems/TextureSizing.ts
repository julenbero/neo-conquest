import Phaser from 'phaser';

/**
 * Ajuste visual de los sprites ilustrados importados desde
 * `public/assets/sprites`.
 *
 * Los PNG externos son mucho mayores que las texturas procedurales (2048px
 * frente a 48px) y llevan bastante margen transparente. Para que se vean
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
const FALLBACK_RUNNER_BODY_OFFSET = 13;

/** Anchura visible del vehículo blindado en píxeles de mundo. */
const VEHICLE_VISIBLE_WIDTH = 88;

/** Cuerpo físico del vehículo en píxeles de mundo. */
const VEHICLE_BODY_WIDTH = 52;
const VEHICLE_BODY_HEIGHT = 26;

interface AlphaBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Caja de píxeles opacos dentro de cada PNG, medida con el canal alfa.
 * Solo se usa cuando el archivo externo está cargado; si falta, la textura
 * procedural se dibuja a 48x48 y se aplica el camino de reserva.
 */
const RUNNER_ALPHA_BOUNDS: Readonly<Record<string, AlphaBounds>> = {
  runner_rex: { x: 406, y: 340, width: 1436, height: 1422 },
  runner_val: { x: 566, y: 304, width: 938, height: 1508 },
  runner_kai: { x: 352, y: 344, width: 1362, height: 1452 },
  runner_chip: { x: 316, y: 394, width: 1412, height: 1484 },
};

const VEHICLE_ALPHA_BOUNDS: AlphaBounds = {
  x: 244,
  y: 176,
  width: 1818,
  height: 1402,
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
  return width > FALLBACK_CHARACTER_SIZE * 2 || height > FALLBACK_CHARACTER_SIZE * 2;
}

function asBody(
  sprite: Phaser.Physics.Arcade.Sprite,
): Phaser.Physics.Arcade.Body {
  return sprite.body as Phaser.Physics.Arcade.Body;
}

/**
 * Aplica tamaño visible, origen y cuerpo circular a un runner.
 * Funciona tanto con los PNG externos como con la textura procedural 48x48.
 */
export function applyRunnerSpriteSize(
  sprite: Phaser.Physics.Arcade.Sprite,
  textureKey: string,
): void {
  const { width, height } = getFrameSize(sprite, textureKey);
  const bounds = RUNNER_ALPHA_BOUNDS[textureKey];

  if (!bounds || !isExternalTexture(width, height)) {
    sprite.setOrigin(0.5, 0.5);
    sprite.setDisplaySize(FALLBACK_CHARACTER_SIZE, FALLBACK_CHARACTER_SIZE);

    const body = asBody(sprite);
    body.updateBounds();
    body.setCircle(
      RUNNER_BODY_RADIUS,
      FALLBACK_RUNNER_BODY_OFFSET,
      FALLBACK_RUNNER_BODY_OFFSET,
    );
    return;
  }

  // Escala en píxeles de mundo por píxel de textura.
  const scale = RUNNER_VISIBLE_HEIGHT / bounds.height;
  sprite.setOrigin(
    (bounds.x + bounds.width / 2) / width,
    (bounds.y + bounds.height / 2) / height,
  );
  sprite.setDisplaySize(width * scale, height * scale);

  const body = asBody(sprite);
  body.updateBounds();

  // El cuerpo se define en píxeles de textura y Phaser lo multiplica por la
  // escala del sprite; compensamos para mantener su radio en mundo.
  const sourceRadius = RUNNER_BODY_RADIUS / scale;
  body.setCircle(
    sourceRadius,
    width * sprite.originX - sourceRadius,
    height * sprite.originY - sourceRadius,
  );
}

/**
 * Aplica tamaño visible, origen y cuerpo rectangular al vehículo blindado,
 * manteniendo las colisiones en el mismo tamaño de mundo que antes.
 */
export function applyVehicleSpriteSize(
  sprite: Phaser.Physics.Arcade.Sprite,
): void {
  const { width, height } = getFrameSize(sprite, sprite.texture.key);

  if (!isExternalTexture(width, height)) {
    sprite.setOrigin(0.5, 0.5);
    sprite.setDisplaySize(width, height);

    const body = asBody(sprite);
    body.updateBounds();
    body.setSize(VEHICLE_BODY_WIDTH, VEHICLE_BODY_HEIGHT, true);
    return;
  }

  const scale = VEHICLE_VISIBLE_WIDTH / VEHICLE_ALPHA_BOUNDS.width;
  sprite.setOrigin(
    (VEHICLE_ALPHA_BOUNDS.x + VEHICLE_ALPHA_BOUNDS.width / 2) / width,
    (VEHICLE_ALPHA_BOUNDS.y + VEHICLE_ALPHA_BOUNDS.height / 2) / height,
  );
  sprite.setDisplaySize(width * scale, height * scale);

  const body = asBody(sprite);
  body.updateBounds();

  const bodyWidth = VEHICLE_BODY_WIDTH / scale;
  const bodyHeight = VEHICLE_BODY_HEIGHT / scale;
  body.setSize(bodyWidth, bodyHeight, false);
  body.setOffset(
    width * sprite.originX - bodyWidth / 2,
    height * sprite.originY - bodyHeight / 2,
  );
}
