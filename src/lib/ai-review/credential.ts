import crypto from 'crypto';

import { getSessionSecret } from '@/lib/auth/hmac';

function encryptionKey(): Buffer {
  const secret = process.env.AI_CREDENTIALS_SECRET || getSessionSecret();
  return crypto.createHash('sha256').update(`smartval-ai-credentials:${secret}`).digest();
}

export function encryptApiKey(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

export function decryptApiKey(value: string): string {
  const [ivValue, tagValue, encryptedValue] = value.split('.');
  if (!ivValue || !tagValue || !encryptedValue) throw new Error('AI service credential is invalid');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivValue, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

export function maskApiKey(value: string): string {
  if (value.length <= 8) return '********';
  return `${value.slice(0, 3)}...${value.slice(-4)}`;
}
