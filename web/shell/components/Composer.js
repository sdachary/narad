/**
 * Narad U4 Composition Protocol - Composer Component
 * Visual composition builder for creating and editing Narad compositions
 */

import { EventEmitter } from '../utils/EventEmitter.js';
import { validator } from '../utils/validator.js';

export class Composer {
  constructor(options = {}) {
    this.container = options.container;
    this.onSave = options.onSave || (() => {});
    this.onPreview = options.onPreview || (() => {});
    this.onValidate = options.onValidate || (() => {});
    this.onError = options.onError || ((msg) => console.error(msg));
    
    this.state = {
      manifest: this.getDefaultManifest(),
      activeTab: 'visual',
      selectedComponent: null,
      validationResult: null,
      isDirty: false,
      previewMode: false,
    };

    this.eventBus = new EventEmitter();
    this.initialized = false;
  }

  getDefaultManifest() {
    return {
      version: '1.0.0',
      name: 'Untitled Composition',
      description: '',
      author: '',
      license: 'MIT',
      entry: 'main',
      components: [
        {
          id: 'main',
          type: 'widget',
          props: {},
          events: {},
          permissions: {},
        },
      ],
      permissions: {},
      dependencies: {},
      metadata: {
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
      },
    };
  }

  async initialize() {
    if (this.initialized) return;

    try {
      this.render();
      this.bindEvents();
      this.updateValidation();
      this.initialized = true;
      this.emit('initialized');
      console.log('[Composer] Initialized successfully');
    } catch (error) {
      console.error('[Composer] Initialization failed:', error);
      throw error;
    }
  }

