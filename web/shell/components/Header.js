/**
 * Header / Command Bar
 * Fixed top bar with global health, search, notifications, user
 */
export class Header {
  constructor(options = {}) {
    this.leftContainer = options.leftContainer;
    this.centerContainer = options.centerContainer;
    this.rightContainer = options.rightContainer;
    this.onCommandPalette = options.onCommandPalette || (() => {});
    this.onDensityChange = options.onDensityChange || (() => {});
    this.onSidebarToggle = options.onSidebarToggle || (() => {});
    this.getConnectionState = options.getConnectionState || (() => 'connecting');
    this.getNotifications = options.getNotifications || (() => null);
    this.notificationCount = 0;
  }

  async initialize() {
    this.render();
    this.bindEvents();
    this.startNotificationPolling();
    return this;
  }

  render() {
    // Left Cluster
    this.leftContainer.innerHTML = `
      <div class="header-cluster-left">
        <button class="btn btn-ghost btn-icon" id="sidebar-toggle" aria-label="Toggle sidebar" title="Toggle sidebar (⌘⇧K)">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        </button>
        <div class="brand">
          <svg class="brand-icon" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--accent-emerald)" stroke-width="2" aria-hidden="true">
            <path d="M12 2L2 7l10 5 10-5-10-5z"/>
            <path d="M2 17l10 5 10-5"/>
            <path d="M2 12l10 5 10-5"/>
          </svg>
          <div class="brand-text">
            <span class="brand-name">Narad</span>
            <span class="brand-tagline">infrastructure, alive</span>
          </div>
        </div>
      </div>
    `;

    // Center Cluster
    this.centerContainer.innerHTML = `
      <div class="header-cluster-center">
        <div class="global-health" id="global-health" role="status" aria-atomic="true">
          <span class="status-dot" id="global-health-dot"></span>
          <span class="global-health-label" id="global-health-label">All systems nominal</span>
          <span class="global-health-uptime" id="global-health-uptime">99.97% uptime (7d)</span>
        </div>
        <div class="incident-count" id="incident-count">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L22.15 6a2 2 0 0 0-1.71-3H5.82a2 2 0 0 1-1.71-3z"/>
            <line x1="12" y1="9" x2="12" y2="12"/>
            <line x1="12" y1="15" x2="12.01" y2="15"/>
          </svg>
          <span id="incident-count-value">0</span>
        </div>
      </div>
    `;

    // Right Cluster
    this.rightContainer.innerHTML = `
      <div class="header-cluster-right">
        <button class="btn btn-ghost btn-icon" id="command-palette-trigger" aria-label="Open command palette (⌘K)" title="Command palette (⌘K)">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <kbd class="shortcut-hint">⌘K</kbd>
        </button>
        <div class="notif-bell-wrap" id="notif-bell-wrap">
          <button class="notif-bell" id="notif-bell" type="button" aria-label="Notifications" aria-expanded="false">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>
              <path d="M13.7 21a2 2 0 0 1-3.4 0"/>
            </svg>
            <span id="notif-badge" class="notif-badge hidden">0</span>
          </button>
        </div>
        <div id="density-selector-host"></div>
        <div class="ws-status" id="ws-status" title="WebSocket connection">
          <span class="ws-dot" id="ws-dot"></span>
        </div>
        <div class="user-avatar" id="user-avatar" title="User menu">
          <span>NA</span>
        </div>
      </div>
    `;

    // Cache elements
    this.globalHealthDot = document.getElementById('global-health-dot');
    this.globalHealthLabel = document.getElementById('global-health-label');
    this.globalHealthUptime = document.getElementById('global-health-uptime');
    this.incidentCountValue = document.getElementById('incident-count-value');
    this.wsDot = document.getElementById('ws-dot');
    this.notifBell = document.getElementById('notif-bell');
    this.notifBadge = document.getElementById('notif-badge');
  }

  bindEvents() {
    // Sidebar toggle
    document.getElementById('sidebar-toggle')?.addEventListener('click', () => {
      this.onSidebarToggle?.();
    });

    // Command palette trigger
    document.getElementById('command-palette-trigger')?.addEventListener('click', () => {
      this.onCommandPalette?.();
    });

    // Notification bell
    this.notifBell?.addEventListener('click', () => this.toggleNotificationPanel());
  }

  toggleNotificationPanel() {
    const notifications = this.getNotifications?.();
    if (notifications) {
      // The notifications component handles its own panel
      const bellWrap = document.getElementById('notif-bell-wrap');
      if (bellWrap) {
        // Trigger the bell's click handler
        notifications.bell?.click?.();
      }
    }
  }

  // Public API for components to update header state
  setGlobalHealth(status, label, uptime) {
    if (!this.globalHealthDot) return;
    
    this.globalHealthDot.className = 'status-dot';
    this.globalHealthDot.classList.add(status);
    
    const labels = {
      healthy: 'All systems nominal',
      degraded: 'Degraded performance',
      critical: 'Critical incidents active',
      unknown: 'Status unknown'
    };
    
    this.globalHealthLabel.textContent = label || labels[status] || labels.unknown;
    this.globalHealthUptime.textContent = uptime || '—';
  }

  setIncidentCount(count) {
    this.notificationCount = count;
    if (this.incidentCountValue) {
      this.incidentCountValue.textContent = count;
    }
    if (this.notifBadge) {
      this.notifBadge.textContent = count > 99 ? '99+' : String(count);
      this.notifBadge.hidden = count === 0;
    }
    if (this.notifBell) {
      this.notifBell.classList.toggle('has-unread', count > 0);
    }
  }

  setConnectionState(state) {
    if (!this.wsDot) return;
    this.wsDot.className = 'ws-dot';
    this.wsDot.classList.add(state);
    
    const titles = {
      connected: 'WebSocket connected',
      connecting: 'Connecting...',
      disconnected: 'Disconnected - reconnecting',
      failed: 'Connection failed'
    };
    this.wsDot.title = titles[state] || titles.connecting;
  }

  setDensity(density) {
    // Density selector handles this
  }

  startNotificationPolling() {
    // Poll for incident count
    setInterval(async () => {
      try {
        const res = await fetch('/api/needs-you');
        if (res.ok) {
          const data = await res.json();
          this.setIncidentCount(data.items?.length || 0);
        }
      } catch (e) {
        // Silently fail
      }
    }, 30000);
  }

  destroy() {
    // Cleanup if needed
  }
}