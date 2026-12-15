import type { CampaignSave } from '../types/strategy';

const SESSION_STORAGE_KEY = 'ndc-ranking-session';
const REQUEST_TIMEOUT_MS = 5000;

export interface RankingEntry {
  username: string;
  score: number;
  districtsOwned: number;
  credits: number;
  updatedAt?: string;
}

export interface RankingSession {
  username: string;
  email: string;
  idToken: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt: number;
}

export interface ScoreSubmission {
  credits: number;
  districts: CampaignSave['districts'];
}

interface RankingConfig {
  apiBaseUrl?: string;
  cognitoRegion?: string;
  userPoolId?: string;
  cognitoClientId?: string;
}

function envString(key: string): string | undefined {
  const value = (import.meta.env as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function normalizeApiBaseUrl(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  let base = raw.replace(/\/+$/, '');
  if (base.endsWith('/turn')) {
    base = base.slice(0, -'/turn'.length).replace(/\/+$/, '');
  }
  return base.length > 0 ? base : undefined;
}

export function getRankingConfig(): RankingConfig {
  const userPoolId = envString('VITE_COGNITO_USER_POOL_ID');
  const inferredRegion = userPoolId?.split('_')[0];
  return {
    apiBaseUrl: normalizeApiBaseUrl(envString('VITE_AWS_API_URL')),
    cognitoRegion: envString('VITE_AWS_REGION') ?? inferredRegion,
    userPoolId,
    cognitoClientId: envString('VITE_COGNITO_CLIENT_ID'),
  };
}

export function isRankingConfigured(): boolean {
  const config = getRankingConfig();
  return Boolean(
    config.apiBaseUrl &&
      config.cognitoRegion &&
      config.userPoolId &&
      config.cognitoClientId,
  );
}

export function getRankingSession(): RankingSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<RankingSession>;
    if (
      typeof parsed.idToken !== 'string' ||
      typeof parsed.expiresAt !== 'number' ||
      parsed.expiresAt <= Date.now()
    ) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return {
      username: typeof parsed.username === 'string' ? parsed.username : 'JUGADOR',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      idToken: parsed.idToken,
      accessToken:
        typeof parsed.accessToken === 'string' ? parsed.accessToken : undefined,
      refreshToken:
        typeof parsed.refreshToken === 'string' ? parsed.refreshToken : undefined,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

function saveSession(session: RankingSession): RankingSession {
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // La sesión seguirá disponible en memoria durante la visita.
  }
  return session;
}

export function clearRankingSession(): void {
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Sin almacenamiento disponible no hay sesión persistida que borrar.
  }
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) {
      return null;
    }
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function claimString(claims: Record<string, unknown>, key: string): string {
  const value = claims[key];
  return typeof value === 'string' ? value : '';
}

async function cognitoRequest(
  target: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const config = getRankingConfig();
  if (!config.cognitoRegion || !config.cognitoClientId) {
    throw new Error('El servicio de cuentas no está disponible.');
  }
  const response = await fetch(
    `https://cognito-idp.${config.cognitoRegion}.amazonaws.com/`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-amz-json-1.1',
        'X-Amz-Target': `AWSCognitoIdentityProviderService.${target}`,
      },
      body: JSON.stringify(body),
    },
  );
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    // Cognito devuelve los errores como { __type, message } en minúscula.
    const message =
      typeof payload.message === 'string' && payload.message.length > 0
        ? payload.message
        : typeof payload.Message === 'string' && payload.Message.length > 0
          ? payload.Message
          : typeof payload.__type === 'string'
            ? payload.__type
            : '';
    throw new Error(
      message.length > 0
        ? message
        : `Error de autenticación (${response.status}).`,
    );
  }
  return payload;
}

function usernameFromEmail(email: string): string {
  return email
    .split('@')[0]!
    .replace(/[^A-Za-z0-9_.-]/g, '')
    .slice(0, 24);
}

export async function signUpWithEmail(email: string, password: string): Promise<void> {
  const config = getRankingConfig();
  if (!config.cognitoClientId) {
    throw new Error('El servicio de cuentas no está disponible.');
  }
  await cognitoRequest('SignUp', {
    ClientId: config.cognitoClientId,
    Username: email,
    Password: password,
    UserAttributes: [
      { Name: 'email', Value: email },
      { Name: 'preferred_username', Value: usernameFromEmail(email) },
    ],
  });
}

export async function confirmSignUp(email: string, code: string): Promise<void> {
  const config = getRankingConfig();
  if (!config.cognitoClientId) {
    throw new Error('El servicio de cuentas no está disponible.');
  }
  await cognitoRequest('ConfirmSignUp', {
    ClientId: config.cognitoClientId,
    Username: email,
    ConfirmationCode: code,
  });
}

