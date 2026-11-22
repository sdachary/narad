/**
 * Right Drawer — Service Detail Panel
 * Slide-in context panel with tabs
 */
export class RightDrawer {
  constructor(options = {}) {
    this.headerContainer = options.headerContainer;
    this.tabsContainer = options.tabsContainer;
    this.contentContainer = options.contentContainer;
    this.closeButton = options.closeButton;
    this.onClose = options.onClose || (() => {});
    this.currentService = null;
    this.activeTab = 'overview';
  }

  async initialize() {
    this.renderHeader();
    this.renderTabs();
    this.bindEvents();
    return this;
  }

  renderHeader() {
    if (!this.headerContainer) return;
    this.headerContainer.innerHTML = `
      <h2 class="drawer-title" id="drawer-title">Service Details</h2>
      <button class="drawer-close" id="drawer-close" aria-label="Close drawer">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      </button>
    `;
  }

  renderTabs() {
    if (!this.tabsContainer) return;
    const tabs = [
      { id: 'overview', label: 'Overview', icon: 'home' },
      { id: 'metrics', label: 'Metrics', icon: 'bar-chart' },
      { id: 'logs', label: 'Logs', icon: 'file-text' },
      { id: 'traces', label: 'Traces', icon: 'git-branch' },
      { id: 'config', label: 'Config', icon: 'settings' },
      { id: 'deployments', label: 'Deployments', icon: 'package' },
      { id: 'related', label: 'Related', icon: 'git-branch' }
    ];

    this.tabsContainer.innerHTML = `
      <div class="drawer-tabs" role="tablist">
        ${tabs.map(t => `
          <button class="drawer-tab ${t.id === this.activeTab ? 'active' : ''}" 
                  data-tab="${t.id}" 
                  role="tab" 
                  aria-selected="${t.id === this.activeTab}"
                  aria-controls="drawer-panel-${t.id}">
            <svg class="tab-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              ${this.getIconSvg(t.icon)}
            </svg>
            <span>${t.label}</span>
          </button>
        `).join('')}
      </div>
    `;

    this.bindTabEvents();
  }

  getIconSvg(name) {
    const icons = {
      'home': '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
      'bar-chart': '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
      'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/>',
      'git-branch': '<path d="M6 3v12"/><path d="M18 3v12"/><path d="M6 15a6 6 0 0 0 12 0h0"/><path d="M6 9a6 6 0 0 1 12 0h0"/>',
      'settings': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0-.33-1.82V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09A1.65 1.65 0 0 0 15 14.6a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0 1.82.33H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 15 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0 1.82.33H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
      'package': '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>'
    };
    return icons[name] || '';
  }

  bindTabEvents() {
    this.tabsContainer?.querySelectorAll('.drawer-tab').forEach(btn => {
      btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
    });
  }

