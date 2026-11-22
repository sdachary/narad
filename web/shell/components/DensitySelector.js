/**
 * Density Selector — Compact / Comfortable / Spacious
 */
export class DensitySelector {
  constructor(options = {}) {
    this.onChange = options.onChange || (() => {});
    this.current = options.current || 'comfortable';
  }

  async initialize() {
    // This component renders into a host element
    return this;
  }

  render(host) {
    if (!host) return;
    
    host.innerHTML = `
      <div class="density-selector" role="group" aria-label="UI Density">
        <button class="density-btn ${this.current === 'compact' ? 'active' : ''}" 
                data-density="compact" 
                aria-pressed="${this.current === 'compact'}"
                title="Compact (⌘⌥1)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="3" width="18" height="5" rx="1"/>
            <rect x="3" y="10" width="18" height="5" rx="1"/>
            <rect x="3" y="17" width="18" height="5" rx="1"/>
          </svg>
        </button>
        <button class="density-btn ${this.current === 'comfortable' ? 'active' : ''}" 
                data-density="comfortable" 
                aria-pressed="${this.current === 'comfortable'}"
                title="Comfortable (⌘⌥2)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="4" width="18" height="7" rx="1"/>
            <rect x="3" y="13" width="18" height="7" rx="1"/>
          </svg>
        </button>
        <button class="density-btn ${this.current === 'spacious' ? 'active' : ''}" 
                data-density="spacious" 
                aria-pressed="${this.current === 'spacious'}"
                title="Spacious (⌘⌥3)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="5" width="18" height="10" rx="1"/>
          </svg>
        </button>
      </div>
    `;

    this.bindEvents(host);
  }

  bindEvents(host) {
    host.querySelectorAll('.density-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const density = btn.dataset.density;
        this.setDensity(density);
      });
    });
  }

  setDensity(density) {
    this.current = density;
    
    // Update UI
    document.querySelectorAll('.density-btn').forEach(btn => {
      const active = btn.dataset.density === density;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active);
    });
    
    this.onChange(density);
  }

  handleResize() {}

  destroy() {}
}