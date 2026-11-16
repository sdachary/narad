/**
 * Collider (live) — replaces simulated runs with the daemon's typed SSE stream.
 * Shows station counts, run list + detail, event log, dry-run marks, repo filter,
 * alert overlay and historical replay.
 */
import { api } from '../utils/api.js';

const STATIONS = ['POLL', 'PICK', 'EXECUTE', 'VERIFY', 'APPROVE', 'PUSH'];

export class Collider {
  constructor(options = {}) {
    this.container = options.container;
    this.onNotice = options.onNotice || (() => {});
    this.state = {
      runs: [], events: [], dryruns: [], stations: [0, 0, 0, 0, 0, 0],
      totals: { pushed: 0, failed: 0 }, needsYou: [], frozen: false,
    };
    this.repoFilter = '';
    this.replayIndex = -1; // -1 = live
    this.stream = null;
  }

  async initialize() {
    if (!this.container) throw new Error('Container element required');
    this.render();
    await this.loadSnapshot();
    this.stream = api.stream({ onEvent: (e) => this.onEvent(e), onStatus: (s) => this.onStatus(s) });
    return this;
  }

  async loadSnapshot() {
    try {
      const snap = await api.get('/api/collider/state');
      this.state.runs = snap.runs || [];
      this.state.events = snap.events || [];
      this.state.stations = snap.station_counts || this.state.stations;
      this.state.totals = snap.totals || this.state.totals;
      this.state.needsYou = snap.needs_you || [];
      this.state.frozen = !!snap.frozen;
      this.renderAll();
    } catch (err) {
      this.onNotice('Collider load failed', err.message, 'error');
    }
  }

  onStatus(status) {
    const el = this.container.querySelector('#col-connection');
    if (!el) return;
    el.textContent = status === 'live' ? '● live' : '○ reconnecting';
    el.className = `col-conn ${status === 'live' ? 'live' : 'down'}`;
  }

  onEvent(event) {
    const p = event.payload || {};
    switch (event.type) {
      case 'state':
        this.state.runs = p.runs || this.state.runs;
        this.state.events = p.events || this.state.events;
        this.state.needsYou = p.needs_you || this.state.needsYou;
        this.state.frozen = !!p.frozen;
        break;
      case 'run_spawned':
      case 'run_started':
        this.state.runs.unshift({ ...p.run, status: 'running', id: p.run?.id ?? p.run_id, app_name: p.run?.app_name || p.app_name });
        break;
      case 'run_advanced': {
        const run = this.state.runs.find((r) => r.id === (p.runId ?? p.run_id));
        if (run) { run.station = p.station; run.state = p.state; }
        break;
      }
      case 'run_completed':
      case 'run_finished': {
        const run = this.state.runs.find((r) => r.id === (p.runId ?? p.run_id));
        if (run) { run.status = 'finished'; run.outcome = p.outcome; }
        this.state.totals[p.outcome === 'ok' ? 'pushed' : 'failed'] += 1;
        break;
      }
      case 'station_counts':
        this.state.stations = p.counts || this.state.stations;
        if (p.totals) this.state.totals = p.totals;
        break;
      case 'totals_update':
        this.state.totals = p.totals || p || this.state.totals;
        break;
      case 'dryrun_mark':
        this.state.dryruns.unshift({ sha: p.sha, repo: p.repo, agree: p.agree, counts: p.counts });
        this.state.dryruns = this.state.dryruns.slice(0, 20);
        break;
      case 'freeze':
        this.state.frozen = !!p.frozen;
        break;
      default:
        break;
    }
    this.state.events.unshift({
      timestamp: event.timestamp || new Date().toISOString(),
      level: event.type === 'error' ? 'error' : 'info',
      source: event.source || 'narad',
      message: describe(event),
      seq: event.sequence,
    });
    this.state.events = this.state.events.slice(0, 200);
    if (this.replayIndex === -1) this.renderAll();
  }

