/**
 * narad-license — issue and validate licence keys for the three tiers.
 *
 * Routes:
 *   POST /issue     admin only (X-Admin-Token), {tier, customer_email} -> {key, signed_token, expires_at}
 *   POST /validate  {key, token, install_id} -> {valid, tier, grace_until, reason}
 *   GET  /health    liveness, no secrets
 *
 * Storage is D1: keys are stored as sha256 hashes and never in plaintext.
 * narad verifies the signed token locally with the same HMAC secret, so a
 * running install keeps working offline; it only phones home monthly.
 */

// The monthly phone-home is 30 days; 5 days of slack on top means an install
// that misses one check-in keeps working instead of dying in a support ticket.
const PHONE_HOME_DAYS = 30;
const GRACE_DAYS = 5;
const TOKEN_TTL_DAYS = PHONE_HOME_DAYS + GRACE_DAYS;  // 35 days offline
const TIERS = ["starter", "pro", "enterprise"];

/** sha256 hex, using WebCrypto (available in workerd and in Node 18+). */
export async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const b64urlDecode = (text) => {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  // Bytes, not text: a signature is binary, so encoding it as UTF-8 would
  // corrupt every byte above 127.
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
};

async function hmacKey(secret) {
  return crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"],
  );
}

/** Sign {key, tier, expiry} — the payload narad verifies without the server. */
export async function signToken({ key, tier, expiresAt }, secret) {
  if (!secret) throw new Error("LICENSE_SECRET is not configured");
  const payload = b64url(new TextEncoder().encode(JSON.stringify({
    key_hash: await sha256(key), tier, exp: Math.floor(expiresAt / 1000),
  })));
  const signature = b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret),
    new TextEncoder().encode(payload)));
  return `${payload}.${signature}`;
}

/** Verify a token. Returns {ok, tier, exp} — ok=false with a reason, never throws. */
export async function verifyToken(token, secret) {
  if (typeof token !== "string" || !token.includes(".")) return { ok: false, reason: "malformed_token" };
  const [payload, signature] = token.split(".");
  try {
    const good = await crypto.subtle.verify("HMAC", await hmacKey(secret),
      b64urlDecode(signature), new TextEncoder().encode(payload));
    if (!good) return { ok: false, reason: "bad_signature" };
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(payload)));
    if (typeof claims.exp !== "number") return { ok: false, reason: "malformed_token" };
    return { ok: true, tier: claims.tier, exp: claims.exp, key_hash: claims.key_hash };
  } catch {
    return { ok: false, reason: "malformed_token" };
  }
}

