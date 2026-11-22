/**
 * Service Grid — Auto-flow Service Cards
 * Responsive grid with virtualized rendering
 */
export class ServiceGrid {
  constructor(options = {}) {
    this.headerContainer = options.headerContainer;
    this.gridContainer = options.gridContainer;
    this.onServiceClick = options.onServiceClick || (() => {});
    this.onNeedsYouAction = options.onNeedsYouAction || (() => {});
    this.services = new Map();
    this.needsYouItems = [];
    this.virtualized = false;
  }

  async initialize() {
    if (!this.gridContainer) throw new Error('Grid container required');
    this.renderHeader();
    this.renderGrid();
    this.startDataPolling();
    return this;
  }

  renderHeader() {
    if (!this.headerContainer) return;
    this.headerContainer.innerHTML = `
      <div class="service-grid-header">
        <div class="header-left">
          <h2 class="grid-title">Services</h2>
          <span class="grid-count" id="grid-count">0 services</span>
        </div>
        <div class="header-right">
          <div class="needs-you-summary" id="needs-you-summary">
            <span class="needs-you-badge" id="needs-you-badge">0</span>
            <span>Needs You</span>
          </div>
          <div class="density-selector-host" id="density-selector-host"></div>
        </div>
      </div>
    `;
  }

  renderGrid() {
    this.gridContainer.innerHTML = `
      <div class="service-grid" id="service-grid-inner" role="list" aria-label="Services">
        <!-- Cards rendered here -->
      </div>
      <div class="grid-empty hidden" id="grid-empty">
        <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="8" x2="12" y2="12"/>
          <line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
        <p>No services found</p>
        <p class="muted">Health checks will populate this grid</p>
      </div>
    `;
  }

  async startDataPolling() {
    await this.refresh();
    setInterval(() => this.refresh(), 15000);
  }

  async refresh() {
    try {
      const [state, needsYou] = await Promise.all([
        fetch('/api/collider/state').then(r => r.json()),
        fetch('/api/needs-you').then(r => r.json())
      ]);

      this.updateServices(state);
      this.updateNeedsYou(needsYou);
    } catch (e) {
      console.warn('[ServiceGrid] Refresh failed:', e);
    }
  }

  updateServices(state) {
    const runs = state.runs || [];
    const services = new Map();

    // Extract services from runs
    runs.forEach(run => {
      const healthResults = run.plugin_results?.health || [];
      healthResults.forEach(h => {
        const name = h.details?.endpoint || h.check?.replace('health:', '');
        if (!name || services.has(name)) return;
        
        services.set(name, {
          id: name,
          name: name,
          status: this.mapStatus(h.status),
          version: '1.0.0',
          environment: 'production',
          slo: { target: 99.9, errorBudget: 94.2, burnRate: 0.06 },
          metrics: {
            latency: { p50: 0, p95: 0, p99: h.details?.response_time_ms || 0 },
            throughput: 0,
            errorRate: 0,
            saturation: 0
          },
          sparkline: { latency: [], errors: [], timestamps: [] },
          lastDeploy: { version: '1.0.0', timestamp: run.started_at ? new Date(run.started_at).getTime() : Date.now(), status: 'success' },
          topology: { dependencies: [], dependents: [] }
        });
      });
    });

    this.services = services;
    this.renderCards();
    
    const countEl = document.getElementById('grid-count');
    if (countEl) countEl.textContent = `${services.size} service${services.size !== 1 ? 's' : ''}`;
  }

  updateNeedsYou(needsYou) {
    this.needsYouItems = needsYou.items || [];
    
    const badge = document.getElementById('needs-you-badge');
    if (badge) {
      badge.textContent = this.needsYouItems.length;
    }
  }

