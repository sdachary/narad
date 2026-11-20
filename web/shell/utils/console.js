/**
 * Narad Console - one page: live infrastructure map + status + conversation.
 * Pale line-art, moving flow lines, no tabs, no external script dependencies.
 */
import { api } from './api.js';

const ZONES = [
  { id: 'compute', label: 'COMPUTE', x: 90, y: 90,
    nodes: [['sampada', 'Sampada'], ['bepara', 'Bepara'], ['bepara-api', 'Bepara API'], ['chitragupta', 'Chitragupta']] },
  { id: 'data', label: 'DATA', x: 520, y: 90,
    nodes: [['udhyam', 'Udhyam'], ['sadhan', 'Sadhan'], ['vishwakarma', 'Vishwakarma'], ['darpan', 'Darpan']] },
  { id: 'edge', label: 'EDGE', x: 90, y: 360,
    nodes: [['prayog', 'Prayog'], ['mcp-hub', 'MCP Hub'], ['narad', 'Narad'], ['gatus', 'Health']] },
  { id: 'ops', label: 'OPS', x: 520, y: 360,
    nodes: [['redis', 'Redis'], ['postgres', 'Postgres'], ['mail', 'Mail Relay'], ['dns', 'DNS']] },
];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const statusOf = s => {
  const x = String(s || '').toLowerCase();
  if (['ok', 'healthy', 'pass'].includes(x)) return 'ok';
  if (['warn', 'degraded', 'warning', 'skipped'].includes(x)) return 'warn';
  if (['bad', 'error', 'fail', 'failed', 'down'].includes(x)) return 'bad';
  return 'dark';
};

export class Console {
  constructor({ root } = {}) {
    this.root = root;
    this.nodes = new Map();
    this.history = [];
    this.firstLoad = true;
  }

  async init() {
    this.render();
    this.bind();
    await this.load();
    this.timer = setInterval(() => this.load(), 15000);
    return this;
  }

  render() {
    const cells = ZONES.map(z => {
      const tiles = z.nodes.map(([key, label], i) => {
        const x = z.x + (i % 4) * 105, y = z.y + Math.floor(i / 4) * 74;
        return `<g class="tile" data-key="${esc(key)}" transform="translate(${x} ${y})" role="img" aria-label="${esc(label)}">
          <polygon class="tile-top" points="46,0 92,24 46,48 0,24"/>
          <polygon class="tile-left" points="0,24 46,48 46,63 0,39"/>
          <polygon class="tile-right" points="46,48 92,24 92,39 46,63"/>
          <circle class="tile-pulse" cx="46" cy="22" r="5"/>
          <text class="tile-label" x="46" y="84" text-anchor="middle">${esc(label)}</text>
          <title>${esc(label)} — no data</title>
        </g>`;
      }).join('');
      return `<g class="zone" data-zone="${z.id}">
        <text class="zone-label" x="${z.x}" y="${z.y - 22}">${esc(z.label)}</text>${tiles}</g>`;
    }).join('');

    this.root.innerHTML = `
      <div class="console">
        <header class="console-head">
          <div><h1>Narad</h1><p>Infrastructure, alive</p></div>
          <div class="console-meta"><span id="con-live" class="live-dot">○ connecting</span><span id="con-up">— uptime</span><span id="con-sync">—</span></div>
        </header>
        <section class="map-wrap" aria-label="Live service map">
          <svg viewBox="0 0 760 560" class="map" preserveAspectRatio="xMidYMid meet">
            <g class="flows">
              <path d="M250 120 Q390 40 520 120"/><path d="M250 400 Q390 320 520 400"/>
              <path d="M300 190 Q380 280 300 370"/><path d="M570 190 Q650 280 570 370"/>
              <path d="M250 130 Q420 300 570 400"/><path d="M520 390 Q360 260 250 130"/>
            </g>
            ${cells}
          </svg>
          <div class="map-legend"><span class="ok">operational</span><span class="warn">degraded</span><span class="bad">outage</span><span class="dark">unknown</span></div>
        </section>
        <section class="converse" aria-label="Talk to Narad">
          <div id="chat-log" class="chat-log" role="log" aria-live="polite"><div class="chat-msg narad">Ask about any service: “status of sampada”, “health”, “what needs you”.</div></div>
          <form id="chat-form" class="chat-form">
            <input id="chat-input" type="text" placeholder="Ask Narad…" aria-label="Message Narad" autocomplete="off">
            <button type="submit" aria-label="Send">Send</button>
          </form>
        </section>
      </div>`;
  }

  bind() {
    this.root.querySelector('#chat-form').addEventListener('submit', e => { e.preventDefault(); this.send(); });
    this.root.querySelectorAll('.tile').forEach(t => t.addEventListener('click', () => {
      const input = this.root.querySelector('#chat-input');
      input.value = `status of ${t.dataset.key}`;
      input.focus();
    }));
  }

  async load() {
    try {
      const snap = await api.get('/api/collider/state');
      const map = new Map();
      for (const run of snap.runs || []) for (const c of ((run.plugin_results || {}).health || [])) {
        const key = (c.details || {}).endpoint || String(c.check || '').replace(/^health:/, '');
        if (key && !map.has(key)) map.set(key, { status: statusOf(c.status), latency: (c.details || {}).response_time_ms });
      }
      this.nodes = map;
      let ok = 0, total = 0;
      this.root.querySelectorAll('.tile').forEach(t => {
        const hit = [...map.keys()].find(k => k.toLowerCase().includes(t.dataset.key.toLowerCase()));
        const s = hit ? map.get(hit).status : 'dark';
        t.dataset.status = s;
        t.querySelector('title').textContent = `${t.getAttribute('aria-label')} — ${s}${hit && map.get(hit).latency ? ' · ' + Math.round(map.get(hit).latency) + 'ms' : ''}`;
        if (s !== 'dark') { total++; if (s === 'ok') ok++; }
      });
      const pct = total ? Math.round(ok / total * 100) : 0;
      this.root.querySelector('#con-up').textContent = `${pct}% healthy`;
      this.root.querySelector('#con-sync').textContent = `sync ${snap.ts ? new Date(snap.ts * 1000).toLocaleTimeString() : '—'}`;
      this.root.querySelector('#con-live').textContent = '● live';
      this.root.querySelector('#con-live').classList.add('is-live');
    } catch (e) {
      this.root.querySelector('#con-live').textContent = '○ offline';
      if (this.firstLoad) this.addChat('narad', 'Live status is unavailable right now. I can still answer general questions.');
    }
    this.firstLoad = false;
  }

  addChat(who, text) {
    const log = this.root.querySelector('#chat-log');
    const el = document.createElement('div');
    el.className = `chat-msg ${who}`;
    el.textContent = text;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  async send() {
    const input = this.root.querySelector('#chat-input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    this.addChat('you', text);
    const wait = this.addChat('narad', '…');
    try {
      const res = await api.post('/api/ask', { text, read_only: true });
      wait.textContent = res.answer || res.error || 'No answer.';
    } catch (e) {
      wait.textContent = `I could not answer: ${e.message}`;
    }
    return wait;
  }

  destroy() { clearInterval(this.timer); }
}
export default Console;
