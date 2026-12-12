/**
 * Razorpay webhook vocabulary (KAN-353).
 *
 * Razorpay's signature scheme is the same HMAC-SHA256-hex-over-the-raw-body
 * the provisioner already verifies; what differs is the event vocabulary. This
 * module turns a Razorpay event into the order shape the provisioner already
 * delivers, and does nothing else — no I/O, no secrets, no network.
 *
 * The events a licence needs:
 *   subscription.activated  the first payment — issue and deliver
 *   subscription.charged     a billing cycle — extend the period, re-deliver
 *   subscription.cancelled   the customer cancelled — revoke
 *   subscription.halted      a payment failed — revoke
 *   subscription.pending     needs action — revoke
 *   payment.captured         a one-off payment
 *   payment_link.paid        a one-off Payment Link
 *
 * Anything else is ignored, and an ignored event is a 200 rather than a 4xx:
 * a webhook that answers 4xx is retried by Razorpay forever.
 *
 * The tier is never read from the payload. A customer can set notes on a
 * checkout, so a tier taken from the body is a tier the customer chose. The
 * tier comes from the server-side plan map — a Razorpay plan id or Payment
 * Link id mapped to a tier — and from nowhere else.
 */

import { TIER_MANIFEST, TIERS } from "./tiers.js";

// ---------------------------------------------------------------- crypto

/** HMAC-SHA256 hex over a body — Razorpay's signature scheme, both ways. */
export async function hmacHex(secret, body) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time compare — a signature is compared byte by byte, never with ===. */
export function sameBytes(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** What the provisioner should do with an event. */
export const GRANT = "grant";
export const REVOKE = "revoke";
export const IGNORE = "ignore";

const GRANT_EVENTS = new Set([
  "subscription.activated",
  "subscription.charged",
  "payment.captured",
  "payment_link.paid",
]);

const REVOKE_EVENTS = new Set([
  "subscription.cancelled",
  "subscription.halted",
  "subscription.pending",
]);

/**
 * The server-side plan map: a Razorpay plan id or Payment Link id -> tier.
 * `RAZORPAY_PLANS` holds it as JSON. A missing or unreadable value is an
 * empty map, which makes every paid event unknown rather than mis-delivered.
 */
export function parsePlans(raw) {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(String(raw));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out = {};
    for (const [id, tier] of Object.entries(parsed)) {
      const name = String(tier ?? "").trim().toLowerCase();
      if (TIERS.includes(name)) out[String(id).trim()] = name;
    }
    return out;
  } catch {
    return {};
  }
}

const entity = (payload, name) => payload?.[name]?.entity ?? null;

const firstEmail = (...candidates) => {
  for (const value of candidates) {
    const email = String(value ?? "").trim().toLowerCase();
    if (email.includes("@")) return email;
  }
  return "";
};

const firstName = (...candidates) => {
  for (const value of candidates) {
    const name = String(value ?? "").trim();
    if (name) return name;
  }
  return "";
};

/**
 * The order id. A payment id is preferred over a subscription id, because a
 * subscription's first charge and its activation carry the same payment id:
 * keying on the payment collapses them into one delivery, while every later
 * charge has its own payment id and so is its own renewal.
 */
function orderIdFor({ subscription, payment, paymentLink }) {
  if (payment?.id) return String(payment.id);
  if (subscription?.id) return String(subscription.id);
  if (paymentLink?.id) return String(paymentLink.id);
  return "";
}

/** The tier, from the server-side plan map only. */
function tierFor({ subscription, payment, paymentLink }, plans) {
  const candidates = [
    subscription?.plan_id,
    paymentLink?.id,
    payment?.notes?.plan_id,
    payment?.notes?.payment_link_id,
  ];
  for (const id of candidates) {
    const tier = plans[String(id ?? "").trim()];
    if (tier) return tier;
  }
  return "";
}

/**
 * Parse a Razorpay event body into the order shape the provisioner delivers.
 *
 * Returns {ok:false, reason} for a body it cannot use, or
 * {ok:true, event, action, order} where order is
 * {orderId, email, tier, name, periodEnd}. periodEnd is the end of the paid
 * period in unix seconds, or null when the provider did not say — the caller
 * falls back to the tier's own period.
 */
