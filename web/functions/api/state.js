/**
 * State API Endpoint - Pages Function
 * Returns system state information
 */

export async function onRequest(context) {
  const { request, env } = context;

  const originHost = env.ORIGIN_HOST || 'narad.vayalabs.in';
  const originUrl = new URL(request.url);
  originUrl.hostname = originHost;
  originUrl.protocol = 'https:';

  // Forward headers including Cloudflare Access cookies
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Host', originHost);
  requestHeaders.set('X-Forwarded-For', request.headers.get('CF-Connecting-IP') || '');
  requestHeaders.set('X-Forwarded-Proto', 'https');

  const cookieHeader = request.headers.get('Cookie');
  if (cookieHeader) {
    requestHeaders.set('Cookie', cookieHeader);
  }

  const response = await fetch(originUrl.toString(), {
    method: request.method,
    headers: requestHeaders,
    body: request.body,
    redirect: 'follow',
  });

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}