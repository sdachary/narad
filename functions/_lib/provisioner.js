/**
 * Customer provisioning (KAN-277): a signed purchase webhook that issues a
 * licence, creates the customer's private repo with the tier bundle, and sends
 * one onboarding email — idempotent on order_id.
 *
 * Cost: nothing here calls a paid API. The licence comes from the existing
 * licence core in this same Pages project, the repo from the GitHub API, the
 * email from Resend.
 *
 * Safety rules baked in:
 *  - the webhook signature is verified before anything else happens;
 *  - the licence key is never written to the database (only its SHA-256);
 *  - PURCHASE_DRY_RUN=1 logs every action and creates nothing;
 *  - secrets are read from the environment and never echoed back.
 *
 * The bundle is copied from one tarball of the source repo (one subrequest)
 * into one Git tree per top-level directory, because a Pages Function gets 50
 * subrequests on the free plan and a 121-file bundle cannot be copied file by
 * file.
 */

import {
  issue as issueLicence, revoke as revokeLicence, extend as extendLicence,
  revokeByEmail as revokeLicenceByEmail, findLicence, addMissingColumns,
} from "./license.js";
import { CUSTOMER_DOCS, TIER_MANIFEST, inTier, manifestMarkdown } from "./tiers.js";
import { GRANT, IGNORE, REVOKE, hmacHex, parsePlans, parseRazorpayEvent, sameBytes } from "./razorpay.js";

export { sameBytes };

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS purchase_orders (
     order_id         TEXT PRIMARY KEY,
     tier             TEXT NOT NULL CHECK (tier IN ('starter', 'pro', 'enterprise')),
     customer_email   TEXT NOT NULL,
     customer_name    TEXT,
     repo             TEXT,
     licence_key_hash TEXT,
     email_sent_at    INTEGER,
     status           TEXT NOT NULL DEFAULT 'pending',
     created_at       INTEGER NOT NULL,
     provider         TEXT,
     provider_event_id TEXT,
     period_end       INTEGER
   )`,
  "CREATE INDEX IF NOT EXISTS idx_purchase_orders_email ON purchase_orders (customer_email)",
];

// The provider columns were added after the live D1 already had the table, so
// an existing database is upgraded rather than created.
export const PURCHASE_ORDER_COLUMNS = [
  ["provider", "TEXT"],
  ["provider_event_id", "TEXT"],
  ["period_end", "INTEGER"],
];

let schemaReady = null;

export function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const statement of SCHEMA) await db.prepare(statement).run();
      await addMissingColumns(db, "purchase_orders", PURCHASE_ORDER_COLUMNS);
    })().catch((error) => {
      schemaReady = null; // retry on the next request rather than caching a failure
      throw error;
    });
  }
  return schemaReady;
}

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// ---------------------------------------------------------------- signature

/**
 * HMAC-SHA256 hex over the raw body. Razorpay sends it in X-Razorpay-Signature;
 * the header the old LemonSqueezy path used is still accepted, so an operator
 * with a stale webhook URL does not silently stop working.
 */
export async function verifySignature(rawBody, signature, secret) {
  if (!secret) return { ok: false, reason: "PURCHASE_WEBHOOK_SECRET is not configured" };
  if (!signature) return { ok: false, reason: "missing signature header" };
  const expected = await hmacHex(secret, rawBody);
  return sameBytes(expected, String(signature).trim().toLowerCase())
    ? { ok: true }
    : { ok: false, reason: "signature mismatch" };
}

// ---------------------------------------------------------------- order

/** `<customer-slug>-narad`, the repo name the customer sees. */
export function repoName(order) {
  const base = (order.name || order.email.split("@")[0] || "customer")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "customer";
  return `${base}-narad`;
}

const shortHash = async (text) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].slice(0, 3).map((b) => b.toString(16).padStart(2, "0")).join("");
};

const sha256Hex = async (text) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

// ---------------------------------------------------------------- git bundle

const decoder = new TextDecoder("utf-8", { fatal: true });

/** True when the bytes are valid UTF-8 — i.e. the tree API can inline them. */
function isText(bytes) {
  try {
    decoder.decode(bytes);
    return true;
  } catch {
    return false;
  }
}

const toBase64 = (bytes) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

/**
 * Parse a tar archive into `path -> bytes`. GitHub's tarballs are ustar with a
 * single root directory (`narad-main/`), which is stripped: the bundle paths
 * are repo-relative.
 */
export function parseTar(bytes) {
  const files = new Map();
  const text = new TextDecoder();
  let offset = 0;
  let longName = null;
  while (offset + 512 <= bytes.length) {
    const name = text.decode(bytes.subarray(offset, offset + 100)).replace(/\0.*$/, "");
    if (!name) break;
    const size = parseInt(
      text.decode(bytes.subarray(offset + 124, offset + 136)).replace(/\0.*$/, "").trim() || "0", 8,
    ) || 0;
    const type = String.fromCharCode(bytes[offset + 156]);
    const prefix = text.decode(bytes.subarray(offset + 345, offset + 500)).replace(/\0.*$/, "");
    const start = offset + 512;
    if (type === "L") {
      longName = text.decode(bytes.subarray(start, start + size)).replace(/\0.*$/, "");
    } else if (type === "0" || type === "\0") {
      const path = longName || (prefix ? `${prefix}/${name}` : name);
      files.set(path, bytes.subarray(start, start + size));
      longName = null;
    } else {
      longName = null;
    }
    offset = start + Math.ceil(size / 512) * 512;
  }
  // Strip the archive root: every path becomes repo-relative.
  const relative = new Map();
  for (const [path, content] of files) {
    const slash = path.indexOf("/");
    if (slash < 0) continue;
    relative.set(path.slice(slash + 1), content);
  }
  return relative;
}

/** The source repo's tree, as one tarball fetch. */
async function fetchSourceTree(fetchImpl, token, owner, repo, ref) {
  const url = `https://codeload.github.com/${owner}/${repo}/tar.gz/refs/heads/${encodeURIComponent(ref)}`;
  const response = await fetchImpl(url, {
    headers: { authorization: `Bearer ${token}`, "user-agent": "narad-provisioner" },
  });
  if (!response.ok) throw new Error(`source tarball responded ${response.status}`);
  const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
  return parseTar(new Uint8Array(await new Response(stream).arrayBuffer()));
}

