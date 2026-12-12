/**
 * GET /api/pay/tiers — the prices, from the manifest that charges them
 * (KAN-348).
 *
 * The pricing page renders these, so the number on the page and the number
 * on the invoice come from one place. The tiers that have no Razorpay plan
 * yet are still listed: the page shows them as unavailable rather than
 * pretending they can be bought.
 */
import { TIER_MANIFEST } from "../../_lib/tiers.js";
import { planForTier } from "../../_lib/razorpay.js";
import { forbiddenOrigin, jsonWithCors, originAllowed } from "../../_lib/cors.js";

export function onRequestGet({ request, env }) {
  const origin = request.headers.get("origin");
  if (!originAllowed(origin)) return forbiddenOrigin(origin);

  const tiers = Object.entries(TIER_MANIFEST).map(([key, spec]) => ({
    tier: key,
    title: spec.title,
    summary: spec.summary,
    price_inr: spec.price_inr,
    price_usd: spec.price_usd,
    period_days: spec.period_days,
    notes: spec.notes,
    buyable: Boolean(planForTier(env.RAZORPAY_PLANS, key)),
  }));

  return jsonWithCors({
    currency: "INR",
    gst: "inclusive",
    tiers,
  }, 200, origin);
}
