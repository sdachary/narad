/**
 * Service Topology — Interactive Service Graph
 * Force-directed graph with real-time health overlay
 */
export class ServiceTopology {
  constructor(options = {}) {
    this.canvasContainer = options.canvasContainer;
    this.minimapContainer = options.minimapContainer;
    this.toolbarContainer = options.toolbarContainer;
    this.onServiceSelect = options.onServiceSelect || (() => {});
    this.onViewChange = options.onViewChange || (() => {});
    this.onFilterChange = options.onFilterChange || (() => {});
    this.getFilters = options.getFilters || (() => ({}));
    this.getActiveView = options.getActiveView || (() => 'topology');
    
    this.cy = null; // Cytoscape instance
    this.services = new Map();
    this.selectedService = null;
    this.layout = 'cose'; // cose, hierarchical, circular
  }

  async initialize() {
    if (!this.canvasContainer) throw new Error('Canvas container required');
    this.renderToolbar();
    this.renderCanvas();
    this.initializeCytoscape();
    this.bindToolbarEvents();
    this.startDataPolling();
    return this;
  }

  renderToolbar() {
    if (!this.toolbarContainer) return;
    this.toolbarContainer.innerHTML = `
      <div class="topology-toolbar">
        <div class="toolbar-group toolbar-views">
          <button class="toolbar-btn" data-view="topology" title="Topology view">Topology</button>
          <button class="toolbar-btn" data-view="list" title="List view">List</button>
          <button class="toolbar-btn" data-view="grid" title="Grid view">Grid</button>
        </div>
        <div class="toolbar-group toolbar-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input type="search" class="toolbar-search-input" placeholder="Filter services..." aria-label="Filter services">
        </div>
        <div class="toolbar-group toolbar-filters">
          <select class="toolbar-select" id="filter-status" aria-label="Filter by status">
            <option value="">All Status</option>
            <option value="healthy">Healthy</option>
            <option value="degraded">Degraded</option>
            <option value="critical">Critical</option>
            <option value="unknown">Unknown</option>
          </select>
          <select class="toolbar-select" id="filter-team" aria-label="Filter by team">
            <option value="">All Teams</option>
          </select>
          <select class="toolbar-select" id="filter-env" aria-label="Filter by environment">
            <option value="">All Environments</option>
            <option value="production">Production</option>
            <option value="staging">Staging</option>
            <option value="development">Development</option>
          </select>
        </div>
        <div class="toolbar-group toolbar-time">
          <select class="toolbar-select" id="time-range" aria-label="Time range">
            <option value="1h">Last 1 hour</option>
            <option value="6h">Last 6 hours</option>
            <option value="24h" selected>Last 24 hours</option>
            <option value="7d">Last 7 days</option>
          </select>
        </div>
        <div class="toolbar-group toolbar-layout">
          <label class="layout-radio">
            <input type="radio" name="layout" value="cose" checked> Force-directed
          </label>
          <label class="layout-radio">
            <input type="radio" name="layout" value="hierarchical"> Hierarchical
          </label>
          <label class="layout-radio">
            <input type="radio" name="layout" value="circular"> Circular
          </label>
        </div>
        <div class="toolbar-group toolbar-legend">
          <span class="legend-item healthy"><span class="legend-dot healthy"></span>Healthy</span>
          <span class="legend-item degraded"><span class="legend-dot degraded"></span>Degraded</span>
          <span class="legend-item critical"><span class="legend-dot critical"></span>Critical</span>
          <span class="legend-item unknown"><span class="legend-dot unknown"></span>Unknown</span>
        </div>
      </div>
    `;
  }

  renderCanvas() {
    this.canvasContainer.innerHTML = `
      <div class="topology-canvas-inner" id="topology-canvas-inner"></div>
    `;
    
    // Minimap
    if (this.minimapContainer) {
      this.minimapContainer.innerHTML = `
        <div class="minimap" id="minimap" aria-hidden="true"></div>
      `;
    }
  }

  async initializeCytoscape() {
    // Load Cytoscape dynamically
    if (typeof cytoscape === 'undefined') {
      await this.loadCytoscape();
    }

    const container = document.getElementById('topology-canvas-inner');
    if (!container) return;

    this.cy = cytoscape({
      container,
      style: this.getStylesheet(),
      layout: { name: this.layout, animate: true, animationDuration: 500 },
      minZoom: 0.1,
      maxZoom: 3,
      zoomingEnabled: true,
      userZoomingEnabled: true,
      panzoom: false,
      boxSelectionEnabled: true,
      selectionType: 'additive'
    });

    // Event handlers
    this.cy.on('tap', 'node', (e) => {
      const node = e.target;
      this.selectService(node.data('id'));
    });

    this.cy.on('tap', (e) => {
      if (e.target === this.cy) {
        this.deselectService();
      }
    });

    this.cy.on('cxttap', 'node', (e) => {
      // Right-click context menu
      e.preventDefault();
      this.showContextMenu(e.target, e.renderedPosition);
    });

    // Minimap
    if (typeof cytoscapeMinimap !== 'undefined') {
      this.cy.minimap({
        container: document.getElementById('minimap'),
        view: { live: true },
        zoom: 0.2
      });
    }

    // Load initial data
    await this.refresh();
  }

