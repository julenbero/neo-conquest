import Phaser from 'phaser';
import { soundEffects } from '../systems/SoundEffectSystem';

export interface RewardItem {
  id: string;
  frame: number;
  name: string;
  description: string;
  credits?: number;
}

export interface ConquestRewardContext {
  fortificationLevel: number;
  income: number;
}

const REWARD_DEFINITIONS: RewardItem[] = [
  { id: 'credit-chip', frame: 0, name: 'Chip de Créditos', description: 'Créditos neón listos para financiar la próxima operación.', credits: 150 },
  { id: 'credit-stack', frame: 1, name: 'Pila de Créditos', description: 'Un fajo de créditos del sector conquistado.', credits: 350 },
  { id: 'funds-case', frame: 2, name: 'Maletín de Fondos', description: 'Fondos corporativos recuperados de la administración local.', credits: 600 },
  { id: 'data-ingot', frame: 3, name: 'Lingote de Datos', description: 'Datos valiosos convertidos en créditos del Sindicato.', credits: 850 },
  { id: 'elite-card', frame: 4, name: 'Tarjeta de Élite', description: 'Acceso financiero premium y saldo retenido.', credits: 1200 },
  { id: 'safe-box', frame: 5, name: 'Caja Fuerte', description: 'La reserva principal del sector, abierta para el Sindicato.', credits: 1800 },
  { id: 'encrypted-chip', frame: 6, name: 'Microchip Encriptado', description: 'Inteligencia rival lista para descifrar.', credits: 100 },
  { id: 'data-unit', frame: 7, name: 'Unidad de Datos', description: 'Registros tácticos y rutas de suministro.', credits: 150 },
  { id: 'hacking-device', frame: 8, name: 'Dispositivo de Hackeo', description: 'Herramienta de infiltración electrónica avanzada.', credits: 200 },
  { id: 'access-card', frame: 9, name: 'Tarjeta de Acceso', description: 'Clave de acceso a terminales y sectores colindantes.', credits: 250 },
  { id: 'data-core', frame: 10, name: 'Núcleo de Datos', description: 'Núcleo de información estratégica del distrito.', credits: 300 },
  { id: 'portable-terminal', frame: 11, name: 'Terminal Portátil', description: 'Terminal de campo con mapas y comunicaciones rivales.', credits: 350 },
  { id: 'ammo-box', frame: 12, name: 'Caja de Munición', description: 'Munición recuperada para el escuadrón.', credits: 200 },
  { id: 'mod-kit', frame: 13, name: 'Kit de Modificación', description: 'Piezas para mejorar armas del equipo.', credits: 300 },
  { id: 'plasma-cell', frame: 14, name: 'Celda de Plasma', description: 'Energía de alta densidad para armas y sistemas.', credits: 450 },
  { id: 'fusion-core', frame: 15, name: 'Núcleo de Fusión', description: 'Fuente de energía avanzada de alto valor.', credits: 700 },
  { id: 'nano-armor', frame: 16, name: 'Blindaje Nanotecnológico', description: 'Placas defensivas experimentales.', credits: 650 },
  { id: 'tactical-weapons', frame: 17, name: 'Caja de Armas Tácticas', description: 'Armamento especial recuperado del arsenal rival.', credits: 900 },
  { id: 'stimulator', frame: 18, name: 'Inyector Estimulante', description: 'Restauración rápida para el personal de campo.', credits: 150 },
  { id: 'nanobot-kit', frame: 19, name: 'Kit Médico Nanobot', description: 'Reparación médica avanzada para todo el escuadrón.', credits: 300 },
  { id: 'neural-chip', frame: 20, name: 'Chip Neural', description: 'Implante de interfaz neuronal de última generación.', credits: 550 },
  { id: 'ocular-implant', frame: 21, name: 'Implante Ocular', description: 'Sistema óptico táctico de precisión.', credits: 500 },
  { id: 'district-loot', frame: 22, name: 'Contenedor de Botín de Distrito', description: 'Botín sellado recuperado del control del sector.', credits: 750 },
  { id: 'conquest-insignia', frame: 23, name: 'Insignia de Conquista', description: 'Trofeo del Sindicato Zero por tomar el distrito.' },
];

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

/**
 * Genera 2-4 recompensas según la dificultad: siempre incluye un botín en
 * créditos y la Insignia de Conquista como trofeo final.
 */
