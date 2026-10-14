function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function normalizePublicUrl(value: string, production: boolean): string {
  const url = new URL(value);
  if ((url.protocol !== 'http:' && url.protocol !== 'https:')
    || url.username
    || url.password
    || url.search
    || url.hash) {
    throw new Error('ONLYOFFICE 公开应用地址无效');
  }
  if (production && (url.protocol !== 'https:' || isLoopback(url.hostname))) {
    throw new Error('生产环境 ONLYOFFICE 公开应用地址必须是非本机 HTTPS 地址');
  }
  return url.toString().replace(/\/$/, '');
}

export function resolveOnlyOfficeAppBaseUrl(origin: string, configuredUrl?: string): string {
  const production = process.env.NODE_ENV === 'production';
  if (configuredUrl) return normalizePublicUrl(configuredUrl, production);
  if (production) throw new Error('生产环境必须配置 ONLYOFFICE_PUBLIC_APP_URL');

  const url = new URL(origin);
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
    throw new Error('ONLYOFFICE 应用地址无效');
  }
  if (isLoopback(url.hostname)) url.hostname = 'host.docker.internal';
  return url.toString().replace(/\/$/, '');
}
