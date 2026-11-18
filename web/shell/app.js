/**
 * Narad Shell — one floor, one machine room, one place to speak to Narad.
 */
import { EventEmitter } from './utils/EventEmitter.js';
import { api } from './utils/api.js';
import { OfficeFloor } from './components/OfficeFloor.js';
import { CommandInput } from './components/CommandInput.js';
import { Tabs } from './components/Tabs.js';
import { Notifications } from './components/Notifications.js';
import { NeedsYou } from './components/NeedsYou.js';
import { Presence } from './components/Presence.js';

const TABS = [
  { id: 'floor', label: 'The Floor', icon: 'building' },
  { id: 'machine', label: 'Machine Room', icon: 'activity' },
  { id: 'needsyou', label: 'Needs You', icon: 'alert-circle' },
  { id: 'presence', label: 'Presence', icon: 'box' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export class ShellApp {
  constructor() {
    this.components = new Map();
    this.state = {
      theme: 'dark',
      sidebarOpen: true,
      activeTab: 'floor',
      commandHistory: [],
      commandIndex: -1,
    };
    this.eventBus = new EventEmitter();
    this.initialized = false;
  }

  async initialize() {
    if (this.initialized) return;
    this.renderShellLayout();
    this.initializeTheme();
    this.initializeLite();
    await this.initializeComponents();
    this.setupEventListeners();
    this.startRenderLoop();
    this.initialized = true;
    this.emit('initialized');
    console.log('[Shell] Initialized');
  }

  initializeTheme() {
    const saved = localStorage.getItem('narad-theme') || 'system';
    this.setTheme(saved);
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      const pref = localStorage.getItem('narad-theme');
      if (pref === 'system' || !pref) this.setTheme('system');
    });
  }

  setTheme(theme) {
    const resolved = theme === 'system'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : theme;
    this.state.theme = theme;
    document.documentElement.setAttribute('data-theme', resolved);
    localStorage.setItem('narad-theme', theme);
    this.emit('themeChanged', resolved);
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
    if (btn) {
      btn.textContent = `Lite mode: ${this.lite ? 'on' : 'off'}`;
      btn.setAttribute('aria-pressed', String(this.lite));
    }
  }

  renderShellLayout() {
    const root = document.getElementById('shell-root');
    if (!root) return;
    root.innerHTML = `
      <div class="shell-layout">
        <aside class="shell-sidebar" id="shell-sidebar">
          <div class="sidebar-section">
            <div class="header-brand">
              <div class="brand-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>
                </svg>
              </div>
              <div><p class="brand-text">Narad</p><p class="brand-subtitle">Architecture butler</p></div>
            </div>
          </div>
          <div class="sidebar-section">
            <h3 class="sidebar-section-title">Building</h3>
            <div id="tabs-container"></div>
          </div>
          <div class="sidebar-section">
            <h3 class="sidebar-section-title">Quick Actions</h3>
            <div class="flex flex-col gap-2">
              <button class="nav-item" id="theme-toggle" title="Toggle Theme">
                <svg class="nav-item-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
                  <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
                </svg>
                Toggle Theme
              </button>
              <button class="nav-item" id="sidebar-toggle" title="Collapse Sidebar" aria-pressed="true">
                <svg class="nav-item-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <line x1="3" y1="12" x2="21" y2="12"/><polyline points="9 6 3 12 9 18"/>
                </svg>
                Collapse Sidebar
              </button>
            </div>
          </div>
          <div class="sidebar-section">
            <h3 class="sidebar-section-title">System</h3>
            <div class="header-status"><span class="status-dot"></span><span>Connected</span></div>
            <div class="header-status"><span class="status-dot" style="background: var(--accent-secondary)"></span><span>oradev</span></div>
          </div>
        </aside>

        <header class="shell-header">
          <button id="mobile-menu" class="btn btn-ghost btn-icon mobile-only" aria-label="Toggle menu">☰</button>
          <div class="header-brand">
            <div class="brand-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>
              </svg>
            </div>
            <div><p class="brand-text">Narad Shell</p><p class="brand-subtitle">Architecture butler</p></div>
          </div>
          <div class="header-actions">
            <div class="header-status"><span class="status-dot"></span><span id="header-status">Ready</span></div>
          </div>
        </header>

        <main class="shell-main" id="shell-main">
          <section id="view-floor" class="tab-panel" role="tabpanel"><div id="office-floor"></div></section>
          <section id="view-machine" class="tab-panel hidden" role="tabpanel">
            <div class="collider-frame-wrap">
              <iframe src="/shell/collider/" title="Machine Room — live 3D pipeline" allow="fullscreen" loading="lazy"></iframe>
              <a class="collider-expand" href="/shell/collider/" target="_blank" rel="noopener">Open full view ↗</a>
            </div>
          </section>
          <section id="view-needsyou" class="tab-panel hidden" role="tabpanel"><div id="needsyou-container"></div></section>
          <section id="view-presence" class="tab-panel hidden" role="tabpanel"><div id="presence-container"></div></section>
          <section id="view-settings" class="tab-panel hidden" role="tabpanel">
            <div class="card"><div class="card-header"><h3 class="card-title">Settings</h3></div>
              <div class="card-content space-y-6">
                <div><h4 class="font-semibold mb-4">Theme</h4><div class="flex gap-4">
                  <button class="btn btn-secondary" data-theme="dark">Dark</button>
                  <button class="btn btn-secondary" data-theme="light">Light</button>
                  <button class="btn btn-secondary" data-theme="system">System</button>
                </div></div>
                <div><h4 class="font-semibold mb-4">Mode</h4>
                  <button class="btn btn-secondary" id="lite-toggle" aria-pressed="false">Lite mode: off</button>
                  <p class="text-sm text-muted mt-2">Reduces motion and compacts the layout. Saved locally.</p>
                </div>
                <div><h4 class="font-semibold mb-4">Shortcuts</h4><div class="space-y-2 text-sm">
                  <div class="flex justify-between"><kbd>Ctrl+K</kbd><span class="text-muted">Focus command bar</span></div>
                  <div class="flex justify-between"><kbd>Ctrl+Shift+K</kbd><span class="text-muted">Toggle sidebar</span></div>
                  <div class="flex justify-between"><kbd>Ctrl+Shift+T</kbd><span class="text-muted">Toggle theme</span></div>
                  <div class="flex justify-between"><kbd>Ctrl+Shift+L</kbd><span class="text-muted">Toggle lite mode</span></div>
                </div></div>
                <div><h4 class="font-semibold mb-4">About</h4>
                  <p class="text-sm text-muted">Narad — architecture butler. v0.5.</p>
                </div>
              </div>
            </div>
          </section>
        </main>

        <footer class="shell-footer">
          <div class="narad-reply" id="narad-reply" role="status" aria-live="polite">Type <code>help</code> to see what Narad can do.</div>
          <div id="command-input"></div>
        </footer>

        <div id="notifications-container"></div>
      </div>`;
    // On phones the sidebar is a drawer and starts shut; on desktop it is a column.
    const mobile = window.innerWidth <= 768;
    if (mobile) this.state.sidebarOpen = false;
    document.body.classList.toggle('sidebar-open', mobile && this.state.sidebarOpen);
    document.body.classList.toggle('sidebar-collapsed', !mobile && !this.state.sidebarOpen);
    document.getElementById('sidebar-toggle')?.setAttribute('aria-pressed', String(this.state.sidebarOpen));
  }

  async initializeComponents() {
    this.components.set('floor', new OfficeFloor({ container: document.getElementById('office-floor') }));
    await this.components.get('floor').initialize();

    this.components.set('commandInput', new CommandInput({
      container: document.getElementById('command-input'),
      onSubmit: (command) => this.handleCommand(command),
      onHistoryNavigate: (direction) => this.navigateHistory(direction),
      getHistory: () => this.state.commandHistory,
    }));
    await this.components.get('commandInput').initialize();

    this.components.set('tabs', new Tabs({
      container: document.getElementById('tabs-container'),
      tabs: TABS,
      onChange: (tabId) => this.switchTab(tabId),
      activeTab: this.state.activeTab,
    }));
    await this.components.get('tabs').initialize();

    this.components.set('notifications', new Notifications({
      container: document.getElementById('notifications-container'), maxVisible: 5,
    }));
    await this.components.get('notifications').initialize();

    this.components.set('needsYou', new NeedsYou({
      container: document.getElementById('needsyou-container'),
      onNotice: (title, msg, kind) => this.showNotification(title, msg, kind),
    }));
    await this.components.get('needsYou').initialize();

    this.components.set('presence', new Presence({ container: document.getElementById('presence-container') }));
    await this.components.get('presence').initialize();
  }

  showNotification(title, message, kind = 'info') {
    const n = this.components.get('notifications');
    if (!n) return;
    const method = ['success', 'error', 'warning', 'info'].includes(kind) ? kind : 'info';
    n[method](title, message);
  }

  setupEventListeners() {
    document.querySelectorAll('#theme-toggle').forEach((btn) => btn.addEventListener('click', () => this.toggleTheme()));
    document.getElementById('mobile-menu')?.addEventListener('click', () => this.toggleSidebar());
    document.getElementById('sidebar-toggle')?.addEventListener('click', () => this.toggleSidebar());
    document.querySelectorAll('[data-theme]').forEach((btn) => btn.addEventListener('click', () => this.setTheme(btn.dataset.theme)));
    const lite = document.getElementById('lite-toggle');
    if (lite) {
      lite.textContent = `Lite mode: ${this.lite ? 'on' : 'off'}`;
      lite.setAttribute('aria-pressed', String(this.lite));
      lite.addEventListener('click', () => this.toggleLite());
    }
    window.addEventListener('resize', () => this.handleResize());
    document.addEventListener('keydown', (e) => this.handleKeyboardShortcuts(e));
    this.on('commandExecuted', () => {});
  }

  handleKeyboardShortcuts(e) {
    const key = `${e.ctrlKey ? 'ctrl+' : ''}${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`;
    const map = {
      'ctrl+k': () => this.focusCommandInput(),
      'ctrl+shift+k': () => this.toggleSidebar(),
      'ctrl+shift+t': () => this.toggleTheme(),
      'ctrl+shift+l': () => this.toggleLite(),
    };
    if (map[key]) { e.preventDefault(); map[key](); }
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

  handleResize() {
    const mobile = window.innerWidth <= 768;
    if (mobile) this.state.sidebarOpen = false;
    document.body.classList.toggle('sidebar-open', mobile && this.state.sidebarOpen);
    document.body.classList.toggle('sidebar-collapsed', !mobile && !this.state.sidebarOpen);
    this.components.forEach((c) => c.handleResize?.());
  }

  focusCommandInput() {
    this.components.get('commandInput')?.input?.focus();
  }

  toggleSidebar() {
    this.state.sidebarOpen = !this.state.sidebarOpen;
    const mobile = window.innerWidth <= 768;
    document.body.classList.toggle('sidebar-collapsed', !mobile && !this.state.sidebarOpen);
    document.body.classList.toggle('sidebar-open', mobile && this.state.sidebarOpen);
    document.getElementById('sidebar-toggle')?.setAttribute('aria-pressed', String(this.state.sidebarOpen));
    this.emit('sidebarToggled', this.state.sidebarOpen);
  }

  switchTab(tabId) {
    this.state.activeTab = tabId;
    this.components.get('tabs')?.setActiveTab(tabId);
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `view-${tabId}`);
    });
    this.emit('tabChanged', tabId);
  }

  async handleCommand(raw) {
    const command = raw.trim();
    if (!command) return;
    this.state.commandHistory.unshift(command);
    this.state.commandHistory = this.state.commandHistory.slice(0, 100);
    this.state.commandIndex = -1;
    this.emit('commandExecuted', { command, timestamp: Date.now() });
    const reply = document.getElementById('narad-reply');
    if (reply) reply.textContent = 'Working…';
    try {
      const text = await this.runCommand(command);
      if (reply) reply.textContent = text;
    } catch (err) {
      if (reply) reply.textContent = `Narad: ${err.message}`;
    }
  }

  /** One real interaction surface. Read-only commands backed by live daemon state. */
  async runCommand(raw) {
    const [verb, arg] = raw.toLowerCase().split(/\s+/);
    switch (verb) {
      case 'help':
        return 'Commands: help · status · health · runs [n] · needs-you · events [n] · machine. Mutating actions need a step-up nonce and CONFIRM in Needs You.';
      case 'status': {
        const s = await api.get('/api/collider/state');
        const runs = s.runs || [];
        return `Fleet: ${runs.length} runs in snapshot · pushed ${s.totals?.pushed ?? 0} · failed ${s.totals?.failed ?? 0} · stations ${(s.station_counts || []).join('/')}`;
      }
      case 'health': {
        const s = await api.get('/api/collider/state');
        const checks = new Map();
        for (const run of s.runs || []) {
          for (const c of run.plugin_results?.health || []) {
            const name = c.details?.endpoint || String(c.check || '').replace(/^health:/, '');
            if (name && !checks.has(name)) checks.set(name, c.status);
          }
        }
        const bad = [...checks].filter(([, v]) => String(v).toLowerCase() !== 'ok');
        return bad.length ? `Need attention: ${bad.map(([k, v]) => `${k} (${v})`).join(', ')}.` : `All ${checks.size} monitored endpoints reported ok on their last check.`;
      }
      case 'runs': {
        const s = await api.get('/api/collider/state');
        const n = Math.min(Number(arg) || 5, 20);
        const lines = (s.runs || []).slice(0, n).map((r) => `#${r.id} ${r.app_name} ${r.status}${r.outcome ? '/' + r.outcome : ''}`);
        return lines.length ? lines.join(' · ') : 'No runs in the current snapshot.';
      }
      case 'needs-you': {
        const n = await api.get('/api/needs-you').catch(() => ({ items: [] }));
        const items = n.items || [];
        return items.length ? `${items.length} awaiting you: ${items.slice(0, 5).map((i) => `${i.repo}/${i.action}`).join(', ')}` : 'Nothing needs you right now.';
      }
      case 'events': {
        const s = await api.get('/api/collider/state');
        const n = Math.min(Number(arg) || 5, 20);
        const lines = (s.events || []).slice(0, n).map((e) => `${e.level}: ${e.message}`);
        return lines.length ? lines.join(' · ') : 'No events in the current snapshot.';
      }
      case 'machine':
        this.switchTab('machine');
        return 'Opened the Machine Room. The collider reads the same daemon state.';
      case 'freeze':
      case 'liftfreeze':
      case 'revert':
        return `${verb} is a protected action. Open Needs You and pass a fresh nonce plus CONFIRM.`;
      default:
        return `I don't know "${verb}". Type help for the list.`;
    }
  }

  navigateHistory(direction) {
    const h = this.state.commandHistory;
    if (!h.length) return;
    this.state.commandIndex = direction === 'up'
      ? Math.min(this.state.commandIndex + 1, h.length - 1)
      : Math.max(this.state.commandIndex - 1, -1);
    const input = this.components.get('commandInput');
    if (input && this.state.commandIndex >= 0) input.setValue(h[this.state.commandIndex]);
  }

  emit(event, data) { this.eventBus.emit(event, data); }
  on(event, handler) { this.eventBus.on(event, handler); }
  off(event, handler) { this.eventBus.off(event, handler); }

  destroy() {
    this.components.forEach((c) => c.destroy?.());
    this.components.clear();
    this.eventBus.removeAllListeners();
    this.initialized = false;
  }
}
