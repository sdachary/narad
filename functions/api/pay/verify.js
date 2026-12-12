/**
 * POST /api/pay/verify — confirm a checkout, grant nothing (KAN-348).
 *
 * Body: {razorpay_subscription_id?|razorpay_order_id?, razorpay_payment_id,
 *         razorpay_signature}
 *
 * The browser can be told anything, so the signature is checked against the
 * key secret: HMAC-SHA256 hex of "<id>|<payment id>". A valid signature means
 * the payment happened; it does not mean the customer is entitled to
 * anything. The licence, the repo and the email come from the webhook.
 */
import { tierForPlan } from "../../_lib/razorpay.js";
import { apiRequest, verifyCheckoutSignature } from "../../_lib/razorpay.js";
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

  const subscriptionId = String(body?.razorpay_subscription_id ?? "").trim();
  const orderId = String(body?.razorpay_order_id ?? "").trim();
  const paymentId = String(body?.razorpay_payment_id ?? "").trim();
  const signature = String(body?.razorpay_signature ?? "").trim();
  const id = subscriptionId || orderId;

  if (!id || !paymentId || !signature) {
    return jsonWithCors({
      error: "subscription_id, payment_id and signature are required",
    }, 400, origin);
  }

  const verified = await verifyCheckoutSignature({
    id, paymentId, signature, secret: env.RAZORPAY_KEY_SECRET,
  });
  if (!verified) {
    return jsonWithCors({ error: "signature_mismatch" }, 400, origin);
  }

  // The tier comes from the server's plan map, read off the subscription
  // Razorpay holds — not from the request.
  let tier = "";
  let status = "verified";
  if (subscriptionId) {
    const subscription = await apiRequest(env, `subscriptions/${encodeURIComponent(subscriptionId)}`);
    if (subscription.ok) {
      tier = tierForPlan(env.RAZORPAY_PLANS, subscription.body?.plan_id);
      status = subscription.body?.status || status;
    }
  }

  return jsonWithCors({
    ok: true,
    verified: true,
    tier: tier || null,
    status,
    note: "The licence, repo and onboarding email are sent by the payment webhook.",
  }, 200, origin);
}
