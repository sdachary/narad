/**
 * POST /api/purchase — the purchase webhook (KAN-277).
 *
 * Body: {order_id, customer_email, customer_name?, tier}
 * Header: X-Signature — HMAC-SHA256 hex of the raw body, keyed with
 * PURCHASE_WEBHOOK_SECRET (LemonSqueezy's scheme).
 *
 * This path is under /api/ because Cloudflare Access covers every other path
 * on the custom domain: a payment provider cannot pass an Access login, but
 * /api/* is exempt. /webhook/purchase is the same handler on the pages.dev
 * domain, where nothing sits in front of it.
 */
import { purchase } from "../_lib/provisioner.js";

export function onRequestPost({ request, env }) {
  return purchase(request, env);
}
