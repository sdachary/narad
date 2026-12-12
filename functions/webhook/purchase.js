/**
 * POST /webhook/purchase — the same handler as /api/purchase, on the path the
 * issue names. On narad.vayalabs.in this path sits behind Cloudflare Access,
 * so point the payment provider at either
 *   https://narad.vayalabs.in/api/purchase      (custom domain, no Access on /api/*)
 *   https://narad-7hc.pages.dev/webhook/purchase (pages.dev domain, no Access at all)
 */
import { purchase } from "../_lib/provisioner.js";

export function onRequestPost({ request, env }) {
  return purchase(request, env);
}
