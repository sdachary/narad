/**
 * Narad U3 Shell - Main Application Class
 * Coordinates all shell components and manages the application lifecycle
 */

import { EventEmitter } from './utils/EventEmitter.js';
import { OrbCompanion } from './components/OrbCompanion.js';
import { ChatInterface } from './components/ChatInterface.js';
import { TopologyMap } from './components/TopologyMap.js';
import { CommandInput } from './components/CommandInput.js';
import { Tabs } from './components/Tabs.js';
import { Notifications } from './components/Notifications.js';
import { Composer } from './components/Composer.js';
import { ComposerCanvas } from './components/ComposerCanvas.js';
import { NeedsYou } from './components/NeedsYou.js';
import { Presence } from './components/Presence.js';

export class ShellApp {
  constructor() {
    this.components = new Map();
    this.state = {
      theme: 'dark',
      sidebarOpen: true,
      activeTab: 'dashboard',
      notifications: [],
      commandHistory: [],
      commandIndex: -1,
    };
    
    this.eventBus = new EventEmitter();
    this.components = new Map();
    this.initialized = false;
  }

  async initialize() {
    if (this.initialized) return;
    
    try {
      // Render shell layout first
      this.renderShellLayout();
      
      // Initialize theme + lite mode from localStorage
      this.initializeTheme();
      this.initializeLite();
      
      // Initialize core components
      await this.initializeComponents();
      
      // Set up event listeners
      this.setupEventListeners();
      
      // Initialize keyboard shortcuts
      this.initializeShortcuts();
      
      // Start the render loop for animated components
      this.startRenderLoop();
      
      this.initialized = true;
      this.emit('initialized');
      
      console.log('[Shell] Initialized successfully');
    } catch (error) {
      console.error('[Shell] Initialization failed:', error);
      throw error;
    }
  }

