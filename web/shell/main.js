/**
 * Narad U4 Shell - Main Entry Point
 * Initializes the shell application with all components
 */

import { ShellApp } from './app.js';
import { OrbCompanion } from './components/OrbCompanion.js';
import { ChatInterface } from './components/ChatInterface.js';
import { TopologyMap } from './components/TopologyMap.js';
import { CommandInput } from './components/CommandInput.js';
import { Tabs } from './components/Tabs.js';
import { Notifications } from './components/Notifications.js';
import { Composer } from './components/Composer.js';
import { ComposerCanvas } from './components/ComposerCanvas.js';
import { validator } from './utils/validator.js';
import { api } from './utils/api.js';
import { Collider } from './components/Collider.js';
import { NeedsYou } from './components/NeedsYou.js';
// import { ThreeTower } from './utils/three-tower.js'; // TEMP: disabled for debugging

// Immediate execution marker - visible in DOM
console.log('[Main] Module execution START - checking shell-root');
const root = document.getElementById('shell-root');
console.log('[Main] shell-root exists:', !!root, 'shell-root:', root);
if (root) {
  root.setAttribute('data-module-start', 'true');
  console.log('[Main] data-module-start set');
  // Add a unique marker
  root.dataset.moduleLoadTime = Date.now();
}

console.log('[Main] Module loaded, imports resolved');

// Initialize when DOM is ready
// Module scripts are deferred, so DOMContentLoaded may have already fired
async function initializeShell() {
  console.log('[Main] initializeShell called');
  const root = document.getElementById('shell-root');
  if (root) {
    root.setAttribute('data-init-shell-called', 'true');
  }
  try {
    // Initialize the shell application
    const shell = new ShellApp();
    await shell.initialize();
    
    // Make globally accessible for debugging
    window.naradShell = shell;
    
    console.log('[Narad] Initialized successfully');
  } catch (error) {
    console.error('[Narad] Initialization failed:', error);
    // Show error in DOM
    const root = document.getElementById('shell-root');
    if (root) {
      root.innerHTML = `<div style="padding: 24px; color: #ef4444; font-family: monospace; text-align: center;">
        <h2>Initialization Failed</h2>
        <pre style="text-align: left; background: #1a1a2e; padding: 16px; border-radius: 8px; overflow: auto;">${error.stack || error.message}</pre>
      </div>`;
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeShell);
} else {
  initializeShell();
}

// Export for module usage
export { ShellApp } from './app.js';
export { OrbCompanion } from './components/OrbCompanion.js';
export { ChatInterface } from './components/ChatInterface.js';
export { TopologyMap } from './components/TopologyMap.js';
export { CommandInput } from './components/CommandInput.js';
export { Tabs } from './components/Tabs.js';
export { Notifications } from './components/Notifications.js';
export { Composer } from './components/Composer.js';
export { ComposerCanvas } from './components/ComposerCanvas.js';
export { validator } from './utils/validator.js';
export { api } from './utils/api.js';
export { Collider } from './components/Collider.js';
export { NeedsYou } from './components/NeedsYou.js';

console.log('[Main] Module execution END');

const root2 = document.getElementById('shell-root');
console.log('[Main] Module END - shell-root exists:', !!root2, 'shell-root:', root2);
if (root2) {
  root2.setAttribute('data-module-end', 'true');
  console.log('[Main] data-module-end set');
  root2.dataset.moduleLoadTimeEnd = Date.now();
}
