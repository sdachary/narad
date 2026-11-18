/**
 * OfficeFloor — the architecture as a roofless office floor.
 * One room per service. Room lights come from the daemon's real health checks.
 * No fabricated status: a room with no recent check is dark, not green.
 */
import { api } from '../utils/api.js';

const ROOMS = [
  { name: 'sampada', label: 'Sampada', url: 'https://sampada.vayalabs.in/', desk: 'Household finance' },
  { name: 'bepara', label: 'Bepara', url: 'https://bepara.vayalabs.in/', desk: 'Billing' },
  { name: 'bepara-api', label: 'Bepara API', url: 'https://bepara.vayalabs.in/api/health', desk: 'Billing API' },
  { name: 'chitragupta', label: 'Chitragupta', url: 'https://chitragupta.vayalabs.in/', desk: 'GST accounting' },
  { name: 'udhyam', label: 'Udhyam', url: 'https://udhyam.vayalabs.in/', desk: 'Inventory' },
  { name: 'sadhan', label: 'Sadhan', url: 'https://sadhan.vayalabs.in/', desk: 'Career platform' },
  { name: 'vishwakarma', label: 'Vishwakarma', url: 'https://vishwakarma.vayalabs.in/', desk: 'Infra templates' },
  { name: 'darpan', label: 'Darpan', url: 'https://darpan.vayalabs.in/', desk: 'DPDP console' },
  { name: 'prayog', label: 'Prayog', url: 'https://prayog.vayalabs.in/', desk: 'Browser tools' },
  { name: 'api-vayalabs', label: 'Core API', url: 'https://api.vayalabs.in/api/auth/ok', desk: 'Auth + data' },
  { name: 'gatus', label: 'Gatus', url: 'https://gatus.vayalabs.in/', desk: 'Monitoring' },
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Map a daemon health-check status to a room light. Unknown never becomes healthy. */
function lightFor(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'ok' || s === 'healthy' || s === 'pass') return 'ok';
  if (s === 'degraded' || s === 'warning' || s === 'maintenance' || s === 'skipped') return 'warn';
  if (s === 'error' || s === 'fail' || s === 'failed' || s === 'down') return 'bad';
  return 'dark';
}

/** Latest health check per endpoint from the daemon's run history. */
function latestHealth(state) {
  const out = new Map();
  const runs = Array.isArray(state?.runs) ? state.runs : [];
  for (const run of runs) {
    const groups = run?.plugin_results || {};
    const checks = Array.isArray(groups.health) ? groups.health : [];
    for (const c of checks) {
      const name = c?.details?.endpoint || String(c?.check || '').replace(/^health:/, '');
      if (!name || out.has(name)) continue;
      out.set(name, {
        status: lightFor(c.status),
        rawStatus: c.status,
        latency: c?.details?.response_time_ms,
        at: c.timestamp,
        url: c?.details?.url,
        check: c.check,
      });
    }
  }
  return out;
}

export class OfficeFloor {
  constructor(options = {}) {
    this.container = options.container;
    this.selected = null;
    this.state = null;
    this.health = new Map();
    this.needs = 0;
    this.offline = false;
    this.timer = null;
  }

  async initialize() {
    this.render();
    this.bind();
    await this.refresh();
    this.timer = setInterval(() => this.refresh(), 15000);
    return this;
  }

  async refresh() {
    try {
      const [state, needs] = await Promise.all([
        api.get('/api/collider/state'),
        api.get('/api/needs-you').catch(() => ({ items: [] })),
      ]);
      this.health = latestHealth(state);
      this.state = state;
      this.needs = Array.isArray(needs?.items) ? needs.items.length : 0;
      this.offline = false;
      this.renderFloor();
      this.renderDetails();
      this.setConnection('live', state.ts);
    } catch (err) {
      // Never leave the plan blank when the daemon is unreachable.
      this.health = new Map();
      this.state = null;
      this.needs = 0;
      this.offline = true;
      this.renderFloor();
      this.renderDetails();
      this.setConnection('offline');
    }
  }

