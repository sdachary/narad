/**
 * Incident View — War Room
 * Full-screen incident management
 */
export class IncidentView {
  constructor(options = {}) {
    this.overlay = options.overlay;
    this.container = options.container;
    this.headerContainer = options.headerContainer;
    this.timelineContainer = options.timelineContainer;
    this.contextContainer = options.contextContainer;
    this.footerContainer = options.footerContainer;
    this.onClose = options.onClose || (() => {});
    this.currentIncident = null;
  }

  async initialize() {
    this.bindEvents();
    return this;
  }

  bindEvents() {
    // Close on overlay click
    this.overlay?.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.onClose();
    });

    // Escape key handled by ShellApp
  }

  open(incidentId) {
    this.currentIncident = incidentId;
    this.overlay?.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    this.loadIncident(incidentId);
  }

  close() {
    this.currentIncident = null;
    this.overlay?.classList.add('hidden');
    document.body.style.overflow = '';
  }

  async loadIncident(incidentId) {
    // For now, render mock data
    this.renderHeader(incidentId);
    this.renderTimeline(incidentId);
    this.renderContext(incidentId);
    this.renderFooter(incidentId);
  }

  renderHeader(incidentId) {
    if (!this.headerContainer) return;
    this.headerContainer.innerHTML = `
      <div class="incident-header">
        <div class="incident-id">
          <span class="incident-severity critical">CRITICAL</span>
          <span class="incident-number">#${incidentId}</span>
        </div>
        <h2 class="incident-title">Database connection pool exhausted</h2>
        <div class="incident-status">
          <span class="badge badge-critical">Investigating</span>
          <span class="incident-time">Started 15m ago</span>
        </div>
      </div>
    `;
  }

  renderTimeline(incidentId) {
    if (!this.timelineContainer) return;
    this.timelineContainer.innerHTML = `
      <div class="timeline">
        <div class="timeline-event">
          <div class="timeline-marker"></div>
          <div class="timeline-content">
            <div class="timeline-header">
              <span class="timeline-time">10:35:12</span>
              <span class="timeline-actor">@alex</span>
              <span class="timeline-action">Acknowledged incident</span>
            </div>
          </div>
        </div>
        <div class="timeline-event">
          <div class="timeline-marker"></div>
          <div class="timeline-content">
            <div class="timeline-header">
              <span class="timeline-time">10:32:45</span>
              <span class="timeline-actor">system</span>
              <span class="timeline-action">Alert fired: connection pool 98% utilized</span>
            </div>
            <div class="timeline-details">Pool size: 100, Active: 98, Waiting: 23</div>
          </div>
        </div>
        <div class="timeline-event">
          <div class="timeline-marker"></div>
          <div class="timeline-content">
            <div class="timeline-header">
              <span class="timeline-time">10:30:00</span>
              <span class="timeline-actor">deploy bot</span>
              <span class="timeline-action">Deployed v2.4.1 to production</span>
            </div>
            <div class="timeline-details">Migration included connection pool size increase</div>
          </div>
        </div>
      </div>
    `;
  }

  renderContext(incidentId) {
    if (!this.contextContainer) return;
    this.contextContainer.innerHTML = `
      <div class="incident-context">
        <section class="context-section">
          <h4>Affected Services</h4>
          <ul class="service-list">
            <li><span class="status-dot critical"></span> postgres-primary</li>
            <li><span class="status-dot degraded"></span> api-gateway</li>
            <li><span class="status-dot healthy"></span> redis-cache</li>
          </ul>
        </section>
        
        <section class="context-section">
          <h4>Runbook</h4>
          <div class="runbook-link">
            <a href="#" target="_blank" class="btn btn-secondary btn-sm">View Runbook: DB Connection Pool Exhaustion</a>
          </div>
        </section>
        
        <section class="context-section">
          <h4>Similar Incidents</h4>
          <ul class="similar-incidents">
            <li>#INC-2024-0142 — Connection pool exhaustion (resolved)</li>
            <li>#INC-2024-0098 — Slow query causing pool backup (resolved)</li>
          </ul>
        </section>
        
        <section class="context-section">
          <h4>Actions</h4>
          <div class="context-actions">
            <button class="btn btn-primary btn-sm" data-action="scale-db">Scale DB Read Replicas</button>
            <button class="btn btn-secondary btn-sm" data-action="kill-connections">Kill Long-Running Queries</button>
            <button class="btn btn-ghost btn-sm" data-action="increase-pool">Increase Pool Size</button>
          </div>
        </section>
      </div>
    `;
  }

  renderFooter(incidentId) {
    if (!this.footerContainer) return;
    this.footerContainer.innerHTML = `
      <div class="incident-footer">
        <div class="footer-progress">
          <div class="progress-steps">
            <div class="step active" data-step="acknowledge">
              <span class="step-icon">✓</span>
              <span class="step-label">Acknowledge</span>
            </div>
            <div class="step active" data-step="investigate">
              <span class="step-icon">🔍</span>
              <span class="step-label">Investigate</span>
            </div>
            <div class="step" data-step="mitigate">
              <span class="step-icon">⚡</span>
              <span class="step-label">Mitigate</span>
            </div>
            <div class="step" data-step="resolve">
              <span class="step-icon">✓</span>
              <span class="step-label">Resolve</span>
            </div>
            <div class="step" data-step="postmortem">
              <span class="step-icon">📝</span>
              <span class="step-label">Postmortem</span>
            </div>
          </div>
        </div>
        <div class="footer-actions">
          <button class="btn btn-primary" data-action="mitigate">Start Mitigation</button>
          <button class="btn btn-secondary" data-action="escalate">Escalate</button>
          <button class="btn btn-ghost" data-action="resolve">Mark Resolved</button>
        </div>
      </div>
    `;
  }

  handleResize() {
    // Responsive handling
  }

  destroy() {
    // Cleanup
  }
}