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
} as const;

export const VEHICLE_TEXTURE_KEY = VEHICLE_TEXTURE_KEYS.armored;

/**
 * Sprites ilustrados opcionales de `public/assets/sprites`. Cada clave es una
 * imagen individual: nunca se cargan como hoja de frames ni se recortan por
 * rejilla; si el archivo no existe, `TextureGenerator` dibuja el respaldo.
 */
export const EXTERNAL_SPRITE_BASE = 'assets/sprites';

export const EXTERNAL_SPRITE_FILES: Readonly<Record<string, string>> = {
  [RUNNER_TEXTURE_KEYS.rex]: 'runner_rex.png',
  [RUNNER_TEXTURE_KEYS.val]: 'runner_val.png',
  [RUNNER_TEXTURE_KEYS.kai]: 'runner_kai.png',
  [RUNNER_TEXTURE_KEYS.chip]: 'runner_chip.png',
  [VEHICLE_TEXTURE_KEYS.armored]: 'vehicle_armored.png',
  [VEHICLE_TEXTURE_KEYS.police]: 'vehicle_police.png',
  [ENEMY_TEXTURES[0]]: 'enemy_grunt.png',
  [ENEMY_TEXTURES[1]]: 'enemy_heavy.png',
};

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
  /** Genera todas las texturas que falten en la escena. */
  static generateAll(scene: Phaser.Scene): void {
    for (const style of RUNNER_STYLES) {
      TextureGenerator.generateRunner(scene, style);
    }

    TextureGenerator.generateEnemy(scene, ENEMY_TEXTURES[0], false);
    TextureGenerator.generateEnemy(scene, ENEMY_TEXTURES[1], true);
    TextureGenerator.generateArmoredVehicle(scene);
    TextureGenerator.generatePoliceVehicle(scene);
    TextureGenerator.generateFarola(scene);
    TextureGenerator.generateHidrante(scene);
    TextureGenerator.generateSenal(scene);
    TextureGenerator.generateCrater(scene);
    TextureGenerator.generateFuego(scene);
    TextureGenerator.generateMuzzleFlash(scene);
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
