/**
 * StatusPage — Uptime & Health Monitoring
 * Replaces Gatus with a premium, Butler-styled status dashboard.
 * Reads live health from /api/collider/state (plugin_results.health[])
 * and SSE /api/stream for real-time updates.
 */

import { api } from '../utils/api.js';

const STATUS_COLORS = {
  ok: { bg: 'var(--success-soft)', fg: 'var(--accent-success)', border: 'var(--success-border)', label: 'Operational', icon: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m3.2 8.4 3.2 3.2 6.4-6.4"/></svg>' },
  warn: { bg: 'var(--warning-soft)', fg: 'var(--accent-secondary)', border: 'var(--warning-border)', label: 'Degraded', icon: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M8 2.5 1.5 13.5h13L8 2.5Z"/><path d="M8 6.5v3.2M8 11.4h.01"/></svg>' },
  bad: { bg: 'var(--danger-soft)', fg: 'var(--accent-danger)', border: 'var(--danger-border)', label: 'Major Outage', icon: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="m5.8 5.8 4.4 4.4M10.2 5.8 5.8 10.2"/></svg>' },
  dark: { bg: 'var(--bg-secondary)', fg: 'var(--fg-muted)', border: 'var(--border-secondary)', label: 'No Data', icon: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 7.2v4M8 4.9h.01"/></svg>' },
};

const STATIONS = ['POLL', 'PICK', 'EXECUTE', 'VERIFY', 'APPROVE', 'PUSH'];

function escapeHtml(value) {
  const div = document.createElement('div');
  div.textContent = String(value ?? '');
  return div.innerHTML;
}

function formatDuration(ms) {
  if (ms === null || ms === undefined || ms === '') return '—';
  const n = Number(ms);
  if (!Number.isFinite(n)) return '—';
  if (n < 1000) return `${Math.round(n)}ms`;
  if (n < 60000) return `${(n / 1000).toFixed(1)}s`;
  if (n < 3600000) return `${(n / 60000).toFixed(1)}m`;
  return `${(n / 3600000).toFixed(1)}h`;
}

function formatRelativeTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  const diff = Date.now() - d.getTime();
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return d.toLocaleDateString();
}

function computeOverallStatus(services) {
  if (!services.length) return 'dark';
  const hasBad = services.some(s => s.status === 'bad');
  if (hasBad) return 'bad';
  const hasWarn = services.some(s => s.status === 'warn');
  if (hasWarn) return 'warn';
  const hasOk = services.some(s => s.status === 'ok');
  return hasOk ? 'ok' : 'dark';
}

function computeUptime(history = [], windowMs = 7 * 24 * 60 * 60 * 1000) {
  // Simple uptime: percentage of checks that were 'ok' in the window
  if (!history || !history.length) return { pct: '—', ok: 0, total: 0 };
  const cutoff = Date.now() - windowMs;
  const recent = history.filter(h => h.at && h.at * 1000 > cutoff);
  if (!recent.length) return { pct: '—', ok: 0, total: 0 };
  const ok = recent.filter(h => h.status === 'ok').length;
  return { pct: ((ok / recent.length) * 100).toFixed(2), ok, total: recent.length };
}

// Persist a bounded health history in localStorage so uptime survives reloads.
const HISTORY_KEY = 'narad-status-history-v1';
const HISTORY_MAX = 1000; // ~7 days at 10-min cadence per service

function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '{}'); } catch { return {}; }
}
function saveHistory(histories) {
  try {
    const out = {};
    for (const [name, list] of Object.entries(histories)) out[name] = list.slice(-HISTORY_MAX);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(out));
  } catch { /* storage best-effort */ }
}

export class StatusPage {
  constructor(options = {}) {
    this.container = options.container;
    this.onNotice = options.onNotice || (() => {});
    this.state = {
      services: new Map(), // name -> { name, status, raw, latency, at, url, check, history: [] }
      snapshot: null,
      offline: false,
      lastSync: null,
    };
    this.stream = null;
    this.pollInterval = null;
    this.historyWindowMs = 7 * 24 * 60 * 60 * 1000; // 7 days
    this.sortBy = 'status'; // 'status' | 'name' | 'latency' | 'uptime'
    this.sortDir = 'asc';
    this.filter = ''; // filter string
    this.showOnlyIssues = false;
  }

