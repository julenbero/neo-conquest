import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  BedrockRuntimeClient,
  InvokeModelCommand,
} from '@aws-sdk/client-bedrock-runtime';

/**
 * Lambda `POST /turn` de Neo-District Conquest.
 *
 * Persiste la partida en DynamoDB (si `TABLE_NAME` está definida) y pide a
 * Amazon Bedrock 1-2 movimientos tácticos rivales. Cualquier fallo de AWS cae
 * en un cálculo táctico determinista para devolver siempre una respuesta.
 */

interface DistrictState {
  id: string;
  name?: string;
  owner: string;
  garrison: number;
  fortificationLevel?: number;
  neighbors?: string[];
}

interface TurnRequest {
  sessionId: string;
  districts: DistrictState[];
  lastAction: string;
  districtId?: string;
}

interface TurnResult {
  districts: DistrictState[];
  intelMessage: string;
  source: 'bedrock' | 'fallback';
}

interface ModelMove {
  districtId: string;
  garrisonDelta: number;
}

interface ModelTurn {
  moves: ModelMove[];
  intelMessage: string;
}

interface LambdaEvent {
  httpMethod?: string;
  resource?: string;
  path?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
  [key: string]: unknown;
}

const GLOBAL_SESSION_ID = 'GLOBAL_WORLD';

interface LambdaResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

const TABLE_NAME = process.env.TABLE_NAME?.trim() ?? '';
const BEDROCK_MODEL_ID =
  process.env.BEDROCK_MODEL_ID?.trim() || 'amazon.nova-lite-v1:0';
const parsedBedrockTimeout = Number(
  process.env.BEDROCK_TIMEOUT_MS ?? '4000',
);
const BEDROCK_TIMEOUT_MS =
  Number.isFinite(parsedBedrockTimeout) && parsedBedrockTimeout > 0
    ? parsedBedrockTimeout
    : 4000;

const dynamoClient = new DynamoDBClient({});
const documentClient = DynamoDBDocumentClient.from(dynamoClient);
const bedrockClient = new BedrockRuntimeClient({});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function truncate(value: string, maxLength: number): string {
  return value.length <= maxLength
    ? value
    : `${value.slice(0, maxLength - 1)}…`;
}

function isDistrictState(value: unknown): value is DistrictState {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.owner === 'string' &&
    typeof value.garrison === 'number' &&
    Number.isFinite(value.garrison)
  );
}

function cloneDistrict(district: DistrictState): DistrictState {
  return {
    ...district,
    garrison: Math.max(1, Math.round(district.garrison)),
    neighbors: district.neighbors ? [...district.neighbors] : undefined,
  };
}

function jsonResponse(statusCode: number, body: unknown): LambdaResponse {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    },
    body: JSON.stringify(body),
  };
}

function parseRequest(event: LambdaEvent): TurnRequest | null {
  let payload: unknown = event;

  if (typeof event.body === 'string') {
    try {
      payload = JSON.parse(event.body) as unknown;
    } catch {
      return null;
    }
  }

  if (!isRecord(payload)) {
    return null;
  }

  const sessionId =
    typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
  const lastAction =
    typeof payload.lastAction === 'string' ? payload.lastAction : '';
  const districts = Array.isArray(payload.districts)
    ? payload.districts.filter(isDistrictState)
    : [];

  if (!sessionId || districts.length === 0) {
    return null;
  }

  const districtId =
    typeof payload.districtId === 'string' ? payload.districtId.trim() : '';
  return {
    sessionId,
    districts,
    lastAction,
    districtId: districtId || undefined,
  };
}

async function loadSession(
  sessionId: string,
): Promise<Record<string, unknown> | null> {
  if (!TABLE_NAME) {
    return null;
  }

  try {
    const response = await documentClient.send(
      new GetCommand({ TableName: TABLE_NAME, Key: { sessionId } }),
    );
    return (response.Item as Record<string, unknown> | undefined) ?? null;
  } catch (error) {
    // La tabla puede no existir todavía: el turno debe continuar.
    console.warn('DynamoDB GetCommand failed; continuing without state.', error);
    return null;
  }
}

async function saveSession(
  request: TurnRequest,
  turn: number,
  result: TurnResult,
): Promise<void> {
  if (!TABLE_NAME) {
    return;
  }

  try {
    await documentClient.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: {
          sessionId: request.sessionId,
          turn,
          lastAction: request.lastAction,
          source: result.source,
          intelMessage: result.intelMessage,
          districts: result.districts,
          updatedAt: new Date().toISOString(),
        },
      }),
    );
  } catch (error) {
    // Igual que en la lectura: nunca rompe el turno por DynamoDB.
    console.warn('DynamoDB PutCommand failed; turn still returns.', error);
  }
}

