/**
 * Offline tests for the purchase webhook (KAN-277, KAN-348): real workerd, real
 * D1, no network. The GitHub API, the source tarball and Resend are faked;
 * everything else — the signature check, the event parsing, the D1 idempotency,
 * the tar parse, the tier selection, the tree build, the renewal — is the code
 * that runs in production.
 *
 *   npm test
 *
 * The things that silently rot, and are therefore pinned here:
 *  - a forged signature creates nothing at all;
 *  - the tier comes from the server-side plan map, never from the payload;
 *  - an event we do not act on is ignored, not failed;
 *  - the same order twice is one repo, one licence, one email;
 *  - a renewal extends the period and re-delivers without a second repo and
 *    without deleting what the customer added to their repo;
 *  - a cancellation revokes the licence;
 *  - the dry run creates nothing;
 *  - the bundle holds the tier's files and not the rest of the source repo;
 *  - the inlined DDL still matches the migration file.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { Miniflare } from "miniflare";

import {
  purchase, verifySignature, repoName, parseTar, planBundle, SCHEMA,
} from "../../functions/_lib/provisioner.js";
import { GRANT, IGNORE, REVOKE, parsePlans, parseRazorpayEvent } from "../../functions/_lib/razorpay.js";
import { SCHEMA as LICENSE_SCHEMA } from "../../functions/_lib/license.js";
import { TIER_MANIFEST } from "../../functions/_lib/tiers.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SECRET = "MC4CAQAwBQYDK2VwBCIEIJ1hsZ3v/VpguoRK9JLsLMREScVpezJpGXA7rAMcrn9g";
const PUBKEY = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
const ADMIN = "admin-token-for-tests";
const WEBHOOK_SECRET = "webhook-secret-for-tests";
const TOKEN = "github-token-for-tests";

const NOW = 1_800_000_000;
const YEAR = 365 * 86_400;
const PERIOD_END = NOW + YEAR;

/** The server-side plan map. A tier is only ever read from here. */
const PLANS = JSON.stringify({
  plan_starter: "starter",
  plan_pro: "pro",
  plan_enterprise: "enterprise",
  plink_starter: "starter",
});

const HERE_SOURCE = {
  "narad-main/daemon/plugins/notion_exporter.py": "print('exporter')\n",
  "narad-main/daemon/plugins/notion_templates/finance_dashboard.j2": "{}\n",
  "narad-main/daemon/plugins/notion_templates/schema/finance_dashboard.schema.json": "{}\n",
  "narad-main/daemon/plugins/notion_export/pdf.py": "print('pdf')\n",
  "narad-main/docs/SETUP.md": "# setup\n",
  "narad-main/docs/TEMPLATE_AUTHORING.md": "# templates\n",
  "narad-main/docs/SECURITY.md": "# security\n",
  "narad-main/LICENSE": "source available\n",
  "narad-main/.gitignore": "data/\n",
  "narad-main/daemon/plugins/secret_plugin.py": "print('not for customers')\n",
  "narad-main/finance-embeddings/README.md": "# model\n",
  "narad-main/finance-embeddings/model.onnx": "not really a model\n",
};

// ---------------------------------------------------------------- tar fixture

