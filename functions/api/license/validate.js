/**
 * POST /api/license/validate — the monthly phone-home.
 * Body: {key, install_id, token?}
 * Records last_seen, claims the install, returns a fresh token and grace_until.
 */
import { validate } from '../../_lib/license.js';

export function onRequestPost({ request, env }) {
  return validate(request, env);
}