  bindEvents() {
    this.closeButton?.addEventListener('click', () => this.onClose());
    
    // Keyboard navigation
    this.tabsContainer?.addEventListener('keydown', (e) => {
      const tabs = Array.from(this.tabsContainer.querySelectorAll('.drawer-tab'));
      const activeIdx = tabs.findIndex(t => t.classList.contains('active'));
      
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = tabs[(activeIdx + 1) % tabs.length];
        next?.click();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = tabs[(activeIdx - 1 + tabs.length) % tabs.length];
        prev?.click();
      }
    });
  }

  switchTab(tabId) {
    this.activeTab = tabId;
    
    this.tabsContainer?.querySelectorAll('.drawer-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
      btn.setAttribute('aria-selected', btn.dataset.tab === tabId);
    });
    
    this.renderTabContent(tabId);
  }

  open(service) {
    this.currentService = service;
    document.body.classList.add('drawer-open');
    this.updateHeader(service);
    this.switchTab('overview');
  }

  close() {
    this.currentService = null;
    document.body.classList.remove('drawer-open');
    this.onClose();
  }

  updateHeader(service) {
    const titleEl = document.getElementById('drawer-title');
    if (titleEl && service) {
      titleEl.textContent = `${service.name} ${service.version} [${service.environment}]`;
    }
  }

  renderTabContent(tabId) {
    if (!this.contentContainer || !this.currentService) return;
    
    const service = this.currentService;
    
    switch (tabId) {
      case 'overview':
        this.contentContainer.innerHTML = this.renderOverview(service);
        break;
      case 'metrics':
        this.contentContainer.innerHTML = this.renderMetrics(service);
        break;
      case 'logs':
        this.contentContainer.innerHTML = this.renderLogs(service);
        break;
      case 'traces':
        this.contentContainer.innerHTML = this.renderTraces(service);
        break;
      case 'config':
        this.contentContainer.innerHTML = this.renderConfig(service);
        break;
      case 'deployments':
        this.contentContainer.innerHTML = this.renderDeployments(service);
        break;
      case 'related':
        this.contentContainer.innerHTML = this.renderRelated(service);
        break;
    }
  }

  renderOverview(service) {
    return `
      <div class="drawer-panel" id="drawer-panel-overview" role="tabpanel">
        <div class="overview-header">
          <div class="overview-status">
            <span class="status-dot ${service.status}"></span>
            <div>
              <span class="status-label">${service.status}</span>
              <span class="uptime">Uptime: ${service.slo?.target}%</span>
            </div>
          </div>
          <div class="overview-meta">
            <span>Team: ${service.team || '—'}</span>
            <span>Owner: ${service.owner || '—'}</span>
            <span>Repo: ${service.repo || '—'}</span>
            <span>Env: ${service.environment}</span>
          </div>
        </div>
        
        <div class="overview-slo">
          <h4>SLO Status</h4>
          <div class="slo-item">
            <div class="slo-header">
              <span>Target: ${service.slo?.target}%</span>
              <span class="status-${service.slo?.errorBudget >= 95 ? 'healthy' : 'degraded'}">
                ${service.slo?.errorBudget}% budget remaining
              </span>
            </div>
            <div class="error-budget-bar">
              <div class="error-budget-fill" style="width: ${service.slo?.errorBudget}%;"></div>
            </div>
            <div class="slo-detail">Burn rate: ${service.slo?.burnRate}x (${service.slo?.burnRate <= 1 ? 'good' : 'alert'})</div>
          </div>
        </div>
        
        <div class="overview-actions">
          <button class="btn btn-primary" data-action="acknowledge">Acknowledge</button>
          <button class="btn btn-secondary" data-action="runbook">Runbook</button>
          <button class="btn btn-ghost" data-action="page">Page</button>
        </div>
      </div>
    `;
  }

  renderMetrics(service) {
    return `
      <div class="drawer-panel" id="drawer-panel-metrics" role="tabpanel">
        <div class="metrics-grid">
          <div class="metric-card">
            <h4>Latency</h4>
            <div class="metric-row"><span>p50</span><span>${service.metrics?.latency?.p50 || 0}ms</span></div>
            <div class="metric-row"><span>p95</span><span>${service.metrics?.latency?.p95 || 0}ms</span></div>
            <div class="metric-row"><span>p99</span><span>${service.metrics?.latency?.p99 || 0}ms</span></div>
          </div>
          <div class="metric-card">
            <h4>Throughput</h4>
            <div class="metric-row"><span>Requests/sec</span><span>${service.metrics?.throughput || 0}</span></div>
            <div class="metric-row"><span>Peak</span><span>—</span></div>
          </div>
          <div class="metric-card">
            <h4>Errors</h4>
            <div class="metric-row"><span>Rate</span><span>${(service.metrics?.errorRate * 100).toFixed(2)}%</span></div>
            <div class="metric-row"><span>Count (24h)</span><span>—</span></div>
          </div>
          <div class="metric-card">
            <h4>Saturation</h4>
            <div class="metric-row"><span>CPU</span><span>${service.metrics?.saturation || 0}%</span></div>
            <div class="metric-row"><span>Memory</span><span>—</span></div>
          </div>
        </div>
      </div>
    `;
  }

  renderLogs(service) {
    return `
      <div class="drawer-panel" id="drawer-panel-logs" role="tabpanel">
        <div class="logs-toolbar">
          <select class="input log-level-filter">
            <option value="">All levels</option>
            <option value="error">Error</option>
            <option value="warn">Warning</option>
            <option value="info">Info</option>
            <option value="debug">Debug</option>
          </select>
          <input type="text" class="input log-search" placeholder="Search logs...">
        </div>
        <div class="log-stream" id="log-stream">
          <div class="log-entry">
            <span class="log-time">10:30:45</span>
            <span class="log-level error">ERROR</span>
            <span class="log-message">Connection timeout to upstream service</span>
          </div>
          <div class="log-entry">
            <span class="log-time">10:30:42</span>
            <span class="log-level warn">WARN</span>
            <span class="log-message">High latency detected: p99 > 500ms</span>
          </div>
          <div class="log-entry">
            <span class="log-time">10:30:30</span>
            <span class="log-level info">INFO</span>
            <span class="log-message">Request processed successfully</span>
          </div>
        </div>
      </div>
    `;
  }

  renderTraces(service) {
    return `
      <div class="drawer-panel" id="drawer-panel-traces" role="tabpanel">
        <p class="muted">Distributed tracing integration coming soon</p>
      </div>
    `;
  }

  renderConfig(service) {
    return `
      <div class="drawer-panel" id="drawer-panel-config" role="tabpanel">
        <p class="muted">Configuration viewer coming soon</p>
      </div>
    `;
  }

  renderDeployments(service) {
    return `
      <div class="drawer-panel" id="drawer-panel-deployments" role="tabpanel">
        <div class="deployment-list">
          <div class="deployment-item">
            <div class="deployment-header">
              <span class="deployment-version">v1.2.4</span>
              <span class="badge badge-healthy">Success</span>
              <span class="deployment-time">2h ago</span>
            </div>
            <div class="deployment-meta">v1.2.3 → v1.2.4 • 45s • platform</div>
          </div>
          <div class="deployment-item">
            <div class="deployment-header">
              <span class="deployment-version">v1.2.3</span>
              <span class="badge badge-healthy">Success</span>
              <span class="deployment-time">24h ago</span>
            </div>
            <div class="deployment-meta">v1.2.2 → v1.2.3 • 52s • platform</div>
          </div>
        </div>
      </div>
    `;
  }

  renderRelated(service) {
    return `
      <div class="drawer-panel" id="drawer-panel-related" role="tabpanel">
        <h4>Dependencies</h4>
        <ul class="related-list">
          <li>postgres-primary</li>
          <li>redis-cache</li>
          <li>api-gateway</li>
        </ul>
        <h4>Dependents</h4>
        <ul class="related-list">
          <li>web-frontend</li>
          <li>mobile-api</li>
        </ul>
      </div>
    `;
  }

  handleResize() {
    // Responsive handling
  }

  destroy() {
    // Cleanup
  }
}