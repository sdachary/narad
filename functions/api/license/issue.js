/**
 * POST /api/license/issue — admin only (X-Admin-Token).
 * Body: {tier, customer_email, install_id?}
 * Returns the licence key once, a locally-verifiable signed token and its expiry.
 */
import { issue } from '../../_lib/license.js';

export function onRequestPost({ request, env }) {
  return issue(request, env);
}
