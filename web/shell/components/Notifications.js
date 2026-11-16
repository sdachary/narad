/**
 * Notifications Component - Toast notifications with auto-dismiss
 */

export class Notifications {
  constructor(options = {}) {
    this.container = options.container;
    this.maxVisible = options.maxVisible || 5;
    this.notifications = [];
    
    this.initialize();
  }

  initialize() {
    this.render();
  }

  render() {
    this.container.innerHTML = `
      <div id="notifications-container" class="fixed bottom-6 right-6 z-[var(--z-toast)] flex flex-col-reverse gap-2 w-96 max-w-md pointer-events-none">
        <!-- Notifications will be inserted here -->
      </div>
    `;
    this.notificationsContainer = this.container.querySelector('#notifications-container');
  }

  show(notification) {
    const id = `notif-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const notif = {
      id,
      ...notification,
      timestamp: Date.now()
    };
    
    this.notifications.unshift(notif);
    if (this.notifications.length > this.maxVisible) {
      this.notifications.pop();
    }
    
    this.renderNotification(notif);
    this.prune();
    
    // Auto-dismiss after duration
    if (notification.duration !== 0) {
      setTimeout(() => this.dismiss(id), notification.duration || 5000);
    }
    
    return id;
  }

  dismiss(id) {
    const index = this.notifications.findIndex(n => n.id === id);
    if (index !== -1) {
      this.notifications.splice(index, 1);
      this.renderNotifications();
    }
  }

  renderNotification(notification) {
    const container = this.notificationsContainer;
    if (!container) return;

    const el = document.createElement('div');
    el.id = `notif-${notification.id}`;
    el.className = `notification animate-slide-in-right pointer-events-auto`;
    el.innerHTML = this.renderNotificationHTML(notification);
    
    // Add click to dismiss
    el.addEventListener('click', () => this.dismiss(notification.id));
    
    // Insert at top (since container is flex-col-reverse)
    container.insertBefore(el, container.firstChild);
    
    this.prune();
  }

  renderNotificationHTML(notification) {
    const icons = {
      success: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14 8 16"/></svg>',
      error: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
      warning: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L22.15 6a2 2 0 0 0-1.71-3H5.82a2 2 0 0 1-1.71-3z"/><line x1="12" y1="9" x2="12" y2="15"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
      info: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#00d4ff" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
    };

    const type = notification.type || 'info';
    const icon = icons[notification.type] || icons.info;
    
    return `
      <div class="notification-item flex items-start gap-3 p-4 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl shadow-lg animate-slide-in-right max-w-sm" role="alert">
        <div class="flex-shrink-0 text-[var(--accent-${notification.type || 'info'})]">${icons[type]}</div>
        <div class="flex-1 min-w-0">
          ${notification.title ? `<p class="font-medium text-sm text-[var(--fg)]">${this.escapeHtml(notification.title)}</p>` : ''}
          ${notification.message ? `<p class="text-sm text-[var(--fg-muted)] mt-1">${this.escapeHtml(notification.message)}</p>` : ''}
          ${notification.action ? `<button class="notification-action mt-2 text-xs font-medium text-[var(--accent-primary)] hover:underline" data-action="${notification.action}">${notification.actionLabel || 'Action'}</button>` : ''}
        </div>
        <button class="notification-close ml-2 flex-shrink-0 text-white/40 hover:text-white transition-colors" data-dismiss>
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
    const notifications = this.container.querySelectorAll('.notification-item');
    while (notifications.length > this.maxVisible) {
      notifications[notifications.length - 1].remove();
    }
  }

  dismiss(id) {
    const el = document.getElementById(`notif-${id}`);
    if (el) {
      el.classList.add('animate-slide-out-right');
      setTimeout(() => el.remove(), 300);
    }
  }

  success(title, message, options = {}) {
    return this.show({ type: 'success', title, message, ...options });
  }

  error(title, message, options = {}) {
    return this.show({ type: 'error', title, message, ...options });
  }

  warning(title, message, options = {}) {
    return this.show({ type: 'warning', title, message, ...options });
  }

  info(title, message, options = {}) {
    return this.show({ type: 'info', title, message, ...options });
  }
}

export default Notifications;