export function parseRazorpayEvent(rawBody, plans = {}) {
  let body;
  try {
    body = JSON.parse(String(rawBody));
  } catch {
    return { ok: false, reason: "invalid json" };
  }

  const event = String(body?.event ?? "").trim();
  if (!event) return { ok: false, reason: "event is required" };

  const payload = body?.payload ?? {};
  const subscription = entity(payload, "subscription");
  const payment = entity(payload, "payment");
  const paymentLink = entity(payload, "payment_link");

  if (!GRANT_EVENTS.has(event) && !REVOKE_EVENTS.has(event)) {
    return { ok: true, event, action: IGNORE, order: null };
  }

  if (REVOKE_EVENTS.has(event)) {
    const email = firstEmail(
      subscription?.customer_details?.email,
      subscription?.notes?.email,
      payment?.email,
    );
    if (!email) return { ok: false, reason: "the event carries no customer email" };
    return {
      ok: true,
      event,
      action: REVOKE,
      order: { orderId: orderIdFor({ subscription, payment, paymentLink }), email, tier: "", name: "" },
    };
  }

  const orderId = orderIdFor({ subscription, payment, paymentLink });
  if (!orderId) return { ok: false, reason: "the event carries no order id" };

  const email = firstEmail(
    subscription?.customer_details?.email,
    subscription?.notes?.email,
    payment?.email,
    payment?.notes?.email,
    paymentLink?.notes?.email,
  );
  if (!email) return { ok: false, reason: "the event carries no customer email" };

  const tier = tierFor({ subscription, payment, paymentLink }, plans);
  if (!tier) return { ok: false, reason: "the event carries no known plan id" };

  const name = firstName(
    subscription?.customer_details?.name,
    subscription?.notes?.name,
    payment?.notes?.name,
    paymentLink?.notes?.name,
  );

  // Razorpay's subscription period is unix seconds; a one-off payment has no
  // period, so the caller falls back to the tier's own length.
  //
  // current_end is the end of the period the customer paid for. On the
  // activation event it may not be set yet, so the period is computed from
  // start_at and the tier's own length — which is the same number the first
  // charge carries, so the activation and the charge collapse into one
  // delivery instead of looking like a renewal.
  const currentEnd = Number(subscription?.current_end);
  let periodEnd = Number.isFinite(currentEnd) && currentEnd > 0 ? Math.floor(currentEnd) : null;
  if (periodEnd === null) {
    const start = Number(subscription?.start_at);
    if (Number.isFinite(start) && start > 0) {
      const days = TIER_MANIFEST[tier]?.period_days || 365;
      periodEnd = Math.floor(start + days * 86_400);
    }
  }

  return {
    ok: true,
    event,
    action: GRANT,
    order: { orderId, email, tier, name, periodEnd },
  };
}

// ---------------------------------------------------------------- API client

export const RAZORPAY_API = "https://api.razorpay.com/v1";

/**
 * A call to the Razorpay API. The key secret goes into the Authorization
 * header and nowhere else — it is never part of a response or a log line.
 */
export async function apiRequest(env, path, { method = "GET", body } = {}) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return { ok: false, status: 503, body: { error: { description: "Razorpay credentials are not configured" } } };
  }
  const auth = btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`);
  let response;
  try {
    response = await fetch(`${RAZORPAY_API}/${path}`, {
      method,
      headers: { authorization: `Basic ${auth}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (error) {
    return { ok: false, status: 502, body: { error: { description: String(error.message || error) } } };
  }
  let parsed = {};
  try {
    parsed = await response.json();
  } catch {
    parsed = {};
  }
  return { ok: response.ok, status: response.status, body: parsed };
}

/** The plan id for a tier — the reverse of the plan map. */
export function planForTier(rawPlans, tier) {
  const name = String(tier ?? "").trim().toLowerCase();
  if (!name) return "";
  for (const [id, mapped] of Object.entries(parsePlans(rawPlans))) {
    if (mapped === name) return id;
  }
  return "";
}

/** The tier a plan id is mapped to. */
export function tierForPlan(rawPlans, planId) {
  return parsePlans(rawPlans)[String(planId ?? "").trim()] || "";
}

/**
 * Create the subscription the checkout is for.
 *
 * The plan decides the amount and the period, so the plan is the server's
 * choice and never the customer's. `total_count` is how many periods are
 * charged: ten annual charges, so the subscription renews itself and each
 * renewal arrives as a webhook we already know how to handle.
 */
export async function createSubscription(env, { planId, email, name, tier, totalCount = 10 }) {
  return apiRequest(env, "subscriptions", {
    method: "POST",
    body: {
      plan_id: planId,
      total_count: totalCount,
      // Narad sends its own onboarding email; Razorpay's copy would be a
      // second one saying less.
      customer_notify: 0,
      customer: { email, ...(name ? { name } : {}) },
      notes: { tier },
    },
  });
}

/** The plan itself: what it charges, and how often. */
export async function fetchPlan(env, planId) {
  return apiRequest(env, `plans/${encodeURIComponent(planId)}`);
}

/**
 * Verify a checkout signature.
 *
 * Razorpay signs "<id>|<payment id>" with the key secret, where <id> is the
 * order id for a one-off payment and the subscription id for a subscription.
 */
export async function verifyCheckoutSignature({ id, paymentId, signature, secret }) {
  if (!id || !paymentId || !signature || !secret) return false;
  const expected = await hmacHex(secret, `${id}|${paymentId}`);
  return sameBytes(expected, String(signature).trim().toLowerCase());
}
