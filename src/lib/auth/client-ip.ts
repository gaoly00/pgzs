import type { NextRequest } from 'next/server';

export const DIRECT_CLIENT_BUCKET = 'direct';

/**
 * Proxy headers are attacker-controlled unless the deployment explicitly
 * guarantees that its reverse proxy overwrites them.
 */
export function getClientIp(request: NextRequest): string {
    if (process.env.TRUST_PROXY_IP_HEADERS !== 'true') {
        return DIRECT_CLIENT_BUCKET;
    }

    const candidate = (
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        || request.headers.get('x-real-ip')?.trim()
        || ''
    );
    return candidate && candidate.length <= 128 ? candidate : DIRECT_CLIENT_BUCKET;
}
