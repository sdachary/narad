/**
 * Needs You Panel — Approvals & Actions
 * Integrated into service grid or standalone
 */
export class NeedsYouPanel {
  constructor(options = {}) {
    this.container = options.container;
    this.onAction = options.onAction || (() => {});
    this.items = [];
  }

  async initialize() {
    if (this.container) {
      this.render();
    }
    this.startPolling();
    return this;
  }

  render() {
    if (!this.container) return;
    this.container.innerHTML = `
      <div class="needs-you-panel">
        <div class="needs-you-header">
          <h3>Needs You</h3>
          <span class="badge" id="needs-you-count">0</span>
        </div>
        <div class="needs-you-list" id="needs-you-list">
          <div class="needs-you-empty">Nothing needs you right now.</div>
        </div>
      </div>
    `;
  }

  async startPolling() {
    await this.refresh();
    setInterval(() => this.refresh(), 30000);
  }

  async refresh() {
    try {
      const res = await fetch('/api/needs-you');
      const data = await res.json();
      this.items = data.items || [];
      this.renderItems();
    } catch (e) {
      console.warn('[NeedsYouPanel] Refresh failed:', e);
    }
  }

  renderItems() {
    const list = document.getElementById('needs-you-list');
    const countEl = document.getElementById('needs-you-count');
    
    if (!list) return;
    
    if (countEl) countEl.textContent = this.items.length;
    
    if (this.items.length === 0) {
      list.innerHTML = '<div class="needs-you-empty">Nothing needs you right now.</div>';
      return;
    }
    
    list.innerHTML = this.items.map(item => `
      <article class="needs-you-item priority-${item.tier || 'medium'}" data-item-id="${item.id}">
        <div class="item-header">
          <span class="item-action">${this.getActionIcon(item.action)} ${this.escapeHtml(item.action)}</span>
          <span class="item-repo">${this.escapeHtml(item.repo)}</span>
        </div>
        <div class="item-card">${this.escapeHtml(item.card)}</div>
        <div class="item-meta">
          <span class="item-time">${this.formatRelativeTime(item.created)}</span>
          <span class="item-tier tier-${item.tier}">${item.tier}</span>
        </div>
        <div class="item-actions">
          ${this.renderActions(item)}
        </div>
      </article>
    `).join('');
    
    // Bind action buttons
    list.querySelectorAll('[data-action]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.dataset.action;
        const itemId = btn.closest('.needs-you-item').dataset.itemId;
        const item = this.items.find(i => i.id === itemId);
        this.onAction(action, item);
      });
    });
  }

  getActionIcon(action) {
    const icons = {
      'approve': '✓',
      'reject': '✗',
      'revert': '⏪',
      'review': '🔍',
      'freeze': '🧊',
      'liftfreeze': '☀️'
    };
    return icons[action] || '•';
  }

  renderActions(item) {
    const action = item.action;
    if (action === 'approve' || action === 'reject') {
      return `
        <button class="btn btn-primary btn-sm" data-action="approve" data-item-id="${item.id}">Approve</button>
        <button class="btn btn-secondary btn-sm" data-action="reject" data-item-id="${item.id}">Reject</button>
      `;
    }
    if (action === 'revert') {
      return `<button class="btn btn-destructive btn-sm" data-action="revert" data-item-id="${item.id}">Confirm Revert</button>`;
    }
    if (action === 'review') {
      return `<button class="btn btn-primary btn-sm" data-action="review" data-item-id="${item.id}">Review</button>`;
    }
    if (action === 'freeze') {
      return `<button class="btn btn-destructive btn-sm" data-action="freeze" data-item-id="${item.id}">Freeze</button>`;
    }
    if (action === 'liftfreeze') {
      return `<button class="btn btn-primary btn-sm" data-action="liftfreeze" data-item-id="${item.id}">Lift Freeze</button>`;
    }
    return `<button class="btn btn-secondary btn-sm" data-action="view" data-item-id="${item.id}">View</button>`;
  }

  formatRelativeTime(timestamp) {
    if (!timestamp) return '—';
    const diff = Date.now() - new Date(timestamp).getTime();
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return new Date(timestamp).toLocaleDateString();
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  handleResize() {}

  destroy() {}
}