export function generateConquestRewards(
  context: ConquestRewardContext,
): RewardItem[] {
  const fortification = Phaser.Math.Clamp(
    Math.round(context.fortificationLevel),
    1,
    3,
  );
  const incomeBonus = context.income >= 1600 ? 1 : 0;
  const total = Phaser.Math.Clamp(2 + (fortification - 1) + incomeBonus, 2, 4);
  const insignia = REWARD_DEFINITIONS[23]!;
  const selected: RewardItem[] = [pickRandom(REWARD_DEFINITIONS.slice(0, 6))];

  while (selected.length < total - 1) {
    const candidate = pickRandom(REWARD_DEFINITIONS.slice(0, 23));
    if (!selected.some((item) => item.id === candidate.id)) {
      selected.push(candidate);
    }
  }
  return [...selected, insignia];
}

export interface RewardModalOptions {
  districtName: string;
  rewards: RewardItem[];
  ownedDistricts?: number;
  unlockedNeighbors?: string[];
  onClaim: () => void;
}

const PARTICLE_TEXTURE_KEY = 'reward-particle';

/** Modal táctico de botín mostrado al conquistar un distrito. */
export class RewardModal {
  private readonly scene: Phaser.Scene;
  private readonly options: RewardModalOptions;
  private readonly container: Phaser.GameObjects.Container;
  private readonly buttonGraphics: Phaser.GameObjects.Graphics;
  private readonly tooltipGraphics: Phaser.GameObjects.Graphics;
  private readonly tooltipText: Phaser.GameObjects.Text;
  private readonly cardContainers: Phaser.GameObjects.Container[] = [];
  private readonly emitters: Phaser.GameObjects.Particles.ParticleEmitter[] = [];
  private readonly delayedCalls: Phaser.Time.TimerEvent[] = [];
  private claimed = false;
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: RewardModalOptions) {
    this.scene = scene;
    this.options = options;
    this.ensureParticleTexture();
    this.container = this.addContainer();
    this.buttonGraphics = this.scene.add.graphics();
    this.tooltipGraphics = this.scene.add.graphics();
    this.tooltipText = this.scene.add
      .text(0, 0, '', {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#e2e8f0',
        align: 'center',
        wordWrap: { width: 240 },
        lineSpacing: 3,
      })
      .setOrigin(0.5)
      .setVisible(false);
    this.tooltipGraphics.setVisible(false);
    this.build();
    this.animateItems();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    for (const call of this.delayedCalls) {
      call.remove(false);
    }
    this.delayedCalls.length = 0;
    for (const emitter of this.emitters) {
      emitter.destroy();
    }
    this.emitters.length = 0;
    this.scene.tweens.killTweensOf(this.container);
    for (const card of this.cardContainers) {
      this.scene.tweens.killTweensOf(card);
    }
    this.container.destroy();
  }

  private addContainer(): Phaser.GameObjects.Container {
    return this.scene.add.container(0, 0).setDepth(100);
  }

  private build(): void {
    const backdrop = this.scene.add
      .rectangle(640, 360, 1280, 720, 0x020617, 0.78)
      .setInteractive({ useHandCursor: false });
    this.container.add(backdrop);

    const panel = this.scene.add.graphics();
    panel.fillStyle(0x081120, 0.97);
    panel.fillRoundedRect(240, 110, 800, 500, 18);
    panel.lineStyle(2, 0x22d3ee, 0.9);
    panel.strokeRoundedRect(240, 110, 800, 500, 18);
    panel.lineStyle(1, 0xff2bd6, 0.45);
    panel.strokeRoundedRect(248, 118, 784, 484, 14);
    this.container.add(panel);

    const title = this.scene.add
      .text(640, 150, '¡DISTRITO CONQUISTADO!', {
        fontFamily: "Arial, 'Segoe UI', sans-serif",
        fontSize: '30px',
        fontStyle: 'bold',
        letterSpacing: 1,
        color: '#ff2bd6',
      })
      .setOrigin(0.5);
    title.setShadow(0, 0, '#22d3ee', 10, true, true);
    const subtitle = this.scene.add
      .text(640, 186, '// RECOMPENSAS DE INCURSIÓN', {
        fontFamily: 'monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        letterSpacing: 2,
        color: '#22d3ee',
      })
      .setOrigin(0.5);
    const districtLine = this.scene.add
      .text(
        640,
        214,
        `Sindicato Zero ha tomado el control de ${this.options.districtName}`,
        {
          fontFamily: "Arial, 'Segoe UI', sans-serif",
          fontSize: '13px',
          color: '#94a3b8',
          align: 'center',
          wordWrap: { width: 720 },
        },
      )
      .setOrigin(0.5);
    this.container.add([title, subtitle, districtLine]);

    let progressText = '';
    if (this.options.ownedDistricts !== undefined) {
      progressText = `Conquista: ${this.options.ownedDistricts}/15 distritos`;
    }
    if (this.options.unlockedNeighbors?.length) {
      progressText += `${progressText ? ' · ' : ''}Acceso desbloqueado: ${this.options.unlockedNeighbors.join(' · ')}`;
    }
    if (progressText) {
      const progress = this.scene.add
        .text(640, 240, progressText, {
          fontFamily: 'monospace',
          fontSize: '11px',
          color: '#4ef2d8',
          align: 'center',
          wordWrap: { width: 720 },
        })
        .setOrigin(0.5);
      this.container.add(progress);
    }

    const cardWidth = 150;
    const cardHeight = 178;
    const gap = 22;
    const totalWidth =
      this.options.rewards.length * cardWidth +
      Math.max(0, this.options.rewards.length - 1) * gap;
    let cardX = 640 - totalWidth / 2 + cardWidth / 2;

    this.options.rewards.forEach((reward, index) => {
      const card = this.createRewardCard(reward, cardX, 330, cardWidth, cardHeight);
      this.cardContainers.push(card);
      cardX += cardWidth + gap;
      void index;
    });

    this.container.add([this.buttonGraphics, this.tooltipGraphics, this.tooltipText]);
    this.drawClaimButton(false);

    const buttonHitArea = this.scene.add
      .rectangle(640, 556, 330, 48, 0x000000, 0)
      .setInteractive({ useHandCursor: true });
    buttonHitArea.on('pointerover', () => this.drawClaimButton(true));
    buttonHitArea.on('pointerout', () => this.drawClaimButton(false));
    buttonHitArea.on('pointerdown', () => this.claim());
    this.container.add(buttonHitArea);

    const buttonLabel = this.scene.add
      .text(640, 556, '[ RECLAMAR BOTÍN ]', {
        fontFamily: "Arial, 'Segoe UI', sans-serif",
        fontSize: '15px',
        fontStyle: 'bold',
        letterSpacing: 1,
        color: '#ffffff',
      })
      .setOrigin(0.5);
    this.container.add(buttonLabel);
  }

  private createRewardCard(
    reward: RewardItem,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Phaser.GameObjects.Container {
    const card = this.scene.add.container(x, y);
    const graphics = this.scene.add.graphics();
    const points = this.beveledPoints(width, height, 16);
    graphics.fillStyle(0x0b1220, 0.96);
    graphics.fillPoints(points, true);
    graphics.lineStyle(2, 0x22d3ee, 0.75);
    graphics.strokePoints(points, true);
    graphics.lineStyle(3, 0xff2bd6, 0.75);
    graphics.lineBetween(-width / 2, -height / 2 + 16, -width / 2, -height / 2 + 44);
    graphics.lineBetween(width / 2, height / 2 - 44, width / 2, height / 2 - 16);

    const icon = this.scene.add
      .image(0, -28, 'rewards', reward.frame)
      .setDisplaySize(104, 88);
    const name = this.scene.add
      .text(0, 28, reward.name, {
        fontFamily: "Arial, 'Segoe UI', sans-serif",
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f8fafc',
        align: 'center',
        wordWrap: { width: width - 18 },
        lineSpacing: 2,
      })
      .setOrigin(0.5, 0);
    const amount = this.scene.add
      .text(0, 76, reward.credits ? `+${reward.credits.toLocaleString('es-ES')}¢` : '+1 UNIDAD', {
        fontFamily: 'monospace',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#22d3ee',
      })
      .setOrigin(0.5, 0);

    const zone = this.scene.add
      .zone(0, 0, width, height)
      .setInteractive({ useHandCursor: true });
    zone.on('pointerover', () => this.showTooltip(reward, x, y - height / 2));
    zone.on('pointerout', () => this.hideTooltip());

    card.add([graphics, icon, name, amount, zone]);
    card.setScale(0.55).setAlpha(0);
    this.container.add(card);
    return card;
  }

  private beveledPoints(
    width: number,
    height: number,
    cut: number,
  ): Phaser.Math.Vector2[] {
    const halfWidth = width / 2;
    const halfHeight = height / 2;
    return [
      new Phaser.Math.Vector2(-halfWidth + cut, -halfHeight),
      new Phaser.Math.Vector2(halfWidth - cut, -halfHeight),
      new Phaser.Math.Vector2(halfWidth, -halfHeight + cut),
      new Phaser.Math.Vector2(halfWidth, halfHeight - cut),
      new Phaser.Math.Vector2(halfWidth - cut, halfHeight),
      new Phaser.Math.Vector2(-halfWidth + cut, halfHeight),
      new Phaser.Math.Vector2(-halfWidth, halfHeight - cut),
      new Phaser.Math.Vector2(-halfWidth, -halfHeight + cut),
    ];
  }

  private drawClaimButton(hovered: boolean): void {
    const points = this.beveledPoints(330, 48, 14).map(
      (point) => new Phaser.Math.Vector2(point.x + 640, point.y + 556),
    );
    this.buttonGraphics.clear();
    this.buttonGraphics.fillStyle(0xff2bd6, hovered ? 0.3 : 0.16);
    this.buttonGraphics.fillPoints(points, true);
    this.buttonGraphics.lineStyle(hovered ? 3 : 2, hovered ? 0xff2bd6 : 0x22d3ee, 0.95);
    this.buttonGraphics.strokePoints(points, true);
  }

  private showTooltip(reward: RewardItem, x: number, topY: number): void {
    const tooltipWidth = 270;
    const tooltipHeight = 92;
    const tooltipX = Phaser.Math.Clamp(x, 180, 1100);
    const tooltipY = Phaser.Math.Clamp(topY - 58, 132, 520);
    this.tooltipGraphics.clear();
    this.tooltipGraphics.fillStyle(0x020617, 0.96);
    this.tooltipGraphics.fillRoundedRect(
      tooltipX - tooltipWidth / 2,
      tooltipY - tooltipHeight / 2,
      tooltipWidth,
      tooltipHeight,
      10,
    );
    this.tooltipGraphics.lineStyle(1, 0x22d3ee, 0.85);
    this.tooltipGraphics.strokeRoundedRect(
      tooltipX - tooltipWidth / 2,
      tooltipY - tooltipHeight / 2,
      tooltipWidth,
      tooltipHeight,
      10,
    );
    this.tooltipGraphics.setVisible(true);
    this.tooltipText
      .setText(
        `${reward.name}\n${reward.description}${reward.credits ? `\n+${reward.credits.toLocaleString('es-ES')} créditos` : ''}`,
      )
      .setPosition(tooltipX, tooltipY)
      .setVisible(true);
  }

  private hideTooltip(): void {
    this.tooltipGraphics.setVisible(false);
    this.tooltipText.setVisible(false);
  }

  private animateItems(): void {
    this.cardContainers.forEach((card, index) => {
      const delay = index * 160;
      const call = this.scene.time.delayedCall(delay, () => {
        if (this.destroyed) {
          return;
        }
        soundEffects.play('pickup');
        this.scene.tweens.add({
          targets: card,
          scaleX: 1,
          scaleY: 1,
          alpha: 1,
          duration: 340,
          ease: 'Back.easeOut',
        });
        const emitter = this.scene.add
          .particles(card.x, card.y - 20, PARTICLE_TEXTURE_KEY, {
            speed: { min: 45, max: 170 },
            angle: { min: 0, max: 360 },
            lifespan: { min: 350, max: 750 },
            quantity: 18,
            scale: { start: 0.9, end: 0 },
            alpha: { start: 0.95, end: 0 },
            tint: [0x22d3ee, 0xff2bd6, 0xffffff],
            blendMode: Phaser.BlendModes.ADD,
            emitting: false,
          })
          .setDepth(102);
        card.parentContainer?.add(emitter);
        emitter.explode(18, card.x, card.y - 20);
        this.emitters.push(emitter);
        this.scene.time.delayedCall(900, () => emitter.destroy());
      });
      this.delayedCalls.push(call);
    });
  }

  private ensureParticleTexture(): void {
    if (this.scene.textures.exists(PARTICLE_TEXTURE_KEY)) {
      return;
    }
    const graphics = this.scene.make.graphics({ x: 0, y: 0 }, false);
    graphics.fillStyle(0xffffff, 0.9);
    graphics.fillCircle(8, 8, 7);
    graphics.generateTexture(PARTICLE_TEXTURE_KEY, 16, 16);
    graphics.destroy();
  }

  private claim(): void {
    if (this.claimed || this.destroyed) {
      return;
    }
    this.claimed = true;
    soundEffects.play('uiConfirm');
    const onClaim = this.options.onClaim;
    this.destroy();
    onClaim();
  }
}
