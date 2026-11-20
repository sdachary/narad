/**
 * Narad — one floor, one machine room, one place to speak to Narad.
 */
import { api } from './utils/api.js';
import { NaradChat } from './components/NaradChat.js';
import { Tabs } from './components/Tabs.js';
import { Notifications } from './components/Notifications.js';
import { NeedsYou } from './components/NeedsYou.js';
import { ThreeTower } from './utils/three-tower.js';
import { StatusPage } from './components/StatusPage.js';
console.log('[ThreeTower] Import resolved:', typeof ThreeTower);
console.log('[StatusPage] Import resolved:', typeof StatusPage);

const TABS = [
  { id: 'campus', label: 'AcharyLab Campus', icon: 'building' },
  { id: 'status', label: 'Service Status', icon: 'activity' },
  { id: 'needsyou', label: 'Needs You', icon: 'alert-circle' },
];

export class ShellApp {
  constructor() {
    console.log('[ShellApp] Constructor called');
    this.components = new Map();
    this.state = {
      sidebarOpen: true,
      activeTab: 'campus',
      commandHistory: [],
      commandIndex: -1,
      reduceMotion: false,
    };
    this.eventTarget = new EventTarget();
    this.initialized = false;
    
    // Visible indicator
    const root = document.getElementById('shell-root');
    if (root) {
      root.setAttribute('data-shellapp-constructed', 'true');
    }
  }

  async initialize() {
    if (this.initialized) return;
    console.log('[Shell] initialize() called');
    this.initializeReduceMotion();
    this.renderShellLayout();
    console.log('[Shell] renderShellLayout done');
    await this.initializeComponents();
    console.log('[Shell] initializeComponents done');
    this.setupEventListeners();
    this.startRenderLoop();
    this.initialized = true;
    this.emit('initialized');
    console.log('[Shell] Initialized');
    
    // Visible indicator
    const root = document.getElementById('shell-root');
    if (root) {
      root.setAttribute('data-initialized', 'true');
      console.log('[Shell] data-initialized set');
    }
  }

  renderShellLayout() {
    const root = document.getElementById('shell-root');
    if (!root) return;
    root.innerHTML = `
      <div class="shell-layout">
        <aside class="shell-sidebar" id="shell-sidebar">
         <div class="rail-inner">
          <div class="sidebar-section">
            <div class="header-brand">
              <div class="brand-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>
                </svg>
              </div>
              <div><p class="brand-text">Narad</p></div>
            </div>
          </div>
          <div class="sidebar-section">
            <h3 class="sidebar-section-title">Building</h3>
            <div id="tabs-container"></div>
          </div>
          
         </div>
        </aside>

        <header class="shell-header">
          <button id="mobile-menu" class="btn btn-ghost btn-icon mobile-only" aria-label="Toggle menu">☰</button>
          <div class="header-context">
            <h2 id="view-title">The Floor</h2>
            <span id="view-subtitle">Live architecture overview</span>
          </div>
          <div class="header-actions">
            <div id="notif-bell-host"></div>
            <div class="header-status" id="sync-status">
              <button class="status-dot server-light" id="sync-light" type="button"
                      title="Copy link to this view" aria-label="Copy link to this view"></button>
              <span id="sync-text">last sync —</span>
              <span class="status-dot stream-dot" id="stream-dot" title="Live: reconnecting"></span>
            </div>
          </div>
        </header>

        <main class="shell-main" id="shell-main">
          <section id="view-floor" class="tab-panel" role="tabpanel">
            <div class="building-frame-wrap" id="tower-container">
              <div id="tower-canvas-wrapper"></div>
              <div class="tower-controls" id="tower-controls"></div>
            </div>
            <div class="tower-readout" id="tower-readout" aria-live="polite">ACHARYLAB CAMPUS — Click a room to inspect</div>
          </section>
          <section id="view-status" class="tab-panel hidden" role="tabpanel"><div id="status-container"></div></section>
          <section id="view-needsyou" class="tab-panel hidden" role="tabpanel"><div id="needsyou-container"></div></section>
        </main>

        <div id="narad-chat"></div>

        <div id="notifications-container"></div>
      </div>`;
    // Desktop: 64px icon rail that expands on hover. Phones: drawer that starts shut.
    const mobile = window.innerWidth <= 768;
    if (mobile) this.state.sidebarOpen = false;
    document.body.classList.toggle('sidebar-open', mobile && this.state.sidebarOpen);
    document.body.classList.remove('rail-pinned');
  }

