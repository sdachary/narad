/**
 * Notifications — in-page bell + toast bubbles, persisted in IndexedDB.
 * No OS/browser popups: everything is readable, markable and deletable in the UI.
 */

const ICONS = {
  success: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent-success)" stroke-width="2.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14 8 16"/></svg>',
  error: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent-danger)" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
  warning: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent-secondary)" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L22.15 6a2 2 0 0 0-1.71-3H5.82a2 2 0 0 1-1.71-3z"/><line x1="12" y1="9" x2="12" y2="15"/></svg>',
  info: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent-primary)" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class Notifications {
  constructor(options = {}) {
    this.container = options.container;          // toast area (#notifications-container)
    this.bellHost = options.bellHost || null;    // header host for the bell
    this.maxVisible = options.maxVisible || 5;
    this.notifications = [];
    this.db = null;
    this.initialized = false;
  }

  async initialize() {
    this.db = await this.openDB();
    this.render();
    this.renderBell();
    await this.restore();
    this.initialized = true;
    return this;
  }

  openDB() {
    return new Promise(resolve => {
      if (!('indexedDB' in window)) return resolve(null);
      const req = indexedDB.open('narad-notifications', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('queue', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }

  async storeNotification(n) {
    if (!this.db) return;
    try { this.db.transaction('queue', 'readwrite').objectStore('queue').put(n); } catch (_) {}
  }
  async removeNotification(id) {
    if (!this.db) return;
    try { this.db.transaction('queue', 'readwrite').objectStore('queue').delete(id); } catch (_) {}
  }
  async restore() {
    if (!this.db) return;
    try {
      const stored = await new Promise(resolve => {
        const req = this.db.transaction('queue', 'readonly').objectStore('queue').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
      const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
      this.notifications = stored.filter(n => n.timestamp > weekAgo)
        .sort((a, b) => b.timestamp - a.timestamp);
      this.renderNotifications();
      this.updateBadge();
    } catch (_) {}
  }

  render() {
    if (this.container) this.container.innerHTML =
      '<div id="toast-stack" class="notification-stack" aria-live="polite"></div>';
    this.toastStack = this.container?.querySelector('#toast-stack');
  }

  renderBell() {
    if (!this.bellHost) return;
    this.bellHost.innerHTML = `
      <div class="notif-bell-wrap">
        <button id="notif-bell" class="notif-bell" type="button" aria-label="Notifications" aria-expanded="false" title="Notifications">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
          <span id="notif-badge" class="notif-badge" hidden>0</span>
        </button>
        <div id="notif-panel" class="notif-panel" hidden>
          <div class="notif-panel-head">
            <strong>Notifications</strong>
            <div class="notif-panel-actions">
              <button id="notif-read-all" class="notif-mini" type="button">Mark all read</button>
              <button id="notif-clear-all" class="notif-mini" type="button">Clear all</button>
              <button id="notif-close" class="notif-mini" type="button" aria-label="Close">×</button>
            </div>
          </div>
          <div id="notif-list" class="notif-list"></div>
        </div>
      </div>`;
    this.bell = this.bellHost.querySelector('#notif-bell');
    this.badge = this.bellHost.querySelector('#notif-badge');
    this.panel = this.bellHost.querySelector('#notif-panel');
    this.list = this.bellHost.querySelector('#notif-list');
    this.bell.addEventListener('click', () => this.togglePanel());
    this.bellHost.querySelector('#notif-close').addEventListener('click', () => this.togglePanel(false));
    this.bellHost.querySelector('#notif-read-all').addEventListener('click', () => this.markAllRead());
    this.bellHost.querySelector('#notif-clear-all').addEventListener('click', () => this.clearAll());
    document.addEventListener('click', (e) => {
      if (!this.panel.hidden && !this.bellHost.contains(e.target)) this.togglePanel(false);
    });
    this.renderList();
  }

  togglePanel(force) {
    const open = force === undefined ? this.panel.hidden : force;
    this.panel.hidden = !open;
    this.bell.setAttribute('aria-expanded', String(open));
    if (open) this.renderList();
  }

  unreadCount() { return this.notifications.filter(n => !n.read).length; }

  updateBadge() {
    if (!this.badge) return;
    const n = this.unreadCount();
    this.badge.textContent = n > 99 ? '99+' : String(n);
    this.badge.hidden = n === 0;
    this.bell?.classList.toggle('has-unread', n > 0);
  }

  show(notification) {
    const id = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const notif = { id, ...notification, timestamp: Date.now(), read: false };
    this.notifications.unshift(notif);
    this.storeNotification(notif);
    if (this.notifications.length > 100) {
      const dropped = this.notifications.pop();
      this.removeNotification(dropped.id);
    }
    this.renderToast(notif);
    this.renderList();
    this.updateBadge();
    if (notification.duration !== 0) {
      setTimeout(() => this.removeToast(id), notification.duration || 6000);
    }
    return id;
  }

  removeToast(id) { this.toastStack?.querySelector(`[data-id="${id}"]`)?.remove(); }

  renderToast(n) {
    if (!this.toastStack) return;
    const el = document.createElement('div');
    el.className = `notification-toast notification-toast--${n.type || 'info'}`;
    el.dataset.id = n.id;
    el.innerHTML = `<span class="notif-icon">${ICONS[n.type] || ICONS.info}</span>
      <span class="notif-body"><strong>${esc(n.title)}</strong><span>${esc(n.message)}</span></span>
      <button class="notif-x" type="button" aria-label="Dismiss">×</button>`;
    el.querySelector('.notif-x').addEventListener('click', () => this.removeToast(n.id));
    this.toastStack.appendChild(el);
  }

  renderList() {
    if (!this.list) return;
    if (!this.notifications.length) {
      this.list.innerHTML = '<p class="notif-empty">No notifications yet.</p>';
      return;
    }
    this.list.innerHTML = this.notifications.map(n => `
      <div class="notif-item ${n.read ? '' : 'is-unread'}" data-id="${esc(n.id)}">
        <span class="notif-icon">${ICONS[n.type] || ICONS.info}</span>
        <div class="notif-item-body">
          <strong>${esc(n.title)}</strong>
          <p>${esc(n.message)}</p>
          <time>${new Date(n.timestamp).toLocaleString()}</time>
        </div>
        <div class="notif-item-actions">
          ${n.read ? '' : '<button class="notif-mini" data-action="read" type="button">Mark read</button>'}
          <button class="notif-mini" data-action="delete" type="button" aria-label="Delete">Delete</button>
        </div>
      </div>`).join('');
    this.list.querySelectorAll('[data-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.closest('.notif-item').dataset.id;
        if (btn.dataset.action === 'read') this.markRead(id);
        else this.delete(id);
      });
    });
  }

  markRead(id) {
    const n = this.notifications.find(x => x.id === id);
    if (n) { n.read = true; this.storeNotification(n); this.renderList(); this.updateBadge(); }
  }
  markAllRead() {
    for (const n of this.notifications) { n.read = true; this.storeNotification(n); }
    this.renderList(); this.updateBadge();
  }
  delete(id) {
    this.notifications = this.notifications.filter(x => x.id !== id);
    this.removeNotification(id);
    this.renderList(); this.updateBadge();
  }
  clearAll() {
    for (const n of this.notifications) this.removeNotification(n.id);
    this.notifications = [];
    this.renderList(); this.updateBadge();
  }
  renderNotifications() { this.renderList(); }
  prune() { /* toasts auto-expire; list is capped in show() */ }

  success(title, message, options = {}) { return this.show({ type: 'success', title, message, ...options }); }
  error(title, message, options = {}) { return this.show({ type: 'error', title, message, ...options }); }
  warning(title, message, options = {}) { return this.show({ type: 'warning', title, message, ...options }); }
  info(title, message, options = {}) { return this.show({ type: 'info', title, message, ...options }); }

  destroy() { this.container.innerHTML = ''; if (this.bellHost) this.bellHost.innerHTML = ''; }
}
export default Notifications;
