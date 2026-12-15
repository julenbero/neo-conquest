import districtsData from '../data/districts.json';
import type { District, StrategyMapData } from '../types/strategy';

/**
 * Cliente de la API estratégica en AWS con respaldo local.
 *
 * Contrato esperado del backend (si existe):
 *   GET  {VITE_AWS_API_URL}/world-state -> { districts: District[], intelMessage?: string }
 *   POST {VITE_AWS_API_URL}/turn        -> { districts: District[], intelMessage?: string }
 *
 * Cualquier fallo (URL sin configurar, error de red, timeout de 2.5s o
 * respuesta no `ok`) cae en el modo LOCAL FALLBACK sin lanzar excepciones.
 */

const REQUEST_TIMEOUT_MS = 2500;
const WORLD_SESSION_KEY = 'ndc-world-session-id';

/** ID de sesión estable del mundo compartido, persistente entre visitas. */
export function getWorldSessionId(): string {
  try {
    let sessionId = window.localStorage.getItem(WORLD_SESSION_KEY);
    if (!sessionId) {
      sessionId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.localStorage.setItem(WORLD_SESSION_KEY, sessionId);
    }
    return sessionId;
  } catch {
    return 'neo-district-session';
  }
}

/** Origen del estado: API en la nube o simulación local. */
export type WorldStateSource = 'AWS' | 'LOCAL FALLBACK';

export interface WorldStateResult {
  districts: District[];
  source: WorldStateSource;
  intelMessage: string;
}

export interface FactionTurnResult extends WorldStateResult {
  /** Movimientos aplicados por las facciones rivales. */
  actions: string[];
}

function getApiBaseUrl(): string | undefined {
  const raw: unknown = import.meta.env.VITE_AWS_API_URL;

  if (typeof raw !== 'string') {
    return undefined;
  }

  let trimmed = raw.trim().replace(/\/+$/, '');
  // Tolera que se pegue el output TurnApiUrl (.../Prod/turn) en vez de la base (.../Prod).
  if (trimmed.endsWith('/turn')) {
    trimmed = trimmed.slice(0, -'/turn'.length).replace(/\/+$/, '');
  }
  return trimmed.length > 0 ? trimmed : undefined;
}

const API_BASE_URL = getApiBaseUrl();

const strategyData = districtsData as unknown as StrategyMapData;
const PLAYER_FACTION_ID =
  strategyData.factions.find((faction) => faction.isPlayer)?.id ??
  'player_runners';
const FACTION_NAMES = new Map(
  strategyData.factions.map((faction) => [faction.id, faction.name]),
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Valida la lista mínima de distritos devuelta por la API. */
function parseDistricts(value: unknown): District[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }

  const districts: District[] = [];

  for (const entry of value) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== 'string' ||
      typeof entry.owner !== 'string' ||
      typeof entry.garrison !== 'number' ||
      !Number.isFinite(entry.garrison)
    ) {
      return null;
    }

    districts.push(entry as unknown as District);
  }

  return districts;
}

/** Copia profunda suficiente para no mutar los datos originales. */
function cloneDistricts(districts: District[]): District[] {
  return districts.map((district) => ({
    ...district,
    neighbors: [...district.neighbors],
    coordinates: { ...district.coordinates },
    commander: { ...district.commander },
  }));
}

function districtLabel(district: District): string {
  const parts = district.name.split(':');
  return (parts.length > 1 ? parts[parts.length - 1]! : district.name).trim();
}

function factionName(ownerId: string): string {
  return FACTION_NAMES.get(ownerId) ?? ownerId;
}

/**
 * Realiza una petición JSON con timeout de 2.5s. Devuelve `null` ante
 * cualquier fallo para que el llamante use el respaldo local.
 */