  render() {
    this.container.innerHTML = `
      <div class="col-card">
        <div class="col-head">
          <div>
            <h3 class="card-title">Collider <span id="col-connection" class="col-conn down">○ connecting</span></h3>
            <p class="col-sub">Live pipeline · typed events</p>
          </div>
          <div class="col-totals">
            <span>pushed <b id="col-pushed">0</b></span>
            <span>failed <b id="col-failed">0</b></span>
            <span id="col-freeze" class="ny-badge">active</span>
          </div>
        </div>
        <div class="col-stations" id="col-stations"></div>
        <div class="col-toolbar">
          <select id="col-repo" aria-label="Filter by repo"><option value="">All repos</option></select>
          <label class="col-replay">Replay
            <input id="col-replay-range" type="range" min="-1" max="0" value="-1" />
          </label>
          <span id="col-replay-label" class="muted">live</span>
        </div>
        <div class="col-body">
          <div class="col-runs" id="col-runs"></div>
          <div class="col-events" id="col-events"></div>
        </div>
        <div class="col-dryrun" id="col-dryrun"></div>
      </div>
      <div id="col-modal" class="ny-modal hidden" role="dialog" aria-modal="true">
        <div class="ny-modal-box col-modal-box">
          <h4 id="col-modal-title">Run detail</h4>
          <div id="col-modal-body" class="col-modal-body"></div>
          <div class="ny-modal-actions"><button class="btn btn-ghost btn-sm" data-col-close>Close</button></div>
        </div>
      </div>
    `;
    this.container.querySelector('#col-repo').addEventListener('change', (e) => {
      this.repoFilter = e.target.value;
      this.renderRuns();
    });
    this.container.querySelector('#col-replay-range').addEventListener('input', (e) => {
      this.replayIndex = Number(e.target.value);
      this.renderAll();
    });
    this.container.querySelector('[data-col-close]').addEventListener('click', () => {
      this.container.querySelector('#col-modal').classList.add('hidden');
    });
  }

  renderAll() {
    this.renderStations();
    this.renderTotals();
    this.renderRepos();
    this.renderRuns();
    this.renderEvents();
    this.renderDryruns();
  }

  renderStations() {
    const failedRate = this.state.totals.failed / Math.max(1, this.state.totals.pushed + this.state.totals.failed);
    const alert = failedRate > 0.25 ? ' col-alert' : '';
    this.container.querySelector('#col-stations').innerHTML = STATIONS.map((name, i) => `
      <div class="col-station${alert}" title="${name}">
        <span class="col-station-name">${name}</span>
        <b>${this.state.stations[i] || 0}</b>
      </div>`).join('');
  }

  renderTotals() {
    this.container.querySelector('#col-pushed').textContent = this.state.totals.pushed;
    this.container.querySelector('#col-failed').textContent = this.state.totals.failed;
    const f = this.container.querySelector('#col-freeze');
    f.textContent = this.state.frozen ? '🧊 frozen' : '☀️ active';
    f.className = `ny-badge ${this.state.frozen ? 'frozen' : 'active'}`;
  }

  renderRepos() {
    const sel = this.container.querySelector('#col-repo');
    const repos = [...new Set(this.state.runs.map((r) => r.app_name).filter(Boolean))];
    const current = sel.value;
    sel.innerHTML = '<option value="">All repos</option>' + repos.map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('');
    sel.value = repos.includes(current) ? current : '';
  }

  renderRuns() {
    const range = this.container.querySelector('#col-replay-range');
    const visible = this.replayIndex >= 0
      ? [this.state.events[this.replayIndex]].filter(Boolean)
      : this.state.runs;
    range.max = String(Math.max(0, this.state.events.length - 1));
    range.value = String(Math.max(0, this.replayIndex));
    this.container.querySelector('#col-replay-label').textContent = this.replayIndex >= 0
      ? `event ${this.replayIndex + 1}/${this.state.events.length}` : 'live';

    const runs = visible.filter((r) => !this.repoFilter || r.app_name === this.repoFilter);
    this.container.querySelector('#col-runs').innerHTML = runs.length
      ? runs.map((r) => `<button class="col-run" data-run-id="${escapeHtml(r.id)}">
          <span class="col-run-id">#${escapeHtml(r.id)}</span>
          <span class="col-run-repo">${escapeHtml(r.app_name || '?')}</span>
          <span class="col-run-status ${escapeHtml(r.status || '')}">${escapeHtml(r.status || 'running')}</span>
        </button>`).join('')
      : '<p class="muted">No runs.</p>';
    this.container.querySelectorAll('[data-run-id]').forEach((btn) => {
      btn.addEventListener('click', () => this.openRun(btn.dataset.runId));
    });
  }

