/**
 * SSE Endpoint - Pages Function
 * Proxies SSE requests to origin with anti-buffering headers
 * Forwards Cloudflare Access cookies to bypass Access at origin
 */

export async function onRequest(context) {
  const { request, env } = context;

  const url = new URL(request.url);
  const isSSE = url.pathname.startsWith('/api/stream') ||
                url.pathname.startsWith('/api/collider/stream');

  // Reject WebSocket upgrades at the edge before they reach the SSE origin.
  if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
    return new Response('WebSocket upgrade unsupported; use SSE', { status: 426 });
  }

  const originHost = env.ORIGIN_HOST || 'narad.vayalabs.in';

  // Build origin URL - use the public hostname
  const originUrl = new URL(request.url);
  originUrl.hostname = originHost;
  originUrl.protocol = 'https:';

  // Forward headers including Cloudflare Access cookies
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Host', originHost);

  // Forward CF-Connecting-IP for real client IP
  requestHeaders.set('X-Forwarded-For', request.headers.get('CF-Connecting-IP') || '');
  requestHeaders.set('X-Forwarded-Proto', 'https');

  // CRITICAL: Forward Cloudflare Access cookies to bypass Access at origin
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

  // For SSE endpoints, apply anti-buffering headers
  if (isSSE) {
    const headers = new Headers(response.headers);

    // Critical: Disable buffering for SSE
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

  // For non-SSE, return response as-is
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}