  setConnection(kind, ts) {
    const el = this.container.querySelector('#of-connection');
    if (!el) return;
    if (kind === 'live') {
      const age = ts ? Math.round((Date.now() / 1000) - ts) : 0;
      el.innerHTML = '<i class="of-dot of-dot--live"></i> daemon live';
      el.title = `State timestamp ${new Date(ts * 1000).toLocaleTimeString()}`;
      el.dataset.age = String(age);
    } else {
      el.innerHTML = '<i class="of-dot of-dot--offline"></i> daemon offline';
      el.title = 'Last poll failed. Lights show the last known state.';
    }
  }

  render() {
    this.container.innerHTML = `
      <div class="of-shell">
        <header class="of-head">
          <div>
            <h1 class="of-title">The Floor</h1>
            <p class="of-sub">Narad keeps the lights on. One room per service; a dark room means no recent check.</p>
          </div>
          <div class="of-head-right">
            <span id="of-connection" class="of-connection">connecting…</span>
            <span class="of-needs" id="of-needs" role="status"></span>
          </div>
        </header>
        <div class="of-body">
          <div class="of-plan" id="of-plan"></div>
          <aside class="of-detail" id="of-detail" aria-label="Room details"></aside>
        </div>
        <div class="of-legend" aria-label="Light legend">
          <span><i class="of-dot of-dot--ok"></i> healthy</span>
          <span><i class="of-dot of-dot--warn"></i> maintenance</span>
          <span><i class="of-dot of-dot--bad"></i> error</span>
          <span><i class="of-dot of-dot--dark"></i> no recent check</span>
          <span class="of-legend-note">Select a room for its endpoint, last check and recent runs.</span>
        </div>
      </div>`;
    this.setConnection('offline');
  }