  async initializeComponents() {
    this.components.set('naradChat', new NaradChat({
      container: document.getElementById('narad-chat'),
      onCommand: (command) => api.ask(command, (partial) => {}),
    }));

    this.components.set('tabs', new Tabs({
      container: document.getElementById('tabs-container'),
      tabs: TABS,
      onChange: (tabId) => this.switchTab(tabId),
      activeTab: this.state.activeTab,
    }));
    await this.components.get('tabs').initialize();

    this.components.set('notifications', new Notifications({
      container: document.getElementById('notifications-container'), maxVisible: 5,
      bellHost: document.getElementById("notif-bell-host"),
    }));
    await this.components.get('notifications').initialize();

    this.components.set('needsYou', new NeedsYou({
      container: document.getElementById('needsyou-container'),
      onNotice: (title, msg, kind) => this.showNotification(title, msg, kind),
    }));
    await this.components.get('needsYou').initialize();

    this.components.set('statusPage', new StatusPage({
      container: document.getElementById('status-container'),
      onNotice: (title, msg, kind) => this.showNotification(title, msg, kind),
    }));
    await this.components.get('statusPage').initialize();

    this.initThreeTower();

    this.startSyncStatusPolling();
  }

  initThreeTower() {
    console.log('[ThreeTower] initThreeTower() START');
    const container = document.getElementById('tower-canvas-wrapper');
    const controlsContainer = document.getElementById('tower-controls');
    const readout = document.getElementById('tower-readout');
    
    console.log('[ThreeTower] initThreeTower called, container:', container, 'ThreeTower class:', typeof ThreeTower);
    
    if (!container) {
      console.error('[ThreeTower] Container not found!');
      return;
    }

    try {
      console.log('[ThreeTower] Creating new ThreeTower instance...');
      this.threeTower = new ThreeTower({
        container,
        onFloorSelect: (floorKey) => this.onThreeTowerFloorSelect(floorKey),
        onReadoutUpdate: (text) => {
          const readout = document.getElementById('tower-readout');
          if (readout) readout.textContent = text;
        }
      });
      console.log('[ThreeTower] ThreeTower initialized successfully');
    } catch (e) {
      console.error('[ThreeTower] Initialization failed:', e, e.stack);
    }

    // Build floor control buttons
    console.log('[ThreeTower] Building tower controls...');
    this.buildTowerControls();
    console.log('[ThreeTower] initThreeTower() END');
  }

