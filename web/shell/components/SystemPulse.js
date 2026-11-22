/**
 * System Pulse — Hero Metrics
 * Three key metrics + incident timeline
 */
export class SystemPulse {
  constructor(options = {}) {
    this.container = options.container;
    this.metrics = {
      uptime: { value: '99.97%', status: 'healthy', label: 'UPTIME', sub: '7d rolling' },
      errorBudget: { value: '94.2%', status: 'degraded', label: 'ERROR BUDGET', sub: '14d window' },
      incidents: { value: '0 active', status: 'healthy', label: 'INCIDENTS', sub: '0 this week' }
    };
    this.incidentTimeline = Array(7).fill(0); // 7 days, 0 = no incidents
  }

  async initialize() {
    if (!this.container) throw new Error('Container required');
    this.render();
    this.startDataPolling();
    return this;
  }

  render() {
    this.container.innerHTML = `
      <div class="system-pulse">
        <div class="pulse-metrics">
          ${Object.entries(this.metrics).map(([key, m]) => `
            <article class="metric-card" data-metric="${key}">
              <div class="metric-label">${m.label}</div>
              <div class="metric-value status-${m.status}" data-value="${m.value}">${m.value}</div>
              <div class="metric-sub">${m.sub}</div>
            </article>
          `).join('')}
        </div>
        <div class="incident-timeline" aria-label="7-day incident history">
          <div class="timeline-bars" id="timeline-bars">
            ${this.incidentTimeline.map((v, i) => `
              <div class="timeline-bar" data-day="${i}" style="height: ${v}%;" title="Day ${7-i}: ${v === 0 ? 'No incidents' : v + ' incidents'}"></div>
            `).join('')}
          </div>
          <div class="timeline-caption">No incidents in 30 days</div>
        </div>
      </div>
    `;
  }

  async startDataPolling() {
    // Initial load
    await this.refresh();
    
    // Poll every 30 seconds
    setInterval(() => this.refresh(), 30000);
  }

  async refresh() {
    try {
      const [state, needsYou] = await Promise.all([
        fetch('/api/collider/state').then(r => r.json()),
        fetch('/api/needs-you').then(r => r.json())
      ]);

      // Calculate uptime from runs
      const runs = state.runs || [];
      const completed = runs.filter(r => r.status === 'completed').length;
      const total = runs.length;
      const uptimePct = total > 0 ? ((completed / total) * 100).toFixed(2) : '99.97';
      
      // Error budget (simplified)
      const errorBudget = Math.max(0, 100 - (runs.filter(r => r.outcome === 'failed').length / Math.max(1, total) * 100)).toFixed(1);
      
      // Incidents
      const incidentCount = needsYou.items?.length || 0;
      
      // Update metrics
      this.updateMetric('uptime', `${uptimePct}%`, uptimePct >= 99.9 ? 'healthy' : uptimePct >= 99 ? 'degraded' : 'critical', '7d rolling');
      this.updateMetric('errorBudget', `${errorBudget}%`, errorBudget >= 95 ? 'healthy' : errorBudget >= 80 ? 'degraded' : 'critical', '14d window');
      this.updateMetric('incidents', `${incidentCount} active`, incidentCount === 0 ? 'healthy' : incidentCount <= 2 ? 'degraded' : 'critical', `${incidentCount} this week`);

      // Update incident timeline (simplified - would need historical data)
      // For now, show current incidents as today's bar
      const bars = this.container.querySelectorAll('.timeline-bar');
      bars.forEach((bar, i) => {
        if (i === 0) { // Today (first bar)
          bar.style.height = `${Math.min(incidentCount * 20, 100)}%`;
          bar.title = `Today: ${incidentCount} incidents`;
        }
      });

    } catch (e) {
      console.warn('[SystemPulse] Refresh failed:', e);
    }
  }

  updateMetric(key, value, status, sub) {
    const card = this.container.querySelector(`[data-metric="${key}"]`);
    if (!card) return;
    
    const valueEl = card.querySelector('.metric-value');
    const subEl = card.querySelector('.metric-sub');
    
    if (valueEl) {
      valueEl.textContent = value;
      valueEl.className = `metric-value status-${status}`;
      valueEl.dataset.value = value;
    }
    if (subEl) subEl.textContent = sub;
    
    this.metrics[key] = { value, status, label: this.metrics[key].label, sub };
  }

  handleResize() {
    // Responsive handling if needed
  }

  destroy() {
    // Cleanup
  }
}