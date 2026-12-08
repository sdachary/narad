/**
 * Offline tests with miniflare: real workerd, real D1, no network.
 *
 *   npm test
 *
 * issue -> validate -> (same install) validate -> revoke -> validate fails,
 * plus the two things that silently rot: keys must not be stored in plaintext,
 * and a token must survive a round trip through the customer's verifier.
 *
 * The last one is the test that matters most, and it is **cross-language**: the
 * token is signed here and verified by narad's own Python verifier
 * (`daemon/license.py`). Each half checking itself against its own signer is
 * exactly how the HMAC/Ed25519 split survived every test suite.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { Miniflare } from "miniflare";

import {
  issue, validate, revoke, health, signToken, verifyToken, sha256, makeKey,
  ed25519Sign, ed25519Verify,
} from "../../functions/_lib/license.js";

// Worker modules cannot export constants, so the tier list is restated here.
const TIERS = ["starter", "pro", "enterprise"];

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const schemaSql = readFileSync(join(HERE, "..", "migrations", "0001_licenses.sql"), "utf8");
const schema = schemaSql
  .split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n")
  .split(";").map((s) => s.trim()).filter(Boolean);

test("the inlined schema still matches the migration file", async () => {
  // The routes cannot read files at runtime, so the statements are inlined; this
  // is the check that the copy has not drifted from migrations/0001_licenses.sql.
  const { SCHEMA } = await import("../../functions/_lib/license.js");
  const norm = (text) => text.replace(/\s+/g, " ").trim();
  const fromFile = schemaSql
    .split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n")
    .split(";").map(norm).filter(Boolean);
  const fromCode = SCHEMA.map(norm);
  assert.equal(fromCode.length, fromFile.length, "statement count changed");
  for (const statement of fromFile) assert.ok(fromCode.includes(statement), `missing from code: ${statement}`);
});

// RFC 8032 section 7.1 TEST 1: the same keypair `tests/test_license.py` pins
// to, so both implementations are checked against the RFC and not against each
// other. The private half is the PKCS8 wrapper around the RFC's raw seed.
const RFC_SEED_PKCS8 =
  "MC4CAQAwBQYDK2VwBCIEIJ1hsZ3v/VpguoRK9JLsLMREScVpezJpGXA7rAMcrn9g";
const RFC_PUBKEY =
  "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
const RFC_SIG =
  "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b";

const SECRET = RFC_SEED_PKCS8;
const PUBKEY = RFC_PUBKEY;
const ADMIN = "admin-token-for-tests";

const toHex = (bytes) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function harness() {
  const mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok') } }",
    compatibilityDate: "2026-01-01",
    d1Databases: ["DB"],
  });
  const db = await mf.getD1Database("DB");
  // D1's exec() splits on newlines, so each statement goes through prepare().
  for (const statement of schema) await db.prepare(statement).run();
  // The Pages Functions are thin wrappers, so the tests call the shared core
  // directly with the same env shape a Pages Function receives.
  const env = { DB: db, LICENSE_SECRET: SECRET, LICENSE_PUBKEY: PUBKEY, ADMIN_TOKEN: ADMIN };
  const handlers = { issue, validate, revoke };
  const call = (path, body, headers = {}) => {
    const name = path.replace(/^\//, "");
    const request = new Request(`https://license.test${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return name === "health" ? health(env) : handlers[name](request, env);
  };
  return { mf, db, call };
}

test("issue returns a key, a signed token and an expiry", async () => {
  const { mf, call } = await harness();
  try {
    const response = await call("/issue", { tier: "pro", customer_email: "Buyer@Example.com" },
      { "X-Admin-Token": ADMIN });
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.tier, "pro");
    assert.match(body.key, /^NARAD(-[0-9A-F]{4})+$/);
    assert.ok(body.signed_token.startsWith("v2."), "token must be a v2 token");
    assert.ok(new Date(body.expires_at) > new Date());

    const claims = await verifyToken(body.signed_token, PUBKEY);
    assert.equal(claims.ok, true);
    assert.equal(claims.tier, "pro");
    assert.equal(claims.key_hash, await sha256(body.key));
  } finally {
    await mf.dispose();
  }
});

test("issue is admin-only and rejects a bad tier", async () => {
  const { mf, call } = await harness();
  try {
    assert.equal((await call("/issue", { tier: "pro", customer_email: "a@b.c" })).status, 401);
    assert.equal((await call("/issue", { tier: "pro", customer_email: "a@b.c" },
      { "X-Admin-Token": "wrong" })).status, 401);
    assert.equal((await call("/issue", { tier: "platinum", customer_email: "a@b.c" },
      { "X-Admin-Token": ADMIN })).status, 400);
    assert.equal((await call("/issue", { tier: "pro" },
      { "X-Admin-Token": ADMIN })).status, 400);
  } finally {
    await mf.dispose();
  }
});

test("keys are stored hashed, never in plaintext", async () => {
  const { mf, db, call } = await harness();
  try {
    const { key } = await (await call("/issue", { tier: "starter", customer_email: "a@b.c" },
      { "X-Admin-Token": ADMIN })).json();
    const row = await db.prepare("SELECT * FROM licenses").first();
    assert.equal(row.key_hash, await sha256(key));
    assert.equal(JSON.stringify(row).includes(key), false, "plaintext key found in the row");
    assert.equal(row.customer_email, "a@b.c");
    assert.equal(row.revoked, 0);
  } finally {
    await mf.dispose();
  }
});

test("validate records last_seen and hands back a fresh token", async () => {
  const { mf, db, call } = await harness();
  try {
    const issued = await (await call("/issue", { tier: "enterprise", customer_email: "a@b.c" },
      { "X-Admin-Token": ADMIN })).json();
    const before = await db.prepare("SELECT last_seen FROM licenses").first();

    const response = await call("/validate", {
      key: issued.key, token: issued.signed_token, install_id: "install-1",
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.valid, true);
    assert.equal(body.tier, "enterprise");
    // the signed token already carries the slack, so both end at the same instant
    assert.equal(new Date(body.grace_until).getTime(), new Date(body.expires_at).getTime());
    // the rotated token must still point at the same licence row
    const rotated = await verifyToken(body.signed_token, PUBKEY);
    assert.equal(rotated.ok, true);
    assert.equal(rotated.key_hash, await sha256(issued.key));

    const after = await db.prepare("SELECT last_seen, install_id FROM licenses").first();
    assert.ok(after.last_seen >= before.last_seen);
    assert.equal(after.install_id, "install-1");
  } finally {
    await mf.dispose();
  }
});

test("the phone-home finds the row from the token alone", async () => {
  // This is narad's exact payload: NARAD_LICENSE_KEY holds the *token*, so the
  // server has to reach the row through the token's key_hash claim.
  const { mf, call } = await harness();
  try {
    const issued = await (await call("/issue", { tier: "pro", customer_email: "a@b.c" },
      { "X-Admin-Token": ADMIN })).json();
    const response = await call("/validate", {
      key: issued.signed_token, token: issued.signed_token, install_id: "install-1",
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).valid, true);
  } finally {
    await mf.dispose();
  }
});

test("grace period is 35 days from last successful validate", async () => {
  const { mf, call } = await harness();
  try {
    const issued = await (await call("/issue", { tier: "pro", customer_email: "a@b.c" },
      { "X-Admin-Token": ADMIN })).json();
    const body = await (await call("/validate", { key: issued.key, install_id: "i" })).json();
    const days = (new Date(body.grace_until) - Date.now()) / 86_400_000;
    assert.ok(days > 34.9 && days < 35.1, `grace was ${days} days`);
  } finally {
    await mf.dispose();
  }
});

test("revoked=1 fails validation immediately", async () => {
  const { mf, db, call } = await harness();
  try {
    const issued = await (await call("/issue", { tier: "pro", customer_email: "a@b.c" },
      { "X-Admin-Token": ADMIN })).json();
    assert.equal((await call("/validate", { key: issued.key, install_id: "i" })).status, 200);

    await db.prepare("UPDATE licenses SET revoked = 1 WHERE key_hash = ?")
      .bind(await sha256(issued.key)).run();

    const response = await call("/validate", { key: issued.key, install_id: "i" });
    assert.equal(response.status, 403);
    const body = await response.json();
    assert.equal(body.valid, false);
    assert.equal(body.reason, "revoked");
  } finally {
    await mf.dispose();
  }
});

test("/revoke is admin-only and cuts the key off", async () => {
  const { mf, call } = await harness();
  try {
    const issued = await (await call("/issue", { tier: "pro", customer_email: "a@b.c" },
      { "X-Admin-Token": ADMIN })).json();
    assert.equal((await call("/validate", { key: issued.key, install_id: "i" })).status, 200);

    assert.equal((await call("/revoke", { key: issued.key })).status, 401);
    assert.equal((await call("/revoke", { key: issued.key },
      { "X-Admin-Token": ADMIN })).status, 200);
    // revoking twice is harmless and reports success: D1 counts the matched row
    assert.equal((await call("/revoke", { key: issued.key },
      { "X-Admin-Token": ADMIN })).status, 200);
    assert.equal((await call("/revoke", { key: makeKey() },
      { "X-Admin-Token": ADMIN })).status, 404, "unknown key");

    const refused = await call("/validate", { key: issued.key, install_id: "i" });
    assert.equal(refused.status, 403);
    assert.equal((await refused.json()).reason, "revoked");
  } finally {
    await mf.dispose();
  }
});

test("a second install on one key is refused", async () => {
  const { mf, call } = await harness();
  try {
    const issued = await (await call("/issue", { tier: "pro", customer_email: "a@b.c" },
      { "X-Admin-Token": ADMIN })).json();
    assert.equal((await call("/validate", { key: issued.key, install_id: "one" })).status, 200);
    const second = await call("/validate", { key: issued.key, install_id: "two" });
    assert.equal(second.status, 409);
    assert.equal((await second.json()).reason, "install_mismatch");
  } finally {
    await mf.dispose();
  }
});

test("unknown keys and malformed tokens are refused", async () => {
  const { mf, call } = await harness();
  try {
    assert.equal((await call("/validate", { key: makeKey(), install_id: "i" })).status, 404);
    const issued = await (await call("/issue", { tier: "pro", customer_email: "a@b.c" },
      { "X-Admin-Token": ADMIN })).json();
    assert.equal((await call("/validate", { key: issued.key })).status, 400);
    const bad = await call("/validate", {
      key: issued.key, install_id: "i", token: `${issued.signed_token}x`,
    });
    assert.equal(bad.status, 401);
    assert.equal((await bad.json()).reason, "bad_signature");
    // a v1 (HMAC) token is not a v2 token and must never be accepted
    const legacy = await call("/validate", {
      key: issued.key, install_id: "i", token: `${issued.signed_token.slice(3)}`,
    });
    assert.equal(legacy.status, 401);
  } finally {
    await mf.dispose();
  }
});

test("/health answers and every tier signs", async () => {
  const { mf, call } = await harness();
  try {
    const health = await call("/health");
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);
    for (const tier of TIERS) {
      const token = await signToken(
        { keyHash: await sha256(makeKey()), tier, expiresAt: Date.now() + 1000 }, SECRET);
      assert.equal((await verifyToken(token, PUBKEY)).tier, tier);
    }
  } finally {
    await mf.dispose();
  }
});

// ---------------------------------------------------------------- Ed25519

test("the signer matches the RFC 8032 test vector", async () => {
  const signature = await ed25519Sign(new Uint8Array(0), SECRET);
  assert.equal(toHex(signature), RFC_SIG, "signature must match RFC 8032 section 7.1 TEST 1");
  assert.equal(await ed25519Verify(new Uint8Array(0), signature, PUBKEY), true);
  assert.equal(await ed25519Verify(new TextEncoder().encode("x"), signature, PUBKEY), false);
});

test("a token signed here is accepted by narad's own verifier", async () => {
  // Cross-language: the token is signed by the Pages Function and verified by
  // `daemon/license.py`. This is the check that was missing when the server
  // signed HMAC v1 tokens and the daemon verified Ed25519 v2 tokens.
  const claims = daemonVerify(
    await signToken(
      { keyHash: await sha256(makeKey()), tier: "pro", expiresAt: Date.now() + 86_400_000 },
      SECRET),
    PUBKEY,
  );
  assert.equal(claims.tier, "pro");
  assert.ok(claims.exp > 0);
});

test("narad rejects a token the server did not sign", async () => {
  // A different Ed25519 key: the whole point of an asymmetric signature.
  const otherSecret =
    "MC4CAQAwBQYDK2VwBCIEIEzNCJso/5banbbDRuwRTg9bijGfNaumJNqM9u1PuKb7";
  const otherPubkey =
    "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c";
  const token = await signToken(
    { keyHash: await sha256(makeKey()), tier: "pro", expiresAt: Date.now() + 86_400_000 },
    otherSecret,
  );
  assert.equal(daemonVerify(token, PUBKEY), null);
  assert.equal(daemonVerify(token, otherPubkey) !== null, true);
});

// ---------------------------------------------------------------- cross-language

// narad's verifier, loaded straight from the daemon source. It is stdlib-only,
// so plain python3 is enough — no virtualenv, no install.
const DAEMON_VERIFIER = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("narad_license", sys.argv[1])
module = importlib.util.module_from_spec(spec)
sys.modules["narad_license"] = module
spec.loader.exec_module(module)
claims = module.verify_token(sys.argv[2], bytes.fromhex(sys.argv[3]))
print(json.dumps(claims))
`;

/** Verify a token with `daemon/license.py` — returns its claims, or null. */
function daemonVerify(token, pubkeyHex) {
  let out;
  try {
    out = execFileSync(
      "python3",
      ["-c", DAEMON_VERIFIER, join(REPO, "daemon", "license.py"), token, pubkeyHex],
      { encoding: "utf8" },
    );
  } catch (error) {
    throw new Error(`could not run narad's verifier: ${error.stderr || error.message}`);
  }
  return JSON.parse(out);
}