export async function resendConfirmationCode(email: string): Promise<void> {
  const config = getRankingConfig();
  if (!config.cognitoClientId) {
    throw new Error('El servicio de cuentas no está disponible.');
  }
  await cognitoRequest('ResendConfirmationCode', {
    ClientId: config.cognitoClientId,
    Username: email,
  });
}

export async function signInWithEmail(
  email: string,
  password: string,
): Promise<RankingSession> {
  const config = getRankingConfig();
  if (!config.cognitoClientId) {
    throw new Error('El servicio de cuentas no está disponible.');
  }
  const response = await cognitoRequest('InitiateAuth', {
    AuthFlow: 'USER_PASSWORD_AUTH',
    ClientId: config.cognitoClientId,
    AuthParameters: {
      USERNAME: email,
      PASSWORD: password,
    },
  });
  const auth = response.AuthenticationResult as Record<string, unknown> | undefined;
  const idToken = typeof auth?.IdToken === 'string' ? auth.IdToken : '';
  if (!idToken) {
    const challenge = response.ChallengeName;
    throw new Error(
      typeof challenge === 'string'
        ? 'Tu cuenta requiere completar un paso adicional de seguridad.'
        : 'El servicio de cuentas no devolvió una sesión válida.',
    );
  }
  const claims = decodeJwtPayload(idToken) ?? {};
  const authResult = auth ?? {};
  const expiresIn = typeof authResult.ExpiresIn === 'number' ? authResult.ExpiresIn : 3600;
  return saveSession({
    username:
      claimString(claims, 'preferred_username') ||
      claimString(claims, 'name') ||
      usernameFromEmail(email),
    email: claimString(claims, 'email') || email,
    idToken,
    accessToken:
      typeof authResult.AccessToken === 'string' ? authResult.AccessToken : undefined,
    refreshToken:
      typeof authResult.RefreshToken === 'string' ? authResult.RefreshToken : undefined,
    expiresAt: Date.now() + expiresIn * 1000,
  });
}

async function apiRequest(
  path: string,
  init: RequestInit,
): Promise<unknown | null> {
  const config = getRankingConfig();
  if (!config.apiBaseUrl) {
    return null;
  }
  const controller = new AbortController();
  const timeoutId = window.setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS,
  );
  try {
    const response = await fetch(`${config.apiBaseUrl}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      return null;
    }
    return (await response.json().catch(() => null)) as unknown;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function parseRankingEntries(value: unknown): RankingEntry[] | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const entries = (value as { entries?: unknown }).entries;
  if (!Array.isArray(entries)) {
    return null;
  }
  const parsed: RankingEntry[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const candidate = entry as Partial<RankingEntry>;
    if (typeof candidate.username !== 'string' || typeof candidate.score !== 'number') {
      continue;
    }
    parsed.push({
      username: candidate.username,
      score: Math.max(0, Math.floor(candidate.score)),
      districtsOwned:
        typeof candidate.districtsOwned === 'number'
          ? Math.max(0, Math.floor(candidate.districtsOwned))
          : 0,
      credits:
        typeof candidate.credits === 'number'
          ? Math.max(0, Math.floor(candidate.credits))
          : 0,
      updatedAt:
        typeof candidate.updatedAt === 'string' ? candidate.updatedAt : undefined,
    });
  }
  return parsed;
}

export async function fetchRanking(): Promise<RankingEntry[] | null> {
  const payload = await apiRequest('/ranking', { method: 'GET' });
  return parseRankingEntries(payload);
}

export async function submitRankingScore(
  session: RankingSession,
  submission: ScoreSubmission,
): Promise<RankingEntry | null> {
  const config = getRankingConfig();
  if (!config.apiBaseUrl) {
    return null;
  }
  const controller = new AbortController();
  const timeoutId = window.setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS,
  );
  try {
    const response = await fetch(`${config.apiBaseUrl}/scores`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.idToken}`,
      },
      body: JSON.stringify(submission),
    });
    if (response.status === 401 || response.status === 403) {
      clearRankingSession();
      return null;
    }
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json().catch(() => null)) as {
      entry?: Partial<RankingEntry>;
    } | null;
    const entry = payload?.entry;
    if (!entry || typeof entry.username !== 'string' || typeof entry.score !== 'number') {
      return null;
    }
    return {
      username: entry.username,
      score: Math.max(0, Math.floor(entry.score)),
      districtsOwned: entry.districtsOwned ?? 0,
      credits: entry.credits ?? 0,
      updatedAt: entry.updatedAt,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}
