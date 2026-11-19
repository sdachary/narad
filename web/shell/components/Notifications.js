/**
 * Notifications — minimal toast stack using native notifications where available,
 * fallback to simple DOM toasts.
 */

export class Notifications {
  constructor(options = {}) {
    this.container = options.container;
    this.maxVisible = options.maxVisible || 5;
    this.notifications = [];
    this.useNative = 'Notification' in window;
    this.initialized = false;
    this.db = null;
  }

  async initialize() {
    if (this.useNative && Notification.permission === 'default') {
      await Notification.requestPermission();
      this.useNative = Notification.permission === 'granted';
    }
    this.db = await this.openDB();
    this.render();
    await this.restore();
    this.initialized = true;
    return this;
  }

  // IndexedDB queue survives reloads (narad #19). Degrades to no-op if unavailable.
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
    try {
      const tx = this.db.transaction('queue', 'readwrite');
      tx.objectStore('queue').put(n);
    } catch (_) { /* storage is best-effort */ }
  }

  async removeNotification(id) {
    if (!this.db) return;
    try {
      const tx = this.db.transaction('queue', 'readwrite');
      tx.objectStore('queue').delete(id);
    } catch (_) { /* storage is best-effort */ }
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
        .sort((a, b) => b.timestamp - a.timestamp).slice(0, this.maxVisible);
      this.renderNotifications();
    } catch (_) { /* storage is best-effort */ }
  }

  render() {
    this.container.innerHTML = `
      <div id="notifications-container" class="fixed bottom-6 right-6 z-[var(--z-toast)] flex flex-col-reverse gap-2 w-96 max-w-md pointer-events-none">
      </div>
    `;
    this.notificationsContainer = this.container.querySelector('#notifications-container');
  }

  show(notification) {
    const id = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const notif = { id, ...notification, timestamp: Date.now() };

    this.notifications.unshift(notif);
    if (this.notifications.length > this.maxVisible) {
      const dropped = this.notifications.pop();
      this.removeNotification(dropped.id);
    }
    this.storeNotification(notif);

    if (this.useNative && notification.type !== 'info') {
      new Notification(notification.title, {
        body: notification.message,
        icon: '/favicon.ico',
        tag: id,
      });
    } else {
      this.renderNotification(notif);
    }

    if (notification.duration !== 0) {
      setTimeout(() => this.dismiss(id), notification.duration || 5000);
    }
    return id;
  }

  dismiss(id) {
    const idx = this.notifications.findIndex(n => n.id === id);
    if (idx !== -1) {
      this.notifications.splice(idx, 1);
      this.removeNotification(id);
      this.renderNotifications();
    }
  }

  renderNotification(notification) {
    if (!this.notificationsContainer) return;

    const el = document.createElement('div');
    el.id = `notif-${notification.id}`;
    el.className = 'notification animate-slide-in-right pointer-events-auto';
    el.innerHTML = this.renderNotificationHTML(notification);
    el.addEventListener('click', () => this.dismiss(notification.id));
    this.notificationsContainer.insertBefore(el, this.notificationsContainer.firstChild);
    this.prune();
  }

  renderNotifications() {
    if (!this.notificationsContainer) return;
    this.notificationsContainer.innerHTML = '';
    this.notifications.forEach(n => this.renderNotification(n));
  }

  renderNotificationHTML(n) {
    const icons = {
      success: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-success)" stroke-width="2.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14 8 16"/></svg>',
      error: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-danger)" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
      warning: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-secondary)" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L22.15 6a2 2 0 0 0-1.71-3H5.82a2 2 0 0 1-1.71-3z"/><line x1="12" y1="9" x2="12" y2="15"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
      info: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-primary)" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
    };
    const type = n.type || 'info';
    const icon = icons[type] || icons.info;

    return `
      <div class="notification-item flex items-start gap-3 p-4 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl shadow-lg animate-slide-in-right max-w-sm" role="alert">
        <div class="flex-shrink-0">${icon}</div>
        <div class="flex-1 min-w-0">
          ${n.title ? `<p class="font-medium text-sm text-[var(--fg)]">${this.escapeHtml(n.title)}</p>` : ''}
          ${n.message ? `<p class="text-sm text-[var(--fg-muted)] mt-1">${this.escapeHtml(n.message)}</p>` : ''}
        </div>
        <button class="notification-close ml-2 flex-shrink-0 text-[var(--fg-muted)] hover:text-[var(--fg)]" data-dismiss>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    `;
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  prune() {
    const items = this.notificationsContainer?.querySelectorAll('.notification-item');
    if (!items) return;
    while (items.length > this.maxVisible) {
      items[items.length - 1].remove();
    }
  }

  success(title, message, options = {}) { return this.show({ type: 'success', title, message, ...options }); }
  error(title, message, options = {}) { return this.show({ type: 'error', title, message, ...options }); }
  warning(title, message, options = {}) { return this.show({ type: 'warning', title, message, ...options }); }
  info(title, message, options = {}) { return this.show({ type: 'info', title, message, ...options }); }
}

export default Notifications;