async function requestJson(
  path: string,
  init: RequestInit,
): Promise<unknown | null> {
  if (!API_BASE_URL) {
    return null;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      return null;
    }

    return (await response.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Obtiene el estado del mundo desde AWS. Si la API no está disponible,
 * devuelve una copia limpia de los distritos locales.
 */
export async function fetchWorldState(
  defaultDistricts: District[],
): Promise<WorldStateResult> {
  const payload = await requestJson('/world-state', { method: 'GET' });

  if (isRecord(payload)) {
    const districts = parseDistricts(payload.districts);

    if (districts) {
      return {
        districts,
        source: 'AWS',
        intelMessage:
          typeof payload.intelMessage === 'string'
            ? payload.intelMessage
            : 'Estado del mundo sincronizado.',
      };
    }
  }

  return {
    districts: cloneDistricts(defaultDistricts),
    source: 'LOCAL FALLBACK',
    intelMessage: 'Estado del mundo local.',
  };
}

/**
 * Procesa el turno de las facciones rivales. Si AWS falla, simula 1-2
 * movimientos locales y devuelve el resumen para el HUD estratégico.
 */
export async function processFactionTurn(
  districts: District[],
  lastAction: string,
): Promise<FactionTurnResult> {
  const payload = await requestJson('/turn', {
    method: 'POST',
    body: JSON.stringify({
      sessionId: getWorldSessionId(),
      districts,
      lastAction,
    }),
  });

  if (isRecord(payload)) {
    const updated = parseDistricts(payload.districts);

    if (updated) {
      return {
        districts: updated,
        source: 'AWS',
        intelMessage:
          typeof payload.intelMessage === 'string'
            ? payload.intelMessage
            : 'Turno rival sincronizado.',
        actions: [],
      };
    }
  }

  return runLocalFactionTurn(districts, lastAction);
}

/**
 * Publica una conquista en el mundo global compartido.
 * Devuelve los distritos actualizados o `null` si el servicio no respondió;
 * en ese caso la campaña local conserva su propio estado.
 */
export async function publishConquest(
  districts: District[],
  districtId: string,
): Promise<District[] | null> {
  const payload = await requestJson('/conquests', {
    method: 'POST',
    body: JSON.stringify({
      sessionId: getWorldSessionId(),
      districtId,
      districts,
      lastAction: `conquest ${districtId}`,
    }),
  });
  if (!isRecord(payload)) {
    return null;
  }
  return parseDistricts(payload.districts);
}

/** Turno rival simulado: refuerza un distrito propio o presiona a un rival. */
function runLocalFactionTurn(
  districts: District[],
  lastAction: string,
): FactionTurnResult {
  const working = cloneDistricts(districts);
  const byId = new Map(working.map((district) => [district.id, district]));
  const rivals = working.filter(
    (district) => district.owner !== PLAYER_FACTION_ID,
  );
  const actions: string[] = [];

  // Tras una incursión del jugador, los rivales presionan más.
  const pressureBias = lastAction.toLowerCase().includes('incurs')
    ? 0.7
    : 0.45;
  const moveCount = 1 + Math.floor(Math.random() * 2);

  for (let move = 0; move < moveCount && rivals.length > 0; move += 1) {
    const source = rivals[Math.floor(Math.random() * rivals.length)]!;
    const attacker = factionName(source.owner);

    if (Math.random() >= pressureBias) {
      source.garrison += 1;
      actions.push(`${attacker} refuerza ${districtLabel(source)} (+1)`);
      continue;
    }

    const targets = source.neighbors
      .map((neighborId) => byId.get(neighborId))
      .filter(
        (neighbor): neighbor is District =>
          neighbor !== undefined && neighbor.owner !== source.owner,
      );

    if (targets.length === 0) {
      source.garrison += 1;
      actions.push(`${attacker} refuerza ${districtLabel(source)} (+1)`);
      continue;
    }

    const target = targets[Math.floor(Math.random() * targets.length)]!;
    const before = target.garrison;
    target.garrison = Math.max(1, target.garrison - 1);

    if (target.garrison < before) {
      actions.push(`${attacker} presiona ${districtLabel(target)} (-1)`);
    } else {
      source.garrison += 1;
      actions.push(`${attacker} refuerza ${districtLabel(source)} (+1)`);
    }
  }

  return {
    districts: working,
    source: 'LOCAL FALLBACK',
    intelMessage:
      actions.length > 0
        ? actions.join(' · ')
        : 'Sin movimientos rivales detectados.',
    actions,
  };
}
