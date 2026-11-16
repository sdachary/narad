/**
 * Shared origin proxy. Pages Functions have no config key for a custom functions dir,
 * so every /api route is a thin file that calls this.
 */
export async function proxy(request, env) {
  const originHost = env.ORIGIN_HOST || 'narad.vayalabs.in';
  const originUrl = new URL(request.url);
  originUrl.hostname = originHost;
  originUrl.protocol = 'https:';

  const headers = new Headers(request.headers);
  headers.set('Host', originHost);
  headers.set('X-Forwarded-For', request.headers.get('CF-Connecting-IP') || '');
  headers.set('X-Forwarded-Proto', 'https');

  const cookie = request.headers.get('Cookie');
  if (cookie) headers.set('Cookie', cookie);

  // Service-token auth for Cloudflare Access in front of the origin daemon
  if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) {
    headers.set('CF-Access-Client-Id', env.CF_ACCESS_CLIENT_ID);
    headers.set('CF-Access-Client-Secret', env.CF_ACCESS_CLIENT_SECRET);
  }

  return fetch(originUrl.toString(), {
    method: request.method,
    headers,
    body: request.body,
    redirect: 'follow',
  });
}