  buildTowerControls() {
    const container = document.getElementById('tower-controls');
    if (!container) return;

    container.innerHTML = `
      <div class="tower-controls-row">
        <button class="tower-btn" data-mode="orbit" style="background:var(--accent-primary)">Orbit</button>
        <button class="tower-btn" data-mode="top" style="background:var(--ink-secondary)">Top</button>
        <button class="tower-btn" data-mode="pipeline" style="background:var(--amber)">Pipeline</button>
      </div>
      <div class="tower-controls-row">
        <button class="tower-btn" id="underground-toggle" style="background:var(--ink-muted)">Underground: off</button>
        <button class="tower-btn" id="pipeline-toggle" style="background:var(--terracotta)">Pipeline: on</button>
        <button class="tower-btn" id="flow-toggle" style="background:var(--green)">Flow: off</button>
      </div>
      <div class="tower-readout-row" id="tower-readout">ACHARYLAB CAMPUS — Click a room to inspect</div>
    `;

    container.querySelectorAll('[data-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode;
        this.threeTower?.setMode(mode);
        container.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
      });
    });
  }

  onThreeTowerFloorSelect(floorKey) {
    // Could trigger other UI updates here
    console.log('[ThreeTower] Floor selected:', floorKey);
  }

  showNotification(title, message, kind = 'info') {
    const n = this.components.get('notifications');
    if (!n) return;
    const method = ['success', 'error', 'warning', 'info'].includes(kind) ? kind : 'info';
    n[method](title, message);
  }

  setupEventListeners() {
    document.getElementById('mobile-menu')?.addEventListener('click', () => this.toggleSidebar());
    window.addEventListener('resize', () => this.handleResize());
    document.addEventListener('keydown', (e) => this.handleKeyboardShortcuts(e));
    document.addEventListener('narad:stream-status', (e) => this.setStreamStatus(e.detail));
    this.on('commandExecuted', () => {});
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

  toggleReduceMotion() {
    this.state.reduceMotion = !this.state.reduceMotion;
    localStorage.setItem('narad-reduce-motion', String(this.state.reduceMotion));
    this.applyReduceMotion();
    // live-update the 3D scene without recreating it
    if (this.threeTower) {
      this.threeTower.reduce = this.state.reduceMotion;
      this.threeTower.applyTier(this.threeTower.curTier);
    }
    const label = document.getElementById('reduce-motion-label');
    if (label) label.textContent = this.state.reduceMotion ? 'On' : 'Off';
  }

  handleKeyboardShortcuts(e) {
    const key = `${e.ctrlKey ? 'ctrl+' : ''}${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`;
    const map = {
      'ctrl+k': () => this.focusChat(),
      'ctrl+shift+k': () => this.toggleSidebar(),
      'shift+?': () => this.toggleHelp(),
      'escape': () => this.closeHelp(),
      '1': () => this.switchTab(TABS[0]?.id),
      '2': () => this.switchTab(TABS[1]?.id),
      '3': () => this.switchTab(TABS[2]?.id),
    };
    if (map[key]) { e.preventDefault(); map[key](); }
  }

  toggleHelp() {
    const existing = document.getElementById('shortcut-help');
    if (existing) { this.closeHelp(); return; }
    const overlay = document.createElement('div');
    overlay.id = 'shortcut-help';
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <div class="modal-header">
          <h3 class="modal-title">Keyboard shortcuts</h3>
          <button class="modal-close" type="button" aria-label="Close">×</button>
        </div>
        <div class="modal-body">
          <div class="shortcut-grid">
            <kbd>?</kbd><span>Show / hide this help</span>
            <kbd>Ctrl+K</kbd><span>Focus chat</span>
            <kbd>Ctrl+Shift+K</kbd><span>Toggle sidebar</span>
            <kbd>1 – 3</kbd><span>Switch tab</span>
            <kbd>← →</kbd><span>Move between tabs</span>
            <kbd>Home / End</kbd><span>First / last tab</span>
            <kbd>Esc</kbd><span>Close this help</span>
          </div>
          <div class="motion-toggle">
            <button class="btn btn-secondary" id="reduce-motion-toggle" type="button"
                    aria-pressed="${this.state.reduceMotion}">
              Reduce motion: <strong id="reduce-motion-label">${this.state.reduceMotion ? 'On' : 'Off'}</strong>
            </button>
          </div>
        </div>
      </div>`;
    overlay.querySelector('.modal-close').addEventListener('click', () => this.closeHelp());
    overlay.querySelector('#reduce-motion-toggle').addEventListener('click', () => this.toggleReduceMotion());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) this.closeHelp(); });
    document.body.appendChild(overlay);
    overlay.querySelector('.modal-close').focus();
  }

  closeHelp() {
    document.getElementById('shortcut-help')?.remove();
  }

  setStreamStatus(state) {
    const dot = document.getElementById('stream-dot');
    if (!dot) return;
    dot.classList.toggle('stream-dot--live', state === 'live');
    dot.classList.toggle('stream-dot--reconnecting', state !== 'live');
    dot.title = state === 'live' ? 'Live stream connected' : 'Stream reconnecting';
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

  startSyncStatusPolling() {
    const light = document.getElementById('sync-light');
    const text = document.getElementById('sync-text');
    if (!light || !text) return;

    let blinkInterval = null;
    const setStatus = (state, ts) => {
      light.className = 'status-dot server-light';
      if (state === 'ok') {
        light.classList.add('server-light--ok');
        if (blinkInterval) { clearInterval(blinkInterval); blinkInterval = null; }
      } else if (state === 'stale') {
        light.classList.add('server-light--warn');
        if (blinkInterval) { clearInterval(blinkInterval); blinkInterval = null; }
      } else if (state === 'offline') {
        light.classList.add('server-light--offline');
        if (!blinkInterval) {
          blinkInterval = setInterval(() => light.classList.toggle('server-light--blink'), 800);
        }
      }
      const when = ts ? new Date(ts * 1000).toLocaleTimeString() : '—';
      text.textContent = `last sync ${when}`;
    };

    const poll = async () => {
      try {
        const res = await fetch('/api/healthz', { credentials: 'same-origin', cache: 'no-store' });
        if (!res.ok) throw new Error('healthz failed');
        const data = await res.json();
        const now = Date.now() / 1000;
        const ts = data.ts || now;
        const age = now - ts;
        if (age < 90) setStatus('ok', ts);
        else if (age < 300) setStatus('stale', ts);
        else setStatus('offline', ts);
      } catch (e) {
        setStatus('offline', null);
      }
    };

    poll();
    setInterval(poll, 15000);

    light.addEventListener('click', () => this.copyCurrentLink());
  }

  async copyCurrentLink() {
    const url = location.href;
    try {
      await navigator.clipboard.writeText(url);
      this.showNotification('Link copied', url, 'success');
    } catch (e) {
      // clipboard API needs a secure context; fall back to a hidden textarea
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); this.showNotification('Link copied', url, 'success'); }
      catch (err) { this.showNotification('Copy failed', String(err), 'error'); }
      ta.remove();
    }
  }

  handleResize() {
    const mobile = window.innerWidth <= 768;
    if (mobile) {
      this.state.sidebarOpen = false;
      document.body.classList.remove('rail-pinned');
    }
    document.body.classList.toggle('sidebar-open', mobile && this.state.sidebarOpen);
    this.components.forEach((c) => c.handleResize?.());
  }

  focusChat() {
    this.components.get('naradChat')?.focusInput();
  }

  toggleSidebar() {
    if (window.innerWidth <= 768) {
      this.state.sidebarOpen = !this.state.sidebarOpen;
      document.body.classList.toggle('sidebar-open', this.state.sidebarOpen);
    } else {
      document.body.classList.toggle('rail-pinned');
    }
    this.emit('sidebarToggled', this.state.sidebarOpen);
  }

  switchTab(tabId) {
    // Dispose ThreeTower when leaving campus tab
    if (this.state.activeTab === 'campus' && tabId !== 'campus') {
      this.threeTower?.dispose();
      this.threeTower = null;
    }

    this.state.activeTab = tabId;
    const meta = {
      campus: ['AcharyLab Campus', 'Live infrastructure overview'],
      status: ['Service Status', 'Real-time uptime & health'],
      needsyou: ['Needs You', 'Waiting on your approval'],
    }[tabId] || [tabId, ''];
    const title = document.getElementById('view-title');
    const sub = document.getElementById('view-subtitle');
    if (title) title.textContent = meta[0];
    if (sub) sub.textContent = meta[1];
    this.components.get('tabs')?.setActiveTab(tabId);
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `view-${tabId}`);
    });

    // Initialize ThreeTower when entering campus tab
    if (tabId === 'campus' && !this.threeTower) {
      this.initThreeTower();
    }

    this.emit('tabChanged', tabId);
  }

  async handleCommand(raw) {
    const command = raw.trim();
    if (!command) return;
    this.state.commandHistory.unshift(command);
    this.state.commandHistory = this.state.commandHistory.slice(0, 100);
    this.state.commandIndex = -1;
    this.emit('commandExecuted', { command, timestamp: Date.now() });
    try {
      return await this.runCommand(command);
    } catch (err) {
      return `Narad: ${err.message}`;
    }
  }

  /** One real interaction surface. Read-only commands backed by live daemon state. */
  async runCommand(raw) {
    const [verb, arg] = raw.toLowerCase().split(/\s+/);
    switch (verb) {
      case 'help':
        return 'Commands: help · status · health · runs [n] · needs-you · events [n]. Shortcuts: Ctrl+K opens chat, Ctrl+Shift+K opens sidebar. Mutating actions need a fresh nonce plus CONFIRM in Needs You.';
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

  emit(event, data) { this.eventTarget.dispatchEvent(new CustomEvent(event, { detail: data })); }
  on(event, handler) { this.eventTarget.addEventListener(event, (e) => handler(e.detail)); }
  off(event, handler) { this.eventTarget.removeEventListener(event, handler); }

  destroy() {
    this.threeTower?.dispose();
    this.threeTower = null;
    this.components.forEach((c) => c.destroy?.());
    this.components.clear();
    this.eventBus.removeAllListeners();
    this.initialized = false;
  }
}
