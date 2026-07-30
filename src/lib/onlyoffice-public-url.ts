export function resolveOnlyOfficeAppBaseUrl(origin: string, configuredUrl?: string): string {
  if (configuredUrl) return configuredUrl.replace(/\/$/, '');

  const normalizedOrigin = origin.replace(/\/$/, '');
  const url = new URL(normalizedOrigin);
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]') {
    url.hostname = 'host.docker.internal';
  }
  return url.toString().replace(/\/$/, '');
}
