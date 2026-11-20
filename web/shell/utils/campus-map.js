/**
 * CampusMap — lightweight 2D SVG campus (replaces the heavy 3D tower).
 * Rooms are laid out by zone; each room pulses with live health from
 * /api/collider/state. No WebGL, no requestAnimationFrame loop.
 */
import { api } from '../utils/api.js';

const ZONES = [
  { key: 'compute', label: 'COMPUTE', color: 'var(--accent-primary)', rooms: [
    ['pg-primary', 'PostgreSQL 16', 'Primary DB'], ['pg-replica', 'PG Replica', 'Hot Standby'],
    ['pgpool', 'PgBouncer', 'Conn Pool'], ['redis', 'Redis Cluster', 'Cache Layer'],
    ['postgrest', 'PostgREST', 'Auto REST'],
  ]},
  { key: 'apps', label: 'APPLICATIONS', color: 'var(--accent-success)', rooms: [
    ['sampada', 'Sampada', 'Inventory'], ['bepara', 'Bepara', 'Payments'],
    ['sadhan', 'Sadhan', 'Workflows'], ['chitragupta', 'Chitragupta', 'GST Ledger'],
    ['darpan', 'Darpan', 'DPDP Console'], ['vishwa', 'Vishwakarma', 'Projects'],
    ['prayog', 'Prayog', 'Experiments'], ['udhyam', 'Udhyam', 'MSME'],
  ]},
  { key: 'infra', label: 'INFRASTRUCTURE', color: 'var(--accent-secondary)', rooms: [
    ['auth', 'Better-Auth', 'OIDC'], ['mail', 'Mail Relay', 'SMTP'],
    ['mcp', 'MCP Hub', 'Tools'], ['pihole', 'Pi-hole', 'DNS'],
    ['unbound', 'Unbound', 'Recursive DNS'], ['stepca', 'step-ca', 'PKI'],
    ['coturn', 'coturn', 'TURN'], ['backup', 'Backups', 'WAL-G'],
  ]},
  { key: 'edge', label: 'EDGE & OPS', color: 'var(--amber)', rooms: [
    ['narad', 'Narad Shell', 'Ops UI'], ['gatus', 'Health Checks', 'Gatus'],
    ['ttyd', 'Web Terminal', 'SSH'], ['ollama', 'Ollama', 'Local LLM'],
    ['vllm', 'vLLM', 'OpenAI API'], ['whisper', 'Whisper', 'STT'],
    ['embedding', 'Embeddings', 'Vector'], ['external', 'External Deps', 'GitHub/CF'],
  ]},
];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class CampusMap {
  constructor({ container, readout, onNotice } = {}) {
    this.container = container;
    this.readout = readout;
    this.onNotice = onNotice || (() => {});
    this.status = new Map();
    this.poll = null;
  }

  async initialize() {
    this.render();
    await this.load();
    this.poll = setInterval(() => this.load(), 15000);
    return this;
  }

  async load() {
    try {
      const snap = await api.get('/api/collider/state');
      const map = new Map();
      for (const run of snap.runs || []) {
        for (const c of ((run.plugin_results || {}).health || [])) {
          const name = (c.details || {}).endpoint || String(c.check || '').replace(/^health:/, '');
          if (!name) continue;
          const s = String(c.status || '').toLowerCase();
          map.set(name, ['ok', 'healthy', 'pass'].includes(s) ? 'ok'
            : ['degraded', 'warning', 'skipped'].includes(s) ? 'warn'
            : ['error', 'fail', 'failed', 'down'].includes(s) ? 'bad' : 'dark');
        }
      }
      this.status = map;
      this.update();
      if (this.readout) this.readout.textContent = `CAMPUS — ${map.size} live health signals · ${snap.runs?.length || 0} recent runs`;
    } catch (e) {
      this.onNotice('Campus status load failed', e.message, 'error');
    }
  }

  matchStatus(room) {
    const keys = [...this.status.keys()];
    const hit = keys.find(k => k.toLowerCase().includes(room[0]) || k.toLowerCase().includes(room[1].toLowerCase().split(' ')[0]));
    return hit ? this.status.get(hit) : 'dark';
  }

  render() {
    this.container.innerHTML = `<div class="campus-map" role="img" aria-label="AcharyLab campus floor map">
      ${ZONES.map(z => `
        <section class="campus-zone" style="--zone: ${z.color}; --i: ${ZONES.indexOf(z)}">
          <div class="campus-zone-head"><span class="campus-zone-dot"></span>${esc(z.label)}</div>
          <div class="campus-rooms">
            ${z.rooms.map((r, i) => `
              <button class="campus-room" type="button" data-room="${esc(r[0])}" data-zone="${z.key}" title="${esc(r[1])} — ${esc(r[2])}">
                <span class="campus-room-pulse" style="--pulse: var(--room-color, var(--fg-muted))"></span>
                <strong>${esc(r[1])}</strong>
                <small>${esc(r[2])}</small>
              </button>`).join('')}
          </div>
        </section>`).join('')}
    </div>`;
  }

  update() {
    this.container.querySelectorAll('.campus-room').forEach(el => {
      const zone = ZONES.find(z => z.key === el.dataset.zone);
      const room = (zone?.rooms || []).find(r => r[0] === el.dataset.room);
      const s = room ? this.matchStatus(room) : 'dark';
      const color = s === 'ok' ? 'var(--accent-success)' : s === 'warn' ? 'var(--amber)' : s === 'bad' ? 'var(--accent-danger)' : 'var(--fg-muted)';
      el.style.setProperty('--room-color', color);
      el.dataset.status = s;
      el.title = `${room?.[1] || ''} — ${room?.[2] || ''} · ${s}`;
    });
  }

  destroy() { clearInterval(this.poll); }
}
export default CampusMap;
