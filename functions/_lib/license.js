/**
 * Licence keys: issue, validate, revoke — shared core for the Pages Functions.
 *
 * These routes live in the narad Pages project (functions/api/license/*), not in
 * a separate Worker, so `wrangler pages deploy web` is the only deployment. The
 * D1 binding `DB` comes from the root wrangler.toml.
 *
 * Keys are stored as sha256 hashes only. narad holds the same LICENSE_SECRET and
 * verifies the signed token locally, so a running install needs no network per
 * request; it phones home monthly and survives 35 days offline.
 */

// The monthly phone-home is 30 days; 5 days of slack on top means an install
// that misses one check-in keeps working instead of dying in a support ticket.
const PHONE_HOME_DAYS = 30;
const GRACE_DAYS = 5;
const TOKEN_TTL_DAYS = PHONE_HOME_DAYS + GRACE_DAYS; // 35 days offline
const TIERS = ["starter", "pro", "enterprise"];

/** sha256 hex, using WebCrypto (workerd and Node 18+). */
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

/** Sign {key_hash, tier, exp} — the payload narad verifies without the server. */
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

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// The schema lives in license/migrations/0001_licenses.sql, but
// `wrangler d1 migrations apply --remote` needs D1 API permission the deploy
// token does not have. The binding can run DDL, so the routes apply the same
// statements themselves, once per isolate, idempotently. license/tests asserts
// this list still matches the migration file, so they cannot drift.
export const SCHEMA = [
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

export function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const statement of SCHEMA) await db.prepare(statement).run();
    })().catch((error) => {
      schemaReady = null; // retry on the next request rather than caching a failure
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

function adminGuard(request, adminToken) {
  if (!adminToken) return json({ error: "ADMIN_TOKEN is not configured" }, 503);
  if (request.headers.get("X-Admin-Token") !== adminToken) return json({ error: "unauthorized" }, 401);
  return null;
}

export async function issue(request, env) {
  const denied = adminGuard(request, env.ADMIN_TOKEN);
  if (denied) return denied;
  if (!env.DB) return json({ error: "DB binding is not configured" }, 503);
  if (!env.LICENSE_SECRET) return json({ error: "LICENSE_SECRET is not configured" }, 503);

  const body = await readJson(request);
  if (!body) return json({ error: "invalid json" }, 400);
  const tier = String(body.tier ?? "").toLowerCase();
  const email = String(body.customer_email ?? "").trim().toLowerCase();
  if (!TIERS.includes(tier)) return json({ error: `tier must be one of ${TIERS.join(", ")}` }, 400);
  if (!email.includes("@")) return json({ error: "customer_email is required" }, 400);

  await ensureSchema(env.DB);
  const key = makeKey();
  const issuedAt = Date.now();
  const expiresAt = issuedAt + TOKEN_TTL_DAYS * 86_400_000;
  const installId = body.install_id ? String(body.install_id) : null;

  await env.DB.prepare(
    `INSERT INTO licenses (key_hash, tier, customer_email, install_id, issued_at, last_seen, revoked)
     VALUES (?, ?, ?, ?, ?, ?, 0)`,
  ).bind(await sha256(key), tier, email, installId, issuedAt, issuedAt).run();

  return json({
    key,
    tier,
    signed_token: await signToken({ key, tier, expiresAt }, env.LICENSE_SECRET),
    expires_at: new Date(expiresAt).toISOString(),
  }, 201);
}

export async function validate(request, env) {
  if (!env.DB) return json({ valid: false, reason: "db_unavailable" }, 503);
  if (!env.LICENSE_SECRET) return json({ valid: false, reason: "no_secret" }, 503);

  const body = await readJson(request);
  if (!body) return json({ error: "invalid json" }, 400);
  const key = String(body.key ?? "");
  const installId = String(body.install_id ?? "");
  if (!key) return json({ valid: false, reason: "missing_key" }, 400);
  if (!installId) return json({ valid: false, reason: "missing_install_id" }, 400);

  await ensureSchema(env.DB);
  const row = await env.DB.prepare(
    "SELECT key_hash, tier, install_id, last_seen, revoked FROM licenses WHERE key_hash = ?",
  ).bind(await sha256(key)).first();
  if (!row) return json({ valid: false, reason: "unknown_key" }, 404);
  if (row.revoked) return json({ valid: false, tier: row.tier, reason: "revoked" }, 403);
  // First phone-home claims the install; a different install on the same key is
  // a shared key, which is the thing the licence exists to stop.
  if (row.install_id && row.install_id !== installId) {
    return json({ valid: false, tier: row.tier, reason: "install_mismatch" }, 409);
  }
  // A rotated token must still be genuine.
  if (body.token) {
    const checked = await verifyToken(body.token, env.LICENSE_SECRET);
    if (!checked.ok) return json({ valid: false, tier: row.tier, reason: checked.reason }, 401);
  }

  const now = Date.now();
  const graceUntil = now + TOKEN_TTL_DAYS * 86_400_000;
  await env.DB.prepare(
    "UPDATE licenses SET last_seen = ?, install_id = COALESCE(install_id, ?) WHERE key_hash = ?",
  ).bind(now, installId, row.key_hash).run();

  return json({
    valid: true,
    tier: row.tier,
    signed_token: await signToken({ key, tier: row.tier, expiresAt: graceUntil }, env.LICENSE_SECRET),
    expires_at: new Date(graceUntil).toISOString(),
    grace_until: new Date(graceUntil).toISOString(),
  });
}

// Revocation needs a route: nobody should be hand-editing rows to cut off a refund.
export async function revoke(request, env) {
  const denied = adminGuard(request, env.ADMIN_TOKEN);
  if (denied) return denied;
  if (!env.DB) return json({ error: "DB binding is not configured" }, 503);

  const body = await readJson(request);
  if (!body) return json({ error: "invalid json" }, 400);
  const key = String(body.key ?? "");
  if (!key) return json({ error: "key is required" }, 400);

  await ensureSchema(env.DB);
  const result = await env.DB.prepare("UPDATE licenses SET revoked = 1 WHERE key_hash = ?")
    .bind(await sha256(key)).run();
  if (!result.meta || result.meta.changes === 0) return json({ revoked: false, reason: "unknown_key" }, 404);
  return json({ revoked: true });
}

export async function health(env) {
  try {
    if (!env.DB) throw new Error("no DB binding");
    await ensureSchema(env.DB);
    await env.DB.prepare("SELECT 1").first();
    return json({ ok: true, service: "narad-license" });
  } catch {
    return json({ ok: false, service: "narad-license", error: "database" }, 503);
  }
}

export { TOKEN_TTL_DAYS, PHONE_HOME_DAYS, GRACE_DAYS, TIERS };