function factionLabel(owner: string): string {
  return owner
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function districtLabel(district: DistrictState): string {
  if (district.name) {
    const parts = district.name.split(':');
    return (parts.length > 1 ? parts[parts.length - 1]! : district.name).trim();
  }
  return district.id;
}

/** Heurística estable para saber qué facción controla el jugador. */
function inferPlayerFaction(districts: DistrictState[]): string {
  const named = districts.find((district) =>
    /player|jugador|syndicate zero/i.test(district.owner),
  );

  if (named) {
    return named.owner;
  }

  return (
    [...districts].sort((a, b) => a.id.localeCompare(b.id))[0]?.owner ??
    'player_runners'
  );
}

function buildPrompt(request: TurnRequest): string {
  const lines = request.districts.slice(0, 14).map((district) => {
    const neighbors = district.neighbors?.join(',') ?? '';
    return `${district.id}|${district.owner}|${district.garrison}|${neighbors}`;
  });

  return [
    'Eres el comandante rival de Neo-Andes (Aegis Corp) en un juego de estrategia cyberpunk.',
    'Distritos (id|dueño|guarnición|vecinos):',
    ...lines,
    `Última acción del jugador: ${request.lastAction || 'ninguna'}. Analiza ese movimiento y responde como comandante rival.`,
    'Decide 1-2 movimientos de las facciones rivales: refuerza un distrito propio o presiona uno rival.',
    'Responde SOLO con JSON válido, sin markdown, con esta forma:',
    '{"moves":[{"districtId":"d01_slums","garrisonDelta":1}],"intelMessage":"mensaje breve de amenaza del comandante"}',
    'Reglas: garrisonDelta entre -1 y 2; nunca dejes una guarnición menor que 1; intelMessage máximo 140 caracteres, en español, con tono de comandante rival.',
  ].join('\n');
}

function buildModelPayload(prompt: string): Record<string, unknown> {
  if (BEDROCK_MODEL_ID.includes('anthropic')) {
    return {
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: 320,
      temperature: 0.4,
      messages: [
        { role: 'user', content: [{ type: 'text', text: prompt }] },
      ],
    };
  }

  // Formato por defecto: Amazon Nova.
  return {
    messages: [{ role: 'user', content: [{ text: prompt }] }],
    inferenceConfig: { max_new_tokens: 320, temperature: 0.4 },
  };
}

function extractModelText(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null;
  }

  // Anthropic Claude en Bedrock.
  if (Array.isArray(payload.content)) {
    const text = payload.content
      .filter(isRecord)
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .filter(Boolean)
      .join('\n');

    if (text) {
      return text;
    }
  }

  // Amazon Nova.
  const output = payload.output;
  if (
    isRecord(output) &&
    isRecord(output.message) &&
    Array.isArray(output.message.content)
  ) {
    const text = output.message.content
      .filter(isRecord)
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .filter(Boolean)
      .join('\n');

    if (text) {
      return text;
    }
  }

  return typeof payload.generation === 'string'
    ? payload.generation
    : null;
}

function parseModelTurn(text: string): ModelTurn | null {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonMatch[0]) as unknown;
  } catch {
    return null;
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.moves)) {
    return null;
  }

  const moves: ModelMove[] = [];

  for (const raw of parsed.moves.slice(0, 2)) {
    if (!isRecord(raw) || typeof raw.districtId !== 'string') {
      continue;
    }

    const delta =
      typeof raw.garrisonDelta === 'number' &&
      Number.isFinite(raw.garrisonDelta)
        ? Math.trunc(raw.garrisonDelta)
        : 0;

    if (delta === 0) {
      continue;
    }

    moves.push({
      districtId: raw.districtId,
      garrisonDelta: clamp(delta, -2, 2),
    });
  }

  if (moves.length === 0) {
    return null;
  }

  const intelMessage =
    typeof parsed.intelMessage === 'string' && parsed.intelMessage.trim()
      ? parsed.intelMessage.trim()
      : 'Movimientos rivales detectados.';

  return { moves, intelMessage };
}

function applyMoves(
  districts: DistrictState[],
  moves: ModelMove[],
): DistrictState[] {
  const updated = districts.map(cloneDistrict);
  const byId = new Map(updated.map((district) => [district.id, district]));

  for (const move of moves) {
    const district = byId.get(move.districtId);
    if (!district) {
      continue;
    }

    district.garrison = Math.max(
      1,
      Math.round(district.garrison + move.garrisonDelta),
    );
  }

  return updated;
}

async function requestBedrockTurn(
  request: TurnRequest,
): Promise<TurnResult | null> {
  const command = new InvokeModelCommand({
    modelId: BEDROCK_MODEL_ID,
    contentType: 'application/json',
    accept: 'application/json',
    body: JSON.stringify(buildModelPayload(buildPrompt(request))),
  });

  const response = await bedrockClient.send(command, {
    abortSignal: AbortSignal.timeout(BEDROCK_TIMEOUT_MS),
  });

  const raw = new TextDecoder().decode(response.body);
  const text = extractModelText(JSON.parse(raw) as unknown);
  if (!text) {
    return null;
  }

  const modelTurn = parseModelTurn(text);
  if (!modelTurn) {
    return null;
  }

  return {
    districts: applyMoves(request.districts, modelTurn.moves),
    intelMessage: truncate(modelTurn.intelMessage, 140),
    source: 'bedrock',
  };
}