  render() {
    if (!this.container) {
      throw new Error('Container element required');
    }

    this.container.innerHTML = `
      <div class="composer" data-composer>
        <!-- Toolbar -->
        <div class="composer-toolbar" role="toolbar" aria-label="Composition toolbar">
          <div class="toolbar-group">
            <button class="btn btn-secondary btn-sm" data-action="new" title="New Composition (Ctrl+N)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                <polyline points="14 2 14 8 20 8"/>
              </svg>
              New
            </button>
            <button class="btn btn-secondary btn-sm" data-action="load" title="Load Composition (Ctrl+O)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="17 8 12 3 7 8"/>
                <line x1="12" y1="3" x2="12" y2="15"/>
              </svg>
              Load
            </button>
            <button class="btn btn-primary btn-sm" data-action="save" title="Save Composition (Ctrl+S)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
                <polyline points="17 21 17 13 7 13 7 21"/>
              </svg>
              Save
            </button>
          </div>
          
          <div class="toolbar-divider" aria-hidden="true"></div>
          
          <div class="toolbar-group">
            <button class="btn btn-secondary btn-sm" data-action="validate" title="Validate (Ctrl+Shift+V)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
              Validate
            </button>
            <button class="btn btn-primary btn-sm" data-action="preview" title="Preview (Ctrl+P)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                <circle cx="12" cy="12" r="3"/>
              </svg>
              Preview
            </button>
          </div>

          <div class="toolbar-divider" aria-hidden="true"></div>

          <div class="toolbar-group toolbar-spacer"></div>

          <div class="toolbar-group">
            <div class="validation-status" data-validation-status>
              <span class="status-indicator" data-status-indicator></span>
              <span class="status-text" data-status-text>Validating...</span>
            </div>
          </div>
        </div>

        <!-- Main Content Area -->
        <div class="composer-main">
          <!-- Sidebar: Component Palette / Properties -->
          <aside class="composer-sidebar" role="complementary" aria-label="Component palette">
            <div class="sidebar-tabs" role="tablist">
              <button class="sidebar-tab active" role="tab" data-tab="palette" aria-selected="true">Components</button>
              <button class="sidebar-tab" role="tab" data-tab="properties" aria-selected="false">Properties</button>
              <button class="sidebar-tab" role="tab" data-tab="manifest" aria-selected="false">Manifest</button>
            </div>
            
            <div class="sidebar-panels">
              <!-- Component Palette -->
              <div class="sidebar-panel active" data-panel="palette" role="tabpanel">
                <div class="palette-search">
                  <input type="text" class="input" placeholder="Search components..." data-palette-search>
                </div>
                <div class="palette-categories" data-palette-categories>
                  ${this.renderPaletteCategories()}
                </div>
              </div>

              <!-- Properties Panel -->
              <div class="sidebar-panel" data-panel="properties" role="tabpanel" hidden>
                <div class="properties-content" data-properties-content>
                  <p class="text-muted text-sm">Select a component to edit properties</p>
                </div>
              </div>

              <!-- Manifest Editor -->
              <div class="sidebar-panel" data-panel="manifest" role="tabpanel" hidden>
                <div class="manifest-editor">
                  <textarea class="input code-block" data-manifest-json spellcheck="false" aria-label="Manifest JSON"></textarea>
                  <div class="manifest-actions">
                    <button class="btn btn-secondary btn-sm" data-action="apply-manifest">Apply</button>
                    <button class="btn btn-secondary btn-sm" data-action="format-manifest">Format</button>
                  </div>
                </div>
              </div>
            </div>
          </aside>

          <!-- Canvas Area -->
          <main class="composer-canvas" role="main">
            <div class="canvas-tabs" role="tablist">
              <button class="canvas-tab active" role="tab" data-canvas-tab="visual" aria-selected="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="3" y="3" width="7" height="7" rx="1"/>
                  <rect x="14" y="3" width="7" height="7" rx="1"/>
                  <rect x="3" y="14" width="7" height="7" rx="1"/>
                  <rect x="14" y="14" width="7" height="7" rx="1"/>
                </svg>
                Visual
              </button>
              <button class="canvas-tab" role="tab" data-canvas-tab="code" aria-selected="false">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="16 18 22 12 16 6"/>
                  <polyline points="8 6 2 12 8 18"/>
                </svg>
                Code
              </button>
              <button class="canvas-tab" role="tab" data-canvas-tab="preview" aria-selected="false">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                  <circle cx="12" cy="12" r="3"/>
                </svg>
                Preview
              </button>
            </div>

            <div class="canvas-panels">
              <!-- Visual Editor -->
              <div class="canvas-panel active" data-canvas-panel="visual" role="tabpanel">
                <div class="visual-editor" data-visual-editor>
                  <div class="editor-placeholder">
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" class="text-muted">
                      <rect x="3" y="3" width="18" height="18" rx="2"/>
                      <path d="M9 9h6v6H9z"/>
                    </svg>
                    <h3>Visual Editor</h3>
                    <p class="text-muted">Drag components from the palette to build your composition</p>
                    <button class="btn btn-primary mt-4" data-action="add-first-component">Add First Component</button>
                  </div>
                  <div class="component-tree" data-component-tree hidden>
                    <!-- Component tree will be rendered here -->
                  </div>
                </div>
              </div>

              <!-- Code Editor -->
              <div class="canvas-panel" data-canvas-panel="code" role="tabpanel" hidden>
                <div class="code-editor-container">
                  <div class="editor-toolbar">
                    <span class="editor-language">JavaScript (ES Modules)</span>
                    <div class="editor-actions">
                      <button class="btn btn-ghost btn-sm" data-action="format-code">Format</button>
                      <button class="btn btn-ghost btn-sm" data-action="lint-code">Lint</button>
                    </div>
                  </div>
                  <textarea class="code-editor" data-code-editor spellcheck="false" aria-label="Composition code"></textarea>
                </div>
              </div>

              <!-- Preview Panel -->
              <div class="canvas-panel" data-canvas-panel="preview" role="tabpanel" hidden>
                <div class="preview-container" data-preview-container>
                  <div class="preview-toolbar">
                    <div class="preview-controls">
                      <button class="btn btn-secondary btn-sm" data-action="refresh-preview">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <path d="M23 4v6h-6"/>
                          <path d="M1 20v-6h6"/>
                          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
                        </svg>
                        Refresh
                      </button>
                      <button class="btn btn-secondary btn-sm" data-action="fullscreen-preview">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
                        </svg>
                        Fullscreen
                      </button>
                    </div>
                    <span class="preview-status" data-preview-status>Ready</span>
                  </div>
                  <div class="preview-frame-wrapper">
                    <iframe class="preview-frame" data-preview-frame sandbox="allow-scripts allow-same-origin" srcdoc=""></iframe>
                  </div>
                </div>
              </div>
            </div>
          </main>
        </div>

        <!-- Status Bar -->
        <footer class="composer-statusbar" role="statusbar">
          <div class="status-left">
            <span class="status-item" data-component-count>0 components</span>
            <span class="status-divider" aria-hidden="true">|</span>
            <span class="status-item" data-entry-point>Entry: main</span>
          </div>
          <div class="status-center">
            <span class="status-item" data-validation-summary>Valid</span>
          </div>
          <div class="status-right">
            <span class="status-item" data-last-saved>Unsaved changes</span>
          </div>
        </footer>
      </div>
    `;

    // Cache DOM references
    this.cacheElements();
    this.updateManifestEditor();
    this.updateCodeEditor();
    this.updateComponentTree();
    this.updateStatusBar();
  }

