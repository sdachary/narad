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
import { findLicence } from "../_lib/license.js";
import { TIERS } from "../_lib/tiers.js";

const ADMIN_HEADER = "x-admin-token";

function authorized(request, env) {
  const token = env.ADMIN_TOKEN;
  if (!token) return false;
  const given = request.headers.get(ADMIN_HEADER) || "";
  return given === token;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export async function onRequestPost({ request, env }) {
  if (!authorized(request, env)) {
    return json({ error: "unauthorized" }, 401);
  }
  if (!env.DB) return json({ error: "DB binding is missing" }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  const email = String(body?.customer_email ?? "").trim().toLowerCase();
  if (!email.includes("@")) {
    return json({ error: "customer_email is required" }, 400);
  }
  const tier = String(body?.tier ?? "").trim().toLowerCase();
  if (tier && !TIERS.includes(tier)) {
    return json({ error: `tier must be one of ${TIERS.join(", ")}` }, 400);
  }

  const row = await findLicence(env, email, tier);
  if (!row) {
    return json({
      customer_email: email,
      entitled: false,
      state: "none",
      reason: "no_licence",
    }, 200);
  }

  const now = Math.floor(Date.now() / 1000);
  const periodEnd = typeof row.period_end === "number" ? row.period_end : null;
  const expired = periodEnd !== null && periodEnd <= now;
  const revoked = Boolean(row.revoked);

  return json({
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
  }, 200);
}
