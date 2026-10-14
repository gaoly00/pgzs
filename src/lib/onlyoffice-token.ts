import { createHmac, timingSafeEqual } from 'crypto';

const DEFAULT_TOKEN_TTL_SECONDS = 15 * 60;

function getSecret(): string {
  const secret = process.env.ONLYOFFICE_CALLBACK_SECRET || process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error('ONLYOFFICE_CALLBACK_SECRET or SESSION_SECRET is required');
  }
  return secret;
}

function tokenPayload(projectId: string, scope?: string): string {
  return scope ? `${projectId}:${scope}` : projectId;
}

function tokenParts(projectId: string, scope: string | undefined, expiresAt: number): string {
  return `${tokenPayload(projectId, scope)}:${expiresAt}`;
}

export function createOnlyOfficeToken(projectId: string, scope?: string, ttlSeconds = DEFAULT_TOKEN_TTL_SECONDS): string {
  const expiresAt = Math.floor(Date.now() / 1000) + Math.max(1, ttlSeconds);
  const payload = tokenParts(projectId, scope, expiresAt);
  const signature = createHmac('sha256', getSecret()).update(payload).digest('hex');
  return `${expiresAt}.${signature}`;
}

export function verifyOnlyOfficeToken(projectId: string, token: string | null, scope?: string): boolean {
  if (!token) return false;
  const dotIndex = token.indexOf('.');
  if (dotIndex <= 0) return false;

  const expiresAt = Number.parseInt(token.slice(0, dotIndex), 10);
  const signature = token.slice(dotIndex + 1);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) return false;

  const expected = createHmac('sha256', getSecret())
    .update(tokenParts(projectId, scope, expiresAt))
    .digest('hex');

  const actualBuffer = Buffer.from(signature, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  if (actualBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(actualBuffer, expectedBuffer);
}
