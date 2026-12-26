/**
 * Narad — Reimagined Command Center
 * Single unified canvas, WebSocket-first, density-adaptive, keyboard-driven
 */
import { api } from '../utils/api.js';
import { CommandPalette } from './CommandPalette.js';
import { Notifications } from './Notifications.js';
import { Header } from './Header.js';
import { SystemPulse } from './SystemPulse.js';
import { ServiceTopology } from './ServiceTopology.js';
import { ColliderPipeline } from './ColliderPipeline.js';
import { ServiceGrid } from './ServiceGrid.js';
import { RightDrawer } from './RightDrawer.js';
import { IncidentView } from './IncidentView.js';
import { NeedsYouPanel } from './NeedsYouPanel.js';
import { DensitySelector } from './DensitySelector.js';

export class ShellApp {
  constructor() {
    console.log('[ShellApp] Constructor called');
    this.components = new Map();
    this.state = {
      sidebarOpen: true,
      sidebarCollapsed: false,
      drawerOpen: false,
      drawerService: null,
      incidentViewOpen: false,
      incidentId: null,
      commandPaletteOpen: false,
      density: 'comfortable',
      connectionState: 'connecting',
      reduceMotion: false,
      activeView: 'topology', // topology, list, grid
      filters: {
        search: '',
        status: [],
        team: [],
        environment: [],
        timeRange: '24h',
        layout: 'force-directed'
      }
    };
    this.eventTarget = new EventTarget();
    this.initialized = false;
    this.wsReconnectAttempts = 0;
    this.maxReconnectAttempts = 10;
  }

  async initialize() {
    if (this.initialized) return;
    console.log('[Shell] initialize() called');
    
    this.initializeReduceMotion();
    this.loadDensityPreference();
    this.applyDensity();
    this.renderShellLayout();
    console.log('[Shell] renderShellLayout done');
    
    try {
      await this.initializeComponents();
      console.log('[Shell] initializeComponents done');
    } catch (err) {
      console.error('[Shell] Component initialization failed:', err);
      this.showErrorState(err);
      return;
    }
    
    this.setupEventListeners();
    this.startRenderLoop();
    this.initializeWebSocket();
    this.startSyncStatusPolling();
    if (this.state.activeView === 'topology') this.renderMissionControl();
    setInterval(() => {
      if (this.state.activeView === 'topology') this.renderMissionControl();
    }, 15000);
    this.initialized = true;
    this.emit('initialized');
    console.log('[Shell] Initialized');
    
    const root = document.getElementById('shell-root');
    if (root) {
      root.setAttribute('data-initialized', 'true');
    }
  }

  renderShellLayout() {
    const root = document.getElementById('shell-root');
    if (!root) return;
    root.innerHTML = `
      <a class="skip-link" href="#shell-main">Skip to main content</a>
      <div class="shell-layout" data-density="${this.state.density}" data-active-view="${this.state.activeView}">
        <!-- Header / Command Bar -->
        <header class="shell-header" id="shell-header" role="banner">
          <div id="header-left" class="header-cluster"></div>
          <div id="header-center" class="header-cluster"></div>
          <div id="header-right" class="header-cluster"></div>
        </header>

        <!-- Main Layout -->
        <div class="shell-main-wrapper">
          <!-- Side Navigation -->
          <aside class="shell-sidenav" id="shell-sidenav" role="navigation" aria-label="Main navigation">
            <div class="sidenav-content" id="sidenav-content">
              <nav class="sidenav-nav" id="sidenav-nav"></nav>
            </div>

          </aside>

          <!-- Main Canvas -->
          <main class="shell-main" id="shell-main" role="main">
            <!-- Mission control summary -->
            <section class="mission-control" id="mission-control" aria-label="Mission control"></section>

            <!-- System Pulse (Hero Metrics) -->
            <section class="system-pulse" id="system-pulse" aria-label="System health overview"></section>

            <!-- Service Topology Workspace -->
            <section class="topology-workspace" id="topology-workspace" aria-label="Service topology">
              <div class="topology-toolbar" id="topology-toolbar"></div>
              <div class="topology-canvas-wrapper">
                <div class="topology-canvas" id="topology-canvas" role="application" aria-label="Service dependency graph"></div>
                <div class="topology-minimap" id="topology-minimap" aria-hidden="true"></div>
              </div>
            </section>

            <!-- Collider Pipeline -->
            <section class="collider-pipeline" id="collider-pipeline" aria-label="Collider pipeline stations"></section>

            <!-- Service Grid -->
            <section class="service-grid-section" id="service-grid-section" aria-label="Services">
              <div class="service-grid-header" id="service-grid-header"></div>
              <div class="service-grid" id="service-grid" role="list" aria-label="Service cards"></div>
            </section>

            <!-- Dedicated sidebar views -->
            <section class="view-panel" id="view-panel" aria-label="View details" hidden></section>
          </main>

          <!-- Right Drawer (Context Panel) -->
          <aside class="shell-drawer" id="shell-drawer" role="complementary" aria-label="Service details">
            <div class="drawer-header" id="drawer-header">
              <h2 class="drawer-title" id="drawer-title">Service Details</h2>
              <button class="drawer-close" id="drawer-close" aria-label="Close drawer">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>
            <div class="drawer-tabs" id="drawer-tabs" role="tablist"></div>
            <div class="drawer-content" id="drawer-content"></div>
          </aside>
        </div>

        <!-- Command Palette (⌘K) -->
        <div class="command-palette-overlay hidden" id="command-palette-overlay" role="dialog" aria-modal="true" aria-label="Command palette">
          <div class="command-palette" id="command-palette" role="searchbox">
            <div class="command-palette-header">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
              <input type="text" class="command-palette-input" id="command-palette-input" placeholder="Search services, commands, incidents..." autocomplete="off" spellcheck="false" aria-label="Command palette search">
              <kbd class="command-palette-hint">⌘K</kbd>
            </div>
            <div class="command-palette-sections" id="command-palette-sections" role="listbox"></div>
            <div class="command-palette-footer">
              <kbd>↑↓</kbd> Navigate • <kbd>Enter</kbd> Execute • <kbd>Esc</kbd> Close • <kbd>Tab</kbd> Sections
            </div>
          </div>
        </div>

        <!-- Incident View (War Room) -->
        <div class="incident-view-overlay hidden" id="incident-view-overlay" role="dialog" aria-modal="true" aria-label="Incident war room">
          <div class="incident-view" id="incident-view">
            <header class="incident-view-header" id="incident-view-header"></header>
            <div class="incident-view-body" id="incident-view-body">
              <section class="incident-timeline" id="incident-timeline" role="log" aria-live="polite" aria-label="Incident timeline"></section>
              <aside class="incident-context" id="incident-context" aria-label="Incident context"></aside>
            </div>
            <footer class="incident-view-footer" id="incident-view-footer"></footer>
          </div>
        </div>

        <!-- Notifications Container -->
        <div id="notifications-container"></div>

        <!-- Error Banner -->
        <div id="error-banner" class="error-banner hidden" role="alert" aria-live="assertive">
          <div class="error-banner-content">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="8" x2="12" y2="12"/>
              <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            <span id="error-banner-message"></span>
            <button id="error-banner-retry" class="btn btn-sm btn-secondary">Retry</button>
            <button id="error-banner-dismiss" class="btn btn-sm btn-ghost" aria-label="Dismiss">×</button>
          </div>
        </div>
      </div>`;

    // Apply density
    document.documentElement.setAttribute('data-density', this.state.density);
    
    // Apply reduce motion
    this.applyReduceMotion();
    
    // Bind error banner
    this.bindErrorBanner();
  }

