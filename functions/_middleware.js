/**
 * Middleware for Cloudflare Pages Functions
 * Handles CORS, authentication, logging, and request preprocessing
 */

export async function onRequest(context) {
  const { request, next, env } = context;

  // CORS headers for all responses
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Cookie',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Max-Age': '86400',
  };

  // The payment API has its own allow-list (only vayalabs.in may start a
  // checkout), so it owns its preflight and keeps its own origin header.
  const ownsCors = new URL(request.url).pathname.startsWith('/api/pay/');

  // Handle preflight requests
  if (request.method === 'OPTIONS') {
    if (ownsCors) return next();
    return new Response(null, {
      status: 204,
      headers: corsHeaders,
    });
  }

  // Add CORS headers to all responses
  const response = await next();

  // Apply CORS headers
  const newHeaders = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders)) {
    // A route that set its own origin keeps it: the wildcard would undo the
    // payment API's allow-list.
    if (key.toLowerCase() === 'access-control-allow-origin' && newHeaders.has(key)) continue;
    newHeaders.set(key, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders,
  });
}