const tarHeader = (name, size) => {
  const header = new Uint8Array(512);
  const enc = new TextEncoder();
  header.set(enc.encode(name.slice(0, 100)), 0);
  header.set(enc.encode("0000644\0"), 100);
  header.set(enc.encode("0000000\0"), 108);
  header.set(enc.encode("0000000\0"), 116);
  header.set(enc.encode(size.toString(8).padStart(11, "0") + "\0"), 124);
  header.set(enc.encode("00000000000\0"), 136);
  header.set(enc.encode("        "), 148);
  header.set(enc.encode("0"), 156);
  header.set(enc.encode("ustar\0"), 257);
  header.set(enc.encode("00"), 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.set(enc.encode(sum.toString(8).padStart(6, "0") + "\0 "), 148);
  return header;
};

function makeTar(files) {
  const chunks = [];
  for (const [path, content] of Object.entries(files)) {
    const bytes = new TextEncoder().encode(content);
    chunks.push(tarHeader(path, bytes.length), bytes);
    const pad = (512 - (bytes.length % 512)) % 512;
    if (pad) chunks.push(new Uint8Array(pad));
  }
  chunks.push(new Uint8Array(1024));
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}

async function gzipped(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------------------------------------------------------------- fake world

function fakeWorld({ tar = makeTar(HERE_SOURCE), repoTaken = false, emailFails = false, existingBlobs = [] } = {}) {
  const calls = { fetch: [], repos: [], trees: [], emails: [], commits: [], refs: [] };
  const fetchImpl = async (url, init = {}) => {
    const method = init.method || "GET";
    const target = String(url);
    calls.fetch.push(`${method} ${target}`);
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

    if (target.startsWith("https://codeload.github.com/")) {
      return new Response(await gzipped(tar), { status: 200 });
    }
    if (target === "https://api.github.com/user") return json({ login: "sdachary" });
    if (target === "https://api.github.com/user/repos" && method === "POST") {
      const body = JSON.parse(init.body);
      calls.repos.push(body);
      return json({ name: body.name, default_branch: "main" }, 201);
    }
    if (/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+$/.test(target) && method === "GET") {
      return repoTaken ? json({ name: "taken" }) : json({ message: "Not Found" }, 404);
    }
    if (target.endsWith("/git/ref/heads/main") && method === "GET") {
      return json({ object: { ref: "refs/heads/main", sha: "head-sha" } });
    }
    if (/\/git\/commits\/[^/]+$/.test(target) && method === "GET") {
      return json({ sha: "head-sha", tree: { sha: "head-tree" } });
    }
    if (target.endsWith("/git/trees") && method === "POST") {
      const body = JSON.parse(init.body);
      calls.trees.push(body.tree);
      return json({ sha: `tree-${calls.trees.length}` });
    }
    if (/\/git\/trees\/[^/?]+/.test(target) && method === "GET") {
      return json({ tree: existingBlobs });
    }
    if (target.endsWith("/git/blobs") && method === "POST") return json({ sha: "blob-sha" });
    if (target.endsWith("/git/commits") && method === "POST") {
      const body = JSON.parse(init.body);
      calls.commits.push(body);
      return json({ sha: "commit-sha" });
    }
    if (target.includes("/git/refs/heads/") && method === "PATCH") {
      calls.refs.push(JSON.parse(init.body));
      return json({ ref: "refs/heads/main" });
    }
    if (target === "https://api.resend.com/emails" && method === "POST") {
      calls.emails.push(JSON.parse(init.body));
      if (emailFails) return json({ message: "Invalid `to` field" }, 422);
      return json({ id: "email-1" }, 200);
    }
    throw new Error(`unexpected fetch: ${method} ${target}`);
  };
  return { calls, fetchImpl };
}

async function harness(options = {}) {
  const mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok') } }",
    compatibilityDate: "2026-01-01",
    d1Databases: ["DB"],
  });
  const db = await mf.getD1Database("DB");
  // The licence module caches "schema applied" per process, so each harness
  // has to create the tables itself rather than rely on the first call.
  for (const statement of [...LICENSE_SCHEMA, ...SCHEMA]) await db.prepare(statement).run();
  const world = fakeWorld(options);
  const env = {
    DB: db,
    ADMIN_TOKEN: ADMIN,
    LICENSE_SECRET: SECRET,
    LICENSE_PUBKEY: PUBKEY,
    GITHUB_TOKEN: TOKEN,
    RESEND_API_KEY: "resend-key",
    RESEND_FROM_EMAIL: "Narad <onboarding@vayalabs.in>",
    PURCHASE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    RAZORPAY_PLANS: PLANS,
    SOURCE_REPOSITORY: "sdachary/narad",
    SOURCE_REF: "main",
    GITHUB_OWNER: "sdachary",
    ...(options.env || {}),
  };
  const logs = [];
  const now = () => NOW;
  const send = (body, headers = {}) => new Request("https://narad.test/api/purchase", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const sign = async (body) => {
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
    );
    const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(JSON.stringify(body)));
    return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  const call = async (body, { signature, headers = {} } = {}) => {
    const request = send(body, { "x-razorpay-signature": signature ?? (await sign(body)), ...headers });
    return purchase(request, env, { fetch: world.fetchImpl, now, log: (entry) => logs.push(entry) });
  };
  return { mf, db, env, world, logs, call, sign };
}

// ---------------------------------------------------------------- events

/** A subscription event — the shape Razorpay sends for a plan checkout. */
const subscriptionEvent = ({ event = "subscription.activated", periodEnd = PERIOD_END, plan = "plan_starter", subscription = {} } = {}) => ({
  event,
  payload: {
    subscription: {
      entity: {
        id: "sub_1",
        plan_id: plan,
        current_end: periodEnd,
        customer_details: { email: "Buyer@Example.com", name: "Jane Buyer" },
        ...subscription,
      },
    },
  },
});

