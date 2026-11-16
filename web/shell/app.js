/**
 * Narad U3 Shell - Main Application Class
 * Coordinates all shell components and manages the application lifecycle
 */

import { EventEmitter } from './utils/EventEmitter.js';
import { OrbCompanion } from './components/OrbCompanion.js';
import { ChatInterface } from './components/ChatInterface.js';
import { TopologyMap } from './components/TopologyMap.js';
import { CommandInput } from './components/CommandInput.js';
import { Tabs } from './components/Tabs.js';
import { Notifications } from './components/Notifications.js';
import { OrbCompanion } from './components/OrbCompanion.js';
import { TopologyMap } from './components/TopologyMap.js';
import { CommandInput } from './components/CommandInput.js';
import { Tabs } from './components/Tabs.js';

export class ShellApp {
  constructor() {
    this.components = new Map();
    this.state = {
      theme: 'dark',
      sidebarOpen: true,
      activeTab: 'dashboard',
      notifications: [],
      commandHistory: [],
      commandIndex: -1,
    };
    
    this.eventBus = new EventEmitter();
    this.components = new Map();
    this.initialized = false;
  }

  async initialize() {
    if (this.initialized) return;
    
    try {
      // Initialize theme from localStorage or system preference
      this.initializeTheme();
      
      // Initialize core components
      await this.initializeComponents();
      
      // Set up event listeners
      this.setupEventListeners();
      
      // Initialize keyboard shortcuts
      this.initializeShortcuts();
      
      // Start the render loop for animated components
      this.startRenderLoop();
      
      this.initialized = true;
      this.emit('initialized');
      
      console.log('[Shell] Initialized successfully');
    } catch (error) {
      console.error('[Shell] Initialization failed:', error);
      throw error;
    }
  }