/** Cálculo táctico determinista cuando Bedrock no responde. */
function buildFallbackTurn(districts: DistrictState[]): TurnResult {
  const updated = districts.map(cloneDistrict);
  const byId = new Map(updated.map((district) => [district.id, district]));
  const playerFaction = inferPlayerFaction(updated);
  const rivals = updated
    .filter((district) => district.owner !== playerFaction)
    .sort((a, b) => a.id.localeCompare(b.id));

  const actions: string[] = [];

  if (rivals.length > 0) {
    const strongest = [...rivals].sort(
      (a, b) => b.garrison - a.garrison || a.id.localeCompare(b.id),
    )[0]!;

    strongest.garrison += 1;
    actions.push(
      `${factionLabel(strongest.owner)} refuerza ${districtLabel(strongest)} (+1)`,
    );

    const playerTargets = rivals
      .flatMap((rival) =>
        (rival.neighbors ?? []).map((neighborId) => byId.get(neighborId)),
      )
      .filter(
        (district): district is DistrictState =>
          district !== undefined && district.owner === playerFaction,
      )
      .sort((a, b) => a.id.localeCompare(b.id));

    if (playerTargets.length > 0) {
      const target = playerTargets[0]!;
      const before = target.garrison;
      target.garrison = Math.max(1, target.garrison - 1);

      if (target.garrison < before) {
        actions.push(`Presión sobre ${districtLabel(target)} (-1)`);
      }
    } else if (rivals.length > 1) {
      const weakest = [...rivals].sort(
        (a, b) => a.garrison - b.garrison || a.id.localeCompare(b.id),
      )[0]!;

      weakest.garrison += 1;
      actions.push(
        `${factionLabel(weakest.owner)} refuerza ${districtLabel(weakest)} (+1)`,
      );
    }
  }

  return {
    districts: updated,
    intelMessage: truncate(
      actions.join(' · ') || 'Sin movimientos rivales.',
      140,
    ),
    source: 'fallback',
  };
}

async function resolveTurn(request: TurnRequest): Promise<TurnResult> {
  try {
    const bedrockTurn = await requestBedrockTurn(request);
    if (bedrockTurn) {
      return bedrockTurn;
    }
  } catch (error) {
    // Modelo no habilitado, timeout o respuesta inválida: respaldo local.
    console.warn('Bedrock turn failed; using deterministic fallback.', error);
  }

  return buildFallbackTurn(request.districts);
}

function nextTurnNumber(stored: Record<string, unknown> | null): number {
  const storedTurn = stored?.turn;
  return (typeof storedTurn === 'number' ? storedTurn : 0) + 1;
}

export const handler = async (
  event: LambdaEvent,
): Promise<LambdaResponse> => {
  const method = (event.httpMethod ?? 'POST').toUpperCase();
  const path = event.resource ?? event.path ?? '';

  // Estado territorial global compartido por todos los clientes.
  if (method === 'GET' && path.endsWith('/world-state')) {
    const stored = await loadSession(GLOBAL_SESSION_ID);
    const districts = Array.isArray(stored?.districts)
      ? stored.districts.filter(isDistrictState)
      : [];
    if (districts.length === 0) {
      return jsonResponse(404, { message: 'World state not initialized.' });
    }
    return jsonResponse(200, {
      districts,
      intelMessage:
        typeof stored?.intelMessage === 'string'
          ? stored.intelMessage
          : 'Estado del mundo sincronizado.',
    });
  }

  const request = parseRequest(event);

  if (!request) {
    return jsonResponse(400, {
      error: 'Se esperaba { sessionId, districts, lastAction }.',
    });
  }

  // Publica una conquista del jugador en el mundo global.
  if (method === 'POST' && path.endsWith('/conquests')) {
    const conquered = request.districts.find(
      (district) => district.id === request.districtId,
    );
    if (
      !request.districtId ||
      !conquered ||
      inferPlayerFaction(request.districts) !== conquered.owner
    ) {
      return jsonResponse(400, { error: 'Conquest not confirmed.' });
    }
    const result: TurnResult = {
      districts: request.districts,
      intelMessage: `Distrito ${request.districtId} conquistado.`,
      source: 'fallback',
    };
    const globalTurn = nextTurnNumber(await loadSession(GLOBAL_SESSION_ID));
    await saveSession(
      { ...request, sessionId: GLOBAL_SESSION_ID },
      globalTurn,
      result,
    );
    return jsonResponse(200, result);
  }

  const stored = await loadSession(request.sessionId);
  const turn = nextTurnNumber(stored);

  const result = await resolveTurn(request);
  await saveSession(request, turn, result);

  const globalTurn = nextTurnNumber(await loadSession(GLOBAL_SESSION_ID));
  await saveSession(
    { ...request, sessionId: GLOBAL_SESSION_ID },
    globalTurn,
    result,
  );

  return jsonResponse(200, result);
};
