/**
 * NaradChat — the one place to talk to Narad.
 * A floating bubble opens a compact dialog that can be enlarged.
 * Replies come from the shell's real, read-only command router.
 */
const BUTLER_ICON = `
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="7" r="3.2"/>
    <path d="M5.5 20v-2.2c0-3.1 2.9-5.3 6.5-5.3s6.5 2.2 6.5 5.3V20z"/>
    <path d="M9.6 12.8 12 15l2.4-2.2"/>
    <path d="m10.8 15.6-2.4 1.3 2.4 1.3 1.2-1.3 1.2 1.3 2.4-1.3-2.4-1.3"/>
  </svg>`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class NaradChat {
  constructor({ container, onCommand }) {
    this.container = container;
    this.onCommand = onCommand || (async () => 'I could not reach the daemon.');
    this.open = false;
    this.large = false;
    this.history = [];
    this.render();
  }

  render() {
    this.container.innerHTML = `
      <button class="nc-bubble" id="nc-bubble" aria-label="Talk to Narad" aria-expanded="false" title="Talk to Narad">
        ${BUTLER_ICON}<i class="nc-online"></i>
      </button>
      <section class="nc-panel" id="nc-panel" role="dialog" aria-label="Talk to Narad" aria-modal="false" hidden>
        <header class="nc-head">
          <span class="nc-avatar">${BUTLER_ICON}</span>
          <div class="nc-title"><strong>Narad</strong></div>
          <button class="nc-icon" id="nc-expand" aria-label="Enlarge chat" title="Enlarge">⤢</button>
          <button class="nc-icon" id="nc-close" aria-label="Close chat" title="Close">×</button>
        </header>
        <div class="nc-log" id="nc-log" role="log" aria-live="polite">
          <div class="nc-msg nc-msg--narad"><div class="nc-bub">I mind the building. Ask me about health, runs, or what needs you. Type <code>help</code> for the list.</div></div>
        </div>
        <form class="nc-form" id="nc-form">
          <input id="nc-input" type="text" autocomplete="off" spellcheck="false" placeholder="Ask Narad…" aria-label="Message Narad">
          <button type="submit" aria-label="Send" title="Send">↑</button>
        </form>
      </section>`;
    this.bubble = this.container.querySelector('#nc-bubble');
    this.panel = this.container.querySelector('#nc-panel');
    this.log = this.container.querySelector('#nc-log');
    this.input = this.container.querySelector('#nc-input');
    this.bubble.addEventListener('click', () => this.toggle());
    this.container.querySelector('#nc-close').addEventListener('click', () => this.hide());
    this.container.querySelector('#nc-expand').addEventListener('click', () => this.setLarge(!this.large));
    this.container.querySelector('#nc-form').addEventListener('submit', (e) => {
      e.preventDefault();
      this.send();
    });
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); this.hide(); }
    });
  }

  toggle() { this.isOpen ? this.hide() : this.show(); }

  show() {
    this.isOpen = true;
    this.panel.hidden = false;
    this.bubble.setAttribute('aria-expanded', 'true');
    this.bubble.classList.add('is-hidden');
    this.input.focus();
  }

  hide() {
    this.isOpen = false;
    this.panel.hidden = true;
    this.bubble.setAttribute('aria-expanded', 'false');
    this.bubble.classList.remove('is-hidden');
  }

  setLarge(large) {
    this.large = large;
    this.panel.classList.toggle('is-large', large);
    this.container.querySelector('#nc-expand').textContent = large ? '⤡' : '⤢';
    this.container.querySelector('#nc-expand').setAttribute('aria-label', large ? 'Shrink chat' : 'Enlarge chat');
  }

  focusInput() { if (!this.isOpen) this.show(); this.input.focus(); }

  addMessage(text, who) {
    const el = document.createElement('div');
    el.className = 'nc-msg nc-msg--' + who;
    const bub = document.createElement('div');
    bub.className = 'nc-bub';
    bub.textContent = text;
    el.appendChild(bub);
    this.log.appendChild(el);
    this.log.scrollTop = this.log.scrollHeight;
    return el;
  }

  async send() {
    const text = this.input.value.trim();
    if (!text) return;
    this.input.value = '';
    this.history.unshift(text);
    this.addMessage(text, 'you');
    const wait = this.addMessage('…', 'narad');
    try {
      const reply = await this.onCommand(text);
      wait.querySelector('.nc-bub').textContent = reply;
    } catch (err) {
      wait.querySelector('.nc-bub').textContent = 'Narad: ' + err.message;
    }
    this.log.scrollTop = this.log.scrollHeight;
  }

  destroy() { this.container.innerHTML = ''; }
}

export default NaradChat;
