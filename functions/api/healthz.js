/**
 * Readiness endpoint: proxies the daemon /api/healthz through the tunnel.
 * Returns 503 when the origin daemon is unreachable so monitors see real state.
 */
import { proxy } from "../_lib/proxy.js";

export async function onRequest(context) {
  try {
    const res = await proxy(context.request, context.env);
    return new Response(res.body, {
      status: res.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return new Response(JSON.stringify({ ok: false }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
}
