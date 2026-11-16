/**
 * U5: 3D presence — a pseudo-3D perspective projection of live narad nodes.
 * Nodes are seeded from the state snapshot; status pulses come from typed events.
 */
import { api } from '../utils/api.js';

const ROLES = [
  { label: 'orchestrator', color: '#00ffc8' },
  { label: 'checkwatch', color: '#00d4ff' },
  { label: 'dryrun', color: '#ffbe0b' },
  { label: 'needsyou', color: '#ff2d55' },
  { label: 'killswitch', color: '#a855f7' },
  { label: 'gitops', color: '#22c55e' },
];

export class Presence {
  constructor(options = {}) {
    this.container = options.container;
    this.nodes = [];
    this.angle = 0;
    this.running = false;
    this.stream = null;
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  async initialize() {
    if (!this.container) throw new Error('Container element required');
    this.container.innerHTML = `
      <div class="presence-card">
        <div class="col-head"><div>
          <h3 class="card-title">3D Presence</h3>
          <p class="col-sub">Live agent constellation · perspective projection</p>
        </div><span id="prs-status" class="col-conn down">○ connecting</span></div>
        <canvas id="prs-canvas" class="prs-canvas"></canvas>
        <div id="prs-legend" class="prs-legend"></div>
      </div>`;
    this.canvas = this.container.querySelector('#prs-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.seedNodes();
    this.renderLegend();
    this.resize();
    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);

    try {
      const snap = await api.get('/api/state/snapshot');
      this.applySnapshot(snap);
    } catch { /* presence still renders seeded nodes */ }
    this.stream = api.stream({
      types: ['state', 'run_spawned', 'run_completed', 'needs_you', 'freeze'],
      onEvent: (e) => this.onEvent(e),
      onStatus: (s) => {
        const el = this.container.querySelector('#prs-status');
        el.textContent = s === 'live' ? '● live' : '○ reconnecting';
        el.className = `col-conn ${s === 'live' ? 'live' : 'down'}`;
      },
    });
    this.animate();
    return this;
  }

  seedNodes() {
    this.nodes = ROLES.map((role, i) => {
      const phi = Math.acos(1 - 2 * (i + 0.5) / ROLES.length);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      return {
        ...role,
        x: Math.sin(phi) * Math.cos(theta),
        y: Math.sin(phi) * Math.sin(theta),
        z: Math.cos(phi),
        scale: 1,
        pulse: 0,
      };
    });
  }

  applySnapshot(snap) {
    if (!snap) return;
    const activeRuns = (snap.runs || []).filter((r) => r.status === 'running').length;
    const node = this.nodes.find((n) => n.label === 'orchestrator');
    if (node) node.pulse = Math.min(1, activeRuns / 5);
    this.frozen = !!snap.frozen;
  }

  onEvent(event) {
    const map = { run_spawned: 'orchestrator', run_completed: 'gitops', needs_you: 'needsyou', freeze: 'killswitch', state: 'orchestrator' };
    const label = map[event.type];
    const node = this.nodes.find((n) => n.label === label);
    if (node) node.pulse = 1;
    if (event.type === 'state') this.applySnapshot(event.payload);
  }

  renderLegend() {
    this.container.querySelector('#prs-legend').innerHTML = this.nodes.map((n) =>
      `<span><i style="background:${n.color}"></i>${n.label}</span>`).join('');
  }

  resize() {
    const rect = this.container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, rect.width * dpr);
    this.canvas.height = Math.max(1, (rect.height - 90) * dpr);
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${Math.max(120, rect.height - 90)}px`;
    this.dpr = dpr;
  }

  project(node) {
    // Rotate around Y, then perspective divide
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    const rx = node.x * c - node.z * s;
    const rz = node.x * s + node.z * c;
    const depth = 3.2;
    const k = depth / (depth + rz);
    return {
      x: this.canvas.width / (2 * this.dpr) + rx * k * 150,
      y: this.canvas.height / (2 * this.dpr) + node.y * k * 150,
      k,
      front: rz > 0,
    };
  }

  animate() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const w = this.canvas.width / this.dpr, h = this.canvas.height / this.dpr;
    ctx.clearRect(0, 0, w, h);

    const projected = this.nodes
      .map((n) => ({ node: n, ...this.project(n) }))
      .sort((a, b) => a.k - b.k);

    // connections
    ctx.lineWidth = 1;
    for (let i = 0; i < projected.length; i++) {
      for (let j = i + 1; j < projected.length; j++) {
        const a = projected[i], b = projected[j];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = `rgba(120,160,220,${0.05 + 0.1 * Math.min(a.k, b.k)})`;
        ctx.stroke();
      }
    }

    for (const p of projected) {
      const r = (4 + p.node.pulse * 5) * p.k;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 2.4, 0, Math.PI * 2);
      ctx.fillStyle = hexAlpha(p.node.color, 0.12);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1, r), 0, Math.PI * 2);
      ctx.fillStyle = p.node.color;
      ctx.fill();
      ctx.font = `${Math.max(9, 10 * p.k)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = `rgba(255,255,255,${p.front ? 0.85 : 0.35})`;
      ctx.textAlign = 'center';
      ctx.fillText(p.node.label, p.x, p.y - r - 7);
      p.node.pulse *= 0.96;
    }

    if (!this.reduceMotion && !(document.body.classList.contains('lite'))) this.angle += 0.004;
    this.raf = requestAnimationFrame(() => this.animate());
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    this.stream?.close();
  }
}

function hexAlpha(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export default Presence;
