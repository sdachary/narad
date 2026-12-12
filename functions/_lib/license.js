/**
 * Licence keys: issue, validate, revoke — shared core for the Pages Functions.
 *
 * These routes live in the narad Pages project (functions/api/license/*), not in
 * a separate Worker, so `wrangler pages deploy web` is the only deployment. The
 * D1 binding `DB` comes from the root wrangler.toml.
 *
 * Keys are stored as sha256 hashes only. The signed token is **Ed25519**
 * (RFC 8032), so narad verifies it locally with the **public** half alone: a
 * running install needs no network per request, and the customer — who holds
 * the daemon — cannot mint their own licence.
 *
 * Token layout: `v2.<b64url(payload_json)>.<b64url(signature)>`, payload
 * `{key_hash, tier, exp, period_end?}`. `daemon/license.py` verifies exactly
 * this, and the licence test suite checks that cross-language rather than each
 * side against itself.
 */

// The monthly phone-home is 30 days; 5 days of slack on top means an install
// that misses one check-in keeps working instead of dying in a support ticket.
const PHONE_HOME_DAYS = 30;
const GRACE_DAYS = 5;
const TOKEN_TTL_DAYS = PHONE_HOME_DAYS + GRACE_DAYS; // 35 days offline
const TIERS = ["starter", "pro", "enterprise"];
const PREFIX = "v2.";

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

const b64ToBytes = (text) => {
  const raw = atob(String(text).trim());
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
};

const hexToBytes = (hex) => {
  const clean = String(hex).trim();
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) throw new Error("public key must be 64 hex chars");
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
};

// ---------------------------------------------------------------- Ed25519

// Workers supports Ed25519 in WebCrypto (sign/verify/generateKey/exportKey/
// importKey are all implemented). The private key is a base64 PKCS8 blob and
// the public key is 32 bytes of hex; both live in Pages secrets.
async function importPrivateKey(secret) {
  return crypto.subtle.importKey("pkcs8", b64ToBytes(secret), "Ed25519", false, ["sign"]);
}

async function importPublicKey(pubkey) {
  return crypto.subtle.importKey("raw", hexToBytes(pubkey), "Ed25519", false, ["verify"]);
}

/** Raw Ed25519 signature over `message` (bytes). RFC 8032 section 5.1.6. */
export async function ed25519Sign(message, secret) {
  const key = await importPrivateKey(secret);
  return new Uint8Array(await crypto.subtle.sign("Ed25519", key, message));
}

/** Verify a raw Ed25519 signature. Throws only on a malformed key. */
export async function ed25519Verify(message, signature, pubkey) {
  const key = await importPublicKey(pubkey);
  return crypto.subtle.verify("Ed25519", key, signature, message);
}

/**
 * Sign {key_hash, tier, exp, period_end} — the payload narad verifies without
 * the server. `keyHash` is the sha256 of the licence key, which is what the D1
 * row is keyed by, so a rotated token points at the same row. `period_end` is
 * the paid period in unix seconds; it is absent for a perpetual licence, so a
 * token minted before this claim existed still verifies and still means
 * "no end date".
 */
export async function signToken({ keyHash, tier, expiresAt, periodEnd }, secret) {
  if (!secret) throw new Error("LICENSE_SECRET is not configured");
  const payload = new TextEncoder().encode(JSON.stringify({
    key_hash: keyHash, tier, exp: Math.floor(expiresAt / 1000),
    ...(periodEnd ? { period_end: periodEnd } : {}),
  }));
  const signature = await ed25519Sign(payload, secret);
  return `${PREFIX}${b64url(payload)}.${b64url(signature)}`;
}

/** Verify a token. Returns {ok, tier, exp} — ok=false with a reason, never throws. */
export async function verifyToken(token, pubkey) {
  if (typeof token !== "string" || !token.startsWith(PREFIX)) {
    return { ok: false, reason: "malformed_token" };
  }
  let payload;
  let signature;
  try {
    const body = token.slice(PREFIX.length);
    const dot = body.lastIndexOf(".");
    if (dot <= 0) return { ok: false, reason: "malformed_token" };
    payload = b64urlDecode(body.slice(0, dot));
    signature = b64urlDecode(body.slice(dot + 1));
  } catch {
    return { ok: false, reason: "malformed_token" };
  }
  if (signature.length !== 64) return { ok: false, reason: "bad_signature" };
  let good;
  try {
    good = await ed25519Verify(payload, signature, pubkey);
  } catch {
    // A tampered signature, a malformed one, or a key that does not match: all
    // of them are the same answer to the question the caller asked.
    return { ok: false, reason: "bad_signature" };
  }
  if (!good) return { ok: false, reason: "bad_signature" };
  try {
    const claims = JSON.parse(new TextDecoder().decode(payload));
    if (typeof claims.exp !== "number") return { ok: false, reason: "malformed_token" };
    return {
      ok: true,
      tier: claims.tier,
      exp: claims.exp,
      key_hash: claims.key_hash,
      period_end: typeof claims.period_end === "number" ? claims.period_end : null,
    };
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
     revoked        INTEGER NOT NULL DEFAULT 0,
     period_end     INTEGER,
     provider       TEXT,
     provider_event_id TEXT
   )`,
  "CREATE INDEX IF NOT EXISTS idx_licenses_email ON licenses (customer_email)",
  "CREATE INDEX IF NOT EXISTS idx_licenses_last_seen ON licenses (last_seen)",
];

// The entitlement columns were added after the live D1 already had the table,
// and CREATE TABLE IF NOT EXISTS does not add a column to an existing table.
// SQLite has no ADD COLUMN IF NOT EXISTS, so the column is added by name and a
// duplicate column is the expected outcome, not an error.
export const LICENCE_COLUMNS = [
  ["period_end", "INTEGER"],
  ["provider", "TEXT"],
  ["provider_event_id", "TEXT"],
];

export async function addMissingColumns(db, table, columns) {
  for (const [name, type] of columns) {
    try {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`).run();
    } catch (error) {
      if (!String(error.message || "").includes("duplicate column")) throw error;
    }
  }
}

