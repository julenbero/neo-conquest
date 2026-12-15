import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import { createPublicKey, verify } from 'node:crypto';

interface LambdaEvent {
  httpMethod?: string;
  path?: string;
  resource?: string;
  headers?: Record<string, string | undefined>;
  body?: string | null;
}

interface LambdaResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

interface RankingEntry {
  username: string;
  score: number;
  districtsOwned: number;
  credits: number;
  updatedAt?: string;
}

interface ScoreRequestDistrict {
  id?: string;
  owner?: string;
  garrison?: number;
  fortificationLevel?: number;
}

interface ScoreRequest {
  score?: number;
  credits?: number;
  districts?: ScoreRequestDistrict[];
}

const TABLE_NAME = process.env.PLAYERS_TABLE_NAME?.trim() ?? '';
const USER_POOL_ID = process.env.USER_POOL_ID?.trim() ?? '';
const COGNITO_CLIENT_ID = process.env.COGNITO_CLIENT_ID?.trim() ?? '';
const AWS_REGION = process.env.AWS_REGION?.trim() ?? 'us-east-1';
const PLAYER_FACTION_ID = 'player_runners';

const dynamoClient = new DynamoDBClient({});
const documentClient = DynamoDBDocumentClient.from(dynamoClient);

let cachedJwks: { keys: Array<Record<string, unknown>> } | null = null;

function jsonResponse(statusCode: number, body: unknown): LambdaResponse {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Authorization,Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    },
    body: JSON.stringify(body),
  };
}

function sanitizeUsername(value: string | undefined, fallback: string): string {
  const cleaned = (value ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_.-]/g, '')
    .slice(0, 24);
  return cleaned.length >= 3 ? cleaned : fallback.slice(0, 24);
}

async function getJwks(): Promise<{ keys: Array<Record<string, unknown>> }> {
  if (cachedJwks) {
    return cachedJwks;
  }
  const response = await fetch(
    `https://cognito-idp.${AWS_REGION}.amazonaws.com/${USER_POOL_ID}/.well-known/jwks.json`,
  );
  if (!response.ok) {
    throw new Error('No se pudo obtener JWKS de Cognito.');
  }
  cachedJwks = (await response.json()) as { keys: Array<Record<string, unknown>> };
  return cachedJwks;
}

function decodeJsonSegment(segment: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as Record<string, unknown>;
}

async function verifyIdToken(event: LambdaEvent): Promise<Record<string, unknown> | null> {
  if (!USER_POOL_ID || !COGNITO_CLIENT_ID) {
    return null;
  }
  const authorization =
    event.headers?.authorization ?? event.headers?.Authorization ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  if (!match) {
    return null;
  }
  const token = match[1]!;
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [encodedHeader, encodedPayload, encodedSignature] = parts as [
    string,
    string,
    string,
  ];

  try {
    const header = decodeJsonSegment(encodedHeader);
    const claims = decodeJsonSegment(encodedPayload);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
      return null;
    }
    const jwks = await getJwks();
    const jwk = jwks.keys.find((key) => key.kid === header.kid);
    if (!jwk) {
      return null;
    }
    const publicKey = createPublicKey({ key: jwk as never, format: 'jwk' });
    const valid = verify(
      'RSA-SHA256',
      Buffer.from(`${encodedHeader}.${encodedPayload}`),
      { key: publicKey, padding: 1 },
      Buffer.from(encodedSignature, 'base64url'),
    );
    if (!valid) {
      return null;
    }

    const expectedIssuer = `https://cognito-idp.${AWS_REGION}.amazonaws.com/${USER_POOL_ID}`;
    const expiresAt = typeof claims.exp === 'number' ? claims.exp * 1000 : 0;
    const clientMatches =
      claims.aud === COGNITO_CLIENT_ID || claims.client_id === COGNITO_CLIENT_ID;
    if (
      claims.iss !== expectedIssuer ||
      !clientMatches ||
      expiresAt <= Date.now() ||
      typeof claims.sub !== 'string'
    ) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

function parseScoreRequest(event: LambdaEvent): ScoreRequest | null {
  if (!event.body) {
    return null;
  }
  try {
    const parsed = JSON.parse(event.body) as unknown;
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as ScoreRequest)
      : null;
  } catch {
    return null;
  }
}

