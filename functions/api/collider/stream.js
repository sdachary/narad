/**
 * Collider SSE Endpoint - Pages Function
 * Proxies collider SSE requests to origin with anti-buffering headers
 */

export async function onRequest(context) {
  const { request, env } = context;

  const url = new URL(request.url);
  const isSSE = true; // This is always an SSE endpoint

  const originHost = env.ORIGIN_HOST || 'narad.vayalabs.in';

  const originUrl = new URL(request.url);
  originUrl.hostname = originHost;
  originUrl.protocol = 'https:';

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Host', originHost);
  requestHeaders.set('X-Forwarded-For', request.headers.get('CF-Connecting-IP') || '');
  requestHeaders.set('X-Forwarded-Proto', 'https');

  const cookieHeader = request.headers.get('Cookie');
  if (cookieHeader) {
    requestHeaders.set('Cookie', cookieHeader);
  }

  // Authenticate the subrequest to the origin's Cloudflare Access app
  if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) {
    requestHeaders.set('CF-Access-Client-Id', env.CF_ACCESS_CLIENT_ID);
    requestHeaders.set('CF-Access-Client-Secret', env.CF_ACCESS_CLIENT_SECRET);
  }

  const response = await fetch(originUrl.toString(), {
    method: request.method,
    headers: requestHeaders,
    body: request.body,
    redirect: 'follow',
  });

  // Apply anti-buffering headers for SSE
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  headers.set('Connection', 'keep-alive');
  headers.set('X-Accel-Buffering', 'no');
  headers.set('Content-Type', 'text/event-stream');
  headers.delete('Content-Length');

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: headers,
  });
}