  cacheElements() {
    const c = this.container.querySelector('[data-composer]');
    this.el = {
      root: c,
      toolbar: c.querySelector('[data-composer] > .composer-toolbar'),
      validationStatus: c.querySelector('[data-validation-status]'),
      statusIndicator: c.querySelector('[data-status-indicator]'),
      statusText: c.querySelector('[data-status-text]'),
      sidebarTabs: c.querySelectorAll('.sidebar-tab'),
      sidebarPanels: c.querySelectorAll('.sidebar-panel'),
      paletteSearch: c.querySelector('[data-palette-search]'),
      paletteCategories: c.querySelector('[data-palette-categories]'),
      propertiesContent: c.querySelector('[data-properties-content]'),
      manifestJson: c.querySelector('[data-manifest-json]'),
      canvasTabs: c.querySelectorAll('.canvas-tab'),
      canvasPanels: c.querySelectorAll('.canvas-panel'),
      visualEditor: c.querySelector('[data-visual-editor]'),
      componentTree: c.querySelector('[data-component-tree]'),
      codeEditor: c.querySelector('[data-code-editor]'),
      previewFrame: c.querySelector('[data-preview-frame]'),
      previewStatus: c.querySelector('[data-preview-status]'),
      previewContainer: c.querySelector('[data-preview-container]'),
      componentCount: c.querySelector('[data-component-count]'),
      entryPoint: c.querySelector('[data-entry-point]'),
      validationSummary: c.querySelector('[data-validation-summary]'),
      lastSaved: c.querySelector('[data-last-saved]'),
    };
  }

  bindEvents() {
    // Toolbar actions
    this.el.root.addEventListener('click', (e) => {
      const action = e.target.closest('[data-action]')?.dataset.action;
      if (action) this.handleAction(action, e);
    });

    // Sidebar tabs
    this.el.sidebarTabs.forEach(tab => {
      tab.addEventListener('click', () => this.switchSidebarTab(tab.dataset.tab));
    });

    // Canvas tabs
    this.el.canvasTabs.forEach(tab => {
      tab.addEventListener('click', () => this.switchCanvasTab(tab.dataset.canvasTab));
    });

    // Palette search
    this.el.paletteSearch.addEventListener('input', (e) => this.filterPalette(e.target.value));

    // Manifest editor
    this.el.manifestJson.addEventListener('input', () => this.onManifestJsonChange());

    // Code editor
    this.el.codeEditor.addEventListener('input', () => this.onCodeEditorChange());

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => this.handleKeyboard(e));

