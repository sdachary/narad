/**
 * GET /api/license/health — liveness plus a real D1 query.
 */
import { health } from '../../_lib/license.js';

export function onRequestGet({ env }) {
  return health(env);
}