/** A one-off payment event. */
const paymentEvent = ({ event = "payment.captured", id = "pay_1", notes = {} } = {}) => ({
  event,
  payload: {
    payment: {
      entity: {
        id,
        email: "buyer@example.com",
        notes: { plan_id: "plan_starter", ...notes },
      },
    },
  },
});

// ---------------------------------------------------------------- tests

test("the inlined schema still matches the migration file", async () => {
  const sql = readFileSync(join(HERE, "..", "migrations", "0002_purchase_orders.sql"), "utf8");
  const norm = (text) => text.replace(/\s+/g, " ").trim();
  const fromFile = sql.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n")
    .split(";").map(norm).filter(Boolean);
  const fromCode = SCHEMA.map(norm);
  assert.equal(fromCode.length, fromFile.length, "statement count changed");
  for (const statement of fromFile) assert.ok(fromCode.includes(statement), `missing from code: ${statement}`);
});

test("a valid signature passes and a forged one does not", async () => {
  const raw = JSON.stringify(subscriptionEvent());
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw));
  const good = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  assert.equal((await verifySignature(raw, good, WEBHOOK_SECRET)).ok, true);
  assert.equal((await verifySignature(raw, "0".repeat(64), WEBHOOK_SECRET)).ok, false);
  assert.equal((await verifySignature(raw, good, "other-secret")).ok, false);
  assert.equal((await verifySignature(raw, "", WEBHOOK_SECRET)).ok, false);
  assert.equal((await verifySignature(raw, good, "")).ok, false);
});

test("the tier comes from the plan map and nowhere else", () => {
  const plans = parsePlans(PLANS);
  assert.equal(plans.plan_starter, "starter");
  assert.equal(parsePlans("not json").plan_starter, undefined);
  assert.equal(parsePlans(JSON.stringify({ plan_x: "gold" })).plan_x, undefined);

  const parsed = parseRazorpayEvent(JSON.stringify(subscriptionEvent()), plans);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.action, GRANT);
  assert.equal(parsed.order.tier, "starter");
  assert.equal(parsed.order.email, "buyer@example.com");
  assert.equal(parsed.order.orderId, "sub_1");
  assert.equal(parsed.order.periodEnd, PERIOD_END);

  // A customer can write notes on a checkout; a tier in the notes is a tier
  // the customer chose, so it is ignored.
  const spoofed = parseRazorpayEvent(
    JSON.stringify(subscriptionEvent({ subscription: { notes: { tier: "enterprise" } } })), plans,
  );
  assert.equal(spoofed.order.tier, "starter");
});

test("an event needs a known plan and a customer", () => {
  const plans = parsePlans(PLANS);
  assert.equal(parseRazorpayEvent("not json", plans).ok, false);
  assert.equal(parseRazorpayEvent(JSON.stringify({}), plans).ok, false);
  const unknownPlan = parseRazorpayEvent(JSON.stringify(subscriptionEvent({ plan: "plan_gold" })), plans);
  assert.equal(unknownPlan.ok, false);
  assert.match(unknownPlan.reason, /plan id/);
  const noEmail = parseRazorpayEvent(
    JSON.stringify(subscriptionEvent({ subscription: { customer_details: { email: "" } } })), plans,
  );
  assert.equal(noEmail.ok, false);
});

test("an event we do not act on is ignored, not failed", () => {
  const parsed = parseRazorpayEvent(JSON.stringify({ event: "refund.processed", payload: {} }), parsePlans(PLANS));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.action, IGNORE);
  assert.equal(parsed.order, null);
});

test("a cancellation is a revoke", () => {
  const parsed = parseRazorpayEvent(
    JSON.stringify(subscriptionEvent({ event: "subscription.cancelled" })), parsePlans(PLANS),
  );
  assert.equal(parsed.action, REVOKE);
  assert.equal(parsed.order.email, "buyer@example.com");
});

test("the repo is named after the customer", () => {
  assert.equal(repoName({ name: "Jane Buyer", email: "jane@example.com" }), "jane-buyer-narad");
  assert.equal(repoName({ name: "", email: "jane@example.com" }), "jane-narad");
  assert.equal(repoName({ name: "!!!", email: "jane@example.com" }), "customer-narad");
});

