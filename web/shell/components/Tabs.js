/**
 * Tabs Component - Tabbed interface with keyboard navigation
 */

export class Tabs {
  constructor(options = {}) {
    this.container = options.container;
    this.tabs = options.tabs || [];
    this.onChange = options.onChange || (() => {});
    this.activeTab = options.activeTab || (this.tabs[0]?.id || '');
    this.orientation = options.orientation || 'horizontal';
    
    this.initialize();
  }

  initialize() {
    this.render();
    this.setupEventListeners();
  }

  render() {
    this.container.innerHTML = `
      <div class="tabs" role="tablist" aria-orientation="${this.orientation}">
        ${this.tabs.map((tab, index) => `
          <button 
            role="tab"
            id="tab-${tab.id}"
            data-tab-id="${tab.id}"
            class="tab ${tab.id === this.activeTab ? 'active' : ''}"
            aria-selected="${tab.id === this.activeTab}"
            aria-controls="panel-${tab.id}"
            tabindex="${tab.id === this.activeTab ? '0' : '-1'}"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              ${this.getTabIcon(tab.icon)}
            </svg>
            <span>${tab.label}</span>
          </button>
        `).join('')}
      </div>
      <div class="tab-panels">
        ${this.tabs.map((tab, index) => `
          <div 
            role="tabpanel" 
            id="panel-${tab.id}" 
            class="tab-panel ${tab.id === this.activeTab ? '' : 'hidden'}" 
            aria-labelledby="tab-${tab.id}"
          >
            ${tab.content || ''}
          </div>
        `).join('')}
      </div>
    `;
  }

  getTabIcon(iconName) {
    const icons = {
      'dashboard': '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
      'network': '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
      'message-square': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M15.54 15a6 6 0 0 0-6 6v2h12v-2a6 6 0 0 0-6-6z"/>',
      'settings': '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
      'layout-dashboard': '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
      'building': '<rect x="4" y="3" width="16" height="18" rx="1"/><line x1="9" y1="21" x2="9" y2="8"/><line x1="15" y1="21" x2="15" y2="8"/><line x1="4" y1="14" x2="20" y2="14"/>',
      'activity': '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
      'alert-circle': '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
      'box': '<path d="M21 16V8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5"/><line x1="12" y1="13" x2="12" y2="21"/>',
    };
    return icons[iconName] || '<circle cx="12" cy="12" r="10"/>';
  }

  setupEventListeners() {
    this.container.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', (e) => {
        const tabId = e.currentTarget.dataset.tabId;
        this.setActiveTab(tabId);
      });

      tab.addEventListener('keydown', (e) => {
        const tabs = Array.from(this.container.querySelectorAll('.tab'));
        const currentIndex = Array.from(this.container.querySelectorAll('.tab')).indexOf(e.currentTarget);
        
        switch (e.key) {
          case 'ArrowRight':
            e.preventDefault();
            this.focusTab((tabs.indexOf(e.currentTarget) + 1) % tabs.length);
            break;
          case 'ArrowLeft':
            e.preventDefault();
            this.focusTab((tabs.indexOf(e.currentTarget) - 1 + tabs.length) % tabs.length);
            break;
          case 'Home':
            e.preventDefault();
            this.focusTab(0);
            break;
          case 'End':
            e.preventDefault();
            this.focusTab(tabs.length - 1);
            break;
        }
      });
    });
  }

  focusTab(index) {
    const tabs = this.container.querySelectorAll('.tab');
    if (tabs[index]) {
      tabs[index].focus();
      this.setActiveTab(tabs[index].dataset.tabId);
    }
  }

  setActiveTab(tabId) {
    if (this.activeTab === tabId) return;
    
    this.activeTab = tabId;
    
    // Update tab buttons
    this.container.querySelectorAll('.tab').forEach(tab => {
      const isActive = tab.dataset.tabId === tabId;
      tab.setAttribute('aria-selected', isActive);
      tab.tabIndex = isActive ? '0' : '-1';
      if (isActive) {
        tab.classList.add('border-b-2', 'border-[var(--accent-primary)]', 'text-white');
        tab.classList.remove('hover:text-white/80', 'border-transparent');
      } else {
        tab.classList.remove('border-b-2', 'border-[var(--accent-primary)]', 'text-white');
        tab.classList.add('hover:text-white/80', 'border-transparent');
      }
    });

    // Update panels
    this.container.querySelectorAll('.tab-panel').forEach(panel => {
      const isActive = panel.id === `panel-${tabId}`;
      panel.classList.toggle('hidden', !isActive);
    });

    this.activeTab = tabId;
    this.onChange(tabId);
  }

  destroy() {
    // Cleanup if needed
  }
}

export default Tabs;