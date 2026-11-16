/**
 * Orb Companion - 3D Force-Directed Graph Visualization
 * Displays nodes as orbiting orbs with particle trails and physics simulation
 */

export class OrbCompanion {
  constructor(options = {}) {
    this.container = options.container;
    this.onNodeSelect = options.onNodeSelect || (() => {});
    this.onNodeHover = options.onNodeHover || (() => {});
    
    this.nodes = [];
    this.edges = [];
    this.trails = [];
    this.selectedNode = null;
    this.layout = 'force'; // force, circular, grid, spiral
    this.animationId = null;
    this.trails = [];
    this.throughputHistory = [];
    this.throughputIndex = 0;
    
    // Physics constants
    this.physics = {
      repulsion: 8000,
      spring: 0.02,
      damping: 0.85,
      centerGravity: 0.0005,
      maxVelocity: 10,
    };
    
    this.canvas = null;
    this.ctx = null;
    this.animationId = null;
    this.lastTime = 0;
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    
    // Node types with colors
    this.NODE_TYPES = [
      { type: 'core', count: 4, color: '#00ffc8', label: 'CORE', radius: 14 },
      { type: 'service', count: 8, color: '#00d4ff', label: 'SERVICE', radius: 10 },
      { type: 'infra', count: 10, color: '#ffbe0b', label: 'INFRA', radius: 9 },
      { type: 'edge', count: 4, color: '#ff2d55', label: 'EDGE', radius: 8 }
    ];
    
    this.STATIONS = [
      { name: 'POLL', sub: 'Notion ACHA board · 60 s' },
      { name: 'PICK', sub: 'pick_next · card check' },
      { name: 'EXECUTE', sub: 'opencode · free models' },
      { name: 'VERIFY', sub: 'tests and verify pass' },
      { name: 'APPROVE', sub: 'owner gate · /approve' },
      { name: 'PUSH', sub: 'branch narad/<card>' }
    ];
  }

  async initialize() {
    this.canvas = (this.container && this.container.tagName === 'CANVAS')
      ? this.container
      : this.createCanvas();
    this.ctx = this.canvas.getContext('2d');
    
    this.setupCanvas();
    this.createNodes();
    this.createEdges();
    this.setupEventListeners();
    this.startRenderLoop();
    
    return this;
  }

  createCanvas() {
    const canvas = document.createElement('canvas');
    canvas.id = 'orb-canvas';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    this.container.appendChild(canvas);
    return canvas;
  }

  setupCanvas() {
    const rect = this.container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = rect.width * window.devicePixelRatio;
    this.canvas.height = rect.height * window.devicePixelRatio;
    this.canvas.style.width = rect.width + 'px';
    this.canvas.style.height = rect.height + 'px';
    this.ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
  }

  createNodes() {
    let id = 0;
    this.NODE_TYPES.forEach(nt => {
      for (let i = 0; i < nt.count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = 100 + Math.random() * 200;
        this.nodes.push({
          id: id++,
          type: nt.type,
          label: `${nt.label}-${String(i+1).padStart(2,'0')}`,
          color: nt.color,
          radius: nt.radius,
          x: Math.random() * 800 + 100,
          y: Math.random() * 500 + 100,
          vx: 0, vy: 0,
          fx: null, fy: null,
          connections: [],
          data: {
            cpu: (Math.random() * 60 + 10).toFixed(1),
            mem: (Math.random() * 70 + 20).toFixed(1),
            latency: (Math.random() * 50 + 5).toFixed(1),
            throughput: Math.floor(Math.random() * 5000 + 1000),
            uptime: Math.floor(Math.random() * 1000 + 100)
          }
        });
      }
    });
  }

