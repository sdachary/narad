/**
 * POST /api/license/revoke — admin only (X-Admin-Token).
 * Body: {key} — sets revoked=1, so the next validate answers 403.
 */
import { revoke } from '../../_lib/license.js';

export function onRequestPost({ request, env }) {
  return revoke(request, env);
}