/**
 * The bundle: every tier file plus the docs, the licence and the generated
 * delivery files. `source` is a repo path; `content` is for generated files.
 */
export function planBundle(tier, tree, generated) {
  const entries = [];
  for (const [path, content] of tree) {
    if (inTier(path, tier)) entries.push({ dest: path, content });
  }
  for (const [source, dest] of Object.entries(CUSTOMER_DOCS)) {
    const content = tree.get(source);
    if (content) entries.push({ dest, content });
  }
  const licence = tree.get("LICENSE");
  if (licence) entries.push({ dest: "LICENSE", content: licence });
  for (const entry of generated) entries.push(entry);
  entries.sort((a, b) => (a.dest < b.dest ? -1 : 1));
  return entries;
}

// ---------------------------------------------------------------- clients

function github(token, fetchImpl) {
  return async function api(method, path, body) {
    const response = await fetchImpl(`https://api.github.com${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "content-type": "application/json",
        "user-agent": "narad-provisioner",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text.slice(0, 200) }; }
    if (!response.ok) {
      const error = new Error(`github ${method} ${path}: ${response.status}`);
      error.status = response.status;
      error.detail = data.message || "";
      throw error;
    }
    return data;
  };
}

/**
 * One tree per top-level directory, then the root tree that points at them.
 *
 * `preserve` carries the blobs that are already in the repo and are not part
 * of the bundle. A git tree is the whole tree, not a patch, so a re-delivery
 * that did not carry them would delete whatever the customer added to their
 * own repo.
 */
async function seedRepo(api, owner, repo, entries, preserve = []) {
  const groups = new Map();
  const rootFiles = [];
  for (const entry of entries) {
    const slash = entry.dest.indexOf("/");
    if (slash < 0) {
      rootFiles.push(entry);
      continue;
    }
    const group = entry.dest.slice(0, slash);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ ...entry, dest: entry.dest.slice(slash + 1) });
  }

  const ours = new Set(entries.map((entry) => entry.dest));
  for (const blob of preserve) {
    if (!blob?.path || ours.has(blob.path)) continue;
    const slash = blob.path.indexOf("/");
    if (slash < 0) {
      rootFiles.push({ dest: blob.path, mode: blob.mode, type: "blob", sha: blob.sha });
      continue;
    }
    const group = blob.path.slice(0, slash);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({
      dest: blob.path.slice(slash + 1), mode: blob.mode, type: "blob", sha: blob.sha,
    });
  }

  const treeEntries = async (list) => {
    const out = [];
    for (const entry of list) {
      if (entry.sha) {
        out.push({ path: entry.dest, mode: entry.mode || "100644", type: "blob", sha: entry.sha });
      } else if (isText(entry.content)) {
        out.push({
          path: entry.dest, mode: "100644", type: "blob",
          content: new TextDecoder().decode(entry.content),
        });
      } else {
        const blob = await api("POST", `/repos/${owner}/${repo}/git/blobs`, {
          content: toBase64(entry.content), encoding: "base64",
        });
        out.push({ path: entry.dest, mode: "100644", type: "blob", sha: blob.sha });
      }
    }
    return out;
  };

  const root = [];
  for (const [group, list] of groups) {
    const tree = await api("POST", `/repos/${owner}/${repo}/git/trees`, { tree: await treeEntries(list) });
    root.push({ path: group, mode: "040000", type: "tree", sha: tree.sha });
  }
  root.push(...(await treeEntries(rootFiles)));
  const rootTree = await api("POST", `/repos/${owner}/${repo}/git/trees`, { tree: root });
  return rootTree.sha;
}

/** The blobs already in the customer's repo, so a re-delivery can keep them. */
async function existingBlobs(api, owner, name, branch) {
  const ref = await api("GET", `/repos/${owner}/${name}/git/ref/heads/${branch}`);
  const commit = await api("GET", `/repos/${owner}/${name}/git/commits/${ref.object.sha}`);
  const tree = await api("GET", `/repos/${owner}/${name}/git/trees/${commit.tree.sha}?recursive=1`);
  return (tree.tree ?? []).filter((entry) => entry.type === "blob");
}

// ---------------------------------------------------------------- email

/**
 * The licence file the customer keeps in their repo. It holds the key itself,
 * so it is written once: a renewal cannot rewrite it, because the server
 * stores only the hash of the key.
 */
function licenceFile(order, licence) {
  return [
    "Narad licence",
    "=============",
    "",
    `Tier:    ${order.tier}`,
    `Order:   ${order.orderId}`,
    "",
    "Licence key (the secret itself):",
    licence.key,
    "",
    "Signed token — this is what NARAD_LICENSE_KEY must contain:",
    licence.signed_token,
    "",
    "The token is verified locally with the public key, so the daemon needs no",
    "network to know whether it is licensed. It is refreshed by the monthly",
    "phone-home. Keep this file out of shared repositories: it is your licence.",
    "",
  ].join("\n");
}

function readme(order, tier, renewal) {
  const lines = [
    `# ${tier.title} — Narad`,
    "",
    `Your Narad ${tier.title} bundle (₹${tier.price_inr.toLocaleString("en-IN")} / $${tier.price_usd} per year).`,
    "",
    "1. Read `SETUP.md` — it takes a fresh machine to a working publish.",
    "2. Put the token from `LICENSE_KEY.txt` into `NARAD_LICENSE_KEY`.",
    "3. `MANIFEST.md` lists exactly what is in here.",
    "",
  ];
  if (renewal) {
    lines.push(
      "This repo was refreshed when your licence renewed. Anything you added to",
      "it was left alone, and your licence key has not changed.",
      "",
    );
  }
  lines.push("Questions: reply to your onboarding email.", "");
  return lines.join("\n");
}

async function sendOnboarding(fetchImpl, env, order, repo, tier, renewal = false) {
  if (!env.RESEND_API_KEY) return { sent: false, reason: "RESEND_API_KEY is not configured" };
  const from = env.RESEND_FROM_EMAIL || "Narad <onboarding@vayalabs.in>";
  const title = TIER_MANIFEST[tier].title;
  const subject = renewal
    ? `Your Narad ${title} licence has been renewed`
    : `Your Narad ${title} bundle is ready`;
  const text = renewal ? [
    `Hi${order.name ? ` ${order.name}` : ""},`,
    "",
    `Your Narad ${title} licence has been renewed. Your repo has the current bundle:`,
    "",
    `  ${repo}`,
    "",
    "Your licence key has not changed — the same one is still in LICENSE_KEY.txt.",
    "Your repo keeps anything you added to it.",
    "",
    `Order: ${order.orderId}`,
  ].join("\n") : [
    `Hi${order.name ? ` ${order.name}` : ""},`,
    "",
    `Your Narad ${title} licence is active and your private repo is ready:`,
    "",
    `  ${repo}`,
    "",
    "The licence key and token are in LICENSE_KEY.txt at the root of that repo.",
    "Start with SETUP.md — it takes a fresh machine to a working publish.",
    "",
    "The repo is private and currently under our account: reply with your GitHub",
    "username and we will add you to it.",
    "",
    `Order: ${order.orderId}`,
  ].join("\n");
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [order.email], subject, text }),
  });
  if (!response.ok) {
    // Resend explains the refusal in the body ("Invalid `to` field", a domain
    // that is not verified, a rate limit). The message is logged so the owner
    // can see why the mail did not go out; it never contains the API key.
    let detail = "";
    try {
      const body = await response.json();
      if (body && typeof body.message === "string") detail = body.message;
    } catch { /* a body that is not JSON is not worth reporting */ }
    const reason = `resend responded ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`;
    return { sent: false, reason };
  }
  return { sent: true };
}

// ---------------------------------------------------------------- handler

const isDryRun = (env) => ["1", "true", "yes"].includes(String(env.PURCHASE_DRY_RUN || "").trim().toLowerCase());

/** A call to the licence core in this same Pages project. */
const adminRequest = (path, body, env) => new Request(`https://internal${path}`, {
  method: "POST",
  headers: { "content-type": "application/json", "X-Admin-Token": env.ADMIN_TOKEN },
  body: JSON.stringify(body),
});

export async function purchase(request, env, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const now = deps.now || (() => Math.floor(Date.now() / 1000));
  const log = deps.log || ((entry) => console.log(JSON.stringify(entry)));

  const raw = await request.text();
  const signature = request.headers.get("x-razorpay-signature")
    || request.headers.get("x-signature")
    || request.headers.get("x-signature-sha256");
  const check = await verifySignature(raw, signature, env.PURCHASE_WEBHOOK_SECRET);
  if (!check.ok) return json({ error: "unauthorized", reason: check.reason }, 401);

  const eventId = String(request.headers.get("x-razorpay-event-id") || "").trim();
  const parsed = parseRazorpayEvent(raw, parsePlans(env.RAZORPAY_PLANS));
  if (!parsed.ok) return json({ error: parsed.reason }, 400);
  if (parsed.action === IGNORE) {
    // An event we do not act on is a 200, not a 4xx: Razorpay retries a
    // failing webhook for hours, and an unknown event is not a failure.
    log({ event: "purchase_ignored", razorpay_event: parsed.event, event_id: eventId });
    return json({ ok: true, ignored: true });
  }
  const order = parsed.order;

  if (!env.DB) return json({ error: "DB binding is missing" }, 503);
  await ensureSchema(env.DB);

  if (parsed.action === REVOKE) {
    if (!env.ADMIN_TOKEN) return json({ error: "ADMIN_TOKEN is not configured" }, 503);
    const response = await revokeLicenceByEmail(
      adminRequest("/api/license/revoke-by-email", { customer_email: order.email }, env), env);
    const body = await response.json().catch(() => ({}));
    log({
      event: "purchase_revoked", email: order.email,
      razorpay_event: parsed.event, revoked: body.count ?? 0,
    });
    return json({ ok: true, revoked: body.count ?? 0 });
  }

  const existing = await env.DB.prepare(
    "SELECT order_id, tier, repo, email_sent_at, status, created_at FROM purchase_orders WHERE order_id = ?",
  ).bind(order.orderId).first();

  if (existing && existing.status === "done") {
    // Replay of a completed order: no second repo, no second licence. The one
    // thing a replay may still finish is the email, if the first attempt lost it.
    let emailSent = Boolean(existing.email_sent_at);
    let emailError = null;
    if (!emailSent && env.RESEND_API_KEY) {
      const email = await sendOnboarding(fetchImpl, env, order, existing.repo, existing.tier);
      emailSent = email.sent;
      emailError = email.reason || null;
      if (emailSent) {
        await env.DB.prepare("UPDATE purchase_orders SET email_sent_at = ? WHERE order_id = ?")
          .bind(now(), order.orderId).run();
      }
    }
    log({
      event: "purchase_replayed", order_id: order.orderId, repo: existing.repo,
      email_sent: emailSent, email_error: emailError,
    });
    return json({
      ok: true, replayed: true, order_id: existing.order_id, tier: existing.tier,
      repo: existing.repo, email_sent: emailSent,
      licence: "already issued (the key is in the repo, and only there)",
    });
  }

  if (existing && existing.status === "pending") {
    // A claim younger than ten minutes is a request in flight; an older one is
    // a request that died, and a retry should be allowed to take it over.
    if (now() - Number(existing.created_at || 0) < 600) {
      return json({ ok: true, status: "in_progress", order_id: order.orderId }, 202);
    }
    await env.DB.prepare("DELETE FROM purchase_orders WHERE order_id = ?").bind(order.orderId).run();
  }

  const tier = TIER_MANIFEST[order.tier];
  const periodEnd = order.periodEnd || (now() + (tier.period_days || 365) * 86_400);

  // A licence the customer already holds at this tier makes this a renewal; a
  // period that is not newer than the one they hold means this is the same
  // payment arriving twice, not a renewal.
  const held = await findLicence(env, order.email, order.tier);
  const hasLicence = Boolean(held && !held.revoked);
  const renewal = hasLicence && periodEnd > Number(held.period_end || 0);
  const current = hasLicence && !renewal;

  const plan = {
    order_id: order.orderId, tier: order.tier, email: order.email,
    repo: repoName(order), period_end: periodEnd,
    renewal, issue_licence: !hasLicence, extend_licence: renewal,
    create_repo: !renewal, send_email: true,
  };

  if (isDryRun(env)) {
    log({ event: "purchase_dry_run", plan });
    return json({ ok: true, dry_run: true, plan });
  }

  if (current) {
    // The period is already what the provider says it is. Record the order so
    // a replay is a no-op, and change nothing else.
    await env.DB.prepare(
      `INSERT INTO purchase_orders (order_id, tier, customer_email, customer_name, status, created_at, provider, provider_event_id, period_end)
       VALUES (?, ?, ?, ?, 'done', ?, ?, ?, ?)`,
    ).bind(
      order.orderId, order.tier, order.email, order.name || null, now(),
      "razorpay", eventId || null, periodEnd,
    ).run();
    log({ event: "purchase_current", order_id: order.orderId, period_end: periodEnd });
    return json({
      ok: true, order_id: order.orderId, tier: order.tier,
      already_current: true, period_end: periodEnd,
    });
  }

  // Claim the order before doing anything: the primary key is what makes a
  // duplicate delivery a no-op rather than a second repo.
  try {
    await env.DB.prepare(
      `INSERT INTO purchase_orders (order_id, tier, customer_email, customer_name, status, created_at, provider, provider_event_id, period_end)
       VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
    ).bind(
      order.orderId, order.tier, order.email, order.name || null, now(),
      "razorpay", eventId || null, periodEnd,
    ).run();
  } catch (error) {
    if (String(error.message || "").includes("UNIQUE")) {
      return json({ ok: true, status: "in_progress", order_id: order.orderId }, 202);
    }
    throw error;
  }

  if (!env.ADMIN_TOKEN) return json({ error: "ADMIN_TOKEN is not configured" }, 503);
  if (!env.GITHUB_TOKEN) return json({ error: "GITHUB_TOKEN is not configured" }, 503);

  let licence = null;
  let repo = null;
  try {
    // 1. the entitlement: a licence the first time, an extended period after.
    // A customer without a licence gets nothing else.
    if (renewal) {
      const response = await extendLicence(
        adminRequest("/api/license/extend", {
          customer_email: order.email, tier: order.tier, period_end: periodEnd,
          provider: "razorpay", provider_event_id: eventId || null,
        }, env),
        env,
      );
      if (!response.ok) {
        await env.DB.prepare("DELETE FROM purchase_orders WHERE order_id = ?").bind(order.orderId).run();
        return json({ error: `licence server responded ${response.status}` }, 502);
      }
    } else {
      const licenceResponse = await issueLicence(
        adminRequest("/api/license/issue", {
          tier: order.tier, customer_email: order.email, period_end: periodEnd,
          provider: "razorpay", provider_event_id: eventId || null,
        }, env),
        env,
      );
      if (!licenceResponse.ok) {
        await env.DB.prepare("DELETE FROM purchase_orders WHERE order_id = ?").bind(order.orderId).run();
        return json({ error: `licence server responded ${licenceResponse.status}` }, 502);
      }
      licence = await licenceResponse.json();
      if (!licence?.key) throw new Error("licence server returned no key");
    }

    // 2. the bundle, straight out of the source repo.
    const api = github(env.GITHUB_TOKEN, fetchImpl);
    const [sourceOwner, sourceRepo] = String(env.SOURCE_REPOSITORY || "sdachary/narad").split("/");
    const sourceRef = env.SOURCE_REF || "main";
    const tree = await fetchSourceTree(fetchImpl, env.GITHUB_TOKEN, sourceOwner, sourceRepo, sourceRef);

    const generated = [];
    // The key is only known on the first delivery — the server stores only its
    // hash — so a renewal leaves the customer's LICENSE_KEY.txt alone.
    if (licence?.key) {
      generated.push({
        dest: "LICENSE_KEY.txt",
        content: new TextEncoder().encode(licenceFile(order, licence)),
      });
    }
    generated.push({
      dest: "README.md",
      content: new TextEncoder().encode(readme(order, tier, renewal)),
    });
    const entries = planBundle(order.tier, tree, generated);
    const shipped = [...entries.map((entry) => entry.dest), "MANIFEST.md"].sort();
    entries.push({
      dest: "MANIFEST.md",
      content: new TextEncoder().encode(manifestMarkdown(order.tier, shipped)),
    });

    // 3. the repo: create it the first time, re-deliver into it on a renewal.
    const me = await api("GET", "/user");
    const owner = env.GITHUB_OWNER || me.login;
    const prior = await env.DB.prepare(
      `SELECT repo FROM purchase_orders
        WHERE customer_email = ? AND tier = ? AND repo IS NOT NULL
        ORDER BY created_at DESC LIMIT 1`,
    ).bind(order.email, order.tier).first();

    let name;
    let branch;
    let preserve = [];
    if (renewal && prior?.repo) {
      name = String(prior.repo).split("/")[1];
      branch = "main";
      const ref = await api("GET", `/repos/${owner}/${name}/git/ref/heads/${branch}`).catch(() => null);
      if (ref) {
        branch = String(ref.object.ref || "").split("/").pop() || "main";
        preserve = await existingBlobs(api, owner, name, branch);
      }
    } else {
      name = repoName(order);
      const taken = await api("GET", `/repos/${owner}/${name}`).catch((error) => {
        if (error.status === 404) return null;
        throw error;
      });
      if (taken) name = `${name}-${await shortHash(order.orderId)}`;
      const created = await api("POST", "/user/repos", {
        name, private: true, auto_init: true,
        description: `Narad ${tier.title} — ${order.email}`,
      });
      branch = created.default_branch || "main";
    }

    const head = await api("GET", `/repos/${owner}/${name}/git/ref/heads/${branch}`);
    const treeSha = await seedRepo(api, owner, name, entries, preserve);
    const commit = await api("POST", `/repos/${owner}/${name}/git/commits`, {
      message: renewal
        ? `Renew the Narad ${tier.title} bundle`
        : `Ship the Narad ${tier.title} bundle`,
      tree: treeSha,
      parents: [head.object.sha],
    });
    await api("PATCH", `/repos/${owner}/${name}/git/refs/heads/${branch}`, {
      sha: commit.sha, force: false,
    });

    repo = `${owner}/${name}`;
    await env.DB.prepare(
      `UPDATE purchase_orders
         SET repo = ?, licence_key_hash = COALESCE(?, licence_key_hash), status = 'done', period_end = ?
       WHERE order_id = ?`,
    ).bind(repo, licence?.key ? await sha256Hex(licence.key) : null, periodEnd, order.orderId).run();

    // 4. one email: the onboarding one the first time, a renewal note after.
    const email = await sendOnboarding(fetchImpl, env, order, repo, order.tier, renewal);
    if (email.sent) {
      await env.DB.prepare("UPDATE purchase_orders SET email_sent_at = ? WHERE order_id = ?")
        .bind(now(), order.orderId).run();
    }

    log({
      event: renewal ? "purchase_renewed" : "purchase_provisioned",
      order_id: order.orderId, repo, renewal, period_end: periodEnd,
      files_seeded: entries.length, email_sent: email.sent,
      email_error: email.reason || null,
    });
    if (!email.sent) {
      // The bundle is delivered; only the email is missing. A 502 makes the
      // provider redeliver, and the replay path sends the email without
      // touching the repo or the licence.
      return json({
        error: "onboarding email failed", reason: email.reason || null,
        order_id: order.orderId, repo, email_sent: false,
      }, 502);
    }
    return json({
      ok: true, order_id: order.orderId, tier: order.tier, repo,
      files_seeded: entries.length, email_sent: true,
      licence_issued: !renewal, licence_extended: renewal, period_end: periodEnd,
    });
  } catch (error) {
    // Nothing half-delivered: a repo that exists is kept (the order is marked
    // done, so a redelivery finishes the email instead of making a second
    // repo), and a licence issued for a bundle that never arrived is revoked.
    if (repo) {
      await env.DB.prepare(
        "UPDATE purchase_orders SET status = 'done' WHERE order_id = ?",
      ).bind(order.orderId).run();
    } else {
      await env.DB.prepare("DELETE FROM purchase_orders WHERE order_id = ?").bind(order.orderId).run();
      if (licence?.key && env.ADMIN_TOKEN) {
        await revokeLicence(
          adminRequest("/api/license/revoke", { key: licence.key }, env),
          env,
        ).catch(() => {});
      }
    }
    log({
      event: "purchase_failed", order_id: order.orderId,
      error: String(error.message || error), stack: String(error.stack || ""),
    });
    return json({ error: "provisioning failed" }, 500);
  }
}