  renderEvents() {
    const events = this.replayIndex >= 0
      ? this.state.events.slice(this.replayIndex, this.replayIndex + 30)
      : this.state.events.slice(0, 30);
    this.container.querySelector('#col-events').innerHTML = events.map((e) => `
      <div class="col-event"><time>${escTime(e.timestamp)}</time><span>${escapeHtml(e.message)}</span></div>`).join('')
      || '<p class="muted">No events yet.</p>';
  }

  renderDryruns() {
    this.container.querySelector('#col-dryrun').innerHTML = this.state.dryruns.length
      ? `<h4>Dry-run marks</h4>` + this.state.dryruns.slice(0, 6).map((d) => `
          <div class="col-dry"><span>${escapeHtml(d.repo || '')} ${escapeHtml(d.sha || '')}</span>
          <b class="${d.agree ? 'ok' : 'no'}">${d.agree ? 'agree' : 'disagree'}</b>
          <small>${d.counts ? `${d.counts.agree}/${d.counts.total}` : ''}</small></div>`).join('')
      : '';
  }

  async openRun(id) {
    const modal = this.container.querySelector('#col-modal');
    const body = this.container.querySelector('#col-modal-body');
    body.innerHTML = '<p class="muted">Loading…</p>';
    this.container.querySelector('#col-modal-title').textContent = `Run #${id}`;
    modal.classList.remove('hidden');
    try {
      const run = await api.get(`/api/runs/${encodeURIComponent(id)}`);
      const details = run.details ? JSON.stringify(run.details, null, 2) : '—';
      body.innerHTML = `
        <div class="col-kv"><span>Repo</span><b>${escapeHtml(run.app_name || '—')}</b></div>
        <div class="col-kv"><span>Status</span><b>${escapeHtml(run.status || '—')}</b></div>
        <div class="col-kv"><span>Outcome</span><b>${escapeHtml(run.outcome || '—')}</b></div>
        <div class="col-kv"><span>Started</span><b>${escTime(run.started_at)}</b></div>
        <pre class="col-json">${escapeHtml(details)}</pre>`;
    } catch (err) {
      body.innerHTML = `<p class="ny-error">${escapeHtml(err.message)}</p>`;
    }
  }

  destroy() { this.stream?.close(); }
}

function describe(event) {
  const p = event.payload || {};
  switch (event.type) {
    case 'state': return `state snapshot · ${(p.runs || []).length} runs`;
    case 'run_spawned': return `run spawned · ${p.run?.app_name || p.app_name || ''}`;
    case 'run_advanced': return `run ${p.runId ?? p.run_id} → station ${p.station}`;
    case 'run_completed': return `run ${p.runId ?? p.run_id} ${p.outcome}`;
    case 'dryrun_mark': return `dry-run ${p.repo || ''} ${p.sha || ''} ${p.agree ? 'agree' : 'disagree'}`;
    case 'station_counts': return `station counts ${(p.counts || []).join('/')}`;
    case 'freeze': return p.frozen ? 'FROZEN' : 'unfrozen';
    case 'needs_you': return `needs-you · ${(p.items || []).length} items`;
    default: return event.type;
  }
}

function escTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? String(ts) : d.toLocaleTimeString();
}

function escapeHtml(value) {
  const div = document.createElement('div');
  div.textContent = String(value ?? '');
  return div.innerHTML;
}

export default Collider;