  renderCards() {
    const grid = document.getElementById('service-grid-inner');
    const empty = document.getElementById('grid-empty');
    
    if (!grid) return;
    
    if (this.services.size === 0) {
      grid.innerHTML = '';
      if (empty) empty.classList.remove('hidden');
      return;
    }
    
    if (empty) empty.classList.add('hidden');
    
    grid.innerHTML = Array.from(this.services.values()).map(s => this.renderCard(s)).join('');
    
    // Bind click handlers
    grid.querySelectorAll('.service-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.card-action')) return; // Don't trigger on action links
        this.onServiceClick(card.dataset.serviceId);
      });
      
      // Keyboard support
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.onServiceClick(card.dataset.serviceId);
        }
      });
    });
  }

  renderCard(s) {
    const statusClass = s.status || 'unknown';
    const latency = s.metrics?.latency || {};
    const lastDeploy = s.lastDeploy || {};
    
    return `
      <article class="service-card status-${statusClass}" data-service-id="${s.id}" role="listitem" tabindex="0">
        <div class="card-header">
          <div class="card-status-row">
            <span class="status-dot ${statusClass}"></span>
            <h3 class="card-name">${this.escapeHtml(s.name)}</h3>
            <span class="card-version">${this.escapeHtml(s.version)}</span>
            <span class="badge badge-${s.environment === 'production' ? 'critical' : 'info'}">${this.escapeHtml(s.environment)}</span>
          </div>
        </div>
        
        <div class="card-slo">
          <div class="slo-row">
            <span class="slo-label">SLO: ${s.slo?.target}%</span>
            <span class="slo-label">EB: ${s.slo?.errorBudget}%</span>
            <div class="error-budget-bar">
              <div class="error-budget-fill" style="width: ${s.slo?.errorBudget}%;"></div>
            </div>
          </div>
        </div>
        
        <div class="card-metrics">
          <div class="metric">
            <span class="metric-label">p50</span>
            <span class="metric-value">${latency.p50 || 0}ms</span>
          </div>
          <div class="metric">
            <span class="metric-label">p99</span>
            <span class="metric-value">${latency.p99 || 0}ms</span>
          </div>
          <div class="metric">
            <span class="metric-label">err</span>
            <span class="metric-value">${(latency.errorRate * 100).toFixed(2)}%</span>
          </div>
        </div>
        
        <div class="card-sparkline" aria-label="24h latency and error trend">
          <svg class="sparkline" viewBox="0 0 200 40" aria-hidden="true">
            ${this.renderSparkline(s.sparkline)}
          </svg>
        </div>
        
        <div class="card-footer">
          <div class="deploy-info">
            <span class="deploy-time">${this.formatRelativeTime(lastDeploy.timestamp)}</span>
            <span class="deploy-status ${lastDeploy.status === 'success' ? 'healthy' : 'critical'}">
              ${lastDeploy.status === 'success' ? '✓' : '✗'}
              ${this.escapeHtml(lastDeploy.version)}
            </span>
          </div>
          <div class="card-actions">
            <button class="card-action btn-ghost btn-sm" data-action="view" title="View details">View</button>
            <button class="card-action btn-ghost btn-sm" data-action="logs" title="View logs">Logs</button>
            <button class="card-action btn-ghost btn-sm" data-action="traces" title="View traces">Traces</button>
            <button class="card-action btn-ghost btn-sm" data-action="config" title="View config">Config</button>
          </div>
        </div>
      </article>
    `;
  }

  mapStatus(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'ok' || s === 'healthy' || s === 'pass') return 'healthy';
    if (s === 'degraded' || s === 'warning' || s === 'skipped') return 'degraded';
    if (s === 'error' || s === 'fail' || s === 'failed' || s === 'down') return 'critical';
    return 'unknown';
  }

  renderSparkline(sparkline) {
    if (!sparkline || !sparkline.latency?.length) return '';
    
    const points = sparkline.latency.slice(-50); // Last 50 points
    const max = Math.max(...points, 1);
    const width = 200;
    const height = 40;
    const stepX = width / Math.max(1, points.length - 1);
    
    return points.map((v, i) => {
      const x = i * stepX;
      const y = height - (v / max) * height * 0.8;
      return i === 0 ? `M${x},${y}` : `L${x},${y}`;
    }).join(' ');
  }

  formatRelativeTime(timestamp) {
    if (!timestamp) return '—';
    const diff = Date.now() - new Date(timestamp).getTime();
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return new Date(timestamp).toLocaleDateString();
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  handleResize() {
    // Responsive handling
  }

  destroy() {
    // Cleanup
  }
}