/**
 * Offline tests for the payment API (KAN-348): the checkout the pricing page
 * opens, and the signature check that follows it.
 *
 * No network: the Razorpay API is faked, and the assertions are about the
 * things that would cost money if they broke — the amount, the plan, the
 * origin, and the rule that a checkout never grants an entitlement.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { onRequestPost as createOrder } from "../../functions/api/pay/order.js";
import { onRequestPost as verifyCheckout } from "../../functions/api/pay/verify.js";
import { onRequestGet as listTiers } from "../../functions/api/pay/tiers.js";
import { hmacHex } from "../../functions/_lib/razorpay.js";

const KEY_ID = "rzp_test_key";
const KEY_SECRET = "rzp_test_secret";
const ORIGIN = "https://vayalabs.in";
const PLANS = JSON.stringify({ plan_starter: "starter", plan_pro: "pro" });

const env = {
  RAZORPAY_KEY_ID: KEY_ID,
  RAZORPAY_KEY_SECRET: KEY_SECRET,
  RAZORPAY_PLANS: PLANS,
};

/** Fake Razorpay: one subscription, one plan. */
function fakeRazorpay({ amount = 999900, period = "yearly" } = {}) {
  const calls = { subscriptions: [], plans: [] };
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (target.endsWith("/subscriptions") && init.method === "POST") {
      calls.subscriptions.push(JSON.parse(init.body));
      return json({ id: "sub_123", entity: "subscription", status: "created" }, 201);
    }
    if (target.includes("/plans/")) {
      calls.plans.push(target);
      return json({ id: "plan_starter", amount, period, interval: 1 });
    }
    if (target.includes("/subscriptions/")) {
      return json({ id: "sub_123", plan_id: "plan_starter", status: "active" });
    }
    throw new Error(`unexpected fetch: ${target}`);
  };
  return {
    calls,
    restore: () => { globalThis.fetch = original; },
  };
}

const post = (body, headers = {}) => new Request("https://narad.test/api/pay/order", {
  method: "POST",
  headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
  body: JSON.stringify(body),
});

test("the checkout is created from the server's plan, never the request", async () => {
  const fake = fakeRazorpay();
  try {
    const response = await createOrder({
      request: post({ tier: "starter", email: "Buyer@Example.com", name: "Jane Buyer" }),
      env,
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.key_id, KEY_ID);
    assert.equal(body.subscription_id, "sub_123");
    assert.equal(body.tier, "starter");
    assert.equal(body.amount, 9999);
    assert.equal(body.currency, "INR");
    assert.ok(!JSON.stringify(body).includes(KEY_SECRET), "the key secret must never be in a response");

    assert.equal(fake.calls.subscriptions.length, 1);
    const sent = fake.calls.subscriptions[0];
    assert.equal(sent.plan_id, "plan_starter");
    assert.equal(sent.customer.email, "buyer@example.com");
    assert.equal(sent.customer_notify, 0);
    assert.equal(sent.total_count, 10);
  } finally {
    fake.restore();
  }
});

test("a tier with no plan is not sold", async () => {
  const fake = fakeRazorpay();
  try {
    const response = await createOrder({
      request: post({ tier: "enterprise", email: "buyer@example.com" }),
      env,
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "no_razorpay_plan_for_tier");
    assert.equal(fake.calls.subscriptions.length, 0);
  } finally {
    fake.restore();
  }
});

test("a plan that charges the wrong amount is refused", async () => {
  const fake = fakeRazorpay({ amount: 999900 / 12 });
  try {
    const response = await createOrder({
      request: post({ tier: "starter", email: "buyer@example.com" }),
      env,
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, "plan_amount_does_not_match_the_price");
  } finally {
    fake.restore();
  }
});

test("a monthly plan is refused — the offer is annual", async () => {
  const fake = fakeRazorpay({ period: "monthly" });
  try {
    const response = await createOrder({
      request: post({ tier: "starter", email: "buyer@example.com" }),
      env,
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, "plan_is_not_annual");
  } finally {
    fake.restore();
  }
});

test("another site cannot start a checkout", async () => {
  const fake = fakeRazorpay();
  try {
    const response = await createOrder({
      request: post({ tier: "starter", email: "buyer@example.com" }, { origin: "https://evil.example" }),
      env,
    });
    assert.equal(response.status, 403);
    assert.equal(fake.calls.subscriptions.length, 0);
  } finally {
    fake.restore();
  }
});

test("a valid checkout signature verifies, a forged one does not", async () => {
  const fake = fakeRazorpay();
  try {
    const signature = await hmacHex(KEY_SECRET, "sub_123|pay_456");
    const ok = await verifyCheckout({
      request: post({
        razorpay_subscription_id: "sub_123",
        razorpay_payment_id: "pay_456",
        razorpay_signature: signature,
      }),
      env,
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.verified, true);
    assert.equal(body.tier, "starter");
    assert.ok(!JSON.stringify(body).includes("licence issued"), "the checkout grants nothing");

    const forged = await verifyCheckout({
      request: post({
        razorpay_subscription_id: "sub_123",
        razorpay_payment_id: "pay_456",
        razorpay_signature: "f".repeat(64),
      }),
      env,
    });
    assert.equal(forged.status, 400);
    assert.equal((await forged.json()).error, "signature_mismatch");
  } finally {
    fake.restore();
  }
});

test("the prices on the page come from the manifest", async () => {
  const response = listTiers({ request: new Request("https://narad.test/api/pay/tiers", { headers: { origin: ORIGIN } }), env });
  assert.equal(response.status, 200);
  const body = await response.json();
  const starter = body.tiers.find((tier) => tier.tier === "starter");
  assert.equal(starter.price_inr, 9999);
  assert.equal(starter.price_usd, 119);
  assert.equal(starter.period_days, 365);
  assert.equal(starter.buyable, true);
  const enterprise = body.tiers.find((tier) => tier.tier === "enterprise");
  assert.equal(enterprise.buyable, false, "a tier with no plan is not buyable yet");
});
