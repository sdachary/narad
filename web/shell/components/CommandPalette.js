/**
 * Command Palette (⌘K)
 * Universal search and action interface
 */
export class CommandPalette {
  constructor(options = {}) {
    this.overlay = options.overlay;
    this.container = options.container;
    this.input = options.input;
    this.sectionsContainer = options.sectionsContainer;
    this.onClose = options.onClose || (() => {});
    this.onAction = options.onAction || (() => {});
    this.activeSection = 0;
    this.activeItem = 0;
    this.sections = [];
    this.filteredItems = [];
  }

  async initialize() {
    this.bindEvents();
    return this;
  }

  bindEvents() {
    this.input?.addEventListener('input', (e) => this.filter(e.target.value));
    this.input?.addEventListener('keydown', (e) => this.handleKeydown(e));
    
    // Close on overlay click
    this.overlay?.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });

    // Escape key handled by ShellApp
  }

  open() {
    this.overlay?.classList.remove('hidden');
    this.input?.focus();
    this.filter('');
    this.activeSection = 0;
    this.activeItem = 0;
    this.updateSelection();
  }

  close() {
    this.overlay?.classList.add('hidden');
    if (this.input) this.input.value = '';
    this.onClose();
  }

  filter(query) {
    const q = query.toLowerCase().trim();
    
    // Build sections with filtered items
    this.sections = [
      {
        id: 'services',
        title: 'Jump to Service',
        icon: 'server',
        items: this.getServices().filter(s => 
          !q || s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q)
        ).map(s => ({
          id: `service:${s.id}`,
          title: s.name,
          subtitle: `${s.status} • ${s.environment}`,
          action: () => this.selectService(s.id)
        }))
      },
      {
        id: 'commands',
        title: 'Commands',
        icon: 'terminal',
        items: [
          { id: 'cmd:acknowledge', title: 'Acknowledge Incident', subtitle: 'Mark incident as acknowledged', action: () => this.executeCommand('acknowledge') },
          { id: 'cmd:page', title: 'Page On-Call', subtitle: 'Alert on-call engineer', action: () => this.executeCommand('page') },
          { id: 'cmd:runbook', title: 'Open Runbook', subtitle: 'View incident runbook', action: () => this.executeCommand('runbook') },
          { id: 'cmd:deploy', title: 'Trigger Deploy', subtitle: 'Deploy a service', action: () => this.executeCommand('deploy') },
          { id: 'cmd:rollback', title: 'Rollback Deploy', subtitle: 'Rollback last deployment', action: () => this.executeCommand('rollback') }
        ].filter(item => !q || item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q))
      },
      {
        id: 'incidents',
        title: 'Incidents',
        icon: 'alert-triangle',
        items: this.getIncidents().filter(i => 
          !q || i.title.toLowerCase().includes(q) || i.id.toLowerCase().includes(q)
        ).map(i => ({
          id: `incident:${i.id}`,
          title: i.title,
          subtitle: `${i.severity} • ${i.status} • ${i.time}`,
          action: () => this.openIncident(i.id)
        }))
      },
      {
        id: 'settings',
        title: 'Settings',
        icon: 'settings',
        items: [
          { id: 'set:density', title: 'Density', subtitle: 'Compact / Comfortable / Spacious', action: () => this.executeCommand('density') },
          { id: 'set:theme', title: 'Theme', subtitle: 'Dark / Light (coming soon)', action: () => this.executeCommand('theme') },
          { id: 'set:notifications', title: 'Notifications', subtitle: 'Configure alerts', action: () => this.executeCommand('notifications') },
          { id: 'set:shortcuts', title: 'Keyboard Shortcuts', subtitle: 'View all shortcuts', action: () => this.executeCommand('shortcuts') }
        ].filter(item => !q || item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q))
      },
      {
        id: 'help',
        title: 'Help',
        icon: 'help-circle',
        items: [
          { id: 'help:shortcuts', title: 'Keyboard Shortcuts', subtitle: 'View all shortcuts', action: () => this.executeCommand('shortcuts') },
          { id: 'help:api', title: 'API Documentation', subtitle: 'Open API docs', action: () => this.executeCommand('api-docs') },
          { id: 'help:changelog', title: 'Changelog', subtitle: 'View recent changes', action: () => this.executeCommand('changelog') }
        ].filter(item => !q || item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q))
      }
    ].filter(s => s.items.length > 0);

    this.renderSections();
  }

  getServices() {
    // Would come from actual state
    return [
      { id: 'sampada', name: 'sampada', status: 'healthy', environment: 'production' },
      { id: 'bepara', name: 'bepara', status: 'healthy', environment: 'production' },
      { id: 'bepara-api', name: 'bepara-api', status: 'healthy', environment: 'production' },
      { id: 'chitragupta', name: 'chitragupta', status: 'healthy', environment: 'production' },
      { id: 'udhyam', name: 'udhyam', status: 'degraded', environment: 'production' },
      { id: 'sadhan', name: 'sadhan', status: 'healthy', environment: 'production' },
      { id: 'vishwakarma', name: 'vishwakarma', status: 'healthy', environment: 'production' },
      { id: 'darpan', name: 'darpan', status: 'healthy', environment: 'production' },
      { id: 'prayog', name: 'prayog', status: 'healthy', environment: 'production' },
      { id: 'mcp-hub', name: 'mcp-hub', status: 'healthy', environment: 'production' },
      { id: 'narad', name: 'narad', status: 'healthy', environment: 'production' },
      { id: 'gatus', name: 'gatus', status: 'healthy', environment: 'production' }
    ];
  }

  getIncidents() {
    return [
      { id: 'INC-2024-0156', title: 'Database connection pool exhausted', severity: 'critical', status: 'investigating', time: '15m ago' },
      { id: 'INC-2024-0142', title: 'High latency on api-gateway', severity: 'major', status: 'mitigating', time: '2h ago' },
      { id: 'INC-2024-0098', title: 'Redis memory pressure', severity: 'minor', status: 'resolved', time: '1d ago' }
    ];
  }

  renderSections() {
    if (!this.sectionsContainer) return;

    this.sectionsContainer.innerHTML = this.sections.map((section, sectionIdx) => `
      <section class="palette-section" data-section="${section.id}" role="group" aria-label="${section.title}">
        <header class="palette-section-header">
          <svg class="section-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            ${this.getIconSvg(section.icon || 'folder')}
          </svg>
          <span>${section.title}</span>
          <span class="section-count">${section.items.length}</span>
        </header>
        <ul class="palette-items" role="listbox" aria-label="${section.title}">
          ${section.items.map((item, itemIdx) => `
            <li class="palette-item ${sectionIdx === 0 && itemIdx === 0 ? 'selected' : ''}" 
                data-item="${item.id}" 
                data-section="${sectionIdx}"
                data-index="${itemIdx}"
                role="option"
                aria-selected="${sectionIdx === 0 && itemIdx === 0}">
              <span class="item-title">${item.title}</span>
              <span class="item-subtitle">${item.subtitle}</span>
            </li>
          `).join('')}
        </ul>
      </section>
    `).join('');

    this.activeSection = 0;
    this.activeItem = 0;
    this.updateSelection();
  }

  getIconSvg(name) {
    const icons = {
      'server': '<rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/>',
      'terminal': '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
      'alert-triangle': '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L22.15 6a2 2 0 0 0-1.71-3H5.82a2 2 0 0 1-1.71-3z"/>',
      'settings': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82"/>',
      'folder': '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
      'help-circle': '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
      'folder': '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>'
    };
    return icons[name] || icons['folder'];
  }

  handleKeydown(e) {
    const items = this.sectionsContainer?.querySelectorAll('.palette-item:not([hidden])') || [];
    if (!items.length) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        this.activeItem = Math.min(this.activeItem + 1, items.length - 1);
        this.updateSelection();
        break;
      case 'ArrowUp':
        e.preventDefault();
        this.activeItem = Math.max(this.activeItem - 1, 0);
        this.updateSelection();
        break;
      case 'ArrowRight':
      case 'Tab':
        e.preventDefault();
        this.nextSection();
        break;
      case 'ArrowLeft':
      case 'Shift+Tab':
        e.preventDefault();
        this.prevSection();
        break;
      case 'Enter':
        e.preventDefault();
        this.executeSelected();
        break;
      case 'Escape':
        this.close();
        break;
    }
  }

  nextSection() {
    this.activeSection = Math.min(this.activeSection + 1, this.sections.length - 1);
    this.activeItem = 0;
    this.filter(this.input?.value || '');
  }

  prevSection() {
    this.activeSection = Math.max(this.activeSection - 1, 0);
    this.activeItem = 0;
    this.filter(this.input?.value || '');
  }

  updateSelection() {
    const items = this.sectionsContainer?.querySelectorAll('.palette-item') || [];
    items.forEach((item, idx) => {
      const selected = idx === this.activeItem;
      item.classList.toggle('selected', selected);
      item.setAttribute('aria-selected', selected);
      if (selected) item.scrollIntoView({ block: 'nearest' });
    });
  }

  executeSelected() {
    const items = this.sectionsContainer?.querySelectorAll('.palette-item') || [];
    const selected = items[this.activeItem];
    if (selected) {
      const itemId = selected.dataset.item;
      this.executeItem(itemId);
    }
  }

  executeItem(itemId) {
    // Find and execute the action
    for (const section of this.sections) {
      const item = section.items.find(i => i.id === itemId);
      if (item) {
        item.action();
        this.close();
        return;
      }
    }
  }

  selectService(serviceId) {
    this.onAction({ type: 'select-service', serviceId });
  }

  openIncident(incidentId) {
    this.onAction({ type: 'open-incident', incidentId });
  }

  executeCommand(cmd) {
    this.onAction({ type: 'command', command: cmd });
  }

  handleResize() {}

  destroy() {}
}