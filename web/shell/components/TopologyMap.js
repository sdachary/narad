/**
 * Topology Map - Force-directed graph visualization for service topology
 * Shows services as nodes with connections, health status, and real-time updates
 */

export class TopologyMap {
  constructor(options = {}) {
    this.container = options.container;
    this.onNodeClick = options.onNodeClick || (() => {});

    this.nodes = [];
    this.edges = [];
    this.trails = [];
    this.selectedNode = null;
    this.hoveredNode = null;
    this.animationId = null;
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.canvas = null;
    this.ctx = null;

    this.NODE_TYPES = [
      { type: 'core', count: 4, color: '#00ffc8', label: 'CORE', radius: 14 },
      { type: 'service', count: 8, color: '#00d4ff', label: 'SERVICE', radius: 10 },
      { type: 'infra', count: 10, color: '#ffbe0b', label: 'INFRA', radius: 9 },
      { type: 'edge', count: 4, color: '#ff2d55', label: 'EDGE', radius: 8 },
    ];
  }

  async initialize() {
    if (!this.container) throw new Error('Container element required');
    this.canvas = document.getElementById('topologyCanvas') || this.createCanvas();
    this.ctx = this.canvas.getContext('2d');
    this.createNodes();
    this.createEdges();
    this.setupEventListeners();
    this.handleResize();
    this.animate();
    return this;
  }

  createCanvas() {
    const canvas = document.createElement('canvas');
    canvas.id = 'topologyCanvas';
    canvas.style.cssText = 'width:100%;height:100%;display:block';
    this.container.appendChild(canvas);
    return canvas;
  }

  createNodes() {
    let id = 0;
    this.NODE_TYPES.forEach((nt) => {
      for (let i = 0; i < nt.count; i++) {
        this.nodes.push({
          id: id++,
          type: nt.type,
          label: `${nt.label}-${String(i + 1).padStart(2, '0')}`,
          color: nt.color,
          radius: nt.radius,
          x: Math.random() * 700 + 50,
          y: Math.random() * 400 + 50,
          vx: 0,
          vy: 0,
          fx: null,
          fy: null,
          connections: [],
          data: {
            cpu: (Math.random() * 60 + 10).toFixed(1),
            mem: (Math.random() * 70 + 20).toFixed(1),
            latency: (Math.random() * 50 + 5).toFixed(1),
            throughput: Math.floor(Math.random() * 5000 + 1000),
            uptime: Math.floor(Math.random() * 1000 + 100),
          },
        });
      }
    });
  }

