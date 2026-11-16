/**
 * Chat Interface - Terminal-style chat interface with command history and SSE streaming
 */

export class ChatInterface {
  constructor(options = {}) {
    this.container = options.container;
    this.onCommand = options.onCommand || (() => {});
    this.onHistorySelect = options.onHistorySelect || (() => {});
    
    this.messages = [];
    this.history = [];
    this.historyIndex = -1;
    this.streamingMessage = null;
    this.isStreaming = false;
    
    this.initialize();
  }

  async initialize() {
    this.render();
    this.setupEventListeners();
    this.loadHistory();
    
    return this;
  }

  render() {
    this.container.innerHTML = `
      <div class="chat-interface flex flex-col h-full bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-xl overflow-hidden">
        <!-- Header -->
        <div class="flex items-center justify-between p-4 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)]">
          <div class="flex items-center gap-3">
            <div class="w-8 h-8 rounded-xl bg-gradient-to-br from-[var(--accent-primary)] to-[var(--info)] flex items-center justify-center">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#020202" stroke-width="2.5">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
              </svg>
            </div>
            <div>
              <p class="font-semibold text-sm">Chat</p>
              <p class="text-xs text-white/40 mono">SSE Streaming</p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <button id="clear-chat" class="px-3 py-1.5 text-xs mono bg-white/5 border border-white/10 rounded-lg hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-colors" title="Clear chat">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6"></polyline>
                <path d="M19 6v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8"></path>
                <path d="M3 6h18"></path>
              </svg>
            </button>
            <button id="toggle-stream" class="px-3 py-1.5 text-xs mono bg-white/5 border border-white/10 rounded-lg hover:border-[#00ffc8] hover:text-[#00ffc8] transition-colors" title="Toggle streaming">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
              </svg>
            </button>
          </div>
        </div>

        <!-- Messages Area -->
        <div id="messages-container" class="flex-1 overflow-y-auto p-4 space-y-3" role="log" aria-live="polite" aria-label="Chat messages">
          <!-- Messages will be inserted here -->
        </div>

        <!-- Streaming Indicator -->
        <div id="streaming-indicator" class="hidden px-4 py-2 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)]">
          <div class="flex items-center gap-2 text-sm mono text-white/60">
            <span class="w-2 h-2 rounded-full bg-[var(--accent-primary)] animate-pulse"></span>
            <span>Streaming response...</span>
            <button id="stop-stream" class="ml-auto px-2 py-1 text-xs mono text-white/60 hover:text-white" title="Stop streaming">Stop</button>
          </div>
        </div>

        <!-- Input Area -->
        <div class="p-4 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)]">
          <div class="flex items-center gap-3">
            <span class="text-[#00ffc8] font-mono text-sm select-none">narad@oradev:~$</span>
            <div class="flex-1 relative">
              <input 
                type="text" 
                id="chat-input" 
                class="w-full bg-transparent border-none outline-none text-white/90 placeholder-white/40 text-sm mono px-0 py-2" 
                placeholder="Type a command or ask a question..."
                autocomplete="off"
                spellcheck="false"
              />
            </div>
            <button id="send-btn" class="px-4 py-2 text-xs mono bg-[var(--accent-primary)] text-[var(--bg)] font-medium rounded-lg hover:opacity-90 transition-opacity" title="Send (Enter)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <path d="M22 2L11 13"/>
                <path d="M22 2l-7 20-4-9-9-4 20 20-4-9-9-4 20"/>
              </svg>
            </button>
          </div>
        </div>
      </div>
    `;

    // Cache DOM elements
    this.messagesContainer = this.container.querySelector('#messages-container');
    this.streamingIndicator = this.container.querySelector('#streaming-indicator');
    this.input = this.container.querySelector('#chat-input');
    this.sendBtn = this.container.querySelector('#send-btn');
    this.clearBtn = this.container.querySelector('#clear-chat');
    this.toggleStreamBtn = this.container.querySelector('#toggle-stream');
    this.stopStreamBtn = this.container.querySelector('#stop-stream');

    this.setupEventListeners();
  }