    // Drag and drop for visual editor
    this.setupDragAndDrop();
  }

  handleAction(action, event) {
    switch (action) {
      case 'new':
        this.newComposition();
        break;
      case 'load':
        this.loadComposition();
        break;
      case 'save':
        this.saveComposition();
        break;
      case 'validate':
        this.validate();
        break;
      case 'preview':
        this.preview();
        break;
      case 'apply-manifest':
        this.applyManifestJson();
        break;
      case 'format-manifest':
        this.formatManifestJson();
        break;
      case 'format-code':
        this.formatCode();
        break;
      case 'lint-code':
        this.lintCode();
        break;
      case 'add-first-component':
        this.addComponent('widget');
        break;
      case 'refresh-preview':
        this.refreshPreview();
        break;
      case 'fullscreen-preview':
        this.toggleFullscreenPreview();
        break;
    }
  }

  handleKeyboard(e) {
    const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
    const modifier = isMac ? e.metaKey : e.ctrlKey;

    if (modifier && e.key === 's') {
      e.preventDefault();
      this.saveComposition();
    } else if (modifier && e.key === 'n') {
      e.preventDefault();
      this.newComposition();
    } else if (modifier && e.key === 'o') {
      e.preventDefault();
      this.loadComposition();
    } else if (modifier && e.shiftKey && e.key === 'V') {
      e.preventDefault();
      this.validate();
    } else if (modifier && e.key === 'p') {
      e.preventDefault();
      this.preview();
    }
  }

  // Sidebar tab switching
  switchSidebarTab(tabId) {
    this.el.sidebarTabs.forEach(tab => {
      tab.classList.toggle('active', tab.dataset.tab === tabId);
      tab.setAttribute('aria-selected', tab.dataset.tab === tabId);
    });
    this.el.sidebarPanels.forEach(panel => {
      const isActive = panel.dataset.panel === tabId;
      panel.classList.toggle('active', isActive);
      panel.hidden = !isActive;
    });

    if (tabId === 'manifest') {
      this.updateManifestEditor();
    } else if (tabId === 'properties') {
      this.updatePropertiesPanel();
    }
  }

  // Canvas tab switching
  switchCanvasTab(tabId) {
    this.el.canvasTabs.forEach(tab => {
      tab.classList.toggle('active', tab.dataset.canvasTab === tabId);
      tab.setAttribute('aria-selected', tab.dataset.canvasTab === tabId);
    });
    this.el.canvasPanels.forEach(panel => {
      const isActive = panel.dataset.canvasPanel === tabId;
      panel.classList.toggle('active', isActive);
      panel.hidden = !isActive;
    });

    if (tabId === 'code') {
      this.updateCodeEditor();
    } else if (tabId === 'preview') {
      this.refreshPreview();
    } else if (tabId === 'visual') {
      this.updateComponentTree();
    }
  }

  // Palette rendering
  renderPaletteCategories() {
    const categories = {
      'UI Components': [
        { type: 'widget', label: 'Widget', icon: 'layout-grid', description: 'Basic UI widget' },
        { type: 'panel', label: 'Panel', icon: 'layout-panel-left', description: 'Container panel' },
        { type: 'modal', label: 'Modal', icon: 'square-stack', description: 'Overlay dialog' },
        { type: 'overlay', label: 'Overlay', icon: 'layers', description: 'Screen overlay' },
      ],
      'Logic Components': [
        { type: 'command', label: 'Command', icon: 'terminal', description: 'Terminal command' },
        { type: 'api', label: 'API Client', icon: 'globe', description: 'External API integration' },
        { type: 'hook', label: 'Lifecycle Hook', icon: 'git-branch', description: 'Event hook' },
      ],
    };

    return Object.entries(categories).map(([category, items]) => `
      <div class="palette-category">
        <h4 class="palette-category-title">${category}</h4>
        <div class="palette-items" role="list">
          ${items.map(item => `
            <button class="palette-item" role="listitem" data-component-type="${item.type}" draggable="true" title="${item.description}">
              <svg class="palette-item-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                ${this.getIconPath(item.icon)}
              </svg>
              <span class="palette-item-label">${item.label}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `).join('');
  }

  getIconPath(name) {
    const icons = {
      'layout-grid': '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
      'layout-panel-left': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
      'square-stack': '<path d="M4 10c0-1.1.9-2 2-2h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6z"/><path d="M4 18v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6"/>',
      'layers': '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
      'terminal': '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
      'globe': '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
      'git-branch': '<line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
    };
    return icons[name] || '';
  }

  filterPalette(query) {
    const items = this.el.paletteCategories.querySelectorAll('.palette-item');
    const lowerQuery = query.toLowerCase();
    
    items.forEach(item => {
      const label = item.querySelector('.palette-item-label').textContent.toLowerCase();
      const matches = label.includes(lowerQuery);
      item.style.display = matches ? 'flex' : 'none';
    });

    // Hide empty categories
    this.el.paletteCategories.querySelectorAll('.palette-category').forEach(cat => {
      const visibleItems = cat.querySelectorAll('.palette-item:not([style*="display: none"])');
      cat.style.display = visibleItems.length > 0 ? 'block' : 'none';
    });
  }

  // Drag and drop setup
  setupDragAndDrop() {
    // Make palette items draggable
    this.el.paletteCategories.addEventListener('dragstart', (e) => {
      const item = e.target.closest('.palette-item');
      if (item) {
        e.dataTransfer.setData('application/narad-component', item.dataset.componentType);
        e.dataTransfer.effectAllowed = 'copy';
        item.classList.add('dragging');
      }
    });

    this.el.paletteCategories.addEventListener('dragend', (e) => {
      const item = e.target.closest('.palette-item');
      if (item) item.classList.remove('dragging');
    });

    // Visual editor drop zone
    const dropZone = this.el.visualEditor;
    
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      dropZone.classList.add('drag-over');
    });

    dropZone.addEventListener('dragleave', (e) => {
      if (!dropZone.contains(e.relatedTarget)) {
        dropZone.classList.remove('drag-over');
      }
    });

    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
      
      const componentType = e.dataTransfer.getData('application/narad-component');
      if (componentType) {
        this.addComponent(componentType);
      }
    });
  }

  // Component management
  addComponent(type) {
    const id = this.generateComponentId(type);
    const component = {
      id,
      type,
      props: {},
      events: {},
      permissions: {},
    };

    this.state.manifest.components.push(component);
    this.state.isDirty = true;
    this.selectComponent(id);
    this.updateAllViews();
    this.emit('componentAdded', component);
  }

  removeComponent(id) {
    if (this.state.manifest.components.length <= 1) {
      this.onError('Cannot remove the last component');
      return;
    }

    this.state.manifest.components = this.state.manifest.components.filter(c => c.id !== id);
    
    if (this.state.selectedComponent === id) {
      this.selectComponent(this.state.manifest.components[0]?.id || null);
    }

    this.state.isDirty = true;
    this.updateAllViews();
    this.emit('componentRemoved', id);
  }

  selectComponent(id) {
    this.state.selectedComponent = id;
    this.updatePropertiesPanel();
    this.updateComponentTree();
    this.emit('componentSelected', id);
  }

  updateComponent(id, updates) {
    const component = this.state.manifest.components.find(c => c.id === id);
    if (component) {
      Object.assign(component, updates);
      this.state.isDirty = true;
      this.updateAllViews();
      this.emit('componentUpdated', { id, updates });
    }
  }

  generateComponentId(type) {
    const existing = this.state.manifest.components.filter(c => c.id.startsWith(type)).length;
    return `${type}_${existing + 1}`;
  }

  // Validation
  validate() {
    const result = validator.validate(this.state.manifest);
    this.state.validationResult = result;
    this.updateValidationUI(result);
    this.emit('validated', result);
    return result;
  }

  updateValidation() {
    // Debounced validation
    clearTimeout(this.validationTimeout);
    this.validationTimeout = setTimeout(() => this.validate(), 300);
  }

  updateValidationUI(result) {
    const { valid, errors, warnings } = result;
    
    this.el.statusIndicator.className = 'status-indicator ' + (valid ? 'valid' : 'invalid');
    this.el.statusText.textContent = valid ? 'Valid' : `${errors.length} error(s)`;
    
    this.el.validationSummary.textContent = valid ? 'Valid' : 'Invalid';
    this.el.validationSummary.className = 'status-item ' + (valid ? 'text-success' : 'text-danger');
  }

  // Preview
  async preview() {
    this.switchCanvasTab('preview');
    await this.refreshPreview();
  }

  async refreshPreview() {
    this.el.previewStatus.textContent = 'Building preview...';
    
    try {
      // Validate first
      const validation = this.validate();
      if (!validation.valid) {
        this.el.previewStatus.textContent = 'Validation failed';
        this.el.previewFrame.srcdoc = this.getErrorPreviewHTML(validation.errors);
        return;
      }

      // Generate preview HTML
      const previewHTML = this.generatePreviewHTML();
      this.el.previewFrame.srcdoc = previewHTML;
      this.el.previewStatus.textContent = 'Preview ready';
      
      this.emit('previewReady');
    } catch (error) {
      this.el.previewStatus.textContent = 'Preview error';
      this.el.previewFrame.srcdoc = this.getErrorPreviewHTML([error.message]);
      console.error('[Composer] Preview error:', error);
    }
  }

  generatePreviewHTML() {
    const { manifest } = this.state;
    
    // Generate a standalone HTML that can run in the sandboxed iframe
    const componentCode = this.generateComponentCode();
    const entryComponent = manifest.components.find(c => c.id === manifest.entry);
    
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${this.escapeHtml(manifest.name)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, sans-serif; background: #03050a; color: #fafafa; padding: 20px; }
    .composition-root { max-width: 800px; margin: 0 auto; }
    .component { border: 1px solid #1e1e2e; border-radius: 12px; padding: 16px; margin-bottom: 16px; background: #0c0c14; }
    .component-header { display: flex; justify-content: space-between; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid #1e1e2e; }
    .component-type { font-family: monospace; font-size: 12px; color: #00d4ff; }
    .component-id { font-family: monospace; font-size: 11px; color: #6b6b7a; }
    .component-props { font-size: 13px; color: #a0a0b0; }
    .prop-row { display: flex; justify-content: space-between; margin: 4px 0; }
    .prop-key { color: #f59e0b; }
  </style>
</head>
<body>
  <div class="composition-root" id="root"></div>
  <script>
    // Composition runtime (simplified)
    const components = ${JSON.stringify(manifest.components)};
    const entryId = '${manifest.entry}';
    
    function renderComponent(comp) {
      const div = document.createElement('div');
      div.className = 'component';
      div.innerHTML = \`
        <div class="component-header">
          <span class="component-type">\${comp.type}</span>
          <span class="component-id">\${comp.id}</span>
        </div>
        <div class="component-props">
          \${Object.entries(comp.props || {}).map(([k, v]) => 
            \`<div class="prop-row"><span class="prop-key">\${k}:</span> <span>\${JSON.stringify(v)}</span></div>\`
          ).join('')}
        </div>
      \`;
      return div;
    }
    
    const root = document.getElementById('root');
    components.forEach(comp => {
      root.appendChild(renderComponent(comp));
    });
    
    // Signal ready
    window.parent.postMessage({ type: 'narad:preview:ready', entry: entryId }, '*');
  <\/script>
</body>
</html>`;
  }

  getErrorPreviewHTML(errors) {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, sans-serif; background: #03050a; color: #fafafa; padding: 40px; text-align: center; }
    .error { color: #ef4444; margin-bottom: 16px; }
    .error-list { text-align: left; max-width: 600px; margin: 0 auto; }
    .error-item { background: #1e1e2e; border: 1px solid #ef4444; border-radius: 8px; padding: 12px; margin: 8px 0; font-family: monospace; font-size: 13px; }
  </style>
</head>
<body>
  <div class="error">Preview Failed</div>
  <div class="error-list">
    ${errors.map(e => `<div class="error-item">${this.escapeHtml(e)}</div>`).join('')}
  </div>
</body>
</html>`;
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  toggleFullscreenPreview() {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      this.el.previewContainer.requestFullscreen();
    }
  }

  // Manifest JSON editor
  updateManifestEditor() {
    this.el.manifestJson.value = JSON.stringify(this.state.manifest, null, 2);
  }

  onManifestJsonChange() {
    try {
      const manifest = JSON.parse(this.el.manifestJson.value);
      this.state.manifest = manifest;
      this.state.isDirty = true;
      this.updateAllViews();
      this.emit('manifestChanged', manifest);
    } catch (error) {
      // Invalid JSON - ignore until user applies
    }
  }

  applyManifestJson() {
    try {
      const manifest = JSON.parse(this.el.manifestJson.value);
      const validation = validator.validate(manifest);
      
      if (!validation.valid) {
        this.onError('Invalid manifest: ' + validation.errors.join(', '));
        return;
      }

      this.state.manifest = manifest;
      this.state.isDirty = true;
      this.updateAllViews();
      this.emit('manifestChanged', manifest);
    } catch (error) {
      this.onError('Invalid JSON: ' + error.message);
    }
  }

  formatManifestJson() {
    try {
      const manifest = JSON.parse(this.el.manifestJson.value);
      this.el.manifestJson.value = JSON.stringify(manifest, null, 2);
    } catch (error) {
      this.onError('Invalid JSON: ' + error.message);
    }
  }

  // Code editor
  updateCodeEditor() {
    this.el.codeEditor.value = this.generateComponentCode();
  }

  onCodeEditorChange() {
    this.state.isDirty = true;
    // Could parse and update manifest from code, but that's complex
    // For now, code editor is view-only
  }

  generateComponentCode() {
    const { manifest } = this.state;
    
    return `// Narad Composition: ${manifest.name}
// Version: ${manifest.version}
// Entry: ${manifest.entry}

export const manifest = ${JSON.stringify(manifest, null, 2)};

// Component implementations
${manifest.components.map(comp => this.generateComponentImplementation(comp)).join('\n\n')}

// Entry point
export default manifest.components.find(c => c.id === manifest.entry);`;
  }

  generateComponentImplementation(comp) {
    return `// Component: ${comp.id} (${comp.type})
export function ${comp.id}(props = {}) {
  // TODO: Implement component logic
  return {
    id: '${comp.id}',
    type: '${comp.type}',
    props,
    render() {
      // Render logic here
      return \`<div class="component \${this.type}">\${this.id}</div>\`;
    }
  };
}`;
  }

  formatCode() {
    // Simple formatting - in production would use Prettier
    try {
      const code = this.el.codeEditor.value;
      // Basic indentation fix
      const lines = code.split('\n');
      let indent = 0;
      const formatted = lines.map(line => {
        const trimmed = line.trim();
        if (trimmed.startsWith('}') || trimmed.startsWith(')') || trimmed.startsWith(']')) {
          indent = Math.max(0, indent - 1);
        }
        const result = '  '.repeat(indent) + trimmed;
        if (trimmed.endsWith('{') || trimmed.endsWith('(') || trimmed.endsWith('[')) {
          indent++;
        }
        return result;
      }).join('\n');
      this.el.codeEditor.value = formatted;
    } catch (error) {
      this.onError('Format error: ' + error.message);
    }
  }

  lintCode() {
    const validation = validator.validateCode(this.el.codeEditor.value);
    if (validation.valid) {
      this.onError('No issues found');
    } else {
      this.onError('Lint errors: ' + validation.errors.join(', '));
    }
  }

  // Properties panel
  updatePropertiesPanel() {
    const comp = this.state.manifest.components.find(c => c.id === this.state.selectedComponent);
    
    if (!comp) {
      this.el.propertiesContent.innerHTML = '<p class="text-muted text-sm">Select a component to edit properties</p>';
      return;
    }

    this.el.propertiesContent.innerHTML = `
      <div class="properties-form">
        <div class="form-group">
          <label class="form-label">Component ID</label>
          <input type="text" class="input" value="${comp.id}" data-prop="id" readonly>
          <p class="form-hint">Component IDs cannot be changed</p>
        </div>
        
        <div class="form-group">
          <label class="form-label">Type</label>
          <select class="input" data-prop="type" disabled>
            ${this.allowedComponentTypes.map(t => `<option value="${t}" ${t === comp.type ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label">Props (JSON)</label>
          <textarea class="input code-block" data-prop="props" rows="6">${JSON.stringify(comp.props || {}, null, 2)}</textarea>
        </div>

        <div class="form-group">
          <label class="form-label">Events (JSON)</label>
          <textarea class="input code-block" data-prop="events" rows="4">${JSON.stringify(comp.events || {}, null, 2)}</textarea>
        </div>

        <div class="form-group">
          <label class="form-label">Permissions (JSON)</label>
          <textarea class="input code-block" data-prop="permissions" rows="4">${JSON.stringify(comp.permissions || {}, null, 2)}</textarea>
        </div>

        <div class="form-actions">
          <button class="btn btn-primary" data-action="update-props">Update Component</button>
          <button class="btn btn-danger" data-action="remove-component">Remove</button>
        </div>
      </div>
    `;

    // Bind property inputs
    this.el.propertiesContent.querySelectorAll('[data-prop]').forEach(input => {
      input.addEventListener('change', (e) => this.onPropertyChange(comp.id, e.target.dataset.prop, e.target.value));
    });
  }

  onPropertyChange(componentId, prop, value) {
    let parsedValue = value;
    if (prop !== 'id') {
      try {
        parsedValue = JSON.parse(value);
      } catch {
        // Keep as string for id, but for others show error
        if (prop !== 'id') {
          this.onError(`Invalid JSON for ${prop}`);
          return;
        }
      }
    }
    
    this.updateComponent(componentId, { [prop]: parsedValue });
  }

  // Component tree (visual editor)
  updateComponentTree() {
    const { components, entry } = this.state.manifest;
    
    if (components.length === 0) {
      this.el.visualEditor.querySelector('.editor-placeholder').hidden = false;
      this.el.componentTree.hidden = true;
      return;
    }

    this.el.visualEditor.querySelector('.editor-placeholder').hidden = true;
    this.el.componentTree.hidden = false;

    this.el.componentTree.innerHTML = `
      <ul class="component-tree-list" role="tree">
        ${components.map(comp => this.renderTreeNode(comp, entry)).join('')}
      </ul>
    `;

    // Bind tree events
    this.el.componentTree.querySelectorAll('[data-tree-node]').forEach(node => {
      node.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectComponent(node.dataset.treeNode);
      });
      
      node.querySelector('[data-tree-remove]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.removeComponent(node.dataset.treeNode);
      });
    });
  }

  renderTreeNode(comp, entryId) {
    const isEntry = comp.id === entryId;
    const isSelected = comp.id === this.state.selectedComponent;
    
    return `
      <li class="tree-node ${isSelected ? 'selected' : ''}" data-tree-node="${comp.id}" role="treeitem">
        <div class="tree-node-content">
          <span class="tree-node-type">${comp.type}</span>
          <span class="tree-node-id">${comp.id}</span>
          ${isEntry ? '<span class="badge badge-info badge-xs">Entry</span>' : ''}
        </div>
        <div class="tree-node-actions">
          <button class="btn btn-ghost btn-icon btn-xs" data-tree-remove title="Remove">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            </svg>
          </button>
        </div>
      </li>
    `;
  }

  // Status bar
  updateStatusBar() {
    const { manifest } = this.state;
    this.el.componentCount.textContent = `${manifest.components.length} component${manifest.components.length !== 1 ? 's' : ''}`;
    this.el.entryPoint.textContent = `Entry: ${manifest.entry}`;
    this.el.lastSaved.textContent = this.state.isDirty ? 'Unsaved changes' : 'Saved';
  }

  updateAllViews() {
    this.updateValidation();
    this.updateManifestEditor();
    this.updateCodeEditor();
    this.updateComponentTree();
    this.updatePropertiesPanel();
    this.updateStatusBar();
  }

  // File operations
  newComposition() {
    if (this.state.isDirty && !confirm('Discard unsaved changes?')) return;
    
    this.state.manifest = this.getDefaultManifest();
    this.state.isDirty = false;
    this.state.selectedComponent = this.state.manifest.components[0].id;
    this.updateAllViews();
    this.emit('newComposition');
  }

  loadComposition() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const manifest = JSON.parse(event.target.result);
          const validation = validator.validate(manifest);
          
          if (!validation.valid) {
            this.onError('Invalid composition: ' + validation.errors.join(', '));
            return;
          }

          this.state.manifest = manifest;
          this.state.isDirty = false;
          this.state.selectedComponent = manifest.components[0]?.id || null;
          this.updateAllViews();
          this.emit('compositionLoaded', manifest);
        } catch (error) {
          this.onError('Failed to load: ' + error.message);
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  saveComposition() {
    const validation = this.validate();
    if (!validation.valid) {
      this.onError('Cannot save: validation failed');
      return;
    }

    const manifest = {
      ...this.state.manifest,
      metadata: {
        ...this.state.manifest.metadata,
        updated: new Date().toISOString(),
      },
    };

    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${manifest.name.replace(/\s+/g, '-').toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);

    this.state.isDirty = false;
    this.updateStatusBar();
    this.emit('compositionSaved', manifest);
  }

  // Event emitter delegation
  emit(event, data) {
    this.eventBus.emit(event, data);
  }

  on(event, handler) {
    this.eventBus.on(event, handler);
  }

  off(event, handler) {
    this.eventBus.off(event, handler);
  }

  destroy() {
    this.eventBus.removeAllListeners();
    this.initialized = false;
  }
}