import { Console } from './utils/console.js';
const root = document.getElementById('shell-root');
new Console({ root }).init().catch(err => {
  root.innerHTML = `<div style="padding:2rem;color:#8f3b2e;font-family:monospace">Narad failed to start: ${String(err && err.message || err)}</div>`;
});
