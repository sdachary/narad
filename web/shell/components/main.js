import { ShellApp } from './components/ShellApp.js';

const root = document.getElementById('shell-root');
const app = new ShellApp();
app.initialize().catch(err => {
  root.innerHTML = `<div style="padding:2rem;color:#8f3b2e;font-family:monospace">Narad failed to start: ${String(err && err.message || err)}</div>`;
});