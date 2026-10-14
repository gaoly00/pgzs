import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { POST as login } from '@/app/api/auth/login/route';
import { getDb } from '@/lib/db/index';

vi.mock('@/lib/auth/captcha', () => ({ verifyCaptchaCookie: vi.fn(async () => true) }));
vi.mock('@/lib/auth/password', () => ({ verifyPassword: vi.fn(async () => false) }));
vi.mock('@/lib/auth/session', () => ({ createUserSession: vi.fn() }));

const keys: string[] = [];
const originalTrustProxy = process.env.TRUST_PROXY_IP_HEADERS;

afterEach(() => {
    const db = getDb();
    for (const key of keys) {
        db.prepare('DELETE FROM login_failures WHERE key = ?').run(key);
        db.prepare('DELETE FROM rate_limits WHERE key = ?').run(key);
    }
    keys.length = 0;
    if (originalTrustProxy === undefined) delete process.env.TRUST_PROXY_IP_HEADERS;
    else process.env.TRUST_PROXY_IP_HEADERS = originalTrustProxy;
    vi.clearAllMocks();
});

describe('login account lockout', () => {
    it('cannot be evaded by rotating x-forwarded-for values', async () => {
        process.env.TRUST_PROXY_IP_HEADERS = 'true';
        const username = 'testuser';
        const statuses: number[] = [];

        for (let attempt = 1; attempt <= 5; attempt += 1) {
            const clientIp = `198.51.100.${attempt}`;
            keys.push(`login:${clientIp}`, `ip:${clientIp}:user:${username}`);
            const response = await login(new NextRequest('http://localhost/api/auth/login', {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    'x-forwarded-for': clientIp,
                },
                body: JSON.stringify({ username, password: 'secret1', captcha: '1234' }),
            }));
            statuses.push(response.status);
        }

        keys.push(`account:${username}`);
        expect(statuses).toEqual([401, 401, 401, 401, 429]);

        const blocked = await login(new NextRequest('http://localhost/api/auth/login', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'x-forwarded-for': '203.0.113.99',
            },
            body: JSON.stringify({ username, password: 'secret1', captcha: '1234' }),
        }));
        keys.push('login:203.0.113.99', `ip:203.0.113.99:user:${username}`);

        expect(blocked.status).toBe(429);
    });
});