test("the tar parse gives repo-relative paths", () => {
  const files = parseTar(makeTar(HERE_SOURCE));
  assert.equal(files.size, Object.keys(HERE_SOURCE).length);
  assert.ok(files.has("daemon/plugins/notion_exporter.py"));
  assert.ok(files.has("docs/SETUP.md"));
});

test("the manifest ships the tier's files and nothing else", () => {
  const files = parseTar(makeTar(HERE_SOURCE));
  const entries = planBundle("starter", files, []);
  const shipped = entries.map((entry) => entry.dest).sort();
  assert.deepEqual(shipped, [
    "LICENSE",
    "SETUP.md",
    "daemon/plugins/notion_export/pdf.py",
    "daemon/plugins/notion_exporter.py",
    "daemon/plugins/notion_templates/finance_dashboard.j2",
    "daemon/plugins/notion_templates/schema/finance_dashboard.schema.json",
    "docs/SECURITY.md",
    "docs/TEMPLATE_AUTHORING.md",
  ]);
  assert.ok(!shipped.includes("daemon/plugins/secret_plugin.py"));
  assert.ok(!shipped.includes(".gitignore"));
});

test("the enterprise bundle keeps the directory the Dockerfile copies", () => {
  // The Dockerfile copies finance-embeddings/ into the image, so a bundle
  // without that directory fails to build. The model itself never ships.
  const files = parseTar(makeTar(HERE_SOURCE));
  const shipped = planBundle("enterprise", files, []).map((entry) => entry.dest);
  assert.ok(shipped.includes("finance-embeddings/README.md"));
  assert.ok(!shipped.some((path) => path.endsWith("model.onnx")));
  assert.ok(!shipped.some((path) => path.endsWith("tokenizer.json")));
});

test("a forged signature creates nothing", async () => {
  const { mf, db, world, call } = await harness();
  try {
    const response = await call(subscriptionEvent(), { signature: "f".repeat(64) });
    assert.equal(response.status, 401);
    assert.equal(world.calls.repos.length, 0);
    assert.equal(world.calls.emails.length, 0);
    assert.equal(world.calls.fetch.length, 0);
    const row = await db.prepare("SELECT * FROM purchase_orders").first();
    assert.equal(row, null);
  } finally {
    await mf.dispose();
  }
});

test("an unknown event is ignored and creates nothing", async () => {
  const { mf, db, world, call } = await harness();
  try {
    const response = await call({ event: "refund.processed", payload: {} });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).ignored, true);
    assert.equal(world.calls.repos.length, 0);
    assert.equal(world.calls.emails.length, 0);
    assert.equal(await db.prepare("SELECT * FROM purchase_orders").first(), null);
  } finally {
    await mf.dispose();
  }
});

test("a paid event creates one private repo, seeds the bundle and sends one email", async () => {
  const { mf, db, world, logs, call } = await harness();
  try {
    const response = await call(subscriptionEvent());
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.repo, "sdachary/jane-buyer-narad");
    assert.equal(body.email_sent, true);
    assert.equal(body.licence_issued, true);
    assert.equal(body.period_end, PERIOD_END);

    assert.equal(world.calls.repos.length, 1);
    assert.equal(world.calls.repos[0].private, true);
    assert.equal(world.calls.repos[0].name, "jane-buyer-narad");
    assert.equal(world.calls.emails.length, 1);
    assert.deepEqual(world.calls.emails[0].to, ["buyer@example.com"]);

    // The bundle is written as one tree per top-level directory and a root
    // tree that points at them, so the paths are put back together here.
    const groupTrees = world.calls.trees.slice(0, -1);
    const rootTree = world.calls.trees[world.calls.trees.length - 1];
    const dirs = rootTree.filter((entry) => entry.type === "tree");
    const seeded = [];
    for (const entry of rootTree) {
      if (entry.type !== "tree") { seeded.push(entry.path); continue; }
      const group = groupTrees[dirs.indexOf(entry)];
      for (const file of group) seeded.push(`${entry.path}/${file.path}`);
    }
    assert.ok(seeded.includes("README.md"));
    assert.ok(seeded.includes("LICENSE_KEY.txt"));
    assert.ok(seeded.includes("MANIFEST.md"));
    assert.ok(seeded.includes("daemon/plugins/notion_exporter.py"));
    assert.ok(seeded.includes("SETUP.md"));
    assert.ok(!seeded.some((path) => path.includes("secret_plugin")));

    const keyFile = world.calls.trees.flat().find((entry) => entry.path === "LICENSE_KEY.txt");
    assert.match(keyFile.content, /NARAD(-[0-9A-F]{4})+/);
    assert.match(keyFile.content, /v2\./);

    const row = await db.prepare("SELECT * FROM purchase_orders WHERE order_id = ?").bind("sub_1").first();
    assert.equal(row.status, "done");
    assert.equal(row.repo, "sdachary/jane-buyer-narad");
    assert.equal(row.email_sent_at, NOW);
    assert.equal(row.provider, "razorpay");
    assert.equal(row.period_end, PERIOD_END);
    assert.ok(!String(row.licence_key_hash).includes("NARAD"));
    assert.equal(logs.filter((entry) => entry.event === "purchase_provisioned").length, 1);

    // The licence carries the paid period, and the token carries it too.
    const licence = await db.prepare("SELECT * FROM licenses").first();
    assert.equal(licence.period_end, PERIOD_END);
    assert.equal(licence.provider, "razorpay");
    const token = JSON.parse(Buffer.from(
      keyFile.content.split("v2.")[1].split("\n")[0].split(".")[0], "base64url",
    ).toString());
    assert.equal(token.period_end, PERIOD_END);
  } finally {
    await mf.dispose();
  }
});