  initializeTheme() {
    // Check localStorage for saved theme
    const savedTheme = localStorage.getItem('narad-theme');
    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    
    const theme = savedTheme || (systemPrefersDark ? 'dark' : 'light');
    this.setTheme(theme);
    
    // Listen for system theme changes
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
      if (!localStorage.getItem('narad-theme')) {
        this.setTheme(e.matches ? 'dark' : 'light');
      }
    });
  }

  setTheme(theme) {
    this.state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('narad-theme', theme);
    this.emit('themeChanged', theme);
  }

  toggleTheme() {
    this.setTheme(this.state.theme === 'dark' ? 'light' : 'dark');
  }

  async initializeComponents() {
    // Initialize Orb Companion (3D visualization)
    this.components.set('orb', new OrbCompanion({
      container: document.getElementById('orb-canvas'),
      onNodeSelect: (node) => this.emit('nodeSelected', node),
    }));
    await this.components.get('orb').initialize();

    // Initialize Chat Interface
    this.components.set('chat', new ChatInterface({
      container: document.getElementById('chat-container'),
      onCommand: (command) => this.handleCommand(command),
      onHistorySelect: (index) => this.loadHistoryItem(index),
    }));
    await this.components.get('chat').initialize();

    // Initialize Topology Map
    this.components.set('topology', new TopologyMap({
      container: document.getElementById('topology-map'),
      onNodeClick: (node) => this.emit('nodeClicked', node),
    }));
    await this.components.get('topology').initialize();

    // Initialize Command Input
    this.components.set('commandInput', new CommandInput({
      container: document.getElementById('command-input'),
      onSubmit: (command) => this.handleCommand(command),
      onHistoryNavigate: (direction) => this.navigateHistory(direction),
      getHistory: () => this.state.commandHistory,
    }));
    await this.components.get('commandInput').initialize();

    // Initialize Tabs
    this.components.set('tabs', new Tabs({
      container: document.getElementById('tabs-container'),
      tabs: [
        { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
        { id: 'topology', label: 'Topology', icon: 'network' },
        { id: 'chat', label: 'Chat', icon: 'message-square' },
        { id: 'settings', label: 'Settings', icon: 'settings' },
      ],
      onChange: (tabId) => this.switchTab(tabId),
      activeTab: this.state.activeTab,
    }));
    await this.components.get('tabs').initialize();

    // Initialize Notifications
    this.components.set('notifications', new Notifications({
      container: document.getElementById('notifications-container'),
      maxVisible: 5,
    }));
    await this.components.get('notifications').initialize();

    // Initialize Tabs
    this.components.set('tabs', new Tabs({
      container: document.getElementById('tabs-container'),
      tabs: [
        { id: 'dashboard', label: 'Dashboard', icon: 'layout-dashboard' },
        { id: 'topology', label: 'Topology', icon: 'network' },
        { id: 'chat', label: 'Chat', icon: 'message-square' },
        { id: 'settings', label: 'Settings', icon: 'settings' },
      ],
      onChange: (tabId) => this.switchTab(tabId),
      activeTab: this.state.activeTab,
    }));
    await this.components.get('tabs').initialize();

    // Initialize Notifications
    this.components.set('notifications', new Notifications({
      container: document.getElementById('notifications-container'),
      maxVisible: 5,
    }));
  }

  setupEventListeners() {
    // Theme toggle
    const themeToggle = document.getElementById('theme-toggle');
    if (themeToggle) {
      themeToggle.addEventListener('click', () => this.toggleTheme());
    }

    // Sidebar toggle
    const sidebarToggle = document.getElementById('sidebar-toggle');
    if (sidebarToggle) {
      sidebarToggle.addEventListener('click', () => this.toggleSidebar());
    }

    // Window resize handler
    window.addEventListener('resize', () => this.handleResize());

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => this.handleKeyboardShortcuts(e));

    // Component events
    this.on('nodeSelected', (node) => this.showNodeDetails(node));
    this.on('commandExecuted', (result) => this.addToHistory(result));
    this.on('tabChanged', (tabId) => this.setActiveTab(tabId));
  }

  initializeShortcuts() {
    const shortcuts = {
      'ctrl+k': () => this.focusCommandInput(),
      'ctrl+shift+k': () => this.toggleSidebar(),
      'ctrl+shift+t': () => this.toggleTheme(),
      'escape': () => this.closeModals(),
      'ctrl+/': () => this.showHelp(),
    };

    document.addEventListener('keydown', (e) => {
      const key = `${e.ctrlKey ? 'ctrl+' : ''}${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`;
      if (shortcuts[key]) {
        e.preventDefault();
        shortcuts[key]();
      }
    });
  }

  startRenderLoop() {
    let lastTime = 0;
    const animate = (currentTime) => {
      const deltaTime = (currentTime - lastTime) / 1000;
      lastTime = currentTime;

      // Update animated components
      this.components.forEach((component) => {
        if (component.update) {
          component.update(deltaTime);
        }
      });

      requestAnimationFrame(animate);
    };

    requestAnimationFrame(animate);
  }

  handleResize() {
    this.components.forEach((component) => {
      if (component.handleResize) {
        component.handleResize();
      }
    });
  }

  handleKeyboardShortcuts(e) {
    const shortcuts = {
      'ctrl+k': () => this.focusCommandInput(),
      'ctrl+shift+k': () => this.toggleSidebar(),
      'ctrl+shift+t': () => this.toggleTheme(),
      'escape': () => this.closeModals(),
      'ctrl+/': () => this.showHelp(),
    };

    const key = `${e.ctrlKey ? 'ctrl+' : ''}${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`;
    if (shortcuts[key]) {
      e.preventDefault();
      shortcuts[key]();
    }
  }

  handleResize() {
    this.components.forEach((component) => {
      if (component.handleResize) {
        component.handleResize();
      }
    });
  }

  focusCommandInput() {
    const input = document.getElementById('command-input');
    if (input) input.focus();
  }

  toggleSidebar() {
    this.state.sidebarOpen = !this.state.sidebarOpen;
    document.body.classList.toggle('sidebar-collapsed', !this.state.sidebarOpen);
    this.emit('sidebarToggled', this.state.sidebarOpen);
  }

  toggleTheme() {
    this.setTheme(this.state.theme === 'dark' ? 'light' : 'dark');
  }

  closeModals() {
    document.querySelectorAll('.modal-overlay').forEach(modal => modal.remove());
  }

  showHelp() {
    // TODO: Implement help modal
    console.log('Help requested');
  }

  closeModals() {
    document.querySelectorAll('.modal-overlay').forEach(modal => modal.remove());
  }

  switchTab(tabId) {
    this.state.activeTab = tabId;
    this.emit('tabChanged', tabId);
    
    // Update tab component
    const tabs = this.components.get('tabs');
    if (tabs) tabs.setActive(tabId);
  }

  setActiveTab(tabId) {
    this.state.activeTab = tabId;
  }

  handleCommand(command) {
    this.emit('commandExecuted', { command, timestamp: Date.now() });
    
    // Add to history
    this.state.commandHistory.unshift(command);
    if (this.state.commandHistory.length > 100) {
      this.state.commandHistory.pop();
    }
    this.state.commandIndex = -1;
    
    // Process command (placeholder)
    this.emit('commandReceived', command);
  }

  navigateHistory(direction) {
    const history = this.state.commandHistory;
    if (history.length === 0) return;
    
    if (direction === 'up') {
      this.state.commandIndex = Math.min(this.state.commandIndex + 1, history.length - 1);
    } else {
      this.state.commandIndex = Math.max(this.state.commandIndex - 1, -1);
    }
    
    const input = this.components.get('commandInput');
    if (input && this.state.commandIndex >= 0) {
      input.setValue(this.state.commandHistory[this.state.commandIndex]);
    }
  }

  addToHistory(result) {
    // Add command result to history
  }

  closeModals() {
    document.querySelectorAll('.modal-overlay').forEach(modal => modal.remove());
  }

  showHelp() {
    // TODO: Implement help modal
  }

  handleCommand(command) {
    this.emit('commandReceived', command);
  }

  showNodeDetails(node) {
    // Show node details in sidebar
    const sidebar = document.getElementById('node-details');
    if (sidebar) {
      sidebar.innerHTML = this.renderNodeDetails(node);
    }
  }

  renderNodeDetails(node) {
    return `
      <div class="node-details">
        <h4 class="font-semibold mb-2">${node.name || 'Node'}</h4>
        <div class="space-y-2 text-sm">
          <div class="flex justify-between">
            <span class="text-muted">Type:</span>
            <span class="font-mono">${node.type || 'Unknown'}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-muted">Status:</span>
            <span class="${node.status === 'active' ? 'text-green-400' : 'text-muted'}">${node.status || 'Unknown'}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-muted">Connections:</span>
            <span class="font-mono">${node.connections?.length || 0}</span>
          </div>
        </div>
      </div>
    `;
  }

  emit(event, data) {
    this.eventBus.emit(event, data);
  }

  on(event, handler) {
    this.eventBus.on(event, handler);
  }

  off(event, handler) {
    this.eventBus.off(event, handler);
  }

  emit(event, data) {
    this.eventBus.emit(event, data);
  }

  destroy() {
    this.components.forEach(component => {
      if (component.destroy) component.destroy();
    });
    this.components.clear();
    this.eventBus.removeAllListeners();
    this.initialized = false;
  }
}

// Simple EventEmitter implementation
class EventEmitter {
  constructor() {
    this.events = new Map();
  }

  on(event, handler) {
    if (!this.events.has(event)) {
      this.events.set(event, new Set());
    }
    this.events.get(event).add(handler);
  }

  off(event, handler) {
    if (this.events.has(event)) {
      this.events.get(event).delete(handler);
    }
  }

  emit(event, data) {
    if (this.events.has(event)) {
      this.events.get(event).forEach(handler => {
        try {
          handler(data);
        } catch (error) {
          console.error(`Event handler error for ${event}:`, error);
        }
      });
    }
  }

  removeAllListeners() {
    this.events.clear();
  }
}

export { ShellApp };