import { createHmac, timingSafeEqual } from 'crypto';

function getSecret(): string {
  const secret = process.env.ONLYOFFICE_CALLBACK_SECRET || process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error('ONLYOFFICE_CALLBACK_SECRET or SESSION_SECRET is required');
  }
  return secret;
}

export function createOnlyOfficeToken(projectId: string): string {
  return createHmac('sha256', getSecret()).update(projectId).digest('hex');
}

export function verifyOnlyOfficeToken(projectId: string, token: string | null): boolean {
  if (!token) return false;
  const expected = createOnlyOfficeToken(projectId);
  const actualBuffer = Buffer.from(token, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  if (actualBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(actualBuffer, expectedBuffer);
}