test("replaying the same order creates no second repo and sends no second email", async () => {
  const { mf, db, world, call } = await harness();
  try {
    const first = await call(subscriptionEvent());
    assert.equal(first.status, 200);
    const second = await call(subscriptionEvent());
    assert.equal(second.status, 200);
    const body = await second.json();
    assert.equal(body.replayed, true);
    assert.equal(body.email_sent, true);
    assert.equal(world.calls.repos.length, 1);
    assert.equal(world.calls.emails.length, 1);
    const rows = await db.prepare("SELECT COUNT(*) AS n FROM purchase_orders").first();
    assert.equal(rows.n, 1);
  } finally {
    await mf.dispose();
  }
});

test("the first charge of the same period is not a renewal", async () => {
  // The activation and the first charge carry the same period. The charge
  // arrives with its own payment id, so it is a different order — but it must
  // not deliver the bundle a second time.
  const { mf, db, world, call } = await harness();
  try {
    const first = await call(subscriptionEvent());
    assert.equal(first.status, 200);
    const charged = await call(subscriptionEvent({
      event: "subscription.charged",
      subscription: { id: "sub_charge_1" },
      periodEnd: PERIOD_END,
    }));
    assert.equal(charged.status, 200);
    const body = await charged.json();
    assert.equal(body.already_current, true);
    assert.equal(world.calls.repos.length, 1);
    assert.equal(world.calls.emails.length, 1);
    const licences = await db.prepare("SELECT COUNT(*) AS n FROM licenses").first();
    assert.equal(licences.n, 1);
  } finally {
    await mf.dispose();
  }
});

test("a renewal extends the period and re-delivers without a second repo", async () => {
  const { mf, db, world, call } = await harness({
    existingBlobs: [
      { path: "daemon/plugins/notion_exporter.py", type: "blob", sha: "old-sha", mode: "100644" },
      { path: "MY-NOTES.md", type: "blob", sha: "note-sha", mode: "100644" },
    ],
  });
  try {
    const first = await call(subscriptionEvent());
    assert.equal(first.status, 200);
    assert.equal(world.calls.repos.length, 1);

    const renewal = await call(subscriptionEvent({
      event: "subscription.charged",
      subscription: { id: "sub_2" },
      periodEnd: PERIOD_END + YEAR,
    }));
    assert.equal(renewal.status, 200);
    const body = await renewal.json();
    assert.equal(body.licence_extended, true);
    assert.equal(body.licence_issued, false);
    assert.equal(body.repo, "sdachary/jane-buyer-narad");
    assert.equal(world.calls.repos.length, 1, "a renewal must not make a second repo");

    // The licence period moved; the key did not.
    const licence = await db.prepare("SELECT * FROM licenses").first();
    assert.equal(licence.period_end, PERIOD_END + YEAR);
    assert.equal(licence.provider, "razorpay");

    // The bundle was re-delivered, and the customer's own file survived.
    const rootTree = world.calls.trees[world.calls.trees.length - 1];
    assert.ok(rootTree.some((entry) => entry.path === "MY-NOTES.md"));
    assert.ok(!rootTree.some((entry) => entry.path === "LICENSE_KEY.txt"));

    // One renewal email, and it says it is a renewal.
    assert.equal(world.calls.emails.length, 2);
    assert.match(world.calls.emails[1].subject, /renewed/i);
    assert.match(world.calls.emails[1].text, /has not changed/);
  } finally {
    await mf.dispose();
  }
});