  setupEventListeners() {
    // Send message on Enter
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.navigateHistory(-1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.navigateHistory(1);
      }
    });

    // Send button
    this.sendBtn.addEventListener('click', () => this.sendMessage());

    // Clear chat
    this.clearBtn.addEventListener('click', () => this.clearMessages());

    // Toggle stream
    this.toggleStreamBtn.addEventListener('click', () => this.toggleStream());

    // Stop stream
    this.stopStreamBtn.addEventListener('click', () => this.stopStream());

    // Focus input on click
    this.container.addEventListener('click', (e) => {
      if (e.target === this.container || e.target.classList.contains('chat-interface')) {
        this.input.focus();
      }
    });
  }

  async sendMessage() {
    const text = this.input.value.trim();
    if (!text) return;

    // Add user message
    this.addMessage({
      type: 'user',
      content: text,
      timestamp: Date.now()
    });

    // Add to history
    this.history.unshift(this.input.value);
    this.historyIndex = -1;
    this.input.value = '';

    // Emit command event
    this.onCommand(this.input.value);

    // Simulate streaming response (replace with actual SSE in production)
    this.simulateStreamingResponse();
  }

  async simulateStreamingResponse() {
    this.isStreaming = true;
    this.streamingIndicator.classList.remove('hidden');
    
    const responses = [
      "Analyzing your request...",
      "Fetching relevant data from the knowledge base...",
      "Processing through the orchestrator...",
      "Generating response...",
      "Here's what I found:\n\nBased on your query, here's the relevant information:\n\n1. The system is running normally\n2. All 26 nodes are healthy\n3. No alerts in the last 24 hours\n4. Throughput: 1.2k msg/s\n\nIs there anything specific you'd like me to investigate further?"
    ];

    this.streamingMessage = {
      id: Date.now(),
      type: 'assistant',
      content: '',
      timestamp: Date.now(),
      streaming: true
    };
    this.renderMessage(this.streamingMessage);

    for (const chunk of responses) {
      if (!this.isStreaming) break;
      this.streamingMessage.content += chunk + '\n\n';
      this.updateMessage(this.streamingMessage);
      await new Promise(r => setTimeout(r, 800 + Math.random() * 400));
    }

    this.streamingMessage.streaming = false;
    this.streamingIndicator.classList.add('hidden');
    this.messages.push(this.streamingMessage);
    this.streamingMessage = null;
  }

  stopStream() {
    this.isStreaming = false;
    this.streamingIndicator.classList.add('hidden');
    if (this.streamingMessage) {
      this.streamingMessage.streaming = false;
      this.messages.push(this.streamingMessage);
      this.streamingMessage = null;
    }
  }

  toggleStream() {
    // Toggle streaming mode
  }

  stopStream() {
    this.isStreaming = false;
    this.streamingIndicator.classList.add('hidden');
  }

  addMessage(message) {
    this.messages.push(message);
    this.renderMessage(message);
    this.scrollToBottom();
  }

  updateMessage(message) {
    const el = document.querySelector(`[data-message-id="${message.id}"]`);
    if (el) {
      el.querySelector('.message-content').innerHTML = this.escapeHtml(message.content);
    }
  }

  renderMessage(message) {
    const div = document.createElement('div');
    div.className = `message message-${message.type} animate-in`;
    div.dataset.messageId = message.id;
    div.innerHTML = `
      <div class="flex items-start gap-3">
        <div class="w-8 h-8 rounded-xl flex items-center justify-center ${message.type === 'user' ? 'bg-gradient-to-br from-[#00ffc8] to-[#00d4ff]' : message.type === 'assistant' ? 'bg-gradient-to-br from-[#00d4ff] to-[#00ffc8]' : 'bg-white/5'}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${message.type === 'user' ? '#020202' : 'currentColor'}" stroke-width="2.5" class="w-5 h-5">
            ${message.type === 'user' ? '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>' : '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'}
          </svg>
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-xs mono font-medium ${message.type === 'user' ? 'text-[#00ffc8]' : 'text-[#00d4ff]'}">${message.type === 'user' ? 'You' : 'Narad'}</span>
            <span class="text-xs text-white/40 mono">${new Date(message.timestamp).toLocaleTimeString()}</span>
          </div>
          <div class="message-content whitespace-pre-wrap text-sm text-white/90 leading-relaxed">${this.escapeHtml(message.content)}</div>
        </div>
      </div>
    `;
    this.messagesContainer.appendChild(this.createElementFromHTML(html));
    this.scrollToBottom();
  }

  createElementFromHTML(html) {
    const div = document.createElement('div');
    div.innerHTML = html.trim();
    return div.firstElementChild;
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  loadHistory() {
    // Load from localStorage
    const saved = localStorage.getItem('narad-chat-history');
    if (saved) {
      try {
        this.history = JSON.parse(saved);
        this.history.forEach(msg => this.renderMessage(msg));
      } catch (e) {
        console.warn('Failed to load chat history:', e);
      }
    }
  }

  saveHistory() {
    localStorage.setItem('narad-chat-history', JSON.stringify(this.history.slice(-100)));
  }

  clearMessages() {
    this.messages = [];
    this.messagesContainer.innerHTML = '';
    localStorage.removeItem('narad-chat-history');
  }

  navigateHistory(direction) {
    if (this.history.length === 0) return;
    
    if (direction === -1) { // Up
      this.historyIndex = Math.min(this.historyIndex + 1, this.history.length - 1);
    } else {
      this.historyIndex = Math.max(this.historyIndex - 1, -1);
    }
    
    if (this.historyIndex >= 0) {
      this.input.value = this.history[this.historyIndex];
    } else {
      this.input.value = '';
    }
  }

  scrollToBottom() {
    this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  destroy() {
    this.container.innerHTML = '';
  }
}

export default ChatInterface;