function clampInteger(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function computeScore(request: ScoreRequest): {
  score: number;
  districtsOwned: number;
  credits: number;
} {
  const credits = clampInteger(request.credits, 0, 1_000_000);
  if (!Array.isArray(request.districts) || request.districts.length === 0) {
    return {
      score: clampInteger(request.score, 0, 10_000_000),
      districtsOwned: 0,
      credits,
    };
  }

  let districtsOwned = 0;
  let totalGarrison = 0;
  let totalFortification = 0;
  for (const district of request.districts.slice(0, 15)) {
    if (district.owner === PLAYER_FACTION_ID) {
      districtsOwned += 1;
    }
    totalGarrison += clampInteger(district.garrison, 0, 999);
    totalFortification += clampInteger(district.fortificationLevel, 0, 3);
  }
  return {
    score: districtsOwned * 1000 + credits + totalGarrison * 25 + totalFortification * 100,
    districtsOwned,
    credits,
  };
}

async function getRanking(entriesLimit = 50): Promise<RankingEntry[]> {
  if (!TABLE_NAME) {
    return [];
  }
  const result = await documentClient.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: 'ScoreIndex',
      KeyConditionExpression: '#partition = :partition',
      ExpressionAttributeNames: { '#partition': 'partition' },
      ExpressionAttributeValues: { ':partition': 'ALL' },
      ScanIndexForward: false,
      Limit: entriesLimit,
    }),
  );
  return (result.Items ?? []).map((item) => ({
    username: String(item.username ?? 'JUGADOR'),
    score: clampInteger(item.score, 0, 10_000_000),
    districtsOwned: clampInteger(item.districtsOwned, 0, 15),
    credits: clampInteger(item.credits, 0, 1_000_000),
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
  }));
}

async function submitScore(
  event: LambdaEvent,
): Promise<LambdaResponse> {
  const claims = await verifyIdToken(event);
  if (!claims) {
    return jsonResponse(401, { message: 'Sesión inválida o caducada.' });
  }
  const request = parseScoreRequest(event);
  if (!request) {
    return jsonResponse(400, { message: 'Cuerpo JSON inválido.' });
  }

  const computed = computeScore(request);
  const email = typeof claims.email === 'string' ? claims.email : '';
  const preferred =
    typeof claims.preferred_username === 'string'
      ? claims.preferred_username
      : typeof claims.name === 'string'
        ? claims.name
        : email.split('@')[0];
  const entry: RankingEntry & { partition: string; userId: string } = {
    partition: 'ALL',
    userId: String(claims.sub),
    username: sanitizeUsername(preferred, String(claims.sub).slice(0, 8)),
    score: computed.score,
    districtsOwned: computed.districtsOwned,
    credits: computed.credits,
    updatedAt: new Date().toISOString(),
  };

  if (!TABLE_NAME) {
    return jsonResponse(503, { message: 'Ranking no configurado.' });
  }
  await documentClient.send(
    new PutCommand({ TableName: TABLE_NAME, Item: entry }),
  );
  const { partition: _partition, userId: _userId, ...publicEntry } = entry;
  return jsonResponse(200, { entry: publicEntry });
}

export const handler = async (event: LambdaEvent): Promise<LambdaResponse> => {
  const method = (event.httpMethod ?? '').toUpperCase();
  const path = event.resource ?? event.path ?? '';

  if (method === 'OPTIONS') {
    return jsonResponse(204, {});
  }
  try {
    if (method === 'GET' && path.endsWith('/ranking')) {
      return jsonResponse(200, { entries: await getRanking() });
    }
    if (method === 'POST' && path.endsWith('/scores')) {
      return submitScore(event);
    }
    return jsonResponse(404, { message: 'Ruta no encontrada.' });
  } catch (error) {
    console.error('Ranking handler failed', error);
    return jsonResponse(500, { message: 'Error interno del ranking.' });
  }
};
