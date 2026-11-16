/**
 * Cloudflare Worker for SSE Proxy
 * 
 * This worker proxies ALL connections to bypass Cloudflare's buffering.
 * Cloudflare buffers responses by default, which breaks Server-Sent Events.
 * 
 * Forwards Cloudflare Access cookies to bypass Access protection at origin.
 * 
 * Deploy to Cloudflare Workers and route your domain through it.
 */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    
    // Check if this is an SSE endpoint
    const isSSE = url.pathname.startsWith('/api/stream') || 
                  url.pathname.startsWith('/api/collider/stream');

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
    // The browser sends CF_AppSession and CF_Authorization cookies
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
};