  async initialize() {
    if (!this.container) throw new Error('Container element required');
    this.render();
    const saved = loadHistory();
    for (const [name, list] of Object.entries(saved)) {
      this.state.services.set(name, {
        endpoint: name, status: 'dark', raw: '', latency: null, at: null,
        url: null, check: '', history: Array.isArray(list) ? list : [],
      });
    }
    await this.loadSnapshot();
    this.stream = api.stream({
      types: ['state', 'health', 'check_watch', 'check_watch_update'],
      onEvent: (e) => this.onEvent(e),
      onStatus: (s) => this.onStreamStatus(s),
    });
    this.startPolling();
    return this;
  }

  async loadSnapshot() {
    try {
      const snap = await api.get('/api/collider/state');
      this.applySnapshot(snap);
    } catch (err) {
      this.onNotice('Status load failed', err.message, 'error');
      this.goOffline();
    }
  }

  onStreamStatus(status) {
    const el = this.container.querySelector('#status-connection');
    if (!el) return;
    el.textContent = status === 'live' ? '● Live' : '○ Reconnecting';
    el.className = `status-conn ${status === 'live' ? 'live' : 'down'}`;
  }

  onEvent(event) {
    const p = event.payload || {};
    switch (event.type) {
      case 'state':
        this.applySnapshot(p);
        break;
      case 'health':
      case 'check_watch':
      case 'check_watch_update':
        this.applyHealthCheck(p);
        break;
    }
    this.renderAll();
  }

  applySnapshot(snap) {
    this.state.snapshot = snap;
    this.state.offline = false;
    this.state.lastSync = snap.ts ? new Date(snap.ts * 1000) : new Date();

    // Extract health checks from runs
    const healthMap = new Map();
    for (const run of (snap.runs || [])) {
      for (const c of ((run.plugin_results && run.plugin_results.health) || [])) {
        const name = (c.details && c.details.endpoint) || String(c.check || '').replace(/^health:/, '');
        if (name && !healthMap.has(name)) {
          healthMap.set(name, {
            status: this.mapStatus(c.status),
            raw: c.status,
            latency: c.details && c.details.response_time_ms,
            at: c.timestamp,
            url: c.details && c.details.url,
            check: c.check,
            endpoint: name,
          });
        }
      }
    }

    // Merge with existing services to preserve history
    for (const [name, data] of healthMap) {
      const existing = this.state.services.get(name);
      const history = existing ? [...existing.history] : [];
      // Keep last 100 history entries
      if (data.at) history.unshift({ ...data, at: data.at });
      if (history.length > 100) history.length = 100;
      this.state.services.set(name, { ...data, history });
    }
    saveHistory(Object.fromEntries([...this.state.services].map(([n, v]) => [n, v.history])));

    // Mark services not in this snapshot as stale (but keep them)
    for (const [name, svc] of this.state.services) {
      if (!healthMap.has(name) && svc.status !== 'dark') {
        // Keep existing status but mark as stale if last check > 5 min
        if (svc.at && Date.now() - new Date(svc.at).getTime() > 5 * 60 * 1000) {
          svc.status = 'dark';
        }
      }
    }
  }

  applyHealthCheck(p) {
    const name = (p.details && p.details.endpoint) || String(p.check || '').replace(/^health:/, '');
    if (!name) return;
    const data = {
      status: this.mapStatus(p.status),
      raw: p.status,
      latency: p.details && p.details.response_time_ms,
      at: p.timestamp,
      url: p.details && p.details.url,
      check: p.check,
      endpoint: name,
    };
    const existing = this.state.services.get(name);
    const history = existing ? [...existing.history] : [];
    if (data.at) history.unshift({ ...data, at: data.at });
    if (history.length > 100) history.length = 100;
    this.state.services.set(name, { ...data, history });
    saveHistory(Object.fromEntries([...this.state.services].map(([n, v]) => [n, v.history])));
    this.state.lastSync = new Date();
  }

  mapStatus(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'ok' || s === 'healthy' || s === 'pass') return 'ok';
    if (s === 'degraded' || s === 'warning' || s === 'maintenance' || s === 'skipped') return 'warn';
    if (s === 'error' || s === 'fail' || s === 'failed' || s === 'down') return 'bad';
    return 'dark';
  }

  goOffline() {
    this.state.offline = true;
    this.onStreamStatus('down');
    this.renderAll();
  }

  startPolling() {
    this.pollInterval = setInterval(() => this.loadSnapshot(), 15000);
  }

  render() {
    this.container.innerHTML = `
      <div class="status-page">
        <!-- Header -->
        <div class="status-header">
          <div class="status-header-left">
            <h2 class="status-title">Service Status</h2>
            <p class="status-subtitle">Real-time uptime & health from Narad daemon</p>
          </div>
          <div class="status-header-right">
            <div class="status-overall" id="status-overall">
              <span class="status-dot" id="overall-dot"></span>
              <span id="overall-text">Loading…</span>
            </div>
            <div class="status-conn" id="status-connection">○ Connecting</div>
            <div class="status-sync" id="status-last-sync">Last sync: —</div>
          </div>
        </div>

        <!-- Toolbar -->
        <div class="status-toolbar">
          <div class="toolbar-group">
            <input 
              type="search" 
              class="input status-search" 
              id="status-search" 
              placeholder="Filter services…" 
              aria-label="Filter services"
            />
            <label class="status-filter-checkbox">
              <input type="checkbox" id="status-filter-issues" />
              <span>Issues only</span>
            </label>
          </div>
          <div class="toolbar-group">
            <select class="input status-sort" id="status-sort" aria-label="Sort by">
              <option value="status">Status</option>
              <option value="name">Name</option>
              <option value="latency">Latency</option>
              <option value="uptime">Uptime (7d)</option>
            </select>
            <select class="input status-sort-dir" id="status-sort-dir" aria-label="Sort direction">
              <option value="asc">↑ Asc</option>
              <option value="desc">↓ Desc</option>
            </select>
          </div>
        </div>

        <!-- Summary Cards -->
        <div class="status-summary" id="status-summary"></div>

        <!-- Service Grid -->
        <div class="status-grid" id="status-grid" role="list" aria-label="Service status cards">
          <!-- Cards rendered here -->
        </div>

        <!-- Empty State -->
        <div class="status-empty hidden" id="status-empty">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="8" x2="12" y2="12"/>
            <line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <p>No services found</p>
          <p class="muted">Health checks will appear here when the daemon reports them.</p>
        </div>

        <!-- Detail Modal -->
        <div class="modal-overlay hidden" id="status-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <div class="modal status-modal">
            <div class="modal-header">
              <h3 class="modal-title" id="modal-title">Service Detail</h3>
              <button class="modal-close" id="modal-close" aria-label="Close">&times;</button>
            </div>
            <div class="modal-body" id="modal-body"></div>
          </div>
        </div>
      </div>
    `;

    this.bindEvents();
  }

  bindEvents() {
    // Search
    this.container.querySelector('#status-search')?.addEventListener('input', (e) => {
      this.filter = e.target.value.toLowerCase();
      this.renderGrid();
    });

    // Issues only filter
    this.container.querySelector('#status-filter-issues')?.addEventListener('change', (e) => {
      this.showOnlyIssues = e.target.checked;
      this.renderGrid();
    });

    // Sort
    this.container.querySelector('#status-sort')?.addEventListener('change', (e) => {
      this.sortBy = e.target.value;
      this.renderGrid();
    });

    this.container.querySelector('#status-sort-dir')?.addEventListener('change', (e) => {
      this.sortDir = e.target.value;
      this.renderGrid();
    });

    // Modal close
    this.container.querySelector('#modal-close')?.addEventListener('click', () => this.closeModal());
    this.container.querySelector('#status-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'status-modal') this.closeModal();
    });

    // Keyboard: Escape closes modal
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeModal();
    });
  }

  renderAll() {
    this.renderSummary();
    this.renderGrid();
    this.renderOverall();
    this.renderLastSync();
  }

  renderOverall() {
    const services = this.getFilteredServices();
    const overall = computeOverallStatus(services);
    const colors = STATUS_COLORS[overall];

    const dot = this.container.querySelector('#overall-dot');
    const text = this.container.querySelector('#overall-text');
    const overallEl = this.container.querySelector('#status-overall');

    if (dot && text && overallEl) {
      dot.style.background = colors.fg;
      dot.style.boxShadow = `0 0 8px 2px ${colors.fg}40`;
      text.textContent = colors.label;
      overallEl.style.borderColor = colors.border;
      overallEl.style.background = colors.bg;
    }
  }

  renderLastSync() {
    const el = this.container.querySelector('#status-last-sync');
    if (!el) return;
    if (this.state.lastSync) {
      el.textContent = `Last sync: ${this.state.lastSync.toLocaleTimeString()}`;
    } else {
      el.textContent = 'Last sync: —';
    }
  }

  renderSummary() {
    const services = this.getFilteredServices();
    const counts = { ok: 0, warn: 0, bad: 0, dark: 0 };
    for (const svc of services) counts[svc.status]++;

    const total = services.length;
    const healthy = counts.ok;
    const ups = services.map(svc => computeUptime(svc.history, this.historyWindowMs)).filter(u => u.total > 0);
    const allUptime = ups.length ? (ups.reduce((a, u) => a + Number(u.pct), 0) / ups.length).toFixed(2) : '—';
    const issues = counts.warn + counts.bad;

    this.container.querySelector('#status-summary').innerHTML = `
      <div class="summary-card summary-total">
        <span class="summary-value">${total}</span>
        <span class="summary-label">Services</span>
      </div>
      <div class="summary-card summary-ok">
        <span class="summary-value" style="color: var(--accent-success)">${healthy}</span>
        <span class="summary-label">Operational</span>
      </div>
      <div class="summary-card summary-warn">
        <span class="summary-value" style="color: var(--accent-secondary)">${counts.warn}</span>
        <span class="summary-label">Degraded</span>
      </div>
      <div class="summary-card summary-bad">
        <span class="summary-value" style="color: var(--accent-danger)">${counts.bad}</span>
        <span class="summary-label">Outage</span>
      </div>
      <div class="summary-card summary-dark">
        <span class="summary-value" style="color: var(--fg-muted)">${counts.dark}</span>
        <span class="summary-label">No Data</span>
      </div>
      <div class="summary-card summary-uptime">
        <span class="summary-value" style="color: var(--accent-success)">${allUptime}%</span>
        <span class="summary-label">Uptime (7d)</span>
      </div>
    `;
  }

  getFilteredServices() {
    let services = Array.from(this.state.services.values());

    if (this.filter) {
      services = services.filter(s => 
        s.endpoint.toLowerCase().includes(this.filter) ||
        (s.check && s.check.toLowerCase().includes(this.filter)) ||
        (s.url && s.url.toLowerCase().includes(this.filter))
      );
    }

    if (this.showOnlyIssues) {
      services = services.filter(s => s.status === 'warn' || s.status === 'bad');
    }

    // Sort
    services.sort((a, b) => {
      let cmp = 0;
      switch (this.sortBy) {
        case 'status':
          const order = { bad: 0, warn: 1, dark: 2, ok: 3 };
          cmp = order[a.status] - order[b.status];
          break;
        case 'name':
          cmp = a.endpoint.localeCompare(b.endpoint);
          break;
        case 'latency':
          cmp = (a.latency || Infinity) - (b.latency || Infinity);
          break;
        case 'uptime':
          const au = computeUptime(a.history, this.historyWindowMs);
          const bu = computeUptime(b.history, this.historyWindowMs);
          cmp = (Number(au.pct) || 0) - (Number(bu.pct) || 0);
          break;
      }
      return this.sortDir === 'asc' ? cmp : -cmp;
    });

    return services;
  }

  renderGrid() {
    const grid = this.container.querySelector('#status-grid');
    const empty = this.container.querySelector('#status-empty');
    const services = this.getFilteredServices();

    if (!services.length) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }

    empty.classList.add('hidden');
    grid.innerHTML = services.map(svc => this.renderCard(svc)).join('');

    // Bind click handlers
    grid.querySelectorAll('.status-card').forEach(card => {
      card.addEventListener('click', () => this.openModal(card.dataset.service));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.openModal(card.dataset.service);
        }
      });
    });
  }

  renderUptimeBar(svc) {
    // Gatus-style strip: last 60 checks, newest first; narad pulse for current state
    const recent = svc.history.slice(0, 60).reverse();
    if (!recent.length) return '<div class="uptime-bar uptime-bar--empty" aria-label="No uptime data yet"></div>';
    const colors = STATUS_COLORS;
    const bars = recent.map(h => {
      const c = colors[h.status] || colors.dark;
      const when = h.at ? new Date(h.at).toLocaleString() : 'unknown';
      return `<span class="uptime-segment" style="--seg: ${c.fg}" title="${escapeHtml(h.raw || h.status)} · ${escapeHtml(when)}"></span>`;
    }).join('');
    return `<div class="uptime-bar" role="img" aria-label="Uptime history, ${recent.length} checks">${bars}</div>`;
  }

  renderCard(svc) {
    const colors = STATUS_COLORS[svc.status];
    const uptime = computeUptime(svc.history, this.historyWindowMs);
    const latency = formatDuration(svc.latency);
    const lastCheck = formatRelativeTime(svc.at);

    return `
      <article 
        class="status-card" 
        data-service="${escapeHtml(svc.endpoint)}"
        tabindex="0"
        role="listitem"
        style="--status-color: ${colors.fg}; --status-bg: ${colors.bg}; --status-border: ${colors.border}"
      >
        <div class="card-status-indicator" style="background: ${colors.fg}"></div>
        <span class="status-pulse" style="--pulse: ${colors.fg}" aria-hidden="true"></span>
        <div class="card-header">
          <div class="card-title-row">
            <h4 class="card-name">${escapeHtml(svc.endpoint)}</h4>
            <span class="badge" style="background: ${colors.bg}; color: ${colors.fg}; border-color: ${colors.border}">
              ${colors.icon} ${colors.label}
            </span>
          </div>
          ${svc.check ? `<p class="card-check">${escapeHtml(svc.check)}</p>` : ''}
        </div>
        <div class="card-metrics">
          <div class="metric">
            <span class="metric-label">Latency</span>
            <span class="metric-value">${escapeHtml(latency)}</span>
          </div>
          <div class="metric">
            <span class="metric-label">Uptime (7d)</span>
            <span class="metric-value">${uptime.pct === '—' ? '—' : escapeHtml(uptime.pct) + '%'}</span>
          </div>
          <div class="metric">
            <span class="metric-label">Last Check</span>
            <span class="metric-value">${escapeHtml(lastCheck)}</span>
          </div>
        </div>
        ${this.renderUptimeBar(svc)}
        ${svc.url ? `<a class="card-link" href="${escapeHtml(svc.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Open endpoint ↗</a>` : ''}
      </article>
    `;
  }

  openModal(serviceName) {
    const svc = this.state.services.get(serviceName);
    if (!svc) return;

    const colors = STATUS_COLORS[svc.status];
    const uptime = computeUptime(svc.history, this.historyWindowMs);
    const latency = formatDuration(svc.latency);
    const lastCheck = svc.at ? new Date(svc.at).toLocaleString() : '—';

    const modal = this.container.querySelector('#status-modal');
    const title = this.container.querySelector('#modal-title');
    const body = this.container.querySelector('#modal-body');

    title.textContent = svc.endpoint;
    body.innerHTML = `
      <div class="detail-header" style="--status-color: ${colors.fg}; --status-bg: ${colors.bg}; --status-border: ${colors.border}">
        <div class="detail-status">
          <span class="detail-dot" style="background: ${colors.fg}; box-shadow: 0 0 8px 2px ${colors.fg}40"></span>
          <span>${colors.label}</span>
        </div>
        <div class="detail-meta">
          <span class="detail-check">${escapeHtml(svc.check || '—')}</span>
        </div>
      </div>

      <dl class="detail-grid">
        <div><dt>Endpoint</dt><dd>${escapeHtml(svc.endpoint)}</dd></div>
        <div><dt>Check Type</dt><dd>${escapeHtml(svc.check || '—')}</dd></div>
        <div><dt>Status</dt><dd><span class="badge" style="background: ${colors.bg}; color: ${colors.fg}; border-color: ${colors.border}">${colors.icon} ${colors.label}</span></dd></div>
        <div><dt>Latency</dt><dd>${escapeHtml(latency)}</dd></div>
        <div><dt>Uptime (7d)</dt><dd>${uptime.pct === '—' ? '—' : escapeHtml(uptime.pct) + '%'} <span class="muted">(${uptime.ok}/${uptime.total} checks)</span></dd></div>
        <div><dt>Last Check</dt><dd>${escapeHtml(lastCheck)}</dd></div>
        <div><dt>Raw Status</dt><dd><code>${escapeHtml(svc.raw || '—')}</code></dd></div>
        ${svc.url ? `<div><dt>URL</dt><dd><a href="${escapeHtml(svc.url)}" target="_blank" rel="noopener">${escapeHtml(svc.url)}</a></dd></div>` : ''}
      </dl>

      ${svc.history.length ? this.renderHistoryChart(svc) : ''}
    `;

    modal.classList.remove('hidden');
    modal.querySelector('.modal')?.focus();
  }

  renderHistoryChart(svc) {
    // Simple sparkline-style history
    const recent = svc.history.slice(0, 30).reverse(); // oldest first
    const colors = STATUS_COLORS;

    return `
      <div class="detail-section">
        <h4>Recent History (last ${recent.length} checks)</h4>
        <div class="history-timeline" role="img" aria-label="Status history">
          ${recent.map((h, i) => {
            const c = colors[h.status] || colors.dark;
            const time = h.at ? new Date(h.at).toLocaleTimeString() : '';
            return `<div class="history-item" style="--item-color: ${c.fg}" title="${escapeHtml(h.raw || h.status)} at ${escapeHtml(time)}">
              <span class="history-dot" style="background: ${c.fg}"></span>
              <span class="history-time">${escapeHtml(time)}</span>
            </div>`;
          }).join('')}
        </div>
      </div>
    `;
  }

  closeModal() {
    const modal = this.container.querySelector('#status-modal');
    if (modal) modal.classList.add('hidden');
  }

  destroy() {
    this.stream?.close();
    if (this.pollInterval) clearInterval(this.pollInterval);
  }
}

export default StatusPage;