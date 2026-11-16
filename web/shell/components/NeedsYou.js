/**
 * Needs-you panel (U6) — live queue of owner decisions plus step-up kill switches.
 * Destructive actions (freeze / liftfreeze / revert) require a fresh single-use nonce
 * and an explicit typed CONFIRM.
 */
import { api } from '../utils/api.js';

export class NeedsYou {
  constructor(options = {}) {
    this.container = options.container;
    this.items = [];
    this.frozen = false;
    this.stream = null;
    this.onNotice = options.onNotice || (() => {});
  }

  async initialize() {
    if (!this.container) throw new Error('Container element required');
    this.render();
    await this.refresh();
    this.stream = api.stream({
      types: ['needs_you', 'freeze'],
      onEvent: (e) => this.onEvent(e),
    });
    return this;
  }

  async refresh() {
    try {
      const [needs, freeze] = await Promise.all([
        api.get('/api/needs-you'),
        api.get('/api/freeze/status'),
      ]);
      this.items = needs.items || [];
      this.frozen = !!freeze.frozen;
      this.renderList();
      this.renderStatus();
    } catch (err) {
      this.onNotice('Needs-you load failed', err.message, 'error');
    }
  }

  onEvent(event) {
    if (event.type === 'needs_you') {
      this.items = event.payload?.items || this.items;
      this.renderList();
    } else if (event.type === 'freeze') {
      this.frozen = !!event.payload?.frozen;
      this.renderStatus();
    }
  }

  render() {
    this.container.innerHTML = `
      <div class="needsyou-card">
        <div class="needsyou-head">
          <div>
            <h3 class="card-title">Needs You</h3>
            <p class="needsyou-sub">Owner decisions · live from the daemon</p>
          </div>
          <span id="ny-status" class="ny-badge">loading</span>
        </div>
        <div class="ny-actions">
          <button class="btn btn-secondary btn-sm" data-ny-action="freeze">🧊 Freeze</button>
          <button class="btn btn-secondary btn-sm" data-ny-action="liftfreeze">☀️ Lift freeze</button>
          <button class="btn btn-secondary btn-sm" data-ny-action="revert">↩ Revert last</button>
        </div>
        <div id="ny-list" class="ny-list"><p class="muted">Loading…</p></div>
      </div>
      <div id="ny-modal" class="ny-modal hidden" role="dialog" aria-modal="true">
        <div class="ny-modal-box">
          <h4 id="ny-modal-title">Confirm action</h4>
          <p id="ny-modal-desc" class="muted"></p>
          <label class="ny-field">Type <code>CONFIRM</code> to proceed
            <input id="ny-confirm" type="text" autocomplete="off" spellcheck="false" />
          </label>
          <div id="ny-repo-fields" class="hidden">
            <input id="ny-repo" type="text" placeholder="repo (optional)" />
            <input id="ny-sha" type="text" placeholder="sha (optional)" />
          </div>
          <div class="ny-modal-actions">
            <button class="btn btn-ghost btn-sm" data-ny-cancel>Cancel</button>
            <button class="btn btn-primary btn-sm" data-ny-submit>Confirm</button>
          </div>
          <p id="ny-modal-error" class="ny-error"></p>
        </div>
      </div>
    `;
    this.list = this.container.querySelector('#ny-list');
    this.status = this.container.querySelector('#ny-status');
    this.modal = this.container.querySelector('#ny-modal');
    this.modalTitle = this.container.querySelector('#ny-modal-title');
    this.modalDesc = this.container.querySelector('#ny-modal-desc');
    this.confirmInput = this.container.querySelector('#ny-confirm');
    this.repoInput = this.container.querySelector('#ny-repo');
    this.shaInput = this.container.querySelector('#ny-sha');
    this.repoFields = this.container.querySelector('#ny-repo-fields');
    this.modalError = this.container.querySelector('#ny-modal-error');

    this.container.querySelectorAll('[data-ny-action]').forEach((btn) => {
      btn.addEventListener('click', () => this.openAction(btn.dataset.nyAction));
    });
    this.container.querySelector('[data-ny-cancel]').addEventListener('click', () => this.closeModal());
    this.container.querySelector('[data-ny-submit]').addEventListener('click', () => this.submitAction());
    this.modal.addEventListener('click', (e) => { if (e.target === this.modal) this.closeModal(); });
  }

  renderStatus() {
    this.status.textContent = this.frozen ? '🧊 FROZEN' : '☀️ active';
    this.status.className = `ny-badge ${this.frozen ? 'frozen' : 'active'}`;
  }

  renderList() {
    if (!this.items.length) {
      this.list.innerHTML = '<p class="muted">Nothing needs you right now.</p>';
      return;
    }
    this.list.innerHTML = this.items.map((it) => `
      <div class="ny-item">
        <div class="ny-item-top">
          <span class="ny-repo">${escapeHtml(it.repo || '—')}</span>
          <span class="ny-tier">${escapeHtml(it.tier || '')}</span>
        </div>
        <div class="ny-card">${escapeHtml(it.card || '')}</div>
        <div class="ny-meta">${escapeHtml(it.action || '')} ${it.sha ? `· ${escapeHtml(it.sha)}` : ''}</div>
      </div>
    `).join('');
  }

  openAction(name) {
    this.pendingAction = name;
    this.modalTitle.textContent = `Step-up: ${name}`;
    this.modalDesc.textContent = name === 'revert'
      ? 'Reverts a merged commit and pushes. Leave repo/sha blank for the latest.'
      : `Changes the global agent ${name === 'freeze' ? 'freeze' : 'freeze'} state.`;
    this.repoFields.classList.toggle('hidden', name !== 'revert');
    this.confirmInput.value = '';
    this.modalError.textContent = '';
    this.modal.classList.remove('hidden');
    this.confirmInput.focus();
  }

  closeModal() {
    this.modal.classList.add('hidden');
    this.pendingAction = null;
  }

  async submitAction() {
    if (this.confirmInput.value.trim() !== 'CONFIRM') {
      this.modalError.textContent = 'Type CONFIRM exactly.';
      return;
    }
    const submit = this.container.querySelector('[data-ny-submit]');
    submit.disabled = true;
    try {
      const nonceData = await api.nonce();
      const result = await api.action(this.pendingAction, {
        nonce: nonceData.nonce,
        confirm: 'CONFIRM',
        repo: this.repoInput.value.trim() || undefined,
        sha: this.shaInput.value.trim() || undefined,
      });
      this.onNotice(this.pendingAction, result.message || 'done', 'success');
      this.closeModal();
      await this.refresh();
    } catch (err) {
      this.modalError.textContent = err.message;
    } finally {
      submit.disabled = false;
    }
  }

  destroy() {
    this.stream?.close();
  }
}

function escapeHtml(value) {
  const div = document.createElement('div');
  div.textContent = String(value ?? '');
  return div.innerHTML;
}

export default NeedsYou;
