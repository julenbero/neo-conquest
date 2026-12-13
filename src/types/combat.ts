/**
 * Configuración estática de un arma. Todos los valores están normalizados
 * para poder usarse directamente en la simulación Arcade.
 */
export interface WeaponConfig {
  /** Identificador único del arma. */
  id: string;
  /** Nombre visible del arma. */
  name: string;
  /** Daño por proyectil. */
  damage: number;
  /** Cadencia de disparo en disparos por segundo. */
  fireRate: number;
  /** Velocidad del proyectil en píxeles por segundo. */
  projectileSpeed: number;
  /** Dispersión total del disparo en radianes (cono de disparo). */
  spread: number;
  /** Alcance máximo del proyectil en píxeles. */
  range: number;
  /** Balas disponibles por cargador. */
  magazineSize: number;
  /** Tiempo de recarga en segundos. */
  reloadTime: number;
}

/**
 * Estado dinámico del arma durante el combate.
 * Los tiempos se expresan en milisegundos del reloj de la escena.
 */
export interface WeaponState {
  /** Balas restantes en el cargador actual. */
  ammo: number;
  /** Indica si hay una recarga en curso. */
  isReloading: boolean;
  /** Momento del último disparo. */
  lastShotAt: number;
  /** Momento en el que finaliza la recarga en curso. */
  reloadEndsAt: number;
}

/** Evento de escena que solicita un número flotante de daño. */
export const COMBAT_DAMAGE_EVENT = 'combat:damage';

/** Evento de escena emitido cada vez que el jugador dispara. */
export const PLAYER_FIRED_EVENT = 'combat:player-fired';

/** Datos de un impacto para el feedback visual de daño. */
export interface CombatDamageEvent {
  x: number;
  y: number;
  amount: number;
  /** Los críticos se muestran en amarillo y con la etiqueta CRIT. */
  crit: boolean;
}