  createEdges() {
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const dx = this.nodes[i].x - this.nodes[j].x;
        const dy = this.nodes[i].y - this.nodes[j].y;
        const dist = Math.hypot(dx, dy);
        if (dist < 250 && Math.random() < 0.3) {
          this.addEdge(i, j, dist * 0.8);
        } else if (
          this.nodes[i].connections.length < 6 &&
          this.nodes[j].connections.length < 6 &&
          dist < 300 &&
          Math.random() < 0.15
        ) {
          this.addEdge(i, j, dist * 0.8);
        }
      }
    }

    // Ensure every node has at least one connection
    this.nodes.forEach((node, i) => {
      if (node.connections.length > 0) return;
      const nearest = this.nodes
        .filter((_, idx) => idx !== i)
        .reduce((a, b) =>
          Math.hypot(a.x - node.x, a.y - node.y) < Math.hypot(b.x - node.x, b.y - node.y) ? a : b
        );
      this.addEdge(i, this.nodes.indexOf(nearest), 150);
    });
  }

  addEdge(source, target, length) {
    const idx = this.edges.length;
    this.edges.push({ source, target, length });
    this.nodes[source].connections.push({ to: target, edgeIdx: idx });
    this.nodes[target].connections.push({ to: source, edgeIdx: idx });
  }

  setupEventListeners() {
    this.onClick = (e) => this.handleClick(e);
    this.onMouseMove = (e) => this.handleMouseMove(e);
    this.onResize = () => this.handleResize();
    this.canvas.addEventListener('click', this.onClick);
    this.canvas.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('resize', this.onResize);
  }

  pointFromEvent(e) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  nodeAt(point) {
    let hit = null;
    let minDist = Infinity;
    this.nodes.forEach((node, idx) => {
      const d = Math.hypot(node.x - point.x, node.y - point.y);
      if (d < node.radius + 10 && d < minDist) {
        minDist = d;
        hit = idx;
      }
    });
    return hit;
  }

  handleClick(e) {
    const hit = this.nodeAt(this.pointFromEvent(e));
    if (hit !== null) this.selectNode(hit);
    else if (this.selectedNode !== null) this.deselectNode();
  }

  handleMouseMove(e) {
    this.hoveredNode = this.nodeAt(this.pointFromEvent(e));
  }

  selectNode(idx) {
    this.deselectNode();
    this.selectedNode = idx;
    this.nodes[idx].selected = true;
    this.showNodeDetail(this.nodes[idx]);
    this.onNodeClick(this.nodes[idx]);
  }

  deselectNode() {
    if (this.selectedNode === null) return;
    this.nodes[this.selectedNode].selected = false;
    this.selectedNode = null;
    const detail = document.getElementById('detailContent');
    if (detail) detail.innerHTML = '<p class="text-center text-white/40 py-8">Click a node to inspect</p>';
  }

  showNodeDetail(node) {
    const detail = document.getElementById('detailContent');
    if (detail) detail.innerHTML = this.renderNodeDetail(node);
  }

  renderNodeDetail(node) {
    return `
      <div class="flex items-center gap-4 mb-4">
        <div class="w-10 h-10 rounded-xl flex items-center justify-center" style="background:${node.color}22">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${node.color}" stroke-width="2.5">
            <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
          </svg>
        </div>
        <div>
          <h4 class="font-semibold">${node.label}</h4>
          <p class="text-xs mono" style="color:${node.color}">${node.type.toUpperCase()}</p>
        </div>
      </div>
      <div class="space-y-2">
        <div class="metric-row"><span class="metric-label">Type</span><span class="metric-value mono capitalize">${node.type}</span></div>
        <div class="metric-row"><span class="metric-label">Connections</span><span class="metric-value mono">${node.connections.length}</span></div>
        <div class="metric-row"><span class="metric-label">CPU</span><span class="metric-value mono">${node.data.cpu}%</span></div>
        <div class="metric-row"><span class="metric-label">Memory</span><span class="metric-value mono">${node.data.mem}%</span></div>
        <div class="metric-row"><span class="metric-label">Latency</span><span class="metric-value mono">${node.data.latency}ms</span></div>
        <div class="metric-row"><span class="metric-label">Throughput</span><span class="metric-value mono">${node.data.throughput}/s</span></div>
        <div class="metric-row"><span class="metric-label">Uptime</span><span class="metric-value mono">${node.data.uptime}h</span></div>
      </div>
    `;
  }

  handleResize() {
    if (!this.canvas || !this.container) return;
    const rect = this.container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, rect.width * dpr);
    this.canvas.height = Math.max(1, rect.height * dpr);
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  get size() {
    const dpr = window.devicePixelRatio || 1;
    return { width: this.canvas.width / dpr, height: this.canvas.height / dpr };
  }

  updatePhysics() {
    const { width, height } = this.size;

    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const dx = this.nodes[j].x - this.nodes[i].x;
        const dy = this.nodes[j].y - this.nodes[i].y;
        const dist = Math.hypot(dx, dy) || 1;
        const force = 8000 / (dist * dist);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        this.nodes[i].vx -= fx;
        this.nodes[i].vy -= fy;
        this.nodes[j].vx += fx;
        this.nodes[j].vy += fy;
      }
    }

    this.edges.forEach((e) => {
      const a = this.nodes[e.source];
      const b = this.nodes[e.target];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const force = 0.015 * (dist - (e.length || 120));
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    });

    this.nodes.forEach((n) => {
      n.vx += (width / 2 - n.x) * 0.0005;
      n.vy += (height / 2 - n.y) * 0.0005;
      n.x = n.fx !== null ? n.fx : Math.max(30, Math.min(width - 30, (n.vx *= 0.85) + n.x));
      n.y = n.fy !== null ? n.fy : Math.max(30, Math.min(height - 30, (n.vy *= 0.85) + n.y));
    });

    const count = document.getElementById('liveNodeCount');
    if (count) count.textContent = this.nodes.length;
  }

  draw() {
    const ctx = this.ctx;
    const { width, height } = this.size;
    ctx.fillStyle = 'rgba(2,2,4,0.3)';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(255,255,255,0.02)';
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 50) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
    }
    for (let y = 0; y < height; y += 50) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
    }

    this.edges.forEach((e) => {
      const a = this.nodes[e.source];
      const b = this.nodes[e.target];
      if (Math.hypot(b.x - a.x, b.y - a.y) > 400) return;
      const gradient = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      gradient.addColorStop(0, `${a.color}40`);
      gradient.addColorStop(1, `${b.color}40`);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = gradient;
      ctx.lineWidth = 1;
      ctx.stroke();

      if (!this.reduceMotion && Math.random() < 0.008) {
        this.trails.push({
          x: a.x + Math.random() * (b.x - a.x),
          y: a.y + Math.random() * (b.y - a.y),
          vx: (Math.random() - 0.5) * 2,
          vy: (Math.random() - 0.5) * 2,
          life: 1,
          color: a.color,
        });
      }
    });

    this.trails = this.trails.filter((t) => {
      t.life -= 0.02;
      t.x += t.vx;
      t.y += t.vy;
      t.vx *= 0.98;
      t.vy *= 0.98;
      if (t.life <= 0) return false;
      ctx.beginPath();
      ctx.arc(t.x, t.y, 2 * t.life, 0, Math.PI * 2);
      ctx.fillStyle = `${t.color}${Math.floor(t.life * 255).toString(16).padStart(2, '0')}`;
      ctx.fill();
      return true;
    });

    this.nodes.forEach((n, idx) => {
      const glow = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.radius * 3);
      glow.addColorStop(0, `${n.color}40`);
      glow.addColorStop(1, `${n.color}00`);
      ctx.beginPath(); ctx.arc(n.x, n.y, n.radius * 3, 0, Math.PI * 2);
      ctx.fillStyle = glow; ctx.fill();

      ctx.beginPath(); ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
      ctx.fillStyle = `${n.color}20`; ctx.fill();
      ctx.strokeStyle = n.color; ctx.lineWidth = 2; ctx.stroke();

      ctx.beginPath(); ctx.arc(n.x, n.y, n.radius * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = n.color; ctx.fill();

      if (idx === this.selectedNode || idx === this.hoveredNode) {
        ctx.beginPath(); ctx.arc(n.x, n.y, n.radius + 6, 0, Math.PI * 2);
        ctx.strokeStyle = idx === this.selectedNode ? '#00ffc8' : n.color;
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 4]); ctx.stroke(); ctx.setLineDash([]);
      }

      if (n.radius > 9) {
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.textAlign = 'center';
        ctx.fillText(n.label, n.x, n.y + n.radius + 14);
      }
    });

    if (this.selectedNode !== null) {
      const n = this.nodes[this.selectedNode];
      n.connections.forEach((conn) => {
        const target = this.nodes[conn.to];
        ctx.beginPath();
        ctx.moveTo(n.x, n.y);
        ctx.lineTo(target.x, target.y);
        ctx.strokeStyle = '#00ffc880';
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 5]); ctx.stroke(); ctx.setLineDash([]);
      });
    }
  }

  update() {
    // Physics is driven by the render loop; kept for ShellApp's component contract.
  }

  animate() {
    this.updatePhysics();
    this.draw();
    this.animationId = requestAnimationFrame(() => this.animate());
  }

  destroy() {
    if (this.animationId) cancelAnimationFrame(this.animationId);
    if (this.canvas) {
      this.canvas.removeEventListener('click', this.onClick);
      this.canvas.removeEventListener('mousemove', this.onMouseMove);
    }
    window.removeEventListener('resize', this.onResize);
    this.nodes = [];
    this.edges = [];
    this.trails = [];
    this.animationId = null;
  }
}

export default TopologyMap;
