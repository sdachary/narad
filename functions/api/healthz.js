/**
 * Healthz API Endpoint - Pages Function
 * Simple liveness check - returns ok: true with no I/O
 * This bypasses the tunnel for the health check that Gatus monitors
 */

export async function onRequest(context) {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}