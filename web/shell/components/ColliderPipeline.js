/**
 * Collider Pipeline — Station Row
 * Real-time station throughput visualization
 */
export class ColliderPipeline {
  constructor(options = {}) {
    this.container = options.container;
    this.stations = [
      { id: 'poll', label: 'POLL', count: 0, throughput: 0, throughputPct: 0, avgLatency: 0, errorRate: 0, queueDepth: 0, status: 'healthy' },
      { id: 'pick', label: 'PICK', count: 0, throughput: 0, throughputPct: 0, avgLatency: 0, errorRate: 0, queueDepth: 0, status: 'healthy' },
      { id: 'execute', label: 'EXECUTE', count: 0, throughput: 0, throughputPct: 0, avgLatency: 0, errorRate: 0, queueDepth: 0, status: 'healthy' },
      { id: 'verify', label: 'VERIFY', count: 0, throughput: 0, throughputPct: 0, avgLatency: 0, errorRate: 0, queueDepth: 0, status: 'healthy' },
      { id: 'approve', label: 'APPROVE', count: 0, throughput: 0, throughputPct: 0, avgLatency: 0, errorRate: 0, queueDepth: 0, status: 'healthy' },
      { id: 'push', label: 'PUSH', count: 0, throughput: 0, throughputPct: 0, avgLatency: 0, errorRate: 0, queueDepth: 0, status: 'healthy' }
    ];
    this.maxThroughput = 50; // items/sec baseline
  }

  async initialize() {
    if (!this.container) throw new Error('Container required');
    this.render();
    this.startDataPolling();
    return this;
  }

  render() {
    this.container.innerHTML = `
      <div class="pipeline-stations" role="list" aria-label="Pipeline stations">
        ${this.stations.map(s => `
          <article class="pipeline-station status-${s.status}" data-station="${s.id}" role="listitem">
            <div class="station-header">
              <span class="station-label">${s.label}</span>
              <span class="station-count" data-count="${s.count}">[${s.count}]</span>
            </div>
            <div class="station-bar-wrapper">
              <div class="station-bar-track">
                <div class="station-bar-fill" style="width: ${s.throughputPct}%;" data-throughput="${s.throughput}"></div>
              </div>
            </div>
            <div class="station-rate" data-rate="${s.throughput}">${s.throughput}/s</div>
            <div class="station-percent">${Math.round(s.throughputPct)}%</div>
          </article>
        `).join('')}
      </div>
    `;
  }

  async startDataPolling() {
    await this.refresh();
    setInterval(() => this.refresh(), 10000);
  }

  async refresh() {
    try {
      const res = await fetch('/api/collider/state');
      const state = await res.json();
      this.updateFromState(state);
    } catch (e) {
      console.warn('[ColliderPipeline] Refresh failed:', e);
    }
  }

  updateFromState(state) {
    const runs = state.runs || [];
    const stationCounts = state.station_counts || [0, 0, 0, 0, 0, 0];
    const totals = state.totals || { pushed: 0, failed: 0 };

    // Update station counts from state
    this.stations.forEach((station, i) => {
      station.count = stationCounts[i] || 0;
    });

    // Calculate throughput from recent runs
    const recentRuns = runs.slice(0, 10);
    const now = Date.now();
    const windowMs = 5 * 60 * 1000; // 5 minutes
    
    const recentCompleted = recentRuns.filter(r => 
      r.finished_at && (now - new Date(r.finished_at).getTime()) < windowMs
    );

    const throughput = recentCompleted.length / (windowMs / 1000); // per second
    
    // Distribute throughput across stations (simplified)
    this.stations.forEach((station, i) => {
      const stationThroughput = throughput / this.stations.length;
      station.throughput = stationThroughput.toFixed(1);
      station.throughputPct = Math.min(100, (stationThroughput / this.maxThroughput) * 100);
      station.avgLatency = 0; // Would need more data
      station.errorRate = 0;
      station.queueDepth = station.count;
      
      // Determine status
      if (station.queueDepth > 20) station.status = 'critical';
      else if (station.queueDepth > 10) station.status = 'degraded';
      else station.status = 'healthy';
    });

    this.renderStations();
  }

  renderStations() {
    const container = this.container.querySelector('.pipeline-stations');
    if (!container) return;

    container.innerHTML = this.stations.map(s => `
      <article class="pipeline-station status-${s.status}" data-station="${s.id}" role="listitem">
        <div class="station-header">
          <span class="station-label">${s.label}</span>
          <span class="station-count" data-count="${s.count}">[${s.count}]</span>
        </div>
        <div class="station-bar-wrapper">
          <div class="station-bar-track">
            <div class="station-bar-fill" style="width: ${s.throughputPct}%;" data-throughput="${s.throughput}"></div>
          </div>
        </div>
        <div class="station-rate" data-rate="${s.throughput}">${s.throughput}/s</div>
        <div class="station-percent">${Math.round(s.throughputPct)}%</div>
      </article>
    `).join('');
  }

  handleResize() {
    // Responsive handling
  }

  destroy() {
    // Cleanup
  }
}