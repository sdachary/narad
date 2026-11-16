/**
 * Command Input - Terminal-style command input with history navigation and tab completion
 */

export class CommandInput {
  constructor(options = {}) {
    this.container = options.container;
    this.onSubmit = options.onSubmit || (() => {});
    this.onHistoryNavigate = options.onHistoryNavigate || (() => {});
    this.getHistory = options.getHistory || (() => []);
    
    this.history = [];
    this.historyIndex = -1;
    this.currentInput = '';
    this.completions = [];
    this.completionIndex = -1;
    this.showCompletions = false;
    
    this.initialize();
  }

  async initialize() {
    this.render();
    this.setupEventListeners();
    
    return this;
  }

  render() {
    this.container.innerHTML = `
      <div class="command-input flex items-center gap-3 px-4 py-3 bg-[var(--bg-secondary)] border-t border-[var(--border-primary)]">
        <span class="prompt text-[var(--accent-primary)] font-mono text-sm select-none">narad@oradev:~$</span>
        <div class="flex-1 relative">
          <input 
            type="text" 
            id="command-input" 
            class="cmd-input w-full bg-transparent border-none outline-none text-[var(--fg)] font-mono text-sm caret-[var(--accent-primary)]" 
            placeholder="Enter command..." 
            autocomplete="off"
            spellcheck="false"
          />
          <div id="completions" class="completions absolute bottom-full left-0 right-0 mb-1 bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-lg shadow-lg hidden z-10 max-h-60 overflow-y-auto"></div>
        </div>
        <button id="send-cmd" class="btn btn-primary btn-sm px-4 py-2 ml-2" title="Send (Enter)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M22 2L11 13"/>
            <path d="M22 2l-7 20-4-9-9-4 20 20-4-9-9-4 20"/>
          </svg>
        </button>
      </div>
    `;

    this.input = this.container.querySelector('#command-input');
    this.completionsEl = this.container.querySelector('#completions');
    this.setupEventListeners();
  }

  setupEventListeners() {
    this.input.addEventListener('keydown', (e) => this.handleKeydown(e));
    this.input.addEventListener('input', () => this.updateCompletions());
    this.input.addEventListener('focus', () => this.updateCompletions());
    this.input.addEventListener('blur', () => setTimeout(() => this.hideCompletions(), 150));
    
    this.container.querySelector('#send-cmd').addEventListener('click', () => this.submit());
  }

  handleKeydown(e) {
    switch (e.key) {
      case 'Enter':
        if (!e.shiftKey) {
          e.preventDefault();
          this.submit();
        }
        break;
      case 'ArrowUp':
        e.preventDefault();
        this.navigateHistory(-1);
        break;
      case 'ArrowDown':
        e.preventDefault();
        this.navigateHistory(1);
        break;
      case 'Tab':
        e.preventDefault();
        this.acceptCompletion();
        break;
      case 'Escape':
        this.hideCompletions();
        break;
    }
  }

  submit() {
    const command = this.input.value.trim();
    if (!command) return;
    
    this.addToHistory(command);
    this.onSubmit(command);
    this.input.value = '';
    this.hideCompletions();
  }

  addToHistory(command) {
    if (!command || this.history[this.history.length - 1] === command) return;
    this.history.push(command);
    if (this.history.length > 100) this.history.shift();
    this.historyIndex = this.history.length;
    localStorage.setItem('narad-command-history', JSON.stringify(this.history));
  }

  navigateHistory(direction) {
    if (this.history.length === 0) return;
    
    if (direction === -1) { // Up
      if (this.historyIndex < this.history.length - 1) {
        this.historyIndex++;
        this.input.value = this.history[this.history.length - 1 - this.historyIndex];
      }
    } else { // Down
      if (this.historyIndex > 0) {
        this.historyIndex--;
        this.input.value = this.historyIndex >= 0 ? this.history[this.history.length - 1 - this.historyIndex] : '';
      } else {
        this.historyIndex = -1;
        this.input.value = this.currentInput;
      }
    }
  }

  updateCompletions() {
    const value = this.input.value.trim();
    if (!value) {
      this.hideCompletions();
      return;
    }

    // Simple completion suggestions based on common commands
    const commands = [
      'help', 'status', 'nodes', 'positions', 'trades', 'logs',
      'deploy', 'freeze', 'liftfreeze', 'revert', 'nodes',
      'logs', 'metrics', 'config', 'health', 'deploy',
      'clear', 'exit', 'history'
    ];

    const matches = commands.filter(cmd => cmd.startsWith(value.toLowerCase()));
    
    if (matches.length === 0) {
      this.hideCompletions();
      return;
    }

    this.showCompletions(matches);
  }

  showCompletions(matches) {
    this.completionsEl.innerHTML = matches.map((match, i) => `
      <div class="completion-item px-3 py-2 text-sm mono text-white/90 hover:bg-[var(--accent-primary)] hover:text-[var(--bg)] cursor-pointer" 
           data-completion="${match}" 
           data-index="${this.completions.indexOf(match)}">
        <span class="text-[var(--accent-primary)]">${match}</span>
      </div>
    `).join('');
    this.completionsEl.classList.remove('hidden');
  }

  hideCompletions() {
    this.completionsEl.classList.add('hidden');
  }

  acceptCompletion() {
    if (this.completionIndex >= 0 && this.completions[this.completionIndex]) {
      this.input.value = this.completions[this.completionIndex];
      this.hideCompletions();
      this.input.focus();
    }
  }

  navigateCompletions(direction) {
    const items = this.completionsEl.querySelectorAll('.completion-item');
    if (items.length === 0) return;
    
    this.completionIndex = Math.max(0, Math.min(this.completionIndex + direction, this.completions.length - 1));
    items.forEach((item, i) => {
      item.classList.toggle('bg-[var(--accent-primary)]', i === this.completionIndex);
      item.classList.toggle('text-[var(--bg)]', i === this.completionIndex);
    });
  }

  hideCompletions() {
    this.completionsEl.classList.add('hidden');
    this.completionIndex = -1;
  }

  submit() {
    const command = this.input.value.trim();
    if (!command) return;
    
    this.addToHistory(command);
    this.onSubmit(command);
    this.input.value = '';
    this.hideCompletions();
  }

  addToHistory(command) {
    if (!command || this.history[this.history.length - 1] === command) return;
    this.history.push(command);
    if (this.history.length > 100) this.history.shift();
    this.historyIndex = this.history.length;
    localStorage.setItem('narad-command-history', JSON.stringify(this.history));
  }

  loadHistory() {
    const saved = localStorage.getItem('narad-command-history');
    if (saved) {
      try {
        this.history = JSON.parse(saved);
      } catch (e) {
        this.history = [];
      }
    }
  }

  initialize() {
    this.loadHistory();
    this.input.focus();
  }
}

export default CommandInput;