import { NextRequest, NextResponse } from 'next/server';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Reject browser cross-site mutations. Missing browser metadata remains
 * allowed for compatible non-browser clients and authenticated callbacks.
 */
export function rejectCrossSiteMutation(request: NextRequest): NextResponse | null {
    if (SAFE_METHODS.has(request.method.toUpperCase())) return null;

    if (request.headers.get('sec-fetch-site') === 'cross-site') {
        return forbidden();
    }

    const origin = request.headers.get('origin');
    if (!origin) return null;

    try {
        return new URL(origin).origin === request.nextUrl.origin ? null : forbidden();
    } catch {
        return forbidden();
    }
}

function forbidden(): NextResponse {
    return NextResponse.json({ error: '请求来源验证失败' }, { status: 403 });
}