  bindErrorBanner() {
    const retryBtn = document.getElementById('error-banner-retry');
    const dismissBtn = document.getElementById('error-banner-dismiss');
    
    if (retryBtn) retryBtn.addEventListener('click', () => this.retryInitialization());
    if (dismissBtn) dismissBtn.addEventListener('click', () => this.hideErrorBanner());
  }

  showErrorState(error) {
    const banner = document.getElementById('error-banner');
    const message = document.getElementById('error-banner-message');
    if (banner && message) {
      message.textContent = error.message || 'Failed to initialize dashboard';
      banner.classList.remove('hidden');
    }
  }

  hideErrorBanner() {
    const banner = document.getElementById('error-banner');
    if (banner) banner.classList.add('hidden');
  }

  async retryInitialization() {
    this.hideErrorBanner();
    try {
      await this.initializeComponents();
    } catch (err) {
      console.error('[Shell] Retry failed:', err);
      this.showErrorState(err);
    }
  }

  async initializeComponents() {
    // Header / Command Bar
    this.components.set('header', new Header({
      leftContainer: document.getElementById('header-left'),
      centerContainer: document.getElementById('header-center'),
      rightContainer: document.getElementById('header-right'),
      onCommandPalette: () => this.openCommandPalette(),
      onDensityChange: (density) => this.setDensity(density),
      onSidebarToggle: () => this.toggleSidebar(),
      getConnectionState: () => this.state.connectionState,
      getNotifications: () => this.components.get('notifications')
    }));
    await this.components.get('header').initialize();

    // Notifications
    this.components.set('notifications', new Notifications({
      container: document.getElementById('notifications-container'),
      bellHost: null // Header handles its own bell
    }));
    await this.components.get('notifications').initialize();

    // Density Selector
    this.components.set('densitySelector', new DensitySelector({
      onChange: (density) => this.setDensity(density),
      current: this.state.density
    }));
    await this.components.get('densitySelector').initialize();

    // System Pulse
    this.components.set('systemPulse', new SystemPulse({
      container: document.getElementById('system-pulse')
    }));
    await this.components.get('systemPulse').initialize();

    // Service Topology
    this.components.set('serviceTopology', new ServiceTopology({
      canvasContainer: document.getElementById('topology-canvas'),
      minimapContainer: document.getElementById('topology-minimap'),
      toolbarContainer: document.getElementById('topology-toolbar'),
      onServiceSelect: (service) => this.openDrawer(service),
      onViewChange: (view) => this.setActiveView(view),
      onFilterChange: (filters) => this.setFilters(filters),
      getFilters: () => this.state.filters,
      getActiveView: () => this.state.activeView
    }));
    await this.components.get('serviceTopology').initialize();

    // Collider Pipeline
    this.components.set('colliderPipeline', new ColliderPipeline({
      container: document.getElementById('collider-pipeline')
    }));
    await this.components.get('colliderPipeline').initialize();

    // Service Grid
    this.components.set('serviceGrid', new ServiceGrid({
      headerContainer: document.getElementById('service-grid-header'),
      gridContainer: document.getElementById('service-grid'),
      onServiceClick: (service) => this.openDrawer(service),
      onNeedsYouAction: (action, item) => this.handleNeedsYouAction(action, item)
    }));
    await this.components.get('serviceGrid').initialize();

    // Right Drawer
    this.components.set('rightDrawer', new RightDrawer({
      headerContainer: document.getElementById('drawer-header'),
      tabsContainer: document.getElementById('drawer-tabs'),
      contentContainer: document.getElementById('drawer-content'),
      closeButton: document.getElementById('drawer-close'),
      onClose: () => this.closeDrawer()
    }));
    await this.components.get('rightDrawer').initialize();

    // Incident View
    this.components.set('incidentView', new IncidentView({
      overlay: document.getElementById('incident-view-overlay'),
      container: document.getElementById('incident-view'),
      headerContainer: document.getElementById('incident-view-header'),
      timelineContainer: document.getElementById('incident-timeline'),
      contextContainer: document.getElementById('incident-context'),
      footerContainer: document.getElementById('incident-view-footer'),
      onClose: () => this.closeIncidentView()
    }));
    await this.components.get('incidentView').initialize();

    // Command Palette
    this.components.set('commandPalette', new CommandPalette({
      overlay: document.getElementById('command-palette-overlay'),
      container: document.getElementById('command-palette'),
      input: document.getElementById('command-palette-input'),
      sectionsContainer: document.getElementById('command-palette-sections'),
      onClose: () => this.closeCommandPalette(),
      onAction: (action) => this.executeCommand(action)
    }));
    await this.components.get('commandPalette').initialize();

    // Needs You Panel (integrated into Service Grid)
    this.components.set('needsYouPanel', new NeedsYouPanel({
      container: null, // Integrated into service grid header
      onAction: (action, item) => this.handleNeedsYouAction(action, item)
    }));
    await this.components.get('needsYouPanel').initialize();

    // Sidenav
    this.initializeSidenav();
  }

