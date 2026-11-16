/**
 * Narad U4 Composition Protocol - ComposerCanvas
 * Sandboxed iframe for secure composition preview and execution
 * 
 * Security Model:
 * - Runs in sandboxed iframe with minimal permissions
 * - CSP headers restrict resources
 * - No access to parent origin without explicit postMessage
 * - Composition code validated before execution
 */

import { EventEmitter } from '../utils/EventEmitter.js';
import { validator } from '../utils/validator.js';

export class ComposerCanvas {
  constructor(options = {}) {
    this.container = options.container;
    this.onMessage = options.onMessage || (() => {});
    this.onError = options.onError || ((msg) => console.error(msg));
    this.onReady = options.onReady || (() => {});
    
    this.state = {
      manifest: null,
      iframe: null,
      ready: false,
      loading: false,
      sandbox: {
        allowScripts: true,
        allowSameOrigin: false, // Critical: prevent same-origin access
        allowForms: false,
        allowModals: false,
        allowPopups: false,
        allowTopNavigation: false,
        allowPointerLock: false,
      },
    };

    this.eventBus = new EventEmitter();
    this.messageHandlers = new Map();
    this.initialized = false;
    this.messageId = 0;
    this.pendingMessages = new Map();
    
    // Register default message handlers
    this.registerDefaultHandlers();
  }

  registerDefaultHandlers() {
    this.on('narad:preview:ready', (data) => {
      this.state.ready = true;
      this.state.loading = false;
      this.emit('ready', data);
      this.onReady(data);
    });

    this.on('narad:component:mount', (data) => {
      this.emit('componentMount', data);
    });

    this.on('narad:component:unmount', (data) => {
      this.emit('componentUnmount', data);
    });

    this.on('narad:error', (data) => {
      this.emit('error', data);
      this.onError(data.message);
    });

    this.on('narad:log', (data) => {
      this.emit('log', data);
    });

    this.on('narad:metric', (data) => {
      this.emit('metric', data);
    });
  }

  async initialize() {
    if (this.initialized) return;

    try {
      this.createIframe();
      this.bindEvents();
      this.initialized = true;
      console.log('[ComposerCanvas] Initialized successfully');
    } catch (error) {
      console.error('[ComposerCanvas] Initialization failed:', error);
      throw error;
    }
  }

  createIframe() {
    // Preview host is optional in the U3 shell layout; use a detached node.
    if (!this.container) {
      this.container = document.createElement('div');
    }

    // Create iframe with sandbox attributes
    const iframe = document.createElement('iframe');
    iframe.className = 'composer-canvas-frame';
    iframe.style.cssText = `
      width: 100%;
      height: 100%;
      border: none;
      background: var(--bg-primary);
      display: block;
    `;

    // Build sandbox attribute
    const sandboxTokens = [];
    if (this.state.sandbox.allowScripts) sandboxTokens.push('allow-scripts');
    if (this.state.sandbox.allowSameOrigin) sandboxTokens.push('allow-same-origin');
    if (this.state.sandbox.allowForms) sandboxTokens.push('allow-forms');
    if (this.state.sandbox.allowModals) sandboxTokens.push('allow-modals');
    if (this.state.sandbox.allowPopups) sandboxTokens.push('allow-popups');
    if (this.state.sandbox.allowTopNavigation) sandboxTokens.push('allow-top-navigation');
    if (this.state.sandbox.allowPointerLock) sandboxTokens.push('allow-pointer-lock');
    
    // Critical security: no allow-same-origin by default
    iframe.sandbox = sandboxTokens.join(' ');
    
    // CSP via meta tag will be injected into the iframe content
    iframe.srcdoc = this.getBlankPage();
    
    this.container.appendChild(iframe);
    this.state.iframe = iframe;
  }

