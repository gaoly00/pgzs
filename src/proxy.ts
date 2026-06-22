import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getSessionSecret, hmacSignEdge, timingSafeEqualEdge } from '@/lib/auth/hmac';

const COOKIE_NAME = 'sv_session';
const PROTECTED_PREFIXES = ['/projects', '/settings', '/admin'];
const PUBLIC_PATHS = ['/api/auth'];

async function verifyCookieSignature(cookieValue: string): Promise<boolean> {
    const dotIndex = cookieValue.lastIndexOf('.');
    if (dotIndex === -1) return false;

    const token = cookieValue.slice(0, dotIndex);
    const sig = cookieValue.slice(dotIndex + 1);
    if (!token || !sig) return false;

    const expected = await hmacSignEdge(token, getSessionSecret());
    return timingSafeEqualEdge(sig, expected);
}

export async function proxy(request: NextRequest) {
    const { pathname } = request.nextUrl;

    if (PUBLIC_PATHS.some((path) => pathname.startsWith(path))) {
        return NextResponse.next();
    }

    if (!PROTECTED_PREFIXES.some((path) => pathname.startsWith(path))) {
        return NextResponse.next();
    }

    const sessionCookie = request.cookies.get(COOKIE_NAME)?.value;
    if (!sessionCookie) {
        const loginUrl = new URL('/', request.url);
        loginUrl.searchParams.set('from', pathname);
        return NextResponse.redirect(loginUrl);
    }

    const valid = await verifyCookieSignature(sessionCookie);
    if (!valid) {
        const loginUrl = new URL('/', request.url);
        loginUrl.searchParams.set('from', pathname);
        const response = NextResponse.redirect(loginUrl);
        response.cookies.delete(COOKIE_NAME);
        return response;
    }

    return NextResponse.next();
}

export const config = {
    matcher: [
        '/((?!_next/static|_next/image|favicon.ico|api/).*)',
    ],
};
