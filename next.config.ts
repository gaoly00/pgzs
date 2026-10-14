import type { NextConfig } from "next";

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::' || host === '::1') return true;
  if (host.startsWith('::ffff:127.')) return true;
  const octets = host.split('.').map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return octets[0] === 0 || octets[0] === 127;
}

export function buildContentSecurityPolicy(input: {
  isProduction: boolean;
  onlyOfficeUrl?: string;
}): string {
  const configured = input.onlyOfficeUrl?.trim();
  let configuredOrigin: string | null = null;
  if (configured) {
    try {
      configuredOrigin = new URL(configured).origin;
    } catch {
      configuredOrigin = null;
    }
  }
  const configuredUrl = configuredOrigin ? new URL(configuredOrigin) : null;
  const productionOrigin = configuredUrl?.protocol === 'https:' && !isLoopbackHost(configuredUrl.hostname)
    ? configuredOrigin
    : null;
  const onlyOfficeOrigin = input.isProduction
    ? productionOrigin
    : configuredOrigin ?? 'http://localhost:18080';
  const scriptSources = ["'self'", "'unsafe-inline'", ...(!input.isProduction ? ["'unsafe-eval'"] : []), ...(onlyOfficeOrigin ? [onlyOfficeOrigin] : [])];
  const frameSources = ["'self'", ...(onlyOfficeOrigin ? [onlyOfficeOrigin] : [])];
  const socketOrigin = onlyOfficeOrigin?.replace(/^http/, 'ws');
  const connectSources = [
    "'self'",
    ...(onlyOfficeOrigin ? [onlyOfficeOrigin] : []),
    ...(socketOrigin ? [socketOrigin] : []),
    'https://*.tile.openstreetmap.org',
    'https://server.arcgisonline.com',
    'https://geocode.arcgis.com',
  ];
  return [
    "default-src 'self'",
    `script-src ${scriptSources.join(' ')}`,
    `frame-src ${frameSources.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://server.arcgisonline.com",
    "font-src 'self' data:",
    `connect-src ${connectSources.join(' ')}`,
  ].join('; ');
}

const securityHeaders = () => [
  {
    key: 'Content-Security-Policy',
    value: buildContentSecurityPolicy({
      isProduction: process.env.NODE_ENV === 'production',
      onlyOfficeUrl: process.env.NEXT_PUBLIC_ONLYOFFICE_DOCS_URL,
    }),
  },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-XSS-Protection', value: '0' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  serverExternalPackages: ['better-sqlite3', 'xlsx', 'docxtemplater', 'pizzip'],
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders() },
    ];
  },
};

export default nextConfig;