let schemaReady = null;

export function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const statement of SCHEMA) await db.prepare(statement).run();
      await addMissingColumns(db, "licenses", LICENCE_COLUMNS);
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

/**
 * The signing key is a base64 PKCS8 Ed25519 private key (48 bytes) and the
 * verify key is the 32-byte public key in hex. Both are Pages secrets, so a
 * wrong value is a configuration error, not a request error.
 */
function keyError(env) {
  if (!env.LICENSE_SECRET) return "LICENSE_SECRET is not configured";
  try {
    if (b64ToBytes(env.LICENSE_SECRET).length !== 48) {
      return "LICENSE_SECRET is not an Ed25519 private key";
    }
  } catch {
    return "LICENSE_SECRET is not an Ed25519 private key";
  }
  if (!env.LICENSE_PUBKEY) return "LICENSE_PUBKEY is not configured";
  try {
    hexToBytes(env.LICENSE_PUBKEY);
  } catch {
    return "LICENSE_PUBKEY is not a 32-byte hex key";
  }
  return null;
}

export async function issue(request, env) {
  const denied = adminGuard(request, env.ADMIN_TOKEN);
  if (denied) return denied;
  if (!env.DB) return json({ error: "DB binding is not configured" }, 503);
  const badKey = keyError(env);
  if (badKey) return json({ error: badKey }, 503);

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
  // The paid period, in unix seconds. Absent means a perpetual licence.
  const periodEnd = body.period_end === undefined || body.period_end === null
    ? null
    : Math.floor(Number(body.period_end));
  if (periodEnd !== null && (!Number.isFinite(periodEnd) || periodEnd <= 0)) {
    return json({ error: "period_end must be a unix timestamp in seconds" }, 400);
  }
  const provider = body.provider ? String(body.provider) : null;
  const providerEventId = body.provider_event_id ? String(body.provider_event_id) : null;

  await env.DB.prepare(
    `INSERT INTO licenses (key_hash, tier, customer_email, install_id, issued_at, last_seen, revoked, period_end, provider, provider_event_id)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
  ).bind(await sha256(key), tier, email, installId, issuedAt, issuedAt, periodEnd, provider, providerEventId).run();

  return json({
    key,
    tier,
    period_end: periodEnd,
    signed_token: await signToken(
      { keyHash: await sha256(key), tier, expiresAt, periodEnd }, env.LICENSE_SECRET),
    expires_at: new Date(expiresAt).toISOString(),
  }, 201);
}

export async function validate(request, env) {
  if (!env.DB) return json({ valid: false, reason: "db_unavailable" }, 503);
  const badKey = keyError(env);
  if (badKey) return json({ valid: false, reason: badKey }, 503);

  const body = await readJson(request);
  if (!body) return json({ error: "invalid json" }, 400);
  const key = String(body.key ?? "");
  const installId = String(body.install_id ?? "");
  if (!key) return json({ valid: false, reason: "missing_key" }, 400);
  if (!installId) return json({ valid: false, reason: "missing_install_id" }, 400);

  await ensureSchema(env.DB);

  // narad holds the *token*, not the raw key (NARAD_LICENSE_KEY), so the row
  // is found through the token's key_hash claim. A caller that presents the
  // raw key instead gets the row by hashing it.
  const token = String(body.token ?? "");
  let keyHash;
  if (token) {
    const checked = await verifyToken(token, env.LICENSE_PUBKEY);
    if (!checked.ok) return json({ valid: false, reason: checked.reason }, 401);
    keyHash = checked.key_hash;
  } else {
    keyHash = await sha256(key);
  }

  const row = await env.DB.prepare(
    "SELECT key_hash, tier, install_id, last_seen, revoked, period_end FROM licenses WHERE key_hash = ?",
  ).bind(keyHash).first();
  if (!row) return json({ valid: false, reason: "unknown_key" }, 404);
  if (row.revoked) return json({ valid: false, tier: row.tier, reason: "revoked" }, 403);
  // First phone-home claims the install; a different install on the same key is
  // a shared key, which is the thing the licence exists to stop.
  if (row.install_id && row.install_id !== installId) {
    return json({ valid: false, tier: row.tier, reason: "install_mismatch" }, 409);
  }

  const now = Date.now();
  const graceUntil = now + TOKEN_TTL_DAYS * 86_400_000;
  await env.DB.prepare(
    "UPDATE licenses SET last_seen = ?, install_id = COALESCE(install_id, ?) WHERE key_hash = ?",
  ).bind(now, installId, row.key_hash).run();

  return json({
    valid: true,
    tier: row.tier,
    // The paid period, in unix seconds. null means a perpetual licence.
    period_end: typeof row.period_end === "number" ? row.period_end : null,
    signed_token: await signToken(
      { keyHash: row.key_hash, tier: row.tier, expiresAt: graceUntil, periodEnd: row.period_end ?? null },
      env.LICENSE_SECRET),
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

/**
 * Extend a licence's paid period — the renewal path (KAN-355).
 *
 * The customer keeps the key they already have: only the period moves, so the
 * next phone-home hands the daemon a token with the new end date. A period that
 * is not newer than the stored one is not an extension — that is how the first
 * charge arriving after the activation is recognised as the same payment.
 */
export async function extend(request, env) {
  const denied = adminGuard(request, env.ADMIN_TOKEN);
  if (denied) return denied;
  if (!env.DB) return json({ error: "DB binding is not configured" }, 503);

  const body = await readJson(request);
  if (!body) return json({ error: "invalid json" }, 400);
  const email = String(body.customer_email ?? "").trim().toLowerCase();
  if (!email.includes("@")) return json({ error: "customer_email is required" }, 400);
  const periodEnd = Math.floor(Number(body.period_end));
  if (!Number.isFinite(periodEnd) || periodEnd <= 0) {
    return json({ error: "period_end must be a unix timestamp in seconds" }, 400);
  }
  const tier = String(body.tier ?? "").trim().toLowerCase();

  await ensureSchema(env.DB);
  const row = tier
    ? await env.DB.prepare(
      `SELECT key_hash, tier, period_end FROM licenses
        WHERE customer_email = ? AND tier = ? AND revoked = 0
        ORDER BY issued_at DESC LIMIT 1`,
    ).bind(email, tier).first()
    : await env.DB.prepare(
      `SELECT key_hash, tier, period_end FROM licenses
        WHERE customer_email = ? AND revoked = 0
        ORDER BY issued_at DESC LIMIT 1`,
    ).bind(email).first();
  if (!row) return json({ extended: false, reason: "no_matching_licence" }, 404);

  const current = typeof row.period_end === "number" ? row.period_end : 0;
  if (periodEnd <= current) {
    return json({ extended: false, reason: "not_newer", tier: row.tier, period_end: current });
  }

  await env.DB.prepare(
    `UPDATE licenses
        SET period_end = ?, provider = COALESCE(?, provider),
            provider_event_id = COALESCE(?, provider_event_id), last_seen = ?
      WHERE key_hash = ?`,
  ).bind(
    periodEnd,
    body.provider ? String(body.provider) : null,
    body.provider_event_id ? String(body.provider_event_id) : null,
    Date.now(),
    row.key_hash,
  ).run();

  return json({ extended: true, tier: row.tier, period_end: periodEnd });
}

/**
 * Revoke every licence a customer holds — the cancellation path. A refund or
 * a cancellation ends the entitlement without anybody hand-editing a row.
 */
export async function revokeByEmail(request, env) {
  const denied = adminGuard(request, env.ADMIN_TOKEN);
  if (denied) return denied;
  if (!env.DB) return json({ error: "DB binding is not configured" }, 503);

  const body = await readJson(request);
  if (!body) return json({ error: "invalid json" }, 400);
  const email = String(body.customer_email ?? "").trim().toLowerCase();
  if (!email.includes("@")) return json({ error: "customer_email is required" }, 400);

  await ensureSchema(env.DB);
  const result = await env.DB.prepare(
    "UPDATE licenses SET revoked = 1 WHERE customer_email = ? AND revoked = 0",
  ).bind(email).run();
  return json({ revoked: true, count: result.meta?.changes ?? 0 });
}

/**
 * The licence a customer holds at a tier, if any — the read the provisioner
 * needs to tell a first delivery from a renewal.
 */
export async function findLicence(env, email, tier) {
  if (!env.DB) return null;
  const address = String(email ?? "").trim().toLowerCase();
  if (!address.includes("@")) return null;
  await ensureSchema(env.DB);
  const name = String(tier ?? "").trim().toLowerCase();
  const row = name
    ? await env.DB.prepare(
      `SELECT key_hash, tier, period_end, revoked FROM licenses
        WHERE customer_email = ? AND tier = ? ORDER BY issued_at DESC LIMIT 1`,
    ).bind(address, name).first()
    : await env.DB.prepare(
      `SELECT key_hash, tier, period_end, revoked FROM licenses
        WHERE customer_email = ? ORDER BY issued_at DESC LIMIT 1`,
    ).bind(address).first();
  if (!row) return null;
  return { ...row, revoked: Boolean(row.revoked) };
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

export { TOKEN_TTL_DAYS, PHONE_HOME_DAYS, GRACE_DAYS, TIERS, PREFIX };