  initializeTheme() {
    // Check localStorage for saved theme
    const savedTheme = localStorage.getItem('narad-theme') || 'system';
    this.setTheme(savedTheme);
    
    // Listen for system theme changes
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
      const currentTheme = localStorage.getItem('narad-theme');
      if (currentTheme === 'system' || !currentTheme) {
        this.setTheme('system');
      }
    });
  }

  setTheme(theme) {
    const resolvedTheme = theme === 'system' 
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : theme;
    
    this.state.theme = theme; // Store original preference
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    localStorage.setItem('narad-theme', theme);
    this.emit('themeChanged', resolvedTheme);
  }

  toggleTheme() {
    this.setTheme(this.state.theme === 'dark' ? 'light' : 'dark');
  }

  initializeLite() {
    this.lite = localStorage.getItem('narad-lite') === '1';
    document.body.classList.toggle('lite', this.lite);
  }

  toggleLite() {
    this.lite = !this.lite;
    document.body.classList.toggle('lite', this.lite);
    localStorage.setItem('narad-lite', this.lite ? '1' : '0');
    const btn = document.getElementById('lite-toggle');
    if (btn) { btn.textContent = `Lite mode: ${this.lite ? 'on' : 'off'}`; btn.setAttribute('aria-pressed', String(this.lite)); }
  }

  renderShellLayout() {
    const root = document.getElementById('shell-root');
    if (!root) return;

    root.innerHTML = `
      <div class="shell-layout">
        <!-- Sidebar -->
        <aside class="shell-sidebar" id="shell-sidebar">
          <!-- Brand -->
          <div class="sidebar-section">
            <div class="header-brand">
              <div class="brand-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 2L2 7l10 5 10-5-10-5z"/>
                  <path d="M2 17l10 5 10-5"/>
                  <path d="M2 12l10 5 10-5"/>
                </svg>
              </div>
              <div>
                <p class="brand-text">Narad</p>
                <p class="brand-subtitle">Security & DevOps Observer</p>
              </div>
            </div>
          </div>

          <!-- Navigation -->
          <div class="sidebar-section">
            <h3 class="sidebar-section-title">Navigation</h3>
            <div id="tabs-container"></div>
          </div>

          <!-- Quick Actions -->
          <div class="sidebar-section">
            <h3 class="sidebar-section-title">Quick Actions</h3>
            <div class="flex flex-col gap-2">
              <button class="nav-item" id="theme-toggle" title="Toggle Theme">
                <svg class="nav-item-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="12" cy="12" r="5"/>
                  <line x1="12" y1="1" x2="12" y2="3"/>
                  <line x1="12" y1="21" x2="12" y2="23"/>
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/>
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
                  <line x1="1" y1="12" x2="3" y2="12"/>
                  <line x1="21" y1="12" x2="23" y2="12"/>
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/>
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
                </svg>
                Toggle Theme
              </button>
              <button class="nav-item" id="sidebar-toggle" title="Collapse Sidebar">
                <svg class="nav-item-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <line x1="3" y1="12" x2="21" y2="12"/>
                  <polyline points="9 6 3 12 9 18"/>
                </svg>
                Collapse Sidebar
              </button>
            </div>
          </div>

          <!-- System Status -->
          <div class="sidebar-section">
            <h3 class="sidebar-section-title">System</h3>
            <div class="header-status">
              <span class="status-dot"></span>
              <span>Connected</span>
            </div>
            <div class="header-status">
              <span class="status-dot" style="background: var(--accent-secondary)"></span>
              <span>oradev</span>
            </div>
          </div>
        </aside>

        <!-- Header -->
        <header class="shell-header">
          <button id="mobile-menu" class="btn btn-ghost btn-icon mobile-only" aria-label="Toggle menu">☰</button>
          <div class="header-brand">
            <div class="brand-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 2L2 7l10 5 10-5-10-5z"/>
                <path d="M2 17l10 5 10-5"/>
                <path d="M2 12l10 5 10-5"/>
              </svg>
            </div>
            <div>
              <p class="brand-text">Narad Shell</p>
              <p class="brand-subtitle">U4 Composition Protocol</p>
            </div>
          </div>
          <div class="header-actions">
            <div class="header-status">
              <span class="status-dot"></span>
              <span id="header-status">Ready</span>
            </div>
            <button id="theme-toggle" class="btn btn-icon btn-ghost" title="Toggle Theme (Ctrl+Shift+T)">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="5"/>
                <line x1="12" y1="1" x2="12" y2="3"/>
                <line x1="12" y1="21" x2="12" y2="23"/>
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/>
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
                <line x1="1" y1="12" x2="3" y2="12"/>
                <line x1="21" y1="12" x2="23" y2="12"/>
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/>
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
              </svg>
            </button>
          </div>
        </header>

        <!-- Main Content -->
        <main class="shell-main" id="shell-main">
          <!-- Dashboard Tab -->
          <section id="view-dashboard" class="tab-panel" role="tabpanel">
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <!-- Orb Companion -->
              <div class="card">
                <div class="card-header">
                  <h3 class="card-title">Orb Companion</h3>
                </div>
                <div class="card-content">
                  <div id="orb-canvas" style="width: 100%; height: 300px;"></div>
                </div>
              </div>

              <!-- Topology Map -->
              <div class="card">
                <div class="card-header">
                  <h3 class="card-title">Topology Map</h3>
                </div>
                <div class="card-content">
                  <div id="topology-map" style="width: 100%; height: 300px;"></div>
                </div>
              </div>
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
              <!-- Chat Interface -->
              <div class="card lg:col-span-2">
                <div class="card-header">
                  <h3 class="card-title">Chat Interface</h3>
                </div>
                <div class="card-content">
                  <div id="chat-container" style="height: 400px;"></div>
                </div>
              </div>
            </div>
          </section>

          <!-- Collider Tab: the authored 3D synchrotron, live from the daemon -->
          <section id="view-collider" class="tab-panel hidden" role="tabpanel">
            <div class="collider-frame-wrap">
              <iframe src="/shell/collider/" title="Narad Collider — live 3D pipeline" allow="fullscreen" loading="lazy"></iframe>
              <a class="collider-expand" href="/shell/collider/" target="_blank" rel="noopener">Open full view ↗</a>
            </div>
          </section>

          <!-- Needs You Tab (U6) -->
          <section id="view-needsyou" class="tab-panel hidden" role="tabpanel">
            <div id="needsyou-container"></div>
          </section>

          <!-- Presence Tab (U5) -->
          <section id="view-presence" class="tab-panel hidden" role="tabpanel">
            <div id="presence-container"></div>
          </section>

          <!-- Topology Tab -->
          <section id="view-topology" class="tab-panel hidden" role="tabpanel">
            <div class="card h-[calc(100%-2rem)]">
              <div class="card-header">
                <h3 class="card-title">Full Topology Map</h3>
              </div>
              <div class="card-content h-full">
                <div id="topology-full" style="width: 100%; height: 100%;"></div>
              </div>
            </div>
          </section>

          <!-- Chat Tab -->
          <section id="view-chat" class="tab-panel hidden" role="tabpanel">
            <div class="card h-[calc(100%-2rem)]">
              <div class="card-header">
                <h3 class="card-title">Chat (Full)</h3>
              </div>
              <div class="card-content h-full">
                <div id="chat-full" style="height: 100%;"></div>
              </div>
            </div>
          </section>

          <!-- Composer Tab -->
          <section id="view-composer" class="tab-panel hidden" role="tabpanel">
            <div class="composer h-full" id="composer-container"></div>
          </section>

          <!-- Settings Tab -->
          <section id="view-settings" class="tab-panel hidden" role="tabpanel">
            <div class="card">
              <div class="card-header">
                <h3 class="card-title">Settings</h3>
              </div>
              <div class="card-content space-y-6">
                <div>
                  <h4 class="font-semibold mb-4">Theme</h4>
                  <div class="flex gap-4">
                    <button class="btn btn-secondary" data-theme="dark">Dark</button>
                    <button class="btn btn-secondary" data-theme="light">Light</button>
                    <button class="btn btn-secondary" data-theme="system">System</button>
                  </div>
                </div>
                <div>
                  <h4 class="font-semibold mb-4">Mode</h4>
                  <button class="btn btn-secondary" id="lite-toggle" aria-pressed="false">Lite mode: off</button>
                  <p class="text-sm text-muted mt-2">Reduces motion and compacts the layout. Saved locally.</p>
                </div>
                <div>
                  <h4 class="font-semibold mb-4">Keyboard Shortcuts</h4>
                  <div class="space-y-2 text-sm">
                    <div class="flex justify-between"><kbd>Ctrl+K</kbd><span class="text-muted">Focus Command Input</span></div>
                    <div class="flex justify-between"><kbd>Ctrl+Shift+K</kbd><span class="text-muted">Toggle Sidebar</span></div>
                    <div class="flex justify-between"><kbd>Ctrl+Shift+T</kbd><span class="text-muted">Toggle Theme</span></div>
                    <div class="flex justify-between"><kbd>Escape</kbd><span class="text-muted">Close Modals</span></div>
                    <div class="flex justify-between"><kbd>Ctrl+/</kbd><span class="text-muted">Show Help</span></div>
                  </div>
                </div>
                <div>
                  <h4 class="font-semibold mb-4">About</h4>
                  <p class="text-sm text-muted">Narad Shell v0.4.0 (U4)</p>
                  <p class="text-sm text-muted">Security & DevOps Observer</p>
                </div>
              </div>
            </div>
          </section>
        </main>

        <!-- Footer / Command Input -->
        <footer class="shell-footer" style="grid-area: footer; padding: var(--space-4); background: var(--bg-secondary); border-top: 1px solid var(--border-primary);">
          <div id="command-input"></div>
        </footer>

        <!-- Notifications Container -->
        <div id="notifications-container" style="position: fixed; top: 80px; right: 20px; z-index: var(--z-toast);"></div>

        <!-- Node Details Sidebar (for topology/orb) -->
        <div id="node-details" style="position: fixed; right: 0; top: 80px; bottom: 0; width: 320px; background: var(--bg-card); border-left: 1px solid var(--border-primary); padding: var(--space-4); overflow-y: auto; z-index: var(--z-sticky); transform: translateX(100%); transition: transform var(--transition-base);">
          <div class="flex items-center justify-between mb-4">
            <h3 class="font-semibold">Node Details</h3>
            <button class="btn btn-ghost btn-icon" onclick="document.getElementById('node-details').style.transform='translateX(100%)'">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
          <div id="detailContent"><p class="text-center text-white/40 py-8">Click a node to inspect</p></div>
        </div>
      </div>
    `;
  }

  async initializeComponents() {
    // Initialize Orb Companion (3D visualization)
    this.components.set('orb', new OrbCompanion({
      container: document.getElementById('orb-canvas'),
      onNodeSelect: (node) => this.emit('nodeSelected', node),
    }));
    await this.components.get('orb').initialize();

    // Initialize Chat Interface
    this.components.set('chat', new ChatInterface({
      container: document.getElementById('chat-container'),
      onCommand: (command) => this.handleCommand(command),
      onHistorySelect: (index) => this.loadHistoryItem(index),
    }));
    await this.components.get('chat').initialize();

    // Initialize Topology Map
    this.components.set('topology', new TopologyMap({
      container: document.getElementById('topology-map'),
      onNodeClick: (node) => this.emit('nodeClicked', node),
    }));
    await this.components.get('topology').initialize();

    // Initialize Command Input
    this.components.set('commandInput', new CommandInput({
      container: document.getElementById('command-input'),
      onSubmit: (command) => this.handleCommand(command),
      onHistoryNavigate: (direction) => this.navigateHistory(direction),
      getHistory: () => this.state.commandHistory,
    }));
    await this.components.get('commandInput').initialize();

    // Initialize Tabs
    this.components.set('tabs', new Tabs({
      container: document.getElementById('tabs-container'),
      tabs: [
        { id: 'dashboard', label: 'Dashboard', icon: 'layout-dashboard' },
        { id: 'collider', label: 'Collider', icon: 'activity' },
        { id: 'needsyou', label: 'Needs You', icon: 'alert-circle' },
        { id: 'presence', label: 'Presence', icon: 'box' },
        { id: 'topology', label: 'Topology', icon: 'network' },
        { id: 'chat', label: 'Chat', icon: 'message-square' },
        { id: 'composer', label: 'Composer', icon: 'layout-grid' },
        { id: 'settings', label: 'Settings', icon: 'settings' },
      ],
      onChange: (tabId) => this.switchTab(tabId),
      activeTab: this.state.activeTab,
    }));
    await this.components.get('tabs').initialize();

    // Initialize Notifications
    this.components.set('notifications', new Notifications({
      container: document.getElementById('notifications-container'),
      maxVisible: 5,
    }));
    await this.components.get('notifications').initialize();

    // Initialize Composer
    this.components.set('composer', new Composer({
      container: document.getElementById('composer-container'),
      onSave: (manifest) => this.handleComposerSave(manifest),
      onPreview: (manifest) => this.handleComposerPreview(manifest),
      onValidate: (result) => this.handleComposerValidate(result),
      onError: (msg) => this.showNotification('Error', msg, 'error'),
    }));
    await this.components.get('composer').initialize();

    // Initialize Composer Canvas (for preview)
    this.components.set('composerCanvas', new ComposerCanvas({
      container: document.getElementById('composer-canvas-container'),
      onReady: (data) => this.onComposerCanvasReady(data),
      onError: (msg) => this.showNotification('Preview Error', msg, 'error'),
      onMessage: (type, data) => this.handleComposerMessage(type, data),
    }));
    await this.components.get('composerCanvas').initialize();

    // Collider is the authored /collider/ 3D scene embedded in the tab.
    // U6: needs-you panel
    this.components.set('needsYou', new NeedsYou({
      container: document.getElementById('needsyou-container'),
      onNotice: (title, msg, kind) => this.showNotification(title, msg, kind),
    }));
    await this.components.get('needsYou').initialize();

    // U5: 3D presence
    this.components.set('presence', new Presence({
      container: document.getElementById('presence-container'),
    }));
    await this.components.get('presence').initialize();
  }

  showNotification(title, message, kind = 'info') {
    const notifications = this.components.get('notifications');
    if (!notifications) return;
    const method = ['success', 'error', 'warning', 'info'].includes(kind) ? kind : 'info';
    notifications[method](title, message);
  }

  setupEventListeners() {
    // Theme toggle (multiple buttons)
    document.querySelectorAll('#theme-toggle').forEach(btn => {
      btn.addEventListener('click', () => this.toggleTheme());
    });

    // Mobile hamburger
    document.getElementById('mobile-menu')?.addEventListener('click', () => this.toggleSidebar());

    // Sidebar toggle
    const sidebarToggle = document.getElementById('sidebar-toggle');
    if (sidebarToggle) {
      sidebarToggle.addEventListener('click', () => this.toggleSidebar());
    }

    // Settings theme buttons
    document.querySelectorAll('[data-theme]').forEach(btn => {
      btn.addEventListener('click', () => this.setTheme(btn.dataset.theme));
    });

    // Lite mode toggle
    const liteBtn = document.getElementById('lite-toggle');
    if (liteBtn) {
      liteBtn.textContent = `Lite mode: ${this.lite ? 'on' : 'off'}`;
      liteBtn.setAttribute('aria-pressed', String(this.lite));
      liteBtn.addEventListener('click', () => this.toggleLite());
    }

    // Window resize handler
    window.addEventListener('resize', () => this.handleResize());

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => this.handleKeyboardShortcuts(e));

    // Component events
    this.on('nodeSelected', (node) => this.showNodeDetails(node));
    this.on('commandExecuted', (result) => this.addToHistory(result));
    this.on('tabChanged', (tabId) => this.setActiveTab(tabId));
  }

  initializeShortcuts() {
    const shortcuts = {
      'ctrl+k': () => this.focusCommandInput(),
      'ctrl+shift+k': () => this.toggleSidebar(),
      'ctrl+shift+t': () => this.toggleTheme(),
      'escape': () => this.closeModals(),
      'ctrl+/': () => this.showHelp(),
      'ctrl+shift+l': () => this.toggleLite(),
    };

    document.addEventListener('keydown', (e) => {
      const key = `${e.ctrlKey ? 'ctrl+' : ''}${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`;
      if (shortcuts[key]) {
        e.preventDefault();
        shortcuts[key]();
      }
    });
  }

  startRenderLoop() {
    let lastTime = 0;
    const animate = (currentTime) => {
      const deltaTime = (currentTime - lastTime) / 1000;
      lastTime = currentTime;

      // Update animated components
      this.components.forEach((component) => {
        if (component.update) {
          component.update(deltaTime);
        }
      });

      requestAnimationFrame(animate);
    };

    requestAnimationFrame(animate);
  }

  handleResize() {
    this.components.forEach((component) => {
      if (component.handleResize) {
        component.handleResize();
      }
    });
  }

  handleKeyboardShortcuts(e) {
    const shortcuts = {
      'ctrl+k': () => this.focusCommandInput(),
      'ctrl+shift+k': () => this.toggleSidebar(),
      'ctrl+shift+t': () => this.toggleTheme(),
      'escape': () => this.closeModals(),
      'ctrl+/': () => this.showHelp(),
      'ctrl+shift+l': () => this.toggleLite(),
    };

    const key = `${e.ctrlKey ? 'ctrl+' : ''}${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`;
    if (shortcuts[key]) {
      e.preventDefault();
      shortcuts[key]();
    }
  }

  handleResize() {
    this.components.forEach((component) => {
      if (component.handleResize) {
        component.handleResize();
      }
    });
  }

  focusCommandInput() {
    const input = document.getElementById('command-input');
    if (input) input.focus();
  }

  toggleSidebar() {
    this.state.sidebarOpen = !this.state.sidebarOpen;
    document.body.classList.toggle('sidebar-collapsed', !this.state.sidebarOpen);
    document.body.classList.toggle('sidebar-open', this.state.sidebarOpen);
    this.emit('sidebarToggled', this.state.sidebarOpen);
  }

  toggleTheme() {
    this.setTheme(this.state.theme === 'dark' ? 'light' : 'dark');
  }

  closeModals() {
    document.querySelectorAll('.modal-overlay').forEach(modal => modal.remove());
  }

  showHelp() {
    // TODO: Implement help modal
    console.log('Help requested');
  }

  closeModals() {
    document.querySelectorAll('.modal-overlay').forEach(modal => modal.remove());
  }

  switchTab(tabId) {
    this.state.activeTab = tabId;
    this.emit('tabChanged', tabId);
    
    // Update tab component
    const tabs = this.components.get('tabs');
    if (tabs) tabs.setActiveTab(tabId);

    // Show/hide tab panels
    document.querySelectorAll('.tab-panel').forEach(panel => {
      panel.classList.toggle('hidden', panel.id !== `view-${tabId}`);
    });

    // Special handling for composer tab
    if (tabId === 'composer') {
      const composer = this.components.get('composer');
      if (composer && composer.updateAllViews) {
        composer.updateAllViews();
      }
    }
  }

  setActiveTab(tabId) {
    this.state.activeTab = tabId;
  }

  handleCommand(command) {
    this.emit('commandExecuted', { command, timestamp: Date.now() });
    
    // Add to history
    this.state.commandHistory.unshift(command);
    if (this.state.commandHistory.length > 100) {
      this.state.commandHistory.pop();
    }
    this.state.commandIndex = -1;
    
    // Process command (placeholder)
    this.emit('commandReceived', command);
  }

  navigateHistory(direction) {
    const history = this.state.commandHistory;
    if (history.length === 0) return;
    
    if (direction === 'up') {
      this.state.commandIndex = Math.min(this.state.commandIndex + 1, history.length - 1);
    } else {
      this.state.commandIndex = Math.max(this.state.commandIndex - 1, -1);
    }
    
    const input = this.components.get('commandInput');
    if (input && this.state.commandIndex >= 0) {
      input.setValue(this.state.commandHistory[this.state.commandIndex]);
    }
  }

  addToHistory(result) {
    // Add command result to history
  }

  closeModals() {
    document.querySelectorAll('.modal-overlay').forEach(modal => modal.remove());
  }

  showHelp() {
    // TODO: Implement help modal
  }

  handleCommand(command) {
    this.emit('commandReceived', command);
  }

  // Composer handlers
  handleComposerSave(manifest) {
    this.emit('compositionSaved', manifest);
    this.showNotification('Saved', 'Composition saved successfully', 'success');
  }

  handleComposerPreview(manifest) {
    const canvas = this.components.get('composerCanvas');
    if (canvas) {
      canvas.loadComposition(manifest).catch(err => {
        this.showNotification('Preview Error', err.message, 'error');
      });
    }
  }

  handleComposerValidate(result) {
    this.emit('compositionValidated', result);
  }

  onComposerCanvasReady(data) {
    this.emit('composerCanvasReady', data);
  }

  handleComposerMessage(type, data) {
    this.emit('composerMessage', { type, data });
  }

  showNodeDetails(node) {
    // Show node details in sidebar
    const sidebar = document.getElementById('node-details');
    if (sidebar) {
      sidebar.innerHTML = this.renderNodeDetails(node);
    }
  }

  renderNodeDetails(node) {
    return `
      <div class="node-details">
        <h4 class="font-semibold mb-2">${node.name || 'Node'}</h4>
        <div class="space-y-2 text-sm">
          <div class="flex justify-between">
            <span class="text-muted">Type:</span>
            <span class="font-mono">${node.type || 'Unknown'}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-muted">Status:</span>
            <span class="${node.status === 'active' ? 'text-green-400' : 'text-muted'}">${node.status || 'Unknown'}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-muted">Connections:</span>
            <span class="font-mono">${node.connections?.length || 0}</span>
          </div>
        </div>
      </div>
    `;
  }

  emit(event, data) {
    this.eventBus.emit(event, data);
  }

  on(event, handler) {
    this.eventBus.on(event, handler);
  }

  off(event, handler) {
    this.eventBus.off(event, handler);
  }

  emit(event, data) {
    this.eventBus.emit(event, data);
  }

  destroy() {
    this.components.forEach(component => {
      if (component.destroy) component.destroy();
    });
    this.components.clear();
    this.eventBus.removeAllListeners();
    this.initialized = false;
  }
}