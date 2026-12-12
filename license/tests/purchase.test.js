/**
 * Offline tests for the purchase webhook (KAN-277): real workerd, real D1, no
 * network. The GitHub API, the source tarball and Resend are faked; everything
 * else — the signature check, the D1 idempotency, the tar parse, the tier
 * selection, the tree build — is the code that runs in production.
 *
 *   npm test
 *
 * The things that silently rot, and are therefore pinned here:
 *  - a forged signature creates nothing at all;
 *  - the same order twice is one repo, one licence, one email;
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
  purchase, verifySignature, parseOrder, repoName, parseTar, planBundle, SCHEMA,
} from "../../functions/_lib/provisioner.js";
import { SCHEMA as LICENSE_SCHEMA } from "../../functions/_lib/license.js";
import { TIER_MANIFEST } from "../../functions/_lib/tiers.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SECRET = "MC4CAQAwBQYDK2VwBCIEIJ1hsZ3v/VpguoRK9JLsLMREScVpezJpGXA7rAMcrn9g";
const PUBKEY = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
const ADMIN = "admin-token-for-tests";
const WEBHOOK_SECRET = "webhook-secret-for-tests";
const TOKEN = "github-token-for-tests";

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

function fakeWorld({ tar = makeTar(HERE_SOURCE), repoTaken = false, emailFails = false } = {}) {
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
      return json({ object: { sha: "head-sha" } });
    }
    if (target.endsWith("/git/trees") && method === "POST") {
      const body = JSON.parse(init.body);
      calls.trees.push(body.tree);
      return json({ sha: `tree-${calls.trees.length}` });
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
    SOURCE_REPOSITORY: "sdachary/narad",
    SOURCE_REF: "main",
    GITHUB_OWNER: "sdachary",
    ...(options.env || {}),
  };
  const logs = [];
  const now = () => 1_800_000_000;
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
    const request = send(body, { "x-signature": signature ?? (await sign(body)), ...headers });
    return purchase(request, env, { fetch: world.fetchImpl, now, log: (entry) => logs.push(entry) });
  };
  return { mf, db, env, world, logs, call, sign };
}

const ORDER = {
  order_id: "order-1", customer_email: "Buyer@Example.com",
  customer_name: "Jane Buyer", tier: "starter",
};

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
  const raw = JSON.stringify(ORDER);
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

test("an order needs an id, an email and a known tier", () => {
  assert.equal(parseOrder(ORDER).ok, true);
  assert.equal(parseOrder({ ...ORDER, order_id: "" }).ok, false);
  assert.equal(parseOrder({ ...ORDER, customer_email: "nope" }).ok, false);
  assert.equal(parseOrder({ ...ORDER, tier: "gold" }).ok, false);
  assert.equal(parseOrder({ ...ORDER, tier: "PRO" }).order.tier, "pro");
  assert.equal(parseOrder({ ...ORDER, customer_email: "Buyer@Example.com" }).order.email, "buyer@example.com");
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
    const response = await call(ORDER, { signature: "f".repeat(64) });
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

test("a signed purchase creates one private repo, seeds the bundle and sends one email", async () => {
  const { mf, db, world, logs, call } = await harness();
  try {
    const response = await call(ORDER);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.repo, "sdachary/jane-buyer-narad");
    assert.equal(body.email_sent, true);
    assert.equal(body.licence_issued, true);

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

    const keyFile = world.calls.trees.flat().find((entry) => entry.path === "LICENSE_KEY.txt");    assert.match(keyFile.content, /NARAD(-[0-9A-F]{4})+/);
    assert.match(keyFile.content, /v2\./);

    const row = await db.prepare("SELECT * FROM purchase_orders WHERE order_id = ?").bind("order-1").first();
    assert.equal(row.status, "done");
    assert.equal(row.repo, "sdachary/jane-buyer-narad");
    assert.equal(row.email_sent_at, 1_800_000_000);
    assert.ok(!String(row.licence_key_hash).includes("NARAD"));
    assert.equal(logs.filter((entry) => entry.event === "purchase_provisioned").length, 1);
  } finally {
    await mf.dispose();
  }
});

test("replaying the same order creates no second repo and sends no second email", async () => {
  const { mf, db, world, call } = await harness();
  try {
    const first = await call(ORDER);
    assert.equal(first.status, 200);
    const second = await call(ORDER);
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

test("a replay finishes an email that was lost, without touching the repo", async () => {
  const { mf, world, call } = await harness({ env: { RESEND_API_KEY: "" } });
  try {
    const first = await call(ORDER);
    assert.equal(first.status, 502, "a missing email must ask the provider to redeliver");
    assert.equal(world.calls.repos.length, 1);
    const second = await call(ORDER);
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
    const first = await call(ORDER);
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
    const response = await call(ORDER);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.dry_run, true);
    assert.equal(body.plan.repo, "jane-buyer-narad");
    assert.equal(body.plan.tier, "starter");
    assert.equal(world.calls.fetch.length, 0);
    assert.equal(world.calls.repos.length, 0);
    assert.equal(world.calls.emails.length, 0);
    const row = await db.prepare("SELECT * FROM purchase_orders").first();
    assert.equal(row, null);
    assert.equal(logs.filter((entry) => entry.event === "purchase_dry_run").length, 1);
  } finally {
    await mf.dispose();
  }
});

test("a taken repo name gets the order's own suffix", async () => {
  const { mf, world, call } = await harness({ repoTaken: true });
  try {
    const response = await call(ORDER);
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
    assert.ok(spec.dirs.length || spec.files.length, tier);
  }
  assert.ok(TIER_MANIFEST.pro.files.includes("daemon/plugins/finance_embeddings.py"));
  assert.ok(TIER_MANIFEST.enterprise.dirs.includes("daemon"));
});