test("a cancellation revokes the licence", async () => {
  const { mf, db, world, call } = await harness();
  try {
    const first = await call(subscriptionEvent());
    assert.equal(first.status, 200);
    const cancelled = await call(subscriptionEvent({ event: "subscription.cancelled", subscription: { id: "sub_1" } }));
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json()).revoked, 1);
    const licence = await db.prepare("SELECT revoked FROM licenses").first();
    assert.equal(licence.revoked, 1);
    assert.equal(world.calls.emails.length, 1);
  } finally {
    await mf.dispose();
  }
});

test("a one-off payment delivers the bundle", async () => {
  const { mf, db, world, call } = await harness();
  try {
    const response = await call(paymentEvent());
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.tier, "starter");
    assert.equal(world.calls.repos.length, 1);
    const row = await db.prepare("SELECT * FROM purchase_orders WHERE order_id = ?").bind("pay_1").first();
    assert.equal(row.status, "done");
    assert.equal(row.tier, "starter");
  } finally {
    await mf.dispose();
  }
});

test("a replay finishes an email that was lost, without touching the repo", async () => {
  const { mf, world, call } = await harness({ env: { RESEND_API_KEY: "" } });
  try {
    const first = await call(subscriptionEvent());
    assert.equal(first.status, 502, "a missing email must ask the provider to redeliver");
    assert.equal(world.calls.repos.length, 1);
    const second = await call(subscriptionEvent());
    assert.equal(second.status, 200);
    assert.equal((await second.json()).email_sent, false, "no key means no email");
    assert.equal(world.calls.repos.length, 1);
  } finally {
    await mf.dispose();
  }
});

test("a refused email says why, and the bundle stays delivered", async () => {
  const { mf, db, world, call } = await harness({ emailFails: true });
  try {
    const first = await call(subscriptionEvent());
    assert.equal(first.status, 502, "a refused email must ask the provider to redeliver");
    const body = await first.json();
    assert.equal(body.email_sent, false);
    assert.match(body.reason, /resend responded 422/);
    assert.match(body.reason, /Invalid/);
    // The bundle is delivered and the order is done: a redelivery must not
    // make a second repo.
    assert.equal(world.calls.repos.length, 1);
    const row = await db.prepare("SELECT * FROM purchase_orders").first();
    assert.equal(row.status, "done");
    assert.equal(row.email_sent_at, null);
  } finally {
    await mf.dispose();
  }
});

test("dry run logs the plan and creates nothing", async () => {
  const { mf, db, world, logs, call } = await harness({ env: { PURCHASE_DRY_RUN: "1" } });
  try {
    const response = await call(subscriptionEvent());
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.dry_run, true);
    assert.equal(body.plan.repo, "jane-buyer-narad");
    assert.equal(body.plan.tier, "starter");
    assert.equal(world.calls.fetch.length, 0);
    assert.equal(world.calls.repos.length, 0);
    assert.equal(world.calls.emails.length, 0);
    assert.equal(await db.prepare("SELECT * FROM purchase_orders").first(), null);
    assert.equal(logs.filter((entry) => entry.event === "purchase_dry_run").length, 1);
  } finally {
    await mf.dispose();
  }
});

test("a taken repo name gets the order's own suffix", async () => {
  const { mf, world, call } = await harness({ repoTaken: true });
  try {
    const response = await call(subscriptionEvent());
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.match(body.repo, /^sdachary\/jane-buyer-narad-[0-9a-f]{6}$/);
    assert.equal(world.calls.repos.length, 1);
  } finally {
    await mf.dispose();
  }
});

test("every tier names what it ships", () => {
  for (const tier of ["starter", "pro", "enterprise"]) {
    const spec = TIER_MANIFEST[tier];
    assert.ok(spec.title && spec.price_usd > 0, tier);
    assert.ok(spec.price_inr > 0, tier);
    assert.ok(spec.period_days === 365, tier);
    assert.ok(spec.dirs.length || spec.files.length, tier);
  }
  assert.ok(TIER_MANIFEST.pro.files.includes("daemon/plugins/finance_embeddings.py"));
  assert.ok(TIER_MANIFEST.enterprise.dirs.includes("daemon"));
});
