/**
 * POST /api/pay/order — create the Razorpay checkout (KAN-348).
 *
 * Body: {tier, email, name?}
 *
 * The amount is never taken from the request. It comes from the tier manifest,
 * which is the same manifest the webhook prices against, and the plan id comes
 * from RAZORPAY_PLANS — a customer cannot choose their tier by editing a
 * request, because a customer can write notes on a checkout.
 *
 * The response carries the public key and the subscription id, and nothing
 * secret. Checkout never grants access: the licence, the private repo and the
 * onboarding email all come from the webhook.
 */
import { TIER_MANIFEST } from "../../_lib/tiers.js";
import { createSubscription, fetchPlan, planForTier } from "../../_lib/razorpay.js";
import { forbiddenOrigin, jsonWithCors, originAllowed } from "../../_lib/cors.js";

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("origin");
  if (!originAllowed(origin)) return forbiddenOrigin(origin);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors({ error: "invalid json" }, 400, origin);
  }

  const tier = String(body?.tier ?? "").trim().toLowerCase();
  const spec = TIER_MANIFEST[tier];
  if (!spec) {
    return jsonWithCors({ error: `tier must be one of ${Object.keys(TIER_MANIFEST).join(", ")}` }, 400, origin);
  }

  const email = String(body?.email ?? "").trim().toLowerCase();
  if (!email.includes("@")) {
    return jsonWithCors({ error: "email is required" }, 400, origin);
  }
  const name = String(body?.name ?? "").trim();

  const planId = planForTier(env.RAZORPAY_PLANS, tier);
  if (!planId) {
    // The owner action: create a Razorpay plan for this tier and put its id
    // in RAZORPAY_PLANS. Until then there is nothing to sell.
    return jsonWithCors({
      error: "no_razorpay_plan_for_tier",
      tier,
      hint: `set RAZORPAY_PLANS to {"<plan id>":"${tier}"}`,
    }, 503, origin);
  }

  const totalCount = Number(env.RAZORPAY_TOTAL_COUNT || 10);
  const created = await createSubscription(env, {
    planId, email, name, tier,
    totalCount: Number.isFinite(totalCount) && totalCount > 0 ? totalCount : 10,
  });
  if (!created.ok) {
    return jsonWithCors({
      error: "razorpay_refused",
      status: created.status,
      description: created.body?.error?.description || null,
      code: created.body?.error?.code || null,
    }, 502, origin);
  }

  // The plan decides what the customer is charged and how often. If it does
  // not match the price we advertise, the sale is refused rather than
  // charging the wrong amount.
  const plan = await fetchPlan(env, planId);
  const amount = Number(plan.body?.amount);
  const expected = spec.price_inr * 100;
  if (plan.ok && Number.isFinite(amount) && amount !== expected) {
    return jsonWithCors({
      error: "plan_amount_does_not_match_the_price",
      tier,
      plan_amount: amount,
      price_inr: spec.price_inr,
    }, 409, origin);
  }
  if (plan.ok && plan.body?.period && plan.body.period !== "yearly") {
    return jsonWithCors({
      error: "plan_is_not_annual",
      tier,
      period: plan.body.period,
      interval: plan.body.interval || null,
    }, 409, origin);
  }

  return jsonWithCors({
    key_id: env.RAZORPAY_KEY_ID || null,
    subscription_id: created.body?.id || null,
    tier,
    title: spec.title,
    amount: spec.price_inr,
    currency: "INR",
    period_days: spec.period_days,
    description: `Narad ${spec.title} — ${spec.period_days} days`,
  }, 200, origin);
}
