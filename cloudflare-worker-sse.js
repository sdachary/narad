/**
 * Cloudflare Worker for SSE Proxy
 * 
 * This worker proxies SSE connections to bypass Cloudflare's buffering.
 * Cloudflare buffers responses by default, which breaks Server-Sent Events.
 * 
 * Deploy to Cloudflare Workers and route your SSE endpoint through it.
 * 
 * Usage:
 * 1. Create a Worker in Cloudflare Dashboard
 * 2. Paste this code
 * 3. Add a route: yourdomain.com/api/stream* -> Worker
 * 4. Ensure the Worker runs before any caching
 */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    
    // Only proxy SSE endpoints
    if (!url.pathname.startsWith('/api/stream') && !url.pathname.startsWith('/api/collider/stream')) {
      return fetch(request); // Pass through for non-SSE
    }
    
    // Forward to origin
    const originUrl = new URL(request.url);
    originUrl.hostname = env.ORIGIN_HOST || 'narad.vayalabs.in';
    originUrl.protocol = 'https:';
    
    const response = await fetch(originUrl.toString(), {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: 'follow',
    });
    
    // Create a new response with streaming enabled
    const headers = new Headers(response.headers);
    
    // Critical: Disable buffering for SSE
    headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    headers.set('Connection', 'keep-alive');
    headers.set('X-Accel-Buffering', 'no');
    headers.set('Content-Type', 'text/event-stream');
    
    // Remove content-length to force chunked encoding
    headers.delete('Content-Length');
    
    // Return streaming response
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: headers,
    });
  }
};

/**
 * Alternative: If you can't use Workers, try these nginx/caddy configs:
 * 
 * Caddy:
 * reverse_proxy narad:8082 {
 *     flush_interval -1
 * }
 * 
 * Nginx:
 * proxy_buffering off;
 * proxy_cache off;
 * proxy_set_header Connection "";
 * chunked_transfer_encoding on;
 */

/**
 * Testing locally:
 * 
 * 1. Install wrangler: npm install -g wrangler
 * 2. wrangler login
 * 3. wrangler init sse-proxy
 * 3. Copy this file to src/index.js
 * 4. Add ORIGIN_HOST to wrangler.toml vars
 * 5. wrangler deploy
 * 6. Add route in Cloudflare: api.narad.vayalabs.in/stream* -> Worker
 */