import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { POST as register } from '@/app/api/auth/register/route';
import { getClientIp } from '@/lib/auth/client-ip';
import { getDb } from '@/lib/db/index';

vi.mock('@/lib/auth/password', () => ({ hashPassword: vi.fn(async () => 'hash') }));
vi.mock('@/lib/auth/session', () => ({ createUserSession: vi.fn() }));

const originalTrustProxy = process.env.TRUST_PROXY_IP_HEADERS;

afterEach(() => {
    if (originalTrustProxy === undefined) delete process.env.TRUST_PROXY_IP_HEADERS;
    else process.env.TRUST_PROXY_IP_HEADERS = originalTrustProxy;
    getDb().prepare("DELETE FROM rate_limits WHERE key LIKE 'register:%'").run();
    vi.clearAllMocks();
});

function registrationRequest(username: string, ip: string) {
    return new NextRequest('http://localhost/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({
            username,
            password: 'secret1',
            displayName: '注册测试',
            institutionName: '注册限流测试房地产评估有限公司',
        }),
    });
}

describe('registration source trust and fallback limits', () => {
    it('ignores forwarded headers unless proxy trust is explicitly enabled', () => {
        delete process.env.TRUST_PROXY_IP_HEADERS;
        const request = registrationRequest('testuser', '198.51.100.10');
        expect(getClientIp(request)).toBe('direct');

        process.env.TRUST_PROXY_IP_HEADERS = 'true';
        expect(getClientIp(request)).toBe('198.51.100.10');
    });

    it('limits repeated registration attempts for the same username across rotated IPs', async () => {
        process.env.TRUST_PROXY_IP_HEADERS = 'true';
        const statuses: number[] = [];
        for (let attempt = 1; attempt <= 4; attempt += 1) {
            const response = await register(registrationRequest('testuser', `198.51.100.${attempt}`));
            statuses.push(response.status);
        }
        expect(statuses).toEqual([409, 409, 409, 429]);
    });

    it('applies a bounded global fallback even when trusted proxy IPs rotate', async () => {
        process.env.TRUST_PROXY_IP_HEADERS = 'true';
        let response: Response | undefined;
        for (let attempt = 1; attempt <= 101; attempt += 1) {
            response = await register(new NextRequest('http://localhost/api/auth/register', {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    'x-forwarded-for': `203.0.113.${attempt}`,
                },
                body: '{}',
            }));
        }
        expect(response?.status).toBe(429);
    });
});