  initializeSidenav() {
    const nav = document.getElementById('sidenav-nav');
    if (!nav) return;
    
    const items = [
      { id: 'topology', label: 'Mission control', icon: 'git-branch', shortcut: '1' },
      { id: 'services', label: 'Services', icon: 'list', shortcut: '2' },
      { id: 'pipeline', label: 'Pipeline', icon: 'git-commit', shortcut: '3' },
      { id: 'incidents', label: 'Incidents', icon: 'alert-triangle', shortcut: '4' },
      { id: 'deployments', label: 'Runs', icon: 'package', shortcut: '5' },
      { id: 'capacity', label: 'Capacity', icon: 'database', shortcut: '6' },
      { id: 'settings', label: 'Settings', icon: 'settings', shortcut: '7' }
    ];

    nav.innerHTML = items.map(item => `
      <button class="sidenav-item ${item.id === ((this.state.activeView === "list" || this.state.activeView === "grid") ? "services" : this.state.activeView) ? "active" : ""}" data-view="${item.id}"
              aria-label="${item.label}"
              title="${item.label} (${item.shortcut})">
        <svg class="sidenav-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          ${this.getIconSvg(item.icon)}
        </svg>
        <span class="sidenav-label">${item.label}</span>
      </button>
    `).join('');

    nav.querySelectorAll('.sidenav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        this.setActiveView(btn.dataset.view);
        // Pointer clicks should not pin the hover-rail open through residual focus.
        btn.blur();
      });
    });

    // Toggle button
    const toggle = document.getElementById('sidenav-toggle');
    if (toggle) {
      toggle.addEventListener('click', () => this.toggleSidebarCollapse());
    }
  }

  getIconSvg(name) {
    const icons = {
      'git-branch': '<path d="M6 3v12"/><path d="M18 3v12"/><path d="M6 15a6 6 0 0 0 12 0h0"/><path d="M6 9a6 6 0 0 1 12 0h0"/>',
      'list': '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
      'grid': '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
      'git-commit': '<circle cx="12" cy="12" r="4"/><line x1="1.05" y1="12" x2="7" y2="12"/><line x1="17.01" y1="12" x2="22.96" y2="12"/>',
      'alert-triangle': '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L22.15 6a2 2 0 0 0-1.71-3H5.82a2 2 0 0 1-1.71-3z"/><line x1="12" y1="9" x2="12" y2="12"/><line x1="12" y1="15" x2="12.01" y2="15"/>',
      'package': '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
      'database': '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
      'settings': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V15a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 14.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0 1.51-1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0 2.83l.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0-1.51-1 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 15 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0 1.82.33H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>'
    };
    return icons[name] || icons['git-branch'];
  }

  setupEventListeners() {
    // Global keyboard shortcuts
    document.addEventListener('keydown', (e) => this.handleGlobalShortcuts(e));
    
    // Window resize
    window.addEventListener('resize', () => this.handleResize());
    
    // Sidenav toggle
    document.addEventListener('sidenav:toggle', () => this.toggleSidebar());
    
    // Topology toolbar view changes (one-way path, avoids setActiveView recursion)
    document.addEventListener('narad:view-change', (e) => this.setActiveView(e.detail));

    // WebSocket status
    document.addEventListener('narad:ws-status', (e) => this.onWsStatus(e.detail));
    
    // Service selection from any component
    document.addEventListener('narad:service-select', (e) => this.openDrawer(e.detail));
    
    // Incident open
    document.addEventListener('narad:incident-open', (e) => this.openIncidentView(e.detail));
    
    // Needs You action
    document.addEventListener('narad:needsyou-action', (e) => this.handleNeedsYouAction(e.detail.action, e.detail.item));
    
    // Command palette action
    document.addEventListener('narad:command-action', (e) => this.executeCommand(e.detail));
    
    // Drawer close
    document.addEventListener('narad:drawer-close', () => this.closeDrawer());
    
    // Incident view close
    document.addEventListener('narad:incident-close', () => this.closeIncidentView());
    
    // Command palette close
    document.addEventListener('narad:palette-close', () => this.closeCommandPalette());
  }

  handleGlobalShortcuts(e) {
    // ⌘K - Command Palette
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      this.openCommandPalette();
      return;
    }
    
    // ⌘Shift+K - Toggle Sidebar
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'k') {
      e.preventDefault();
      this.toggleSidebar();
      return;
    }
    
    // Escape - Close modals/drawers
    if (e.key === 'Escape') {
      if (this.state.incidentViewOpen) {
        this.closeIncidentView();
      } else if (this.state.drawerOpen) {
        this.closeDrawer();
      } else if (this.state.commandPaletteOpen) {
        this.closeCommandPalette();
      }
      return;
    }
    
    // Number keys 1-7 for sidenav
    if (e.key >= '1' && e.key <= '7' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const views = ['topology', 'services', 'pipeline', 'incidents', 'deployments', 'capacity', 'settings'];
      const idx = parseInt(e.key) - 1;
      if (views[idx]) {
        e.preventDefault();
        this.setActiveView(views[idx]);
      }
      return;
    }
    
    // ⌘B - Toggle sidebar collapse
    if ((e.metaKey || e.ctrlKey) && e.key === 'b') {
      e.preventDefault();
      this.toggleSidebarCollapse();
      return;
    }
  }

  handleResize() {
    const mobile = window.innerWidth < 768;
    if (mobile) {
      this.state.sidebarOpen = false;
      document.body.classList.remove('sidenav-pinned');
    }
    this.components.forEach((c) => c.handleResize?.());
  }

  initializeReduceMotion() {
    const saved = localStorage.getItem('narad-reduce-motion');
    this.state.reduceMotion = saved === null
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : saved === 'true';
    this.applyReduceMotion();
  }

  applyReduceMotion() {
    document.body.classList.toggle('reduce-motion', this.state.reduceMotion);
    document.documentElement.classList.toggle('reduce-motion', this.state.reduceMotion);
  }

  loadDensityPreference() {
    const saved = localStorage.getItem('narad-density');
    if (saved) this.state.density = saved;
  }

  applyDensity() {
    document.documentElement.setAttribute('data-density', this.state.density);
    document.body.style.setProperty('--density-mult', this.getDensityMultiplier());
  }

  getDensityMultiplier() {
    const mult = { compact: 0.75, comfortable: 1, spacious: 1.35 };
    return mult[this.state.density] || 1;
  }

  setDensity(density) {
    this.state.density = density;
    localStorage.setItem('narad-density', density);
    this.applyDensity();
    this.components.forEach((c) => c.onDensityChange?.(density));
  }

  toggleSidebar() {
    if (window.innerWidth < 768) {
      this.state.sidebarOpen = !this.state.sidebarOpen;
      document.body.classList.toggle('sidenav-open', this.state.sidebarOpen);
    } else {
      document.body.classList.toggle('sidenav-pinned');
    }
  }

  toggleSidebarCollapse() {
    this.state.sidebarCollapsed = !this.state.sidebarCollapsed;
    document.body.classList.toggle('sidenav-collapsed', this.state.sidebarCollapsed);
    const toggle = document.getElementById('sidenav-toggle');
    if (toggle) {
      toggle.setAttribute('aria-expanded', this.state.sidebarCollapsed);
      toggle.querySelector('svg').style.transform = this.state.sidebarCollapsed ? 'rotate(180deg)' : 'rotate(0deg)';
    }
  }

  setActiveView(view) {
    if (view === 'services') view = this.state.serviceDisplay || 'list';
    this.state.activeView = view;
    const navView = (view === 'list' || view === 'grid') ? 'services' : view;
    document.querySelectorAll('.sidenav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === navView);
    });
    const layout = document.querySelector('.shell-layout');
    if (layout) layout.dataset.activeView = view;
    const panel = document.getElementById('view-panel');
    if (view === 'topology') this.renderMissionControl();
    const dedicated = ['list', 'grid', 'pipeline', 'incidents', 'deployments', 'capacity', 'settings'];
    if (panel) {
      panel.hidden = !dedicated.includes(view);
      if (dedicated.includes(view)) this.renderViewPanel(view);
    }
    this.emit('viewChanged', view);
  }

  updateHeaderStatus(state) {
    const health = (state.runs?.[0]?.plugin_results?.health) || [];
    const attention = health.filter(h => h.status !== 'ok').length;
    const approvals = state.needs_you?.length ?? 0;
    const label = document.getElementById('global-health-label');
    const uptime = document.getElementById('global-health-uptime');
    const dot = document.getElementById('global-health-dot');
    const count = document.getElementById('incident-count-value');
    const countWrap = document.getElementById('incident-count');
    if (label) label.textContent = attention ? 'Checks need attention' : 'All systems nominal';
    if (uptime) uptime.textContent = `${health.length - attention} of ${health.length} healthy`;
    if (dot) dot.className = `status-dot ${attention ? 'status-warn' : 'status-ok'}`;
    if (count) count.textContent = String(approvals);
    if (countWrap) countWrap.hidden = approvals === 0;
  }

  async renderMissionControl() {
    const host = document.getElementById('mission-control');
    if (!host) return;
    const esc = (txt) => String(txt ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    try {
      const [state, needsYou] = await Promise.all([
        fetch('/api/collider/state').then(r => r.json()),
        fetch('/api/needs-you').then(r => r.json()).catch(() => ({ items: [] }))
      ]);
      this.updateHeaderStatus(state);
      if (this.state.activeView !== 'topology') return;
      const runs = state.runs || [];
      const latest = runs[0] || {};
      const health = latest.plugin_results?.health || [];
      const pluginGroups = Object.entries(latest.plugin_results || {}).filter(([, v]) => Array.isArray(v) && v.length);
      const approvals = needsYou.items || [];
      const stations = ['POLL', 'PICK', 'EXECUTE', 'VERIFY', 'APPROVE', 'PUSH'];
      const counts = state.station_counts || [0, 0, 0, 0, 0, 0];
      const completed = runs.filter(r => r.status === 'completed').length;
      const uptime = runs.length ? ((completed / runs.length) * 100).toFixed(1) : '0.0';
      const healthy = health.filter(h => h.status === 'ok').length;
      const attention = health.length - healthy;

      host.innerHTML = `
        <div class="mc-lead">
          <div>
            <h1 class="mc-title">Mission control</h1>
            <p class="mc-summary">${runs.length} runs recorded. ${healthy} of ${health.length} health checks passing. ${approvals.length} ${approvals.length === 1 ? 'approval' : 'approvals'} waiting.</p>
          </div>
          <button class="mc-action" id="mc-open-palette" type="button">Command palette <kbd>&#8984;K</kbd></button>
        </div>

        <div class="mc-grid">
          <section class="mc-block mc-pipeline" aria-label="Pipeline stations">
            <div class="mc-block-head"><h2>Pipeline</h2><span class="mc-meta">${state.totals?.pushed ?? 0} pushed / ${state.totals?.failed ?? 0} failed</span></div>
            <ol class="mc-stations">
              ${stations.map((n, i) => `<li><span class="mc-station-name">${n}</span><span class="mc-station-count">${counts[i] ?? 0}</span></li>`).join('')}
            </ol>
          </section>

          <section class="mc-block mc-approvals" aria-label="Approvals">
            <div class="mc-block-head"><h2>Approvals</h2><span class="mc-meta">${approvals.length} waiting</span></div>
            ${approvals.length
              ? `<ul class="mc-list">${approvals.slice(0, 5).map(i => `<li><span class="mc-item-title">${esc(i.card || i.repo || 'Approval')}</span><span class="mc-meta">${esc(i.action || 'review')}</span></li>`).join('')}</ul>`
              : `<p class="mc-empty">Nothing needs your decision right now.</p>`}
          </section>

          <section class="mc-block mc-roster" aria-label="Subagents">
            <div class="mc-block-head"><h2>Subagents</h2><span class="mc-meta">${pluginGroups.length} reporting</span></div>
            ${pluginGroups.length
              ? `<ul class="mc-list">${pluginGroups.map(([name, items]) => `<li><span class="mc-item-title">${esc(name)}</span><span class="mc-meta">${items.length} ${items.length === 1 ? 'check' : 'checks'}</span></li>`).join('')}</ul>`
              : `<p class="mc-empty">No subagent results in the latest cycle.</p>`}
          </section>

          <section class="mc-block mc-vitals" aria-label="System vitals">
            <div class="mc-block-head"><h2>Vitals</h2><span class="mc-meta">${state.paused ? 'paused' : 'active'} / ${state.poll_seconds ?? 60}s</span></div>
            <dl class="mc-vitals-list">
              <div><dt>Completed runs</dt><dd>${uptime}%</dd></div>
              <div><dt>Health checks</dt><dd>${healthy}/${health.length}</dd></div>
              <div><dt>Attention</dt><dd class="${attention ? 'mc-bad' : ''}">${attention ? `<button type="button" class="mc-link-button" data-go="incidents">${attention}</button>` : '0'}</dd></div>
            </dl>
          </section>

        <section class="mc-block mc-services" aria-label="Service posture">
          <div class="mc-block-head"><h2>Service posture</h2><button class="mc-link" id="mc-view-list" type="button">Full list</button></div>
          ${health.length
            ? `<div class="mc-services-grid">${health.map(h => {
                const name = h.details?.endpoint || h.check?.replace('health:', '') || h.check || 'service';
                const ok = h.status === 'ok';
                const code = h.details?.status_code ? String(h.details.status_code) : '';
                const ms = h.details?.response_time_ms != null ? Math.round(h.details.response_time_ms) + 'ms' : '';
                const fail = h.details?.conditions_failed?.length ? ` / ${esc(h.details.conditions_failed[0])}` : '';
                return `<div class="mc-service"><span class="mc-service-name">${esc(name)}</span><span class="mc-service-state ${ok ? 'mc-ok' : 'mc-bad'}">${ok ? 'passing' : 'attention'}</span><span class="mc-meta">${code} ${ms}${fail}</span></div>`;
              }).join('')}</div>`
            : `<p class="mc-empty">No service results yet. The daemon populates this from its latest check cycle.</p>`}
        </section>
        </div>

        <section class="mc-block mc-ledger" aria-label="Recent runs">
          <div class="mc-block-head"><h2>Recent runs</h2><button class="mc-link" id="mc-view-deployments" type="button">All runs</button></div>
          ${runs.length
            ? `<ul class="mc-ledger-list">${runs.slice(0, 6).map(r => `<li><span class="mc-meta">#${r.id}</span><span class="mc-item-title">${esc(r.app_name || 'narad')}</span><span class="mc-meta">${esc(r.outcome || r.status || '')}</span><span class="mc-meta mc-time">${esc((r.started_at || '').slice(0, 16).replace('T', ' '))}</span></li>`).join('')}</ul>`
            : `<p class="mc-empty">No runs recorded.</p>`}
        </section>
      `;
      host.querySelector('[data-go="incidents"]')?.addEventListener('click', () => this.setActiveView('incidents'));
      host.querySelector('#mc-open-palette')?.addEventListener('click', () => this.openCommandPalette());
      host.querySelector('#mc-view-list')?.addEventListener('click', () => this.setActiveView('list'));
      host.querySelector('#mc-view-deployments')?.addEventListener('click', () => this.setActiveView('deployments'));
    } catch (err) {
      host.innerHTML = `<div class="mc-lead"><div><h1 class="mc-title">Mission control</h1><p class="mc-summary">State unavailable: ${esc(err.message || err)}. Check the daemon connection.</p></div></div>`;
    }
  }

  async renderViewPanel(view) {
    const panel = document.getElementById('view-panel');
    if (!panel) return;
    const esc = (txt) => String(txt ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const titles = {
      pipeline: 'Collider pipeline', incidents: 'Incidents & approvals',
      list: 'Service list', grid: 'Service grid', deployments: 'Recent runs', capacity: 'Capacity & health', settings: 'Connection settings'
    };
    panel.innerHTML = `<div class="view-panel-head"><h2 class="view-panel-title">${titles[view] || view}</h2><span class="view-panel-meta">Loading</span></div>` +
      '<div class="view-skeleton"><span></span><span></span><span></span><span></span></div>';
    try {
      const [state, needsYou] = await Promise.all([
        fetch('/api/collider/state').then(r => r.json()),
        fetch('/api/needs-you').then(r => r.json()).catch(() => ({ items: [] }))
      ]);
      this.updateHeaderStatus(state);
      if (this.state.activeView !== view) return;
      let meta = '', rows = [];
      const runs = state.runs || [];
      const latest = runs[0] || {};
      const health = latest.plugin_results?.health || [];

      if (view === 'pipeline') {
        const names = ['POLL', 'PICK', 'EXECUTE', 'VERIFY', 'APPROVE', 'PUSH'];
        meta = `${state.totals?.pushed ?? 0} pushed · ${state.totals?.failed ?? 0} failed`;
        const total = (state.station_counts || []).reduce((a, b) => a + b, 0) || 1;
        rows = names.map((n, i) => {
          const c = state.station_counts?.[i] ?? 0;
          return `<div class="view-row"><span class="view-row-title">${n}</span><span class="view-row-meta">${c} in station / ${Math.round(c / total * 100)}%</span></div>`;
        });
      } else if (view === 'incidents') {
        const items = needsYou.items || [];
        const failing = health.filter(h => h.status === 'error' || h.status === 'critical');
        meta = `${items.length} approvals · ${failing.length} failing checks`;
        rows = [
          ...items.map(i => `<div class="view-row"><span class="view-row-title">${i.card || i.repo || 'Approval'}</span><span class="view-row-meta status-warn">${i.action || 'waiting'}</span></div>`),
          ...failing.map(h => `<div class="view-row"><span class="view-row-title">${h.check || h.details?.endpoint || 'check'}</span><span class="view-row-meta status-bad">${h.message || h.status}</span></div>`)
        ];
      } else if (view === 'list' || view === 'grid') {
        const health = latest.plugin_results?.health || [];
        const okCount = health.filter(h => h.status === 'ok').length;
        const attention = health.length - okCount;
        const filter = this.state.serviceFilter || 'all';
        const visible = filter === 'attention' ? health.filter(h => h.status !== 'ok') : health;
        meta = `${okCount}/${health.length} passing / ${attention} attention`;
        const switcher = `<div class="view-switch" role="group" aria-label="Service display">
          <button type="button" data-display="list" aria-pressed="${view === 'list'}">List</button>
          <button type="button" data-display="grid" aria-pressed="${view === 'grid'}">Grid</button>
        </div>`;
        const filters = `<div class="view-switch" role="group" aria-label="Status filter">
          <button type="button" data-filter="all" aria-pressed="${filter === 'all'}">All</button>
          <button type="button" data-filter="attention" aria-pressed="${filter === 'attention'}">Attention ${attention}</button>
        </div>`;
        const syncErr = health.find(h => h.check === 'gatus-sync');
        const banner = syncErr ? `<p class="view-error">${esc(syncErr.message)}. Endpoints below may be stale.</p>` : '';
        const detail = (h) => ({
          name: h.details?.endpoint || h.check?.replace('health:', '') || h.check || 'service',
          ok: h.status === 'ok',
          code: h.details?.status_code ? String(h.details.status_code) : '—',
          ms: h.details?.response_time_ms != null ? Math.round(h.details.response_time_ms) + 'ms' : '—',
          source: h.details?.source || 'narad',
          failed: h.details?.conditions_failed?.join(', ') || '',
          when: h.details?.timestamp ? String(h.details.timestamp).slice(11, 19) + ' UTC' : ''
        });
        const body = visible.length
          ? (view === 'list'
            ? `<div class="view-list">${visible.map(h => {
                const d = detail(h);
                return `<div class="view-row"><span class="view-row-title">${esc(d.name)}</span><span class="view-row-meta ${d.ok ? 'status-ok' : 'status-warn'}">${d.ok ? 'passing' : 'attention'}</span><span class="view-row-meta">${esc(d.code)} / ${esc(d.ms)}</span><span class="view-row-meta">${esc(d.source)}</span>${d.failed ? `<span class="view-row-meta status-warn">${esc(d.failed)}</span>` : ''}</div>`;
              }).join('')}</div>`
            : `<div class="view-cards">${visible.map(h => {
                const d = detail(h);
                return `<article class="view-card"><div class="view-card-top"><div class="view-card-name">${esc(d.name)}</div><div class="view-card-state ${d.ok ? 'status-ok' : 'status-warn'}">${d.ok ? 'passing' : 'attention'}</div></div><div class="view-card-metrics"><span>${esc(d.code)}</span><span>${esc(d.ms)}</span><span>${esc(d.source)}</span></div>${d.failed ? `<div class="view-card-note status-warn">${esc(d.failed)}</div>` : ''}${d.when ? `<div class="view-row-meta">checked ${esc(d.when)}</div>` : ''}</article>`;
              }).join('')}</div>`)
          : `<div class="view-empty">${filter === 'attention' ? 'No services need attention.' : 'No service observations in the latest cycle.'}</div>`;
        panel.innerHTML = `<div class="view-panel-head"><h2 class="view-panel-title">Services</h2><div class="view-head-tools">${filters}${switcher}<span class="view-panel-meta">${meta}</span></div></div>${banner}${body}`;
        panel.querySelectorAll('[data-display]').forEach(b => b.addEventListener('click', () => {
          this.state.serviceDisplay = b.dataset.display;
          this.setActiveView('services');
        }));
        panel.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => {
          this.state.serviceFilter = b.dataset.filter;
          this.renderViewPanel(view);
        }));
        return;
      } else if (view === 'deployments') {
        meta = `${runs.length} recorded runs`;
        rows = runs.slice(0, 20).map(r => `<div class="view-row"><span class="view-row-title">#${r.id} ${r.app_name || ''}</span><span class="view-row-meta">${r.status || ''} · ${r.outcome || 'in progress'} · ${(r.started_at || '').slice(0, 19).replace('T', ' ')}</span></div>`);
      } else if (view === 'capacity') {
        const ok = health.filter(h => h.status === 'ok').length;
        meta = `${ok}/${health.length} checks healthy`;
        const host = health.find(h => h.check === 'host_health');
        rows = [
          `<div class="view-row"><span class="view-row-title">Host health</span><span class="view-row-meta">${host ? host.message : 'no snapshot'}</span></div>`,
          `<div class="view-row"><span class="view-row-title">Health checks</span><span class="view-row-meta">${ok} ok · ${health.length - ok} attention</span></div>`,
          `<div class="view-row"><span class="view-row-title">Agent loop</span><span class="view-row-meta">${state.paused ? 'paused' : 'active'} · poll ${state.poll_seconds ?? 60}s</span></div>`
        ];
      } else if (view === 'settings') {
        meta = `sequence ${state.sequence ?? 0}`;
        rows = [
          `<div class="view-row"><span class="view-row-title">Origin</span><span class="view-row-meta">${location.origin}</span></div>`,
          `<div class="view-row"><span class="view-row-title">Live stream</span><span class="view-row-meta">${this.state.connectionState}</span></div>`,
          `<div class="view-row"><span class="view-row-title">Global freeze</span><span class="view-row-meta">${state.frozen ? 'frozen' : 'off'}</span></div>`,
          `<div class="view-row"><span class="view-row-title">Poll interval</span><span class="view-row-meta">${state.poll_seconds ?? 60}s</span></div>`
        ];
      }
      panel.innerHTML = `<div class="view-panel-head"><h2 class="view-panel-title">${titles[view] || view}</h2><span class="view-panel-meta">${meta}</span></div>` +
        (rows.length ? rows.join('') : '<div class="view-empty">No items to display</div>');
    } catch (err) {
      panel.innerHTML = `<div class="view-panel-head"><h2 class="view-panel-title">${titles[view] || view}</h2></div><div class="view-empty">Unable to load state: ${String(err.message || err)}</div>`;
    }
  }

  setFilters(filters) {
    this.state.filters = { ...this.state.filters, ...filters };
    this.components.forEach((c) => c.onFilterChange?.(this.state.filters));
  }

  openDrawer(service) {
    this.state.drawerOpen = true;
    this.state.drawerService = service;
    document.body.classList.add('drawer-open');
    this.components.get('rightDrawer')?.open(service);
    this.emit('drawerOpened', service);
  }

  closeDrawer() {
    this.state.drawerOpen = false;
    this.state.drawerService = null;
    document.body.classList.remove('drawer-open');
    this.components.get('rightDrawer')?.close();
    this.emit('drawerClosed');
  }

  openIncidentView(incidentId) {
    this.state.incidentViewOpen = true;
    this.state.incidentId = incidentId;
    document.body.classList.add('incident-view-open');
    this.components.get('incidentView')?.open(incidentId);
    this.emit('incidentOpened', incidentId);
  }

  closeIncidentView() {
    this.state.incidentViewOpen = false;
    this.state.incidentId = null;
    document.body.classList.remove('incident-view-open');
    this.components.get('incidentView')?.close();
    this.emit('incidentClosed');
  }

  openCommandPalette() {
    this.state.commandPaletteOpen = true;
    document.body.classList.add('palette-open');
    this.components.get('commandPalette')?.open();
    this.emit('paletteOpened');
  }

  closeCommandPalette() {
    this.state.commandPaletteOpen = false;
    document.body.classList.remove('palette-open');
    this.components.get('commandPalette')?.close();
    this.emit('paletteClosed');
  }

  executeCommand(action) {
    console.log('[Shell] Execute command:', action);
    // Route to appropriate handler
    this.emit('commandExecuted', action);
  }

  handleNeedsYouAction(action, item) {
    console.log('[Shell] Needs You action:', action, item);
    this.emit('needsYouAction', { action, item });
  }

  initializeWebSocket() {
    // The daemon serves typed SSE at /api/stream (no WebSocket upgrade).
    // EventSource reconnects natively and avoids the CF edge 403 on WS upgrade.
    this.ws = new EventSource('/api/stream?cb=' + Date.now());
    this.ws.onopen = () => {
      console.log('[WS] Connected (SSE)');
      this.wsReconnectAttempts = 0;
      this.setConnectionState('connected');
    };
    this.ws.onmessage = (event) => {
      try {
        this.handleWsMessage(JSON.parse(event.data));
      } catch (e) {
        console.warn('[WS] Parse error:', e);
      }
    };
    this.ws.onerror = () => {
      this.setConnectionState('disconnected');
    };
  }

  handleWsMessage(msg) {
    switch (msg.type) {
      case 'health':
        this.components.forEach(c => c.onHealthUpdate?.(msg.payload));
        break;
      case 'pipeline':
        this.components.forEach(c => c.onPipelineUpdate?.(msg.payload));
        break;
      case 'incident':
        this.components.forEach(c => c.onIncidentUpdate?.(msg.payload));
        break;
      case 'service':
        this.components.forEach(c => c.onServiceUpdate?.(msg.payload));
        break;
      case 'state':
        this.components.forEach(c => c.onStateUpdate?.(msg.payload));
        break;
    }
  }

  setConnectionState(state) {
    this.state.connectionState = state;
    this.components.forEach(c => c.onConnectionStateChange?.(state));
    this.emit('connectionStateChanged', state);
  }

  scheduleReconnect() {
    if (this.wsReconnectAttempts >= this.maxReconnectAttempts) {
      console.error('[WS] Max reconnect attempts reached');
      this.setConnectionState('failed');
      return;
    }
    
    const delay = Math.min(1000 * Math.pow(2, this.wsReconnectAttempts), 30000);
    this.wsReconnectAttempts++;
    console.log(`[WS] Reconnecting in ${delay}ms (attempt ${this.wsReconnectAttempts})`);
    
    setTimeout(() => {
      if (!this.ws || this.ws.readyState === EventSource.CLOSED) {
        this.initializeWebSocket();
      }
    }, delay);
  }

  onWsStatus(detail) {
    this.setConnectionState(detail.state);
  }

  startSyncStatusPolling() {
    // Fallback polling for connection health
    setInterval(() => {
      if (!this.ws || this.ws.readyState !== EventSource.OPEN) {
        this.setConnectionState('disconnected');
      }
    }, 15000);
  }

  startRenderLoop() {
    let last = 0;
    const animate = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      this.components.forEach((c) => c.update?.(dt));
      requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }

  emit(event, data) {
    this.eventTarget.dispatchEvent(new CustomEvent(event, { detail: data }));
  }

  on(event, handler) {
    this.eventTarget.addEventListener(event, (e) => handler(e.detail));
  }

  off(event, handler) {
    this.eventTarget.removeEventListener(event, handler);
  }

  destroy() {
    this.ws?.close();
    this.components.forEach((c) => c.destroy?.());
    this.components.clear();
    this.initialized = false;
  }
}// Trigger Cloudflare Pages deployment
// Deployment trigger Sunday 22 November 2026 08:26:30 AM IST
// Trigger Cloudflare Pages deploy with secrets Sunday 22 November 2026 09:59:16 AM IST
// Force redeploy with secrets Sunday 22 November 2026 10:09:47 AM IST
