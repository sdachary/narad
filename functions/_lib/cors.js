/**
 * The CORS policy for the public payment API (KAN-348).
 *
 * The pricing page lives on vayalabs.in and calls these endpoints from the
 * browser, so they need CORS headers. They are the only endpoints with a
 * strict allow-list: a wildcard would let any site start a checkout against
 * our Razorpay account.
 *
 * A request with no Origin header is a server-side call (the daemon, a test,
 * curl) and is not a browser, so it is allowed.
 */

export const ALLOWED_ORIGINS = ["https://vayalabs.in", "https://www.vayalabs.in"];

export function originAllowed(origin) {
  if (!origin) return true;
  return ALLOWED_ORIGINS.includes(String(origin).trim().replace(/\/$/, ""));
}

/** The CORS headers for a response. An allowed origin is echoed, not wildcarded. */
export function corsHeaders(origin) {
  const headers = {
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "600",
    "vary": "origin",
  };
  if (origin) headers["access-control-allow-origin"] = origin;
  return headers;
}

/** A JSON response with the CORS policy on it. */
export function jsonWithCors(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...corsHeaders(origin),
    },
  });
}

/** The refusal for a browser we do not serve. */
export function forbiddenOrigin(origin) {
  return jsonWithCors({ error: "origin_not_allowed" }, 403, originAllowed(origin) ? origin : null);
}
