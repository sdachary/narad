/**
 * Narad API client — typed SSE events + REST helpers.
 * All paths are same-origin; Cloudflare Pages Functions proxy /api/* to the daemon.
 */

const EVENT_TYPES = [
  'state', 'run_started', 'run_finished', 'run_step', 'ci_update', 'check_watch',
  'needs_you', 'freeze', 'revert', 'deploy', 'health', 'log', 'error',
  'run_spawned', 'run_advanced', 'run_completed', 'check_watch_update',
  'dryrun_mark', 'station_counts', 'totals_update',
];

async function request(method, path, body) {
  const opts = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try { detail = (await res.json()).detail || detail; } catch { /* non-JSON */ }
    throw new Error(detail);
  }
  return res.status === 204 ? null : res.json();
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),

  /** Open a live typed event stream. Returns the EventSource (call .close()). */
  stream({ types = EVENT_TYPES, lastSeq = 0, onEvent, onStatus } = {}) {
    const q = new URLSearchParams();
    if (lastSeq) q.set('last_seq', String(lastSeq));
    if (types.length && types.length < EVENT_TYPES.length) q.set('types', types.join(','));
    const es = new EventSource(`/api/stream?${q}`, { withCredentials: true });
    es.onopen = () => onStatus?.('live');
    es.onerror = () => onStatus?.('reconnecting');
    let maxSeq = lastSeq;
    for (const type of EVENT_TYPES) {
      es.addEventListener(type, (e) => {
        try {
          const event = JSON.parse(e.data);
          if (typeof event.sequence === 'number') maxSeq = Math.max(maxSeq, event.sequence);
          onEvent?.(event);
        } catch { /* ignore malformed */ }
      });
    }
    es.getLastSeq = () => maxSeq;
    return es;
  },

  /** Request a single-use step-up nonce for freeze / liftfreeze / revert. */
  nonce: () => request('GET', '/api/actions/nonce'),

  /** Run a destructive action with explicit CONFIRM + fresh nonce. */
  async action(name, { nonce, confirm, repo, sha } = {}) {
    if (confirm !== 'CONFIRM') throw new Error('type CONFIRM to proceed');
    const body = { confirm, nonce };
    if (repo) body.repo = repo;
    if (sha) body.sha = sha;
    return request('POST', `/api/actions/${name}`, body);
  },
};

export { EVENT_TYPES };
