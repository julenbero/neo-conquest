/**
 * HUD táctico en HTML/CSS ligero sobre el canvas del juego.
 *
 * El HUD se dibuja en un contenedor de 1280x720 que se escala y posiciona
 * exactamente sobre el canvas (Phaser Scale.FIT), por lo que las medidas
 * internas coinciden con la resolución de diseño.
 */

const STYLE_ID = 'ndc-hud-style';

/** Celdas de las barras segmentadas de HP y escudo. */
const SEGMENTS = 12;

/** Estrellas del medidor de Heat. */
const HEAT_STARS = 5;

/** Datos de una tarjeta de runner. */
export interface HudRunnerCard {
  index: number;
  name: string;
  /** Rol del runner en mayúsculas (TANK, NETRUNNER, etc.). */
  role: string;
  /** Color neón del runner en formato CSS (p. ej. `#22d3ee`). */
  color: string;
  active: boolean;
  /** True si el runner está caído (hp <= 0). */
  down: boolean;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  abilityReady: boolean;
  /** Nombre de la habilidad activa. */
  abilityName: string;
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
  /** Avance del combate de 0 a 1, usado por el medidor de Heat. */
  heat: number;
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

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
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
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 20;
      color: #e2e8f0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      user-select: none;
    }

    .ndc-hud * { box-sizing: border-box; }

    .ndc-panel {
      background:
        linear-gradient(160deg, rgba(8, 17, 34, 0.94), rgba(2, 6, 23, 0.86));
      border: 1px solid rgba(34, 211, 238, 0.26);
      border-radius: 10px;
      box-shadow:
        inset 0 0 26px -14px #22d3ee,
        0 8px 20px -10px rgba(0, 0, 0, 0.92);
    }

    /* ---------------------------------------------------------------- */
    /* Runner activo (arriba izquierda)                                  */
    /* ---------------------------------------------------------------- */

    .ndc-active {
      position: absolute;
      left: 16px;
      top: 16px;
      width: 344px;
      padding: 10px;
      display: flex;
      gap: 10px;
      align-items: stretch;
      border-color: color-mix(in srgb, var(--runner-color, #22d3ee) 45%, transparent);
      box-shadow:
        inset 0 0 30px -16px var(--runner-color, #22d3ee),
        0 8px 20px -10px rgba(0, 0, 0, 0.92);
    }

    .ndc-portrait {
      position: relative;
      flex: 0 0 70px;
      width: 70px;
      min-height: 88px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      border-radius: 8px;
      border: 1px solid var(--runner-color, #22d3ee);
      background:
        repeating-linear-gradient(
          0deg,
          rgba(34, 211, 238, 0.05) 0 1px,
          transparent 1px 3px
        ),
        radial-gradient(
          circle at 50% 34%,
          rgba(2, 6, 23, 0.15),
          rgba(2, 6, 23, 0.96)
        );
      box-shadow:
        inset 0 0 20px -8px var(--runner-color, #22d3ee),
        0 0 16px -6px var(--runner-color, #22d3ee);
      overflow: hidden;
    }

    .ndc-portrait::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 2px;
      background: var(--runner-color, #22d3ee);
      opacity: 0.85;
    }

    .ndc-portrait-key {
      position: absolute;
      top: 4px;
      left: 5px;
      font-size: 9px;
      color: #94a3b8;
      letter-spacing: 0.06em;
    }

    .ndc-portrait-initial {
      margin-top: 6px;
      font-size: 36px;
      font-weight: 800;
      line-height: 1;
      color: var(--runner-color, #22d3ee);
      text-shadow: 0 0 12px var(--runner-color, #22d3ee);
    }

    .ndc-portrait-role {
      margin-top: 4px;
      font-size: 8px;
      letter-spacing: 0.16em;
      color: #cbd5e1;
    }

    .ndc-active-body {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 3px;
    }

    .ndc-active-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px;
    }

    .ndc-active-name {
      font-size: 19px;
      font-weight: 800;
      letter-spacing: 0.12em;
      color: #f8fafc;
      text-shadow: 0 0 12px var(--runner-color, #22d3ee);
    }

    .ndc-active-tag {
      font-size: 8px;
      letter-spacing: 0.18em;
      color: #64748b;
      white-space: nowrap;
    }

    .ndc-seg-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 5px;
    }

    .ndc-seg-label {
      width: 16px;
      font-size: 9px;
      letter-spacing: 0.08em;
      color: #94a3b8;
    }

    .ndc-segs {
      display: flex;
      gap: 2px;
      flex: 1;
      min-width: 0;
    }

    .ndc-seg {
      flex: 1;
      min-width: 0;
      height: 8px;
      border-radius: 1px;
      background: rgba(148, 163, 184, 0.16);
      transform: skewX(-12deg);
      transition: background 0.12s linear, box-shadow 0.12s linear;
    }

    .ndc-segs.is-hp .ndc-seg.is-on {
      background: linear-gradient(180deg, #4ade80, #16a34a);
      box-shadow: 0 0 7px -1px #22c55e;
    }

    .ndc-segs.is-shield .ndc-seg.is-on {
      background: linear-gradient(180deg, #67e8f9, #0284c7);
      box-shadow: 0 0 7px -1px #22d3ee;
    }

    .ndc-seg-value {
      width: 46px;
      text-align: right;
      font-size: 10px;
      color: #e2e8f0;
    }

    .ndc-active-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-top: 6px;
      font-size: 8px;
      letter-spacing: 0.1em;
      color: #94a3b8;
    }

    .ndc-active-ability {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      color: #94a3b8;
    }

    .ndc-active-ability.is-ready { color: #34d399; }
    .ndc-active-ability.is-cooling { color: #fbbf24; }

    /* ---------------------------------------------------------------- */
    /* Medidor de Heat (arriba derecha)                                  */
    /* ---------------------------------------------------------------- */

    .ndc-heat {
      position: absolute;
      right: 16px;
      top: 16px;
      width: 196px;
      padding: 9px 11px 10px;
      text-align: right;
      border-color: rgba(251, 191, 36, 0.32);
      box-shadow:
        inset 0 0 26px -16px #fbbf24,
        0 8px 20px -10px rgba(0, 0, 0, 0.92);
    }

    .ndc-heat-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      font-size: 10px;
      letter-spacing: 0.2em;
      color: #fbbf24;
    }

    .ndc-heat-level {
      font-size: 16px;
      font-weight: 800;
      letter-spacing: 0.02em;
      color: #ffffff;
      text-shadow: 0 0 10px #fbbf24;
    }

    .ndc-heat-stars {
      display: flex;
      justify-content: flex-end;
      gap: 4px;
      margin: 5px 0 5px;
    }

    .ndc-star {
      font-size: 20px;
      line-height: 1;
      color: rgba(148, 163, 184, 0.3);
      transition: color 0.15s linear, text-shadow 0.15s linear;
    }

    .ndc-star.is-on {
      color: #fbbf24;
      text-shadow: 0 0 10px #fbbf24;
    }

    .ndc-heat-meta {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      font-size: 9px;
      letter-spacing: 0.14em;
      color: #94a3b8;
    }

    .ndc-heat-meta b {
      font-size: 14px;
      color: #ff9d8a;
      text-shadow: 0 0 8px rgba(255, 90, 60, 0.7);
    }

    .ndc-sector {
      position: absolute;
      left: 50%;
      top: 14px;
      transform: translateX(-50%);
      padding: 5px 16px;
      font-size: 10px;
      letter-spacing: 0.22em;
      text-transform: uppercase;
      color: #7dd3fc;
      text-shadow: 0 0 10px rgba(34, 211, 238, 0.6);
      white-space: nowrap;
    }

    /* ---------------------------------------------------------------- */
    /* Tarjetas del escuadrón (abajo izquierda)                          */
    /* ---------------------------------------------------------------- */

    .ndc-runners {
      position: absolute;
      left: 16px;
      bottom: 16px;
      display: flex;
      gap: 8px;
    }

    .ndc-card {
      position: relative;
      pointer-events: auto;
      cursor: pointer;
      width: 150px;
      padding: 7px 9px 8px;
      opacity: 0.7;
      transition:
        opacity 0.15s,
        border-color 0.15s,
        box-shadow 0.15s,
        transform 0.15s;
    }

    .ndc-card::before {
      content: '';
      position: absolute;
      left: 0;
      top: 8px;
      bottom: 8px;
      width: 2px;
      border-radius: 2px;
      background: var(--runner-color, #22d3ee);
      opacity: 0.35;
      transition: opacity 0.15s;
    }

    .ndc-card.is-active {
      opacity: 1;
      border-color: var(--runner-color, #22d3ee);
      box-shadow:
        0 0 18px -4px var(--runner-color, #22d3ee),
        inset 0 0 20px -12px var(--runner-color, #22d3ee);
      transform: translateY(-4px);
    }

    .ndc-card.is-active::before { opacity: 1; }

    .ndc-card.is-down {
      pointer-events: none;
      cursor: not-allowed;
      opacity: 0.45;
      filter: grayscale(1);
      border-color: rgba(248, 113, 113, 0.55);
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
      color: var(--runner-color, #22d3ee);
    }

    .ndc-ability {
      font-size: 9px;
      letter-spacing: 0.04em;
      color: #94a3b8;
    }

    .ndc-ability.is-ready { color: #34d399; }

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

    /* ---------------------------------------------------------------- */
    /* Carga del arma (abajo derecha)                                    */
    /* ---------------------------------------------------------------- */

    .ndc-loadout {
      position: absolute;
      right: 16px;
      bottom: 16px;
      width: 250px;
      padding: 9px 11px 10px;
      text-align: right;
    }

    .ndc-mode {
      font-size: 10px;
      letter-spacing: 0.14em;
      color: #22d3ee;
    }

    .ndc-mode.is-driving { color: #fbbf24; }

    .ndc-weapon {
      margin-top: 2px;
      font-size: 9px;
      letter-spacing: 0.05em;
      color: #94a3b8;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .ndc-ammo-line {
      display: flex;
      align-items: baseline;
      justify-content: flex-end;
      gap: 4px;
      margin-top: 1px;
    }

    .ndc-ammo-value {
      font-size: 28px;
      font-weight: 800;
      letter-spacing: 0.04em;
      color: #e0f2fe;
      text-shadow: 0 0 12px rgba(34, 211, 238, 0.75);
    }

    .ndc-ammo-total {
      font-size: 11px;
      color: #64748b;
    }

    .ndc-reload {
      margin-left: 8px;
      font-size: 9px;
      letter-spacing: 0.12em;
      color: #34d399;
    }

    .ndc-reload.is-reloading {
      color: #fbbf24;
      animation: ndc-blink 0.7s steps(2, end) infinite;
    }

    @keyframes ndc-blink {
      50% { opacity: 0.35; }
    }

    .ndc-vehicle {
      display: none;
      margin-top: 6px;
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

  private readonly activePanel: HTMLDivElement;
  private readonly portrait: HTMLDivElement;
  private readonly portraitKey: HTMLSpanElement;
  private readonly portraitInitial: HTMLSpanElement;
  private readonly portraitRole: HTMLSpanElement;
  private readonly activeName: HTMLSpanElement;
  private readonly activeTag: HTMLSpanElement;
  private readonly activeAbility: HTMLSpanElement;
  private readonly hpSegments: HTMLElement[] = [];
  private readonly shieldSegments: HTMLElement[] = [];
  private readonly hpValue: HTMLSpanElement;
  private readonly shieldValue: HTMLSpanElement;

  private readonly heatStars: HTMLElement[] = [];
  private readonly heatLevel: HTMLElement;

  private readonly ammoValue: HTMLElement;
  private readonly ammoTotal: HTMLElement;
  private readonly reloadHint: HTMLElement;
  private readonly weaponName: HTMLElement;
  private readonly modeValue: HTMLElement;
  private readonly vehicleBox: HTMLDivElement;
  private readonly vehicleFill: HTMLElement;
  private readonly vehicleValues: HTMLElement;
  private lastSignature = '';
  private readonly onSelectRunner?: (index: number) => void;

  constructor(
    canvas: HTMLCanvasElement,
    onSelectRunner?: (index: number) => void,
  ) {
    this.onSelectRunner = onSelectRunner;
    this.canvas = canvas;
    injectStyles();

    this.root = document.createElement('div');
    this.root.className = 'ndc-hud';

    const sector = document.createElement('div');
    sector.className = 'ndc-panel ndc-sector';
    this.sectorCaption = document.createElement('span');
    this.sectorCaption.textContent = 'SECTOR 07 // CALLE';
    sector.appendChild(this.sectorCaption);
    this.root.appendChild(sector);

    // ---------------------------------------------------------------
    // Panel del runner activo.
    // ---------------------------------------------------------------
    this.activePanel = document.createElement('div');
    this.activePanel.className = 'ndc-panel ndc-active';

    this.portrait = document.createElement('div');
    this.portrait.className = 'ndc-portrait';

    this.portraitKey = document.createElement('span');
    this.portraitKey.className = 'ndc-portrait-key';
    this.portraitKey.textContent = '[1]';

    this.portraitInitial = document.createElement('span');
    this.portraitInitial.className = 'ndc-portrait-initial';
    this.portraitInitial.textContent = 'R';

    this.portraitRole = document.createElement('span');
    this.portraitRole.className = 'ndc-portrait-role';
    this.portraitRole.textContent = 'TANK';

    this.portrait.append(
      this.portraitKey,
      this.portraitInitial,
      this.portraitRole,
    );
    this.activePanel.appendChild(this.portrait);

    const body = document.createElement('div');
    body.className = 'ndc-active-body';

    const head = document.createElement('div');
    head.className = 'ndc-active-head';

    this.activeName = document.createElement('span');
    this.activeName.className = 'ndc-active-name';
    this.activeName.textContent = 'REX';

    this.activeTag = document.createElement('span');
    this.activeTag.className = 'ndc-active-tag';
    this.activeTag.textContent = 'RUNNER 1';
    head.append(this.activeName, this.activeTag);

    const hpRow = document.createElement('div');
    hpRow.className = 'ndc-seg-row';
    const hpLabel = document.createElement('span');
    hpLabel.className = 'ndc-seg-label';
    hpLabel.textContent = 'HP';
    const hpSegs = document.createElement('div');
    hpSegs.className = 'ndc-segs is-hp';
    this.hpSegments.push(...this.createSegments(hpSegs));
    this.hpValue = document.createElement('span');
    this.hpValue.className = 'ndc-seg-value';
    this.hpValue.textContent = '0';
    hpRow.append(hpLabel, hpSegs, this.hpValue);

    const shieldRow = document.createElement('div');
    shieldRow.className = 'ndc-seg-row';
    const shieldLabel = document.createElement('span');
    shieldLabel.className = 'ndc-seg-label';
    shieldLabel.textContent = 'SH';
    const shieldSegs = document.createElement('div');
    shieldSegs.className = 'ndc-segs is-shield';
    this.shieldSegments.push(...this.createSegments(shieldSegs));
    this.shieldValue = document.createElement('span');
    this.shieldValue.className = 'ndc-seg-value';
    this.shieldValue.textContent = '0';
    shieldRow.append(shieldLabel, shieldSegs, this.shieldValue);

    const foot = document.createElement('div');
    foot.className = 'ndc-active-foot';
    const footLabel = document.createElement('span');
    footLabel.textContent = 'HAB.';
    this.activeAbility = document.createElement('span');
    this.activeAbility.className = 'ndc-active-ability';
    this.activeAbility.textContent = 'LISTA';
    foot.append(footLabel, this.activeAbility);

    body.append(head, hpRow, shieldRow, foot);
    this.activePanel.appendChild(body);
    this.root.appendChild(this.activePanel);

    // ---------------------------------------------------------------
    // Medidor de Heat.
    // ---------------------------------------------------------------
    const heat = document.createElement('div');
    heat.className = 'ndc-panel ndc-heat';

    const heatHead = document.createElement('div');
    heatHead.className = 'ndc-heat-head';
    const heatLabel = document.createElement('span');
    heatLabel.textContent = 'HEAT';
    this.heatLevel = document.createElement('span');
    this.heatLevel.className = 'ndc-heat-level';
    this.heatLevel.textContent = '0';
    heatHead.append(heatLabel, this.heatLevel);

    const heatStarsRow = document.createElement('div');
    heatStarsRow.className = 'ndc-heat-stars';
    for (let index = 0; index < HEAT_STARS; index += 1) {
      const star = document.createElement('span');
      star.className = 'ndc-star';
      star.textContent = '★';
      heatStarsRow.appendChild(star);
      this.heatStars.push(star);
    }

    const heatMeta = document.createElement('div');
    heatMeta.className = 'ndc-heat-meta';
    const hostilesLabel = document.createElement('span');
    hostilesLabel.textContent = 'HOSTILES';
    this.enemiesValue = document.createElement('b');
    this.enemiesValue.textContent = '0';
    heatMeta.append(hostilesLabel, this.enemiesValue);

    heat.append(heatHead, heatStarsRow, heatMeta);
    this.root.appendChild(heat);

    // ---------------------------------------------------------------
    // Tarjetas de los cuatro runners.
    // ---------------------------------------------------------------
    const runners = document.createElement('div');
    runners.className = 'ndc-runners';
    for (let index = 0; index < 4; index += 1) {
      runners.appendChild(this.createCard(index));
    }
    this.root.appendChild(runners);

    // ---------------------------------------------------------------
    // Carga del arma.
    // ---------------------------------------------------------------
    const loadout = document.createElement('div');
    loadout.className = 'ndc-panel ndc-loadout';

    this.modeValue = document.createElement('div');
    this.modeValue.className = 'ndc-mode';
    this.modeValue.textContent = 'A PIE';
    loadout.appendChild(this.modeValue);

    this.weaponName = document.createElement('div');
    this.weaponName.className = 'ndc-weapon';
    this.weaponName.textContent = 'ARMA';
    loadout.appendChild(this.weaponName);

    const ammoLine = document.createElement('div');
    ammoLine.className = 'ndc-ammo-line';
    this.ammoValue = document.createElement('b');
    this.ammoValue.className = 'ndc-ammo-value';
    this.ammoValue.textContent = '--';
    this.ammoTotal = document.createElement('span');
    this.ammoTotal.className = 'ndc-ammo-total';
    this.ammoTotal.textContent = '';
    this.reloadHint = document.createElement('span');
    this.reloadHint.className = 'ndc-reload';
    this.reloadHint.textContent = '[R] LISTO';
    ammoLine.append(this.ammoValue, this.ammoTotal, this.reloadHint);
    loadout.appendChild(ammoLine);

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
      Math.round(clamp(state.heat, 0, 1) * 100),
      state.ammo,
      state.magazineSize,
      state.reloading ? 1 : 0,
      state.driving ? 1 : 0,
      Math.ceil(state.vehicleHp),
      state.weaponName,
      state.districtName,
      ...state.runners.map(
        (runner) =>
          `${runner.active ? 1 : 0}:${runner.down ? 1 : 0}:${Math.ceil(runner.hp)}:${Math.ceil(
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

    // Medidor de Heat: estrellas según el avance del combate.
    const heatLevel = Math.round(clamp(state.heat, 0, 1) * HEAT_STARS);
    this.heatLevel.textContent = String(heatLevel);
    this.heatStars.forEach((star, index) => {
      star.classList.toggle('is-on', index < heatLevel);
    });

    const active =
      state.runners.find((runner) => runner.active) ?? state.runners[0];

    if (active) {
      this.updateActiveRunner(active);
    }

    for (const runner of state.runners) {
      const card = this.cards[runner.index];
      if (!card) {
        continue;
      }

      card.root.classList.toggle('is-active', runner.active);
      card.root.classList.toggle('is-down', runner.down);
      card.root.style.setProperty('--runner-color', runner.color);
      card.name.textContent = runner.down
        ? `${runner.name} · CAÍDO`
        : runner.name;
      card.ability.textContent = runner.down
        ? 'CAÍDO'
        : runner.abilityReady
          ? 'LISTA'
          : `${Math.ceil(runner.abilityCooldown)}s`;
      card.ability.classList.toggle(
        'is-ready',
        runner.abilityReady && !runner.down,
      );
      card.hpFill.style.width = `${ratio(runner.hp, runner.maxHp)}%`;
      card.shieldFill.style.width = `${ratio(runner.shield, runner.maxShield)}%`;
      card.hpValue.textContent = `HP ${Math.ceil(runner.hp)}`;
      card.shieldValue.textContent = `SH ${Math.ceil(runner.shield)}`;
    }

    this.ammoValue.textContent = String(state.ammo);
    this.ammoTotal.textContent = `/${state.magazineSize}`;
    this.reloadHint.textContent = state.reloading ? 'RECARGANDO…' : '[R] LISTO';
    this.reloadHint.classList.toggle('is-reloading', state.reloading);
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

  private updateActiveRunner(runner: HudRunnerCard): void {
    const color = runner.color || '#22d3ee';
    this.activePanel.style.setProperty('--runner-color', color);

    this.portraitKey.textContent = `[${runner.index + 1}]`;
    this.portraitInitial.textContent =
      runner.name.trim().charAt(0).toUpperCase() || '?';
    this.portraitRole.textContent = runner.down ? 'CAÍDO' : runner.role;
    this.activeName.textContent = runner.down
      ? `${runner.name} · CAÍDO`
      : runner.name;
    this.activeTag.textContent = `RUNNER ${runner.index + 1}`;

    this.setSegments(this.hpSegments, runner.hp, runner.maxHp);
    this.setSegments(
      this.shieldSegments,
      runner.shield,
      runner.maxShield,
    );
    this.hpValue.textContent = `${Math.ceil(runner.hp)}/${runner.maxHp}`;
    this.shieldValue.textContent = `${Math.ceil(runner.shield)}/${runner.maxShield}`;

    this.activeAbility.textContent = runner.down
      ? 'CAÍDO'
      : runner.abilityReady
        ? `${runner.abilityName} · LISTA`
        : `${runner.abilityName} · ${Math.ceil(runner.abilityCooldown)}s`;
    this.activeAbility.classList.toggle('is-ready', runner.abilityReady);
    this.activeAbility.classList.toggle(
      'is-cooling',
      !runner.abilityReady,
    );
  }

  private setSegments(
    segments: HTMLElement[],
    value: number,
    max: number,
  ): void {
    const filled =
      max > 0
        ? Math.ceil(clamp(value / max, 0, 1) * segments.length)
        : 0;

    segments.forEach((segment, index) => {
      segment.classList.toggle('is-on', index < filled);
    });
  }

  private createSegments(container: HTMLDivElement): HTMLElement[] {
    const segments: HTMLElement[] = [];

    for (let index = 0; index < SEGMENTS; index += 1) {
      const segment = document.createElement('span');
      segment.className = 'ndc-seg';
      container.appendChild(segment);
      segments.push(segment);
    }

    return segments;
  }

  private createCard(index: number): HTMLDivElement {
    const root = document.createElement('div');
    root.className = 'ndc-panel ndc-card';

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
    root.addEventListener('click', () => {
      if (!root.classList.contains('is-down')) {
        this.onSelectRunner?.(index);
      }
    });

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

  /** Re-sincroniza el HUD con el rectángulo real del canvas (p. ej. al redimensionar). */
  refreshPosition(): void {
    this.syncPosition();
  }

  /** El HUD ocupa exactamente el canvas; sus paneles se anclan a los bordes. */
  private syncPosition = (): void => {
    const rect = this.canvas.getBoundingClientRect();

    this.root.style.left = `${rect.left}px`;
    this.root.style.top = `${rect.top}px`;
    this.root.style.width = `${rect.width}px`;
    this.root.style.height = `${rect.height}px`;
    this.root.style.transform = 'none';
  };
}