  getBlankPage() {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="
    default-src 'none';
    script-src 'self' 'unsafe-inline' 'unsafe-eval';
    style-src 'self' 'unsafe-inline';
    img-src 'self' data: blob:;
    font-src 'self' data:;
    connect-src 'none';
    frame-src 'none';
    object-src 'none';
    base-uri 'none';
    form-action 'none';
  ">
  <title>Narad Composition Preview</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { 
      font-family: system-ui, -apple-system, sans-serif; 
      background: #03050a; 
      color: #fafafa; 
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .loading { text-align: center; }
    .spinner {
      width: 40px; height: 40px;
      border: 3px solid #1e1e2e;
      border-top-color: #00d4ff;
      border-radius: 50%;
      animation: spin 1s linear infinite;
      margin: 0 auto 16px;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  </style>
</head>
<body>
  <div class="loading">
    <div class="spinner"></div>
    <p>Waiting for composition...</p>
  </div>
  <script>
    // Minimal runtime for composition communication
    window.naradRuntime = {
      sendMessage(type, data) {
        window.parent.postMessage({ type: 'narad:' + type, data, timestamp: Date.now() }, '*');
      },
      onMessage(handler) {
        window.addEventListener('message', (e) => {
          if (e.data && e.data.type?.startsWith('narad:')) {
            handler(e.data.type.replace('narad:', ''), e.data.data);
          }
        });
      }
    };
    
    // Signal ready
    window.naradRuntime.sendMessage('preview:ready', { status: 'waiting' });
  <\/script>
</body>
</html>`;
  }

  bindEvents() {
    // Handle messages from iframe
    window.addEventListener('message', (e) => this.handleMessage(e));
    
    // Handle iframe load
    this.state.iframe.addEventListener('load', () => this.onIframeLoad());
    
    // Handle iframe error
    this.state.iframe.addEventListener('error', (e) => this.onIframeError(e));
  }

  handleMessage(event) {
    // Security: only accept messages from our iframe
    if (event.source !== this.state.iframe.contentWindow) {
      return;
    }

    const { type, data, id, timestamp } = event.data || {};
    if (!type) return;

    // Handle response to our requests
    if (id && this.pendingMessages.has(id)) {
      const { resolve, reject, timeout } = this.pendingMessages.get(id);
      clearTimeout(timeout);
      this.pendingMessages.delete(id);
      resolve(data);
      return;
    }

    // Handle events from iframe
    const handler = this.messageHandlers.get(type);
    if (handler) {
      try {
        handler(data);
      } catch (error) {
        console.error(`[ComposerCanvas] Handler error for ${type}:`, error);
      }
    }

    // Emit for external listeners
    this.emit(type, data);
    this.onMessage(type, data);
  }

  onIframeLoad() {
    // Iframe loaded, but wait for ready message from runtime
  }

  onIframeError(event) {
    console.error('[ComposerCanvas] Iframe error:', event);
    this.emit('iframeError', event);
  }

  /**
   * Load a composition manifest into the canvas
   * @param {Object} manifest - Validated composition manifest
   */
  async loadComposition(manifest) {
    // Validate manifest first
    const validation = validator.validate(manifest);
    if (!validation.valid) {
      throw new Error('Invalid manifest: ' + validation.errors.join(', '));
    }

    this.state.manifest = manifest;
    this.state.ready = false;
    this.state.loading = true;

    try {
      // Generate the composition HTML
      const html = this.generateCompositionHTML(manifest);
      
      // Load into iframe
      this.state.iframe.srcdoc = html;
      
      // Wait for ready signal with timeout
      await this.waitForReady(30000);
      
      return true;
    } catch (error) {
      this.state.loading = false;
      throw error;
    }
  }

  generateCompositionHTML(manifest) {
    // Generate secure HTML for the composition
    const cspNonce = this.generateNonce();
    
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="
    default-src 'none';
    script-src 'self' 'nonce-${cspNonce}' 'unsafe-inline';
    style-src 'self' 'unsafe-inline';
    img-src 'self' data: blob:;
    font-src 'self' data:;
    connect-src 'none';
    frame-src 'none';
    object-src 'none';
    base-uri 'none';
    form-action 'none';
  ">
  <title>${this.escapeHtml(manifest.name || 'Composition')}</title>
  <style nonce="${cspNonce}">
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { 
      font-family: var(--font-body, system-ui, sans-serif); 
      background: var(--bg-primary, #03050a); 
      color: var(--fg-primary, #fafafa); 
      min-height: 100vh;
      padding: 20px;
    }
    .composition-root { width: 100%; max-width: 100%; }
    .component { 
      border: 1px solid var(--border-primary, #1e1e2e); 
      border-radius: var(--radius-lg, 16px); 
      padding: 16px; 
      margin-bottom: 16px; 
      background: var(--bg-card, #0c0c14); 
    }
    .component-header { 
      display: flex; 
      justify-content: space-between; 
      margin-bottom: 12px; 
      padding-bottom: 8px; 
      border-bottom: 1px solid var(--border-primary, #1e1e2e); 
    }
    .component-type { 
      font-family: var(--font-mono, monospace); 
      font-size: 12px; 
      color: var(--accent-primary, #00d4ff); 
    }
    .component-id { 
      font-family: var(--font-mono, monospace); 
      font-size: 11px; 
      color: var(--fg-muted, #6b6b7a); 
    }
    .component-props { font-size: 13px; color: var(--fg-secondary, #a0a0b0); }
    .prop-row { display: flex; justify-content: space-between; margin: 4px 0; }
    .prop-key { color: var(--accent-secondary, #f59e0b); }
    .error-banner {
      background: rgba(239, 68, 68, 0.1);
      border: 1px solid var(--accent-danger, #ef4444);
      border-radius: var(--radius-md, 10px);
      padding: 16px;
      margin-bottom: 16px;
      color: var(--accent-danger, #ef4444);
    }
  </style>
</head>
<body>
  <div class="composition-root" id="narad-root"></div>
  <script nonce="${cspNonce}">
    // Composition runtime
    (function() {
      'use strict';
      
      const manifest = ${JSON.stringify(manifest)};
      const entryId = manifest.entry;
      
      // Secure communication with parent
      const runtime = {
        sendMessage(type, data) {
          window.parent.postMessage({ 
            type: 'narad:' + type, 
            data, 
            timestamp: Date.now() 
          }, '*');
        },
        onMessage(handler) {
          window.addEventListener('message', (e) => {
            if (e.source === window.parent && e.data && e.data.type?.startsWith('narad:')) {
              handler(e.data.type.replace('narad:', ''), e.data.data);
            }
          });
        }
      };
      
      window.naradRuntime = runtime;
      
      // Component registry
      const components = new Map();
      manifest.components.forEach(c => components.set(c.id, c));
      
      // Render utilities
      function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
      }
      
      function renderProps(props) {
        if (!props || Object.keys(props).length === 0) return '<em>No props</em>';
        return Object.entries(props).map(([k, v]) => 
          '<div class="prop-row"><span class="prop-key">' + escapeHtml(k) + ':</span> <span>' + escapeHtml(JSON.stringify(v)) + '</span></div>'
        ).join('');
      }
      
      function renderComponent(comp) {
        const div = document.createElement('div');
        div.className = 'component';
        div.dataset.componentId = comp.id;
        div.innerHTML = 
          '<div class="component-header">' +
            '<span class="component-type">' + escapeHtml(comp.type) + '</span>' +
            '<span class="component-id">' + escapeHtml(comp.id) + '</span>' +
          '</div>' +
          '<div class="component-props">' + renderProps(comp.props) + '</div>';
        return div;
      }
      
      // Mount all components
      const root = document.getElementById('narad-root');
      manifest.components.forEach(comp => {
        root.appendChild(renderComponent(comp));
      });
      
      // Signal ready
      runtime.sendMessage('preview:ready', { 
        entry: entryId, 
        componentCount: manifest.components.length 
      });
      
      // Listen for commands from parent
      runtime.onMessage('command', (data) => {
        if (data.action === 'refresh') {
          // Re-render
          root.innerHTML = '';
          manifest.components.forEach(comp => {
            root.appendChild(renderComponent(comp));
          });
          runtime.sendMessage('preview:ready', { entry: entryId });
        }
      });
      
    })();
  <\/script>
</body>
</html>`;
  }

  generateNonce() {
    const array = new Uint8Array(16);
    crypto.getRandomValues(array);
    return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  waitForReady(timeout = 30000) {
    return new Promise((resolve, reject) => {
      if (this.state.ready) {
        resolve();
        return;
      }

      const timer = setTimeout(() => {
        reject(new Error('Preview timeout: composition did not signal ready'));
      }, timeout);

      const handler = () => {
        this.off('ready', handler);
        clearTimeout(timer);
        resolve();
      };

      this.on('ready', handler);
    });
  }

  /**
   * Send a command to the iframe
   * @param {string} action - Command action
   * @param {Object} data - Command data
   * @returns {Promise<Object>} Response from iframe
   */
  async sendCommand(action, data = {}) {
    if (!this.state.iframe || !this.state.ready) {
      throw new Error('Canvas not ready');
    }

    const id = ++this.messageId;
    
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingMessages.delete(id);
        reject(new Error('Command timeout'));
      }, 10000);

      this.pendingMessages.set(id, { resolve, reject, timeout });

      this.state.iframe.contentWindow.postMessage({
        type: 'narad:command',
        id,
        action,
        data,
      }, '*');
    });
  }

  /**
   * Refresh the preview
   */
  async refresh() {
    if (!this.state.manifest) return;
    await this.loadComposition(this.state.manifest);
  }

  /**
   * Update sandbox permissions
   * @param {Object} permissions - New sandbox permissions
   */
  setSandboxPermissions(permissions) {
    this.state.sandbox = { ...this.state.sandbox, ...permissions };
    
    // Recreate iframe with new permissions
    if (this.state.iframe) {
      const manifest = this.state.manifest;
      this.state.iframe.remove();
      this.createIframe();
      this.bindEvents();
      if (manifest) {
        this.loadComposition(manifest);
      }
    }
  }

  /**
   * Get current manifest
   */
  getManifest() {
    return this.state.manifest;
  }

  /**
   * Check if canvas is ready
   */
  isReady() {
    return this.state.ready;
  }

  /**
   * Destroy the canvas
   */
  destroy() {
    if (this.state.iframe) {
      this.state.iframe.remove();
      this.state.iframe = null;
    }
    this.messageHandlers.clear();
    this.pendingMessages.forEach(({ timeout }) => clearTimeout(timeout));
    this.pendingMessages.clear();
    this.eventBus.removeAllListeners();
    this.initialized = false;
  }

  // Event emitter delegation
  on(type, handler) {
    this.messageHandlers.set(type, handler);
    this.eventBus.on(type, handler);
  }

  off(type, handler) {
    this.messageHandlers.delete(type);
    this.eventBus.off(type, handler);
  }

  emit(type, data) {
    this.eventBus.emit(type, data);
  }
}

/**
 * Create a ComposerCanvas with default secure settings
 */
export function createSecureCanvas(container, options = {}) {
  return new ComposerCanvas({
    container,
    ...options,
  });
}