import { ShellApp } from './components/ShellApp.js?v=20261224b';

const root = document.getElementById('shell-root');
const app = new ShellApp();
app.initialize().catch(err => {
  root.innerHTML = `<div style="padding:2rem;color:#ff5c5c;font-family:monospace">Narad failed to start: ${String(err && err.message || err)}</div>`;
});