  bind() {
    const plan = this.container.querySelector('#of-plan');
    const activate = (target) => {
      const g = target?.closest?.('[data-room]');
      if (!g) return;
      this.selected = g.dataset.room;
      this.renderFloor();
      this.renderDetails();
    };
    plan.addEventListener('click', (e) => activate(e.target));
    plan.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(e.target); }
    });
  }

  rows() {
    const top = ROOMS.slice(0, 5);
    const bottom = ROOMS.slice(5);
    return [
      { rooms: top, x: 48, y: 54, w: 944, h: 214 },
      { rooms: bottom, x: 48, y: 372, w: 944, h: 214 },
    ];
  }

  renderFloor() {
    const plan = this.container.querySelector('#of-plan');
    const bands = this.rows().map((band, bi) => {
      const gap = 14;
      const w = (band.w - (band.rooms.length - 1) * gap) / band.rooms.length;
      const rooms = band.rooms.map((room, i) => {
        const x = band.x + i * (w + gap);
        const h = this.health.get(room.name);
        const status = h?.status || 'dark';
        const selected = this.selected === room.name;
        const label = `${room.label}, ${status === 'dark' ? 'no recent check' : status}`;
        return `
          <g class="of-room of-room--${status}${selected ? ' is-selected' : ''}" data-room="${esc(room.name)}"
             role="button" tabindex="0" aria-label="${esc(label)}" aria-pressed="${selected}">
            <polygon class="of-wall of-wall--back" points="${x},${band.y} ${x + w},${band.y} ${x + w + 8},${band.y - 8} ${x - 8},${band.y - 8}"/>
            <polygon class="of-wall" points="${x},${band.y + band.h} ${x + w},${band.y + band.h} ${x + w + 8},${band.y + band.h + 8} ${x + 8},${band.y + band.h + 8}"/>
            <polygon class="of-wall of-wall--side" points="${x + w},${band.y} ${x + w + 8},${band.y + 8} ${x + w + 8},${band.y + band.h + 8} ${x + w},${band.y + band.h}"/>
            <rect class="of-floor" x="${x}" y="${band.y}" width="${w}" height="${band.h}" rx="2"/>
            <rect class="of-desk" x="${x + w / 2 - 26}" y="${band.y + band.h / 2 - 4}" width="52" height="20" rx="2"/>
            <line class="of-desk-line" x1="${x + w / 2 - 18}" y1="${band.y + band.h / 2 + 6}" x2="${x + w / 2 + 18}" y2="${band.y + band.h / 2 + 6}"/>
            <circle class="of-light of-light--${status}" cx="${x + 22}" cy="${band.y + 24}" r="7"/>
            <text class="of-room-name" x="${x + 38}" y="${band.y + 29}">${esc(room.label)}</text>
            <text class="of-room-status" x="${x + 16}" y="${band.y + 58}">${status === 'dark' ? 'NO RECENT CHECK' : esc(String(h.rawStatus || status).toUpperCase())}</text>
            <text class="of-room-meta" x="${x + 16}" y="${band.y + 78}">${h?.latency != null ? esc(Math.round(h.latency)) + ' ms' : '—'}</text>
          </g>`;
      }).join('');
      return rooms;
    }).join('');

    plan.innerHTML = `
      ${this.offline ? '<p class="of-offline" role="alert">Daemon offline. Rooms show no live data; retrying every 15 seconds.</p>' : ''}
      <svg viewBox="0 0 1040 640" role="group" aria-label="Office floor plan" preserveAspectRatio="xMidYMid meet">
        <rect class="of-building" x="28" y="28" width="984" height="584" rx="4"/>
        <rect class="of-corridor" x="28" y="286" width="984" height="68"/>
        <text class="of-corridor-label" x="48" y="327">CORRIDOR · NARAD DESK</text>
        <text class="of-corridor-hint" x="960" y="327" text-anchor="end">${this.needs ? this.needs + ' awaiting you' : 'all clear'}</text>
        ${bands}
      </svg>`;
  }

  renderDetails() {
    const el = this.container.querySelector('#of-detail');
    const room = ROOMS.find((r) => r.name === this.selected);
    if (!room) {
      el.innerHTML = `
        <div class="of-empty">
          <p class="of-empty-title">Pick a room</p>
          <p>Every light reads from the daemon's latest health check. Click a room to see the endpoint behind it and the runs that touched it.</p>
        </div>`;
      return;
    }
    const h = this.health.get(room.name);
    const status = h?.status || 'dark';
    const runs = (this.state?.runs || []).filter((r) => {
      const p = JSON.stringify(r.plugin_results || {});
      return p.includes(room.name) || r.app_name === room.name;
    }).slice(0, 4);
    const when = h?.at ? new Date(h.at).toLocaleString() : 'never';
    el.innerHTML = `
      <div class="of-detail-head">
        <span class="of-light of-light--${status}"></span>
        <h2>${esc(room.label)}</h2>
      </div>
      <p class="of-desk-label">${esc(room.desk)}</p>
      <dl class="of-kv">
        <div><dt>Light</dt><dd>${status === 'dark' ? 'no recent check' : esc(String(h.rawStatus || status))}</dd></div>
        <div><dt>Endpoint</dt><dd><a href="${esc(h?.url || room.url)}" target="_blank" rel="noopener">${esc(h?.url || room.url)}</a></dd></div>
        <div><dt>Last check</dt><dd class="mono">${esc(when)}</dd></div>
        <div><dt>Response</dt><dd class="mono">${h?.latency != null ? esc(Math.round(h.latency)) + ' ms' : '—'}</dd></div>
        <div><dt>Plugin check</dt><dd class="mono">${esc(h?.check || '—')}</dd></div>
      </dl>
      <p class="of-section">Recent runs touching this room</p>
      ${runs.length ? runs.map((r) => `<div class="of-run"><span class="mono">#${esc(r.id)}</span><span>${esc(r.status)}${r.outcome ? ' · ' + esc(r.outcome) : ''}</span></div>`).join('') : '<p class="of-none">No runs in the current snapshot.</p>'}`;
  }

  destroy() {
    clearInterval(this.timer);
    this.container.innerHTML = '';
  }
}

export default OfficeFloor;
