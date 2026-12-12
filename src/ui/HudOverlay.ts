/**
 * HUD táctico en HTML/CSS ligero sobre el canvas del juego.
 *
 * El HUD se dibuja en un contenedor de 1280x720 que se escala y posiciona
 * exactamente sobre el canvas (Phaser Scale.FIT), por lo que las medidas
 * internas coinciden con la resolución de diseño.
 */

const HUD_WIDTH = 1280;
const HUD_HEIGHT = 720;
const STYLE_ID = 'ndc-hud-style';

/** Datos de una tarjeta de runner. */
export interface HudRunnerCard {
  index: number;
  name: string;
  /** Color neón del runner en formato CSS (p. ej. `#22d3ee`). */
  color: string;
  active: boolean;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  abilityReady: boolean;
  /** Segundos restantes de enfriamiento. */
  abilityCooldown: number;
}

/** Estado completo que el HUD pinta cada frame. */
export interface HudState {
  runners: HudRunnerCard[];
  ammo: number;
  magazineSize: number;
  reloading: boolean;
  driving: boolean;
  vehicleHp: number;
  vehicleMaxHp: number;
  enemiesRemaining: number;
  weaponName: string;
  /** Nombre del distrito en el que se libra la acción. */
  districtName: string;
}

interface CardRefs {
  root: HTMLDivElement;
  name: HTMLSpanElement;
  hpFill: HTMLElement;
  shieldFill: HTMLElement;
  hpValue: HTMLSpanElement;
  shieldValue: HTMLSpanElement;
  ability: HTMLSpanElement;
}

function ratio(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, value / max)) * 100;
}

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) {
    return;
  }

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .ndc-hud {
      position: fixed;
      left: 0;
      top: 0;
      width: ${HUD_WIDTH}px;
      height: ${HUD_HEIGHT}px;
      transform-origin: 0 0;
      pointer-events: none;
      z-index: 20;
      color: #e2e8f0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      user-select: none;
    }

    .ndc-hud * { box-sizing: border-box; }

    .ndc-sector {
      position: absolute;
      left: 16px;
      top: 16px;
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .ndc-caption {
      font-size: 11px;
      letter-spacing: 0.18em;
      color: #64748b;
      text-transform: uppercase;
    }

    .ndc-enemies {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      font-size: 11px;
      letter-spacing: 0.12em;
      color: #ff9d8a;
      background: rgba(2, 6, 23, 0.78);
      border: 1px solid rgba(255, 90, 60, 0.45);
      border-radius: 6px;
    }

    .ndc-enemies b {
      font-size: 14px;
      color: #ffffff;
    }

    .ndc-runners {
      position: absolute;
      left: 16px;
      bottom: 16px;
      display: flex;
      gap: 8px;
    }

    .ndc-card {
      width: 152px;
      padding: 7px 9px 8px;
      background: rgba(2, 6, 23, 0.82);
      border: 1px solid rgba(100, 116, 139, 0.35);
      border-radius: 8px;
      opacity: 0.72;
      transition: opacity 0.15s, border-color 0.15s, box-shadow 0.15s;
    }

    .ndc-card.is-active {
      opacity: 1;
      border-color: var(--runner-color);
      box-shadow: 0 0 14px -2px var(--runner-color);
    }

    .ndc-card-head {
      display: flex;
      align-items: baseline;
      gap: 5px;
      margin-bottom: 6px;
      white-space: nowrap;
    }

    .ndc-key {
      font-size: 10px;
      color: #94a3b8;
    }

    .ndc-name {
      flex: 1;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: var(--runner-color);
    }

    .ndc-ability {
      font-size: 9px;
      letter-spacing: 0.04em;
      color: #94a3b8;
    }

    .ndc-ability.is-ready {
      color: #34d399;
    }

    .ndc-bar {
      height: 5px;
      margin-bottom: 3px;
      overflow: hidden;
      background: rgba(148, 163, 184, 0.18);
      border-radius: 3px;
    }

    .ndc-bar i {
      display: block;
      width: 100%;
      height: 100%;
      transition: width 0.12s linear;
    }

    .ndc-bar.is-hp i {
      background: linear-gradient(90deg, #22c55e, #a3e635);
    }

    .ndc-bar.is-shield i {
      background: linear-gradient(90deg, #0ea5e9, #22d3ee);
    }

    .ndc-values {
      display: flex;
      justify-content: space-between;
      margin-top: 3px;
      font-size: 9px;
      letter-spacing: 0.04em;
      color: #94a3b8;
    }

    .ndc-loadout {
      position: absolute;
      right: 16px;
      bottom: 16px;
      min-width: 196px;
      padding: 8px 10px 9px;
      text-align: right;
      background: rgba(2, 6, 23, 0.82);
      border: 1px solid rgba(34, 211, 238, 0.3);
      border-radius: 8px;
    }

    .ndc-mode {
      font-size: 10px;
      letter-spacing: 0.14em;
      color: #22d3ee;
    }

    .ndc-mode.is-driving {
      color: #fbbf24;
    }

    .ndc-weapon {
      margin-top: 2px;
      font-size: 9px;
      letter-spacing: 0.05em;
      color: #64748b;
    }

    .ndc-ammo {
      margin-top: 3px;
      color: #e2e8f0;
    }

    .ndc-ammo b {
      font-size: 20px;
      letter-spacing: 0.04em;
    }

    .ndc-ammo span {
      font-size: 11px;
      color: #64748b;
    }

    .ndc-ammo.is-reloading b {
      font-size: 13px;
      color: #fbbf24;
      letter-spacing: 0.1em;
    }

    .ndc-vehicle {
      display: none;
      margin-top: 5px;
    }

    .ndc-vehicle-bar {
      height: 4px;
      overflow: hidden;
      background: rgba(148, 163, 184, 0.18);
      border-radius: 2px;
    }

    .ndc-vehicle-bar i {
      display: block;
      width: 100%;
      height: 100%;
      background: linear-gradient(90deg, #f59e0b, #fbbf24);
      transition: width 0.12s linear;
    }

    .ndc-vehicle-values {
      margin-top: 2px;
      font-size: 9px;
      letter-spacing: 0.04em;
      color: #94a3b8;
    }
  `;

  document.head.appendChild(style);
}

export class HudOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly root: HTMLDivElement;
  private readonly cards: CardRefs[] = [];
  private readonly sectorCaption: HTMLElement;
  private readonly enemiesValue: HTMLElement;
  private readonly ammoBox: HTMLDivElement;
  private readonly ammoValue: HTMLElement;
  private readonly ammoTotal: HTMLElement;
  private readonly weaponName: HTMLElement;
  private readonly modeValue: HTMLElement;
  private readonly vehicleBox: HTMLDivElement;
  private readonly vehicleFill: HTMLElement;
  private readonly vehicleValues: HTMLElement;
  private lastSignature = '';

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    injectStyles();

    this.root = document.createElement('div');
    this.root.className = 'ndc-hud';

    const sector = document.createElement('div');
    sector.className = 'ndc-sector';

    const caption = document.createElement('span');
    caption.className = 'ndc-caption';
    caption.textContent = 'Sector 07 // Calle';
    this.sectorCaption = caption;
    sector.appendChild(caption);

    const enemies = document.createElement('div');
    enemies.className = 'ndc-enemies';
    enemies.append('ENEMIGOS ');
    this.enemiesValue = document.createElement('b');
    this.enemiesValue.textContent = '0';
    enemies.appendChild(this.enemiesValue);
    sector.appendChild(enemies);
    this.root.appendChild(sector);

    const runners = document.createElement('div');
    runners.className = 'ndc-runners';
    for (let index = 0; index < 4; index += 1) {
      runners.appendChild(this.createCard(index));
    }
    this.root.appendChild(runners);

    const loadout = document.createElement('div');
    loadout.className = 'ndc-loadout';

    this.modeValue = document.createElement('div');
    this.modeValue.className = 'ndc-mode';
    this.modeValue.textContent = 'A PIE';
    loadout.appendChild(this.modeValue);

    this.weaponName = document.createElement('div');
    this.weaponName.className = 'ndc-weapon';
    this.weaponName.textContent = 'ARMA';
    loadout.appendChild(this.weaponName);

    this.ammoBox = document.createElement('div');
    this.ammoBox.className = 'ndc-ammo';
    this.ammoValue = document.createElement('b');
    this.ammoValue.textContent = '--';
    this.ammoTotal = document.createElement('span');
    this.ammoTotal.textContent = '';
    this.ammoBox.append(this.ammoValue, this.ammoTotal);
    loadout.appendChild(this.ammoBox);

    this.vehicleBox = document.createElement('div');
    this.vehicleBox.className = 'ndc-vehicle';
    const vehicleBar = document.createElement('div');
    vehicleBar.className = 'ndc-vehicle-bar';
    this.vehicleFill = document.createElement('i');
    vehicleBar.appendChild(this.vehicleFill);
    this.vehicleValues = document.createElement('div');
    this.vehicleValues.className = 'ndc-vehicle-values';
    this.vehicleBox.append(vehicleBar, this.vehicleValues);
    loadout.appendChild(this.vehicleBox);

    this.root.appendChild(loadout);
    document.body.appendChild(this.root);

    this.syncPosition();
    window.addEventListener('resize', this.syncPosition);
  }

  /** Pinta el estado del juego; solo toca el DOM si algo ha cambiado. */
  update(state: HudState): void {
    const signature = [
      state.enemiesRemaining,
      state.ammo,
      state.magazineSize,
      state.reloading ? 1 : 0,
      state.driving ? 1 : 0,
      Math.ceil(state.vehicleHp),
      state.weaponName,
      state.districtName,
      ...state.runners.map(
        (runner) =>
          `${runner.active ? 1 : 0}:${Math.ceil(runner.hp)}:${Math.ceil(
            runner.shield,
          )}:${runner.abilityReady ? 'R' : Math.ceil(runner.abilityCooldown)}`,
      ),
    ].join('|');

    if (signature === this.lastSignature) {
      return;
    }
    this.lastSignature = signature;

    this.enemiesValue.textContent = String(state.enemiesRemaining);
    this.sectorCaption.textContent = state.districtName.toUpperCase();

    for (const runner of state.runners) {
      const card = this.cards[runner.index];
      if (!card) {
        continue;
      }

      card.root.classList.toggle('is-active', runner.active);
      card.root.style.setProperty('--runner-color', runner.color);
      card.name.textContent = runner.name;
      card.ability.textContent = runner.abilityReady
        ? 'LISTA'
        : `${Math.ceil(runner.abilityCooldown)}s`;
      card.ability.classList.toggle('is-ready', runner.abilityReady);
      card.hpFill.style.width = `${ratio(runner.hp, runner.maxHp)}%`;
      card.shieldFill.style.width = `${ratio(runner.shield, runner.maxShield)}%`;
      card.hpValue.textContent = `HP ${Math.ceil(runner.hp)}`;
      card.shieldValue.textContent = `SH ${Math.ceil(runner.shield)}`;
    }

    this.ammoBox.classList.toggle('is-reloading', state.reloading);
    this.ammoValue.textContent = state.reloading
      ? 'RECARGANDO'
      : String(state.ammo);
    this.ammoTotal.textContent = state.reloading
      ? ''
      : `/${state.magazineSize}`;
    this.weaponName.textContent = state.weaponName.toUpperCase();

    this.modeValue.textContent = state.driving ? 'EN VEHÍCULO [E]' : 'A PIE';
    this.modeValue.classList.toggle('is-driving', state.driving);
    this.vehicleBox.style.display = state.driving ? 'block' : 'none';
    this.vehicleFill.style.width = `${ratio(
      state.vehicleHp,
      state.vehicleMaxHp,
    )}%`;
    this.vehicleValues.textContent = `VEHÍCULO ${Math.ceil(
      state.vehicleHp,
    )}/${state.vehicleMaxHp}`;
  }

  /** Elimina el HUD del documento y sus listeners. */
  destroy(): void {
    window.removeEventListener('resize', this.syncPosition);
    this.root.remove();
  }

  private createCard(index: number): HTMLDivElement {
    const root = document.createElement('div');
    root.className = 'ndc-card';

    const head = document.createElement('div');
    head.className = 'ndc-card-head';

    const key = document.createElement('span');
    key.className = 'ndc-key';
    key.textContent = `[${index + 1}]`;

    const name = document.createElement('span');
    name.className = 'ndc-name';
    name.textContent = '---';

    const ability = document.createElement('span');
    ability.className = 'ndc-ability';
    ability.textContent = 'LISTA';

    head.append(key, name, ability);

    const hpBar = document.createElement('div');
    hpBar.className = 'ndc-bar is-hp';
    const hpFill = document.createElement('i');
    hpBar.appendChild(hpFill);

    const shieldBar = document.createElement('div');
    shieldBar.className = 'ndc-bar is-shield';
    const shieldFill = document.createElement('i');
    shieldBar.appendChild(shieldFill);

    const values = document.createElement('div');
    values.className = 'ndc-values';
    const hpValue = document.createElement('span');
    const shieldValue = document.createElement('span');
    values.append(hpValue, shieldValue);

    root.append(head, hpBar, shieldBar, values);

    this.cards.push({
      root,
      name,
      hpFill,
      shieldFill,
      hpValue,
      shieldValue,
      ability,
    });

    return root;
  }

  /** Alinea y escala el HUD con el rectángulo real del canvas. */
  private syncPosition = (): void => {
    const rect = this.canvas.getBoundingClientRect();
    const scale = rect.width > 0 ? rect.width / HUD_WIDTH : 1;

    this.root.style.left = `${rect.left}px`;
    this.root.style.top = `${rect.top}px`;
    this.root.style.transform = `scale(${scale})`;
  };
}