  createEdges() {
    // Connect nearby nodes
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const dx = this.nodes[j].x - this.nodes[i].x;
        const dy = this.nodes[j].y - this.nodes[i].y;
        const dist = Math.hypot(dx, dy);
        if (dist < 250 && Math.random() < 0.3) {
          this.edges.push({ source: i, target: j, length: dist * 0.8 });
        }
        if (this.nodes[i].connections.length < 6 && this.nodes[j].connections.length < 6 && dist < 300 && Math.random() < 0.15) {
          this.edges.push({ source: i, target: j, length: dist * 0.8 });
        }
      }
    }
    
    // Ensure connectivity - connect each node to at least one other
    this.nodes.forEach((n, i) => {
      if (n.connections.length === 0) {
        const others = this.nodes.filter((_, idx) => idx !== i);
        const nearest = others.reduce((a, b) => 
          Math.hypot(a.x - this.nodes[i].x, a.y - this.nodes[i].y) < 
          Math.hypot(b.x - this.nodes[i].x, b.y - this.nodes[i].y) ? a : b
        );
        this.edges.push({ source: i, target: this.nodes.indexOf(nearest), length: 150 });
      }
    });
    
    // Build connection lists
    this.edges.forEach((e, idx) => {
      this.nodes[e.source].connections.push({ to: e.target, edgeIdx: idx });
      this.nodes[e.target].connections.push({ to: e.source, edgeIdx: idx });
    });
  }

  setupEventListeners() {
    this.canvas.addEventListener('click', (e) => this.handleClick(e));
    this.canvas.addEventListener('mousemove', (e) => this.handleMouseMove(e));
    window.addEventListener('resize', () => this.handleResize());
  }

  handleClick(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - this.canvas.offsetLeft;
    const y = e.clientY - this.canvas.offsetTop;
    
    let clicked = null;
    let minDist = Infinity;
    
    this.nodes.forEach((n, idx) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < n.radius + 10 && d < minDist) {
        minDist = d;
        clicked = idx;
      }
    });
    
    if (clicked !== null) {
      this.selectNode(clicked);
    } else if (this.selectedNode !== null) {
      this.selectedNode = null;
      this.renderNodeDetails(null);
    }
  }

  handleMouseMove(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - this.canvas.offsetLeft;
    const y = e.clientY - this.canvas.offsetTop;
    
    let hovered = null;
    let minDist = Infinity;
    this.nodes.forEach((n, idx) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < n.radius + 10 && d < minDist) {
        minDist = d;
        hovered = idx;
      }
    });
    
    this.nodes.forEach((n, idx) => {
      n.hovered = idx === hovered;
    });
  }

  selectNode(idx) {
    if (this.selectedNode !== null && this.selectedNode !== idx) {
      this.nodes[this.selectedNode].selected = false;
    }
    this.selectedNode = idx;
    this.nodes[idx].selected = true;
    this.showNodeDetail(this.nodes[idx]);
  }

  showNodeDetail(node) {
    const detailEl = document.getElementById('orbDetailPanel');
    if (detailEl) {
      detailEl.innerHTML = this.renderNodeDetail(node);
    }
  }

  renderNodeDetail(node) {
    return `
      <div class="flex items-center gap-4 mb-4">
        <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-${node.color} to-transparent flex items-center justify-center">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#020202" stroke-width="2.5">
            <circle cx="12" cy="12" r="10"/>
            <path d="M12 6v6l4 2"/>
            <circle cx="12" cy="12" r="4" stroke-width="1.5" fill="none"/>
          </svg>
        </div>
        <div>
          <h4 class="font-semibold">${node.label}</h4>
          <p class="text-xs mono text-${node.color}">${node.type.toUpperCase()}</p>
        </div>
      </div>
      <div class="space-y-2">
        <div class="metric-row"><span class="metric-label">Type</span><span class="metric-value mono capitalize">${node.type}</span></div>
        <div class="metric-row"><span class="metric-label">Connections</span><span class="metric-value mono">${this.nodes[node.id].connections.length}</span></div>
        <div class="metric-row"><span class="metric-label">CPU</span><span class="metric-value mono">${node.data.cpu}%</span></div>
        <div class="metric-row"><span class="metric-label">Memory</span><span class="metric-value mono">${node.data.mem}%</span></div>
        <div class="metric-row"><span class="metric-label">Latency</span><span class="metric-value mono">${node.data.latency}ms</span></div>
        <div class="metric-row"><span class="metric-label">Throughput</span><span class="metric-value mono">${node.data.throughput}/s</span></div>
        <div class="metric-row"><span class="metric-label">Uptime</span><span class="metric-value mono">${node.data.uptime}h</span></div>
      </div>
    `;
  }

  startRenderLoop() {
    const animate = () => {
      this.updatePhysics();
      this.draw();
      this.animationId = requestAnimationFrame(() => this.animate());
    };
    this.animate();
  }

  animate() {
    this.updatePhysics();
    this.draw();
    this.animationId = requestAnimationFrame(() => this.animate());
  }

  updatePhysics() {
    const k = 0.02; // spring constant
    const repulsion = 8000;
    const damping = 0.9;
    const centerX = this.canvas.width / 2 / (window.devicePixelRatio || 1);
    const centerY = this.canvas.height / 2 / (window.devicePixelRatio || 1);
    
    // Repulsion between all nodes
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const dx = this.nodes[j].x - this.nodes[i].x;
        const dy = this.nodes[j].y - this.nodes[i].y;
        const dist = Math.hypot(dx, dy) || 1;
        const force = 8000 / (dist * dist);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        this.nodes[i].vx -= fx; this.nodes[i].vy -= fy;
        this.nodes[j].vx += fx; this.nodes[j].vy += fy;
      }
    }
    
    // Spring forces (edges)
    this.edges.forEach(e => {
      const a = this.nodes[e.source];
      const b = this.nodes[e.target];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const force = 0.015 * (dist - 120);
      const fx = (dx / dist) * 0.02;
      const fy = (dy / dist) * 0.02;
      a.vx += fx; a.vy += fy;
      b.vx -= fx; b.vy -= fy;
    });
    
    // Center gravity
    this.nodes.forEach(n => {
      const dx = centerX - n.x;
      const dy = centerY - n.y;
      n.vx += dx * 0.0005;
      n.vy += dy * 0.0005;
    });
    
    // Update positions
    this.nodes.forEach(n => {
      if (n.fx !== null) { n.x = n.fx; n.vx = 0; }
      else { n.vx *= 0.85; n.x += n.vx; }
      if (n.fy !== null) { n.y = n.fy; n.vy = 0; }
      else { n.vy *= 0.85; n.y += n.vy; }
      
      // Bounds
      n.x = Math.max(50, Math.min(this.canvas.width / (window.devicePixelRatio || 1) - 50, n.x));
      n.y = Math.max(50, Math.min(this.canvas.height / (window.devicePixelRatio || 1) - 50, n.y));
    });
    
    // Update edge count display (element is optional in the shell layout)
    const nodeCount = document.getElementById('liveNodeCount');
    if (nodeCount) nodeCount.textContent = this.nodes.length;
  }

  draw(ctx) {
    const rect = this.canvas.getBoundingClientRect();
    const width = this.canvas.width / (window.devicePixelRatio || 1);
    const height = this.canvas.height / (window.devicePixelRatio || 1);
    
    // Clear with fade trail effect
    this.ctx.fillStyle = 'rgba(2,2,4,0.3)';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    
    // Draw grid
    this.ctx.strokeStyle = 'rgba(255,255,255,0.02)';
    this.ctx.lineWidth = 1;
    for (let x = 0; x < this.canvas.width; x += 50) {
      this.ctx.beginPath(); this.ctx.moveTo(x, 0); this.ctx.lineTo(x, this.canvas.height); this.ctx.stroke();
    }
    for (let y = 0; y < this.canvas.height; y += 50) {
      this.ctx.beginPath(); this.ctx.moveTo(0, y); this.ctx.lineTo(this.canvas.width, y); this.ctx.stroke();
    }
    
    // Draw edges
    this.edges.forEach((e, idx) => {
      const a = this.nodes[e.source];
      const b = this.nodes[e.target];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      
      if (dist > 400) return;
      
      // Add trail particles occasionally
      if (Math.random() < 0.008) {
        this.trails.push({
          x: a.x + Math.random() * dx,
          y: a.y + Math.random() * dy,
          vx: (Math.random() - 0.5) * 2,
          vy: (Math.random() - 0.5) * 2,
          life: 1,
          color: this.nodes[e.source].color
        });
      }
      
      // Draw edge
      const gradient = this.ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      gradient.addColorStop(0, a.color + '40');
      gradient.addColorStop(1, b.color + '40');
      
      this.ctx.beginPath();
      this.ctx.moveTo(a.x, a.y);
      this.ctx.lineTo(b.x, b.y);
      this.ctx.strokeStyle = gradient;
      this.ctx.lineWidth = 1;
      this.ctx.stroke();
    });
    
    // Draw trails (drop dead particles before drawing to avoid negative radius)
    this.trails = this.trails.filter(t => {
      t.life -= 0.02;
      if (t.life <= 0) return false;
      t.x += t.vx; t.y += t.vy;
      t.vx *= 0.98; t.vy *= 0.98;
      this.ctx.beginPath();
      this.ctx.arc(t.x, t.y, 2 * t.life, 0, Math.PI * 2);
      this.ctx.fillStyle = t.color + Math.floor(t.life * 255).toString(16).padStart(2, '0');
      this.ctx.fill();
      return true;
    });
    
    // Draw nodes
    this.nodes.forEach((n, idx) => {
      // Glow
      const gradient = this.ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.radius * 3);
      gradient.addColorStop(0, n.color + '40');
      gradient.addColorStop(1, n.color + '00');
      this.ctx.beginPath();
      this.ctx.arc(n.x, n.y, n.radius * 3, 0, Math.PI * 2);
      this.ctx.fillStyle = gradient;
      this.ctx.fill();
      
      // Node body
      this.ctx.beginPath();
      this.ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
      this.ctx.fillStyle = n.color + '20';
      this.ctx.fill();
      this.ctx.strokeStyle = n.color;
      this.ctx.lineWidth = 2;
      this.ctx.stroke();
      
      // Inner core
      this.ctx.beginPath();
      this.ctx.arc(n.x, n.y, n.radius * 0.4, 0, Math.PI * 2);
      this.ctx.fillStyle = n.color;
      this.ctx.fill();
      
      // Selection ring
      if (idx === this.selectedNode) {
        this.ctx.beginPath();
        this.ctx.arc(n.x, n.y, n.radius + 6, 0, Math.PI * 2);
        this.ctx.strokeStyle = '#00ffc8';
        this.ctx.lineWidth = 2;
        this.ctx.setLineDash([8, 4]);
        this.ctx.stroke();
        this.ctx.setLineDash([]);
      }
      
      // Label for larger nodes
      if (n.radius > 9) {
        this.ctx.font = '10px "JetBrains Mono"';
        this.ctx.fillStyle = 'rgba(255,255,255,0.7)';
        this.ctx.textAlign = 'center';
        this.ctx.fillText(n.label, n.x, n.y + n.radius + 14);
      }
    });
    
    // Draw trails for selected node
    if (this.selectedNode !== null) {
      const n = this.nodes[this.selectedNode];
      n.connections.forEach(conn => {
        const target = this.nodes[conn.to];
        this.ctx.beginPath();
        this.ctx.moveTo(this.nodes[this.selectedNode].x, this.nodes[this.selectedNode].y);
        this.ctx.lineTo(target.x, target.y);
        this.ctx.strokeStyle = '#00ffc880';
        this.ctx.lineWidth = 2;
        this.ctx.setLineDash([10, 5]);
        this.ctx.stroke();
        this.ctx.setLineDash([]);
      });
    }
  }

  handleResize() {
    const rect = this.container.getBoundingClientRect();
    this.canvas.width = rect.width * devicePixelRatio;
    this.canvas.height = rect.height * devicePixelRatio;
    this.canvas.style.width = rect.width + 'px';
    this.canvas.style.height = rect.height + 'px';
    this.ctx.scale(devicePixelRatio, devicePixelRatio);
  }

  handleResize() {
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width * devicePixelRatio;
    this.canvas.height = rect.height * devicePixelRatio;
    this.canvas.style.width = rect.width + 'px';
    this.canvas.style.height = rect.height + 'px';
    this.ctx.scale(devicePixelRatio, devicePixelRatio);
  }

  handleClick(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - this.canvas.offsetLeft;
    const y = e.clientY - this.canvas.offsetTop;
    
    let clicked = null;
    let minDist = Infinity;
    this.nodes.forEach((n, idx) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < n.radius + 10 && d < minDist) {
        minDist = d;
        clicked = idx;
      }
    });
    
    if (clicked !== null) {
      this.selectNode(clicked);
    } else if (this.selectedNode !== null) {
      this.deselectNode();
    }
  }

  handleMouseMove(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - this.canvas.offsetLeft;
    const y = e.clientY - this.canvas.offsetTop;
    
    let hovered = null;
    let minDist = Infinity;
    this.nodes.forEach((n, idx) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < n.radius + 10 && d < minDist) {
        minDist = d;
        hovered = idx;
      }
    });
    
    this.nodes.forEach((n, idx) => {
      n.hovered = idx === hovered;
    });
  }

  selectNode(idx) {
    if (this.selectedNode !== null && this.selectedNode !== idx) {
      this.nodes[this.selectedNode].selected = false;
    }
    this.selectedNode = idx;
    this.nodes[idx].selected = true;
    this.showNodeDetail(this.nodes[idx]);
  }

  deselectNode() {
    if (this.selectedNode !== null) {
      this.nodes[this.selectedNode].selected = false;
      this.selectedNode = null;
      document.getElementById('detailContent').innerHTML = '<p class="text-center text-white/40 py-8">Click a node to inspect</p>';
    }
  }

  showNodeDetail(node) {
    const detailEl = document.getElementById('detailContent');
    if (detailEl) {
      detailEl.innerHTML = this.renderNodeDetail(node);
    }
  }

  renderNodeDetail(node) {
    return `
      <div class="flex items-center gap-4 mb-4">
        <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-${node.color} to-transparent flex items-center justify-center">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#020202" stroke-width="2.5">
            <circle cx="12" cy="12" r="10"/>
            <path d="M12 6v6l4 2"/>
          </svg>
        </div>
        <div>
          <h4 class="font-semibold">${node.label}</h4>
          <p class="text-xs mono text-${node.color}">${node.type.toUpperCase()}</p>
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

  startRenderLoop() {
    this.animate();
  }

  animate() {
    this.updatePhysics();
    this.draw();
    this.animationId = requestAnimationFrame(() => this.animate());
  }

  animate() {
    this.updatePhysics();
    this.draw();
    this.animationId = requestAnimationFrame(() => this.animate());
  }

  handleResize() {
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width * devicePixelRatio;
    this.canvas.height = rect.height * devicePixelRatio;
    this.canvas.style.width = rect.width + 'px';
    this.canvas.style.height = rect.height + 'px';
    this.ctx.scale(devicePixelRatio, devicePixelRatio);
  }

  handleClick(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - this.canvas.offsetLeft;
    const y = e.clientY - this.canvas.offsetTop;
    
    let clicked = null;
    let minDist = Infinity;
    this.nodes.forEach((n, idx) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < n.radius + 10 && d < minDist) {
        minDist = d;
        clicked = idx;
      }
    });
    
    if (clicked !== null) {
      this.selectNode(clicked);
    } else if (this.selectedNode !== null) {
      this.deselectNode();
    }
  }

  handleMouseMove(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - this.canvas.offsetLeft;
    const y = e.clientY - this.canvas.offsetTop;
    
    let hovered = null;
    let minDist = Infinity;
    this.nodes.forEach((n, idx) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < n.radius + 10 && d < minDist) {
        minDist = d;
        hovered = idx;
      }
    });
    
    this.nodes.forEach((n, idx) => {
      n.hovered = idx === hovered;
    });
  }

  selectNode(idx) {
    if (this.selectedNode !== null && this.selectedNode !== idx) {
      this.nodes[this.selectedNode].selected = false;
    }
    this.selectedNode = idx;
    this.nodes[idx].selected = true;
    this.showNodeDetail(this.nodes[idx]);
  }

  deselectNode() {
    if (this.selectedNode !== null) {
      this.nodes[this.selectedNode].selected = false;
      this.selectedNode = null;
      this.renderNodeDetail(null);
    }
  }

  showNodeDetail(node) {
    const detailEl = document.getElementById('detailContent');
    if (detailEl) {
      detailEl.innerHTML = this.renderNodeDetail(node);
    }
  }

  renderNodeDetail(node) {
    if (!node) {
      return '<p class="text-center text-white/40 py-8">Click a node to inspect</p>';
    }
    return `
      <div class="flex items-center gap-4 mb-4">
        <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-${node.color} to-transparent flex items-center justify-center">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#020202" stroke-width="2.5">
            <circle cx="12" cy="12" r="10"/>
            <path d="M12 6v6l4 2"/>
          </svg>
        </div>
        <div>
          <h4 class="font-semibold">${node.label}</h4>
          <p class="text-xs mono text-${node.color}">${node.type.toUpperCase()}</p>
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

  destroy() {
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
    }
    window.removeEventListener('resize', this.handleResize);
    this.canvas.removeEventListener('click', this.handleClick);
    this.canvas.removeEventListener('mousemove', this.handleMouseMove);
  }
}

export default OrbCompanion;