  loadCytoscape() {
    return new Promise((resolve, reject) => {
      // Load Cytoscape.js from CDN
      const script = document.createElement('script');
      script.src = 'https://unpkg.com/cytoscape@3.28.1/dist/cytoscape.min.js';
      script.onload = () => {
        // Load minimap extension
        const minimapScript = document.createElement('script');
        minimapScript.src = 'https://unpkg.com/cytoscape-minimap@3.0.0/cytoscape-minimap.min.js';
        minimapScript.onload = resolve;
        document.head.appendChild(minimapScript);
      };
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  getStylesheet() {
    return [
      {
        selector: 'node',
        style: {
          'width': '220px',
          'height': '120px',
          'background-color': 'var(--bg-elevated)',
          'border-width': '2px',
          'border-color': 'var(--border-hairline)',
          'border-radius': '8px',
          'label': 'data(label)',
          'font-family': 'var(--font-ui)',
          'font-size': '13px',
          'color': 'var(--fg-primary)',
          'text-valign': 'top',
          'text-margin-y': '12px',
          'text-wrap': 'wrap',
          'text-max-width': '200px',
          'overlay-padding': '8px',
          'transition-property': 'border-color, background-color',
          'transition-duration': '300ms'
        }
      },
      {
        selector: 'node.healthy',
        style: {
          'border-color': 'var(--accent-emerald)',
          'background-color': 'var(--emerald-soft)'
        }
      },
      {
        selector: 'node.degraded',
        style: {
          'border-color': 'var(--accent-amber)',
          'background-color': 'var(--amber-soft)'
        }
      },
      {
        selector: 'node.critical',
        style: {
          'border-color': 'var(--accent-coral)',
          'background-color': 'var(--coral-soft)'
        }
      },
      {
        selector: 'node.unknown',
        style: {
          'border-color': 'var(--fg-muted)',
          'background-color': 'var(--bg-base)'
        }
      },
      {
        selector: 'node.selected',
        style: {
          'border-width': '3px',
          'border-color': 'var(--border-focus)',
          'box-shadow': '0 0 24px rgba(0, 212, 170, 0.3)'
        }
      },
      {
        selector: 'node:hover',
        style: {
          'background-color': 'var(--bg-hover)',
          'z-index': 999
        }
      },
      {
        selector: 'edge',
        style: {
          'width': '1.5px',
          'line-color': 'var(--border-hairline)',
          'curve-style': 'bezier',
          'target-arrow-shape': 'triangle',
          'target-arrow-color': 'var(--border-hairline)',
          'arrow-scale': 0.8,
          'opacity': 0.6
        }
      },
      {
        selector: 'edge.degraded',
        style: {
          'line-color': 'var(--accent-amber)',
          'target-arrow-color': 'var(--accent-amber)',
          'opacity': 0.8
        }
      },
      {
        selector: 'edge.critical',
        style: {
          'line-color': 'var(--accent-coral)',
          'target-arrow-color': 'var(--accent-coral)',
          'opacity': 1
        }
      }
    ];
  }

  bindToolbarEvents() {
    if (!this.toolbarContainer) return;

    // View buttons
    this.toolbarContainer.querySelectorAll('[data-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.toolbarContainer.querySelectorAll('[data-view]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.onViewChange(btn.dataset.view);
      });
    });

    // Search input
    const searchInput = this.toolbarContainer.querySelector('.toolbar-search-input');
    if (searchInput) {
      let debounceTimer;
      searchInput.addEventListener('input', (e) => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          this.filterServices(e.target.value);
        }, 200);
      });
    }

    // Filters
    ['filter-status', 'filter-team', 'filter-env'].forEach(id => {
      const select = this.toolbarContainer.querySelector(`#${id}`);
      if (select) {
        select.addEventListener('change', () => this.updateFilters());
      }
    });

    // Time range
    const timeRange = this.toolbarContainer.querySelector('#time-range');
    if (timeRange) {
      timeRange.addEventListener('change', () => this.updateFilters());
    }

    // Layout radios
    this.toolbarContainer.querySelectorAll('input[name="layout"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        this.setLayout(e.target.value);
      });
    });
  }

  updateFilters() {
    if (!this.toolbarContainer) return;
    const filters = {
      search: this.toolbarContainer.querySelector('.toolbar-search-input')?.value || '',
      status: this.toolbarContainer.querySelector('#filter-status')?.value || '',
      team: this.toolbarContainer.querySelector('#filter-team')?.value || '',
      env: this.toolbarContainer.querySelector('#filter-env')?.value || '',
      timeRange: this.toolbarContainer.querySelector('#time-range')?.value || '24h'
    };
    this.onFilterChange(filters);
    this.applyFilters(filters);
  }

  applyFilters(filters) {
    if (!this.cy) return;
    
    this.cy.nodes().forEach(node => {
      const data = node.data();
      let visible = true;
      
      if (filters.search) {
        const search = filters.search.toLowerCase();
        visible = data.label.toLowerCase().includes(search) || 
                  data.id.toLowerCase().includes(search) ||
                  (data.team && data.team.toLowerCase().includes(search));
      }
      
      if (filters.status && data.status !== filters.status) visible = false;
      if (filters.team && data.team !== filters.team) visible = false;
      if (filters.env && data.environment !== filters.env) visible = false;
      
      node.style('display', visible ? 'element' : 'none');
    });
  }

  filterServices(query) {
    // Debounced search handled by input event
  }

  setLayout(layout) {
    this.layout = layout;
    if (this.cy) {
      this.cy.layout({ name: layout, animate: true, animationDuration: 500 }).run();
    }
  }

  async refresh() {
    try {
      const res = await fetch('/api/collider/state');
      const state = await res.json();
      this.updateGraph(state);
    } catch (e) {
      console.warn('[ServiceTopology] Refresh failed:', e);
    }
  }

  updateGraph(state) {
    if (!this.cy) return;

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
          label: name,
          status: this.mapStatus(h.status),
          latency: h.details?.response_time_ms || 0,
          errorRate: 0, // Would need additional data
          team: this.getTeam(name),
          environment: this.getEnvironment(name),
          version: '1.0.0', // Would need version data
          lastDeploy: run.started_at
        });
      });
    });

    // Update or create nodes
    const existingIds = new Set(this.cy.nodes().map(n => n.id()));
    const newIds = new Set(services.keys());

    // Remove deleted nodes
    existingIds.forEach(id => {
      if (!newIds.has(id)) {
        this.cy.getElementById(id).remove();
      }
    });

    // Update or add nodes
    services.forEach((data, id) => {
      const existing = this.cy.getElementById(id);
      if (existing) {
        existing.data({
          label: data.label,
          status: data.status,
          latency: data.latency,
          team: data.team,
          environment: data.environment
        });
        existing.removeClass('healthy degraded critical unknown');
        existing.addClass(data.status);
      } else {
        this.cy.add({
          group: 'nodes',
          data: {
            id,
            label: data.label,
            status: data.status,
            latency: data.latency,
            team: data.team,
            environment: data.environment
          },
          classes: data.status
        });
      }
    });

    // Add edges based on dependencies (simplified - would need actual dependency data)
    this.addDependencyEdges(services);

    // Apply current filters
    this.applyFilters(this.getFilters());
  }

  addDependencyEdges(services) {
    // Simplified: connect services that share runs
    // In reality, would need actual dependency data
    const serviceArray = Array.from(services.keys());
    serviceArray.forEach((source, i) => {
      serviceArray.slice(i + 1).forEach(target => {
        // Add edge if they don't exist
        if (!this.cy.getElementById(`${source}->${target}`).length) {
          this.cy.add({
            group: 'edges',
            data: {
              id: `${source}->${target}`,
              source,
              target,
              status: 'healthy'
            }
          });
        }
      });
    });
  }

  mapStatus(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'ok' || s === 'healthy' || s === 'pass') return 'healthy';
    if (s === 'degraded' || s === 'warning' || s === 'skipped') return 'degraded';
    if (s === 'error' || s === 'fail' || s === 'failed' || s === 'down') return 'critical';
    return 'unknown';
  }

  getTeam(name) {
    const teams = {
      'sampada': 'platform',
      'bepara': 'platform',
      'bepara-api': 'platform',
      'chitragupta': 'data',
      'udhyam': 'data',
      'sadhan': 'data',
      'vishwakarma': 'data',
      'darpan': 'data',
      'prayog': 'edge',
      'mcp-hub': 'edge',
      'narad': 'edge',
      'gatus': 'ops'
    };
    return teams[name] || 'unknown';
  }

  getEnvironment(name) {
    // Would come from actual data
    return 'production';
  }

  selectService(id) {
    this.selectedService = id;
    this.cy?.nodes().forEach(n => n.removeClass('selected'));
    this.cy?.getElementById(id).addClass('selected');
    this.onServiceSelect(id);
  }

  deselectService() {
    this.selectedService = null;
    this.cy?.nodes().forEach(n => n.removeClass('selected'));
  }

  showContextMenu(node, position) {
    // Context menu implementation
    console.log('Context menu for:', node.id(), 'at', position);
  }

  startDataPolling() {
    this.refresh();
    setInterval(() => this.refresh(), 30000);
  }

  handleResize() {
    this.cy?.resize();
  }

  onViewChange(view) {
    // Handle view change
  }

  onFilterChange(filters) {
    // Handle filter change
  }

  getFilters() {
    return {
      search: this.toolbarContainer?.querySelector('.toolbar-search-input')?.value || '',
      status: this.toolbarContainer?.querySelector('#filter-status')?.value || '',
      team: this.toolbarContainer?.querySelector('#filter-team')?.value || '',
      env: this.toolbarContainer?.querySelector('#filter-env')?.value || '',
      timeRange: this.toolbarContainer?.querySelector('#time-range')?.value || '24h'
    };
  }

  destroy() {
    this.cy?.destroy();
    this.cy = null;
  }
}