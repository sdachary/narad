/**
 * POST /api/entitlement — what a customer is entitled to, right now
 * (KAN-351, KAN-364).
 *
 * Body: {customer_email, tier?}
 * Header: X-Admin-Token — the service-to-service caller. chitragupta is the
 * first tenant to ask this question; every other service asks the same
 * question the same way, so the answer is defined once, here.
 *
 * The answer is the tier, the end of the paid period and whether the
 * entitlement still stands. It never carries a licence key: the key is the
 * customer's secret and only the customer's install needs it.
 */
import { findLicence } from "../../_lib/license.js";
import { TIER_MANIFEST } from "../../_lib/tiers.js";
import { forbiddenOrigin, jsonWithCors, originAllowed } from "../../_lib/cors.js";

const ADMIN_HEADER = "x-admin-token";

function authorized(request, env) {
  const token = env.ADMIN_TOKEN;
  if (!token) return false;
  const given = request.headers.get(ADMIN_HEADER) || "";
  return given === token;
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("origin");
  if (!originAllowed(origin)) return forbiddenOrigin(origin);
  if (!authorized(request, env)) {
    return jsonWithCors({ error: "unauthorized" }, 401, origin);
  }
  if (!env.DB) return jsonWithCors({ error: "DB binding is missing" }, 503, origin);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors({ error: "invalid json" }, 400, origin);
  }

  const email = String(body?.customer_email ?? "").trim().toLowerCase();
  if (!email.includes("@")) {
    return jsonWithCors({ error: "customer_email is required" }, 400, origin);
  }
  const tier = String(body?.tier ?? "").trim().toLowerCase();
  if (tier && !TIER_MANIFEST[tier]) {
    return jsonWithCors({ error: `tier must be one of ${Object.keys(TIER_MANIFEST).join(", ")}` }, 400, origin);
  }

  const row = await findLicence(env, email, tier);
  if (!row) {
    return jsonWithCors({
      customer_email: email,
      entitled: false,
      state: "none",
      reason: "no_licence",
    }, 200, origin);
  }

  const now = Math.floor(Date.now() / 1000);
  const periodEnd = typeof row.period_end === "number" ? row.period_end : null;
  const expired = periodEnd !== null && periodEnd <= now;
  const revoked = Boolean(row.revoked);

  return jsonWithCors({
    customer_email: email,
    entitled: !revoked && !expired,
    state: revoked ? "revoked" : expired ? "expired" : "valid",
    tier: row.tier,
    period_end: periodEnd,
    period_end_iso: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    days_left: periodEnd === null ? null : Math.max(0, Math.ceil((periodEnd - now) / 86_400)),
    // The architecture guardrails ship with Enterprise (KAN-349): the
    // config/narad.json contract, the merge tiers and the blast-radius caps.
    guardrails: row.tier === "enterprise",
  }, 200, origin);
}