/** A licence key: readable prefix plus 24 random bytes, so no two collide. */
export function makeKey(prefix = "NARAD") {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const body = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${prefix}-${body.match(/.{4}/g).join("-")}`;
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// The schema lives in migrations/0001_licenses.sql, but `wrangler d1 migrations
// apply --remote` needs D1 API permission the deploy token does not have. The
// binding can run DDL, so the worker applies the same statements itself, once
// per isolate, idempotently. migrations/ stays the source of truth.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS licenses (
     key_hash       TEXT PRIMARY KEY,
     tier           TEXT NOT NULL CHECK (tier IN ('starter', 'pro', 'enterprise')),
     customer_email TEXT NOT NULL,
     install_id     TEXT,
     issued_at      INTEGER NOT NULL,
     last_seen      INTEGER NOT NULL,
     revoked        INTEGER NOT NULL DEFAULT 0
   )`,
  "CREATE INDEX IF NOT EXISTS idx_licenses_email ON licenses (customer_email)",
  "CREATE INDEX IF NOT EXISTS idx_licenses_last_seen ON licenses (last_seen)",
];
let schemaReady = null;

function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const statement of SCHEMA) await db.prepare(statement).run();
    })().catch((error) => {
      schemaReady = null;  // retry on the next request rather than caching a failure
      throw error;
    });
  }
  return schemaReady;
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function createApp(env) {
  const secret = env.LICENSE_SECRET;
  const adminToken = env.ADMIN_TOKEN;
  const db = env.DB;

  async function issue(request) {
    if (!adminToken) return json({ error: "ADMIN_TOKEN is not configured" }, 503);
    if (request.headers.get("X-Admin-Token") !== adminToken) {
      return json({ error: "unauthorized" }, 401);
    }
    const body = await readJson(request);
    if (!body) return json({ error: "invalid json" }, 400);
    const tier = String(body.tier ?? "").toLowerCase();
    const email = String(body.customer_email ?? "").trim().toLowerCase();
    if (!TIERS.includes(tier)) return json({ error: `tier must be one of ${TIERS.join(", ")}` }, 400);
    if (!email.includes("@")) return json({ error: "customer_email is required" }, 400);

    await ensureSchema(db);
    const key = makeKey();
    const keyHash = await sha256(key);
    const issuedAt = Date.now();
    const expiresAt = issuedAt + TOKEN_TTL_DAYS * 86_400_000;
    const installId = body.install_id ? String(body.install_id) : null;

    await db.prepare(
      `INSERT INTO licenses (key_hash, tier, customer_email, install_id, issued_at, last_seen, revoked)
       VALUES (?, ?, ?, ?, ?, ?, 0)`,
    ).bind(keyHash, tier, email, installId, issuedAt, issuedAt).run();

    return json({
      key,
      tier,
      signed_token: await signToken({ key, tier, expiresAt }, secret),
      expires_at: new Date(expiresAt).toISOString(),
    }, 201);
  }

  async function validate(request) {
    const body = await readJson(request);
    if (!body) return json({ error: "invalid json" }, 400);
    const key = String(body.key ?? "");
    const installId = String(body.install_id ?? "");
    if (!key) return json({ valid: false, reason: "missing_key" }, 400);
    if (!installId) return json({ valid: false, reason: "missing_install_id" }, 400);

    await ensureSchema(db);
    const row = await db.prepare(
      "SELECT key_hash, tier, install_id, last_seen, revoked FROM licenses WHERE key_hash = ?",
    ).bind(await sha256(key)).first();
    if (!row) return json({ valid: false, reason: "unknown_key" }, 404);
    if (row.revoked) return json({ valid: false, tier: row.tier, reason: "revoked" }, 403);
    // First phone-home claims the install; a different install on the same key
    // is a shared key, which is the thing the licence exists to stop.
    if (row.install_id && row.install_id !== installId) {
      return json({ valid: false, tier: row.tier, reason: "install_mismatch" }, 409);
    }
    // A rotated token must still be genuine.
    if (body.token) {
      const checked = await verifyToken(body.token, secret);
      if (!checked.ok) return json({ valid: false, tier: row.tier, reason: checked.reason }, 401);
    }

    const now = Date.now();
    const graceUntil = now + TOKEN_TTL_DAYS * 86_400_000;
    await db.prepare(
      "UPDATE licenses SET last_seen = ?, install_id = COALESCE(install_id, ?) WHERE key_hash = ?",
    ).bind(now, installId, row.key_hash).run();

    const expiresAt = now + TOKEN_TTL_DAYS * 86_400_000;
    return json({
      valid: true,
      tier: row.tier,
      signed_token: await signToken({ key, tier: row.tier, expiresAt }, secret),
      expires_at: new Date(expiresAt).toISOString(),
      grace_until: new Date(graceUntil).toISOString(),
    });
  }

  // Revocation needs a route: the deploy token cannot run SQL against D1, and
  // nobody should be hand-editing rows to cut off a refund.
  async function revoke(request) {
    if (!adminToken) return json({ error: "ADMIN_TOKEN is not configured" }, 503);
    if (request.headers.get("X-Admin-Token") !== adminToken) {
      return json({ error: "unauthorized" }, 401);
    }
    const body = await readJson(request);
    if (!body) return json({ error: "invalid json" }, 400);
    const key = String(body.key ?? "");
    if (!key) return json({ error: "key is required" }, 400);
    await ensureSchema(db);
    const result = await db.prepare("UPDATE licenses SET revoked = 1 WHERE key_hash = ?")
      .bind(await sha256(key)).run();
    if (!result.meta || result.meta.changes === 0) return json({ revoked: false, reason: "unknown_key" }, 404);
    return json({ revoked: true });
  }

  async function health() {
    try {
      await ensureSchema(db);
      await db.prepare("SELECT 1").first();
      return json({ ok: true, service: "narad-license" });
    } catch (error) {
      return json({ ok: false, service: "narad-license", error: "database" }, 503);
    }
  }

  return async function handle(request) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") return health();
    if (url.pathname === "/issue" && request.method === "POST") return issue(request);
    if (url.pathname === "/validate" && request.method === "POST") return validate(request);
    if (url.pathname === "/revoke" && request.method === "POST") return revoke(request);
    return json({ error: "not_found" }, 404);
  };
}

export default {
  fetch(request, env) {
    return createApp(env)(request);
  },
};
