#!/bin/bash
# Tailscale health check with 7-day log retention via systemd journal
# Logs to systemd journal (7-day retention configured via systemd)
set -euo pipefail

LOG_TAG='narad-tailscale'

log() {
    logger -t "$LOG_TAG" "$*"
}

main() {
    log 'Starting Tailscale health check'
    
    # Check if tailscale is running
    if ! systemctl is-active --quiet tailscaled; then
        log 'ERROR: tailscaled service is not running'
        return 1
    fi
    
    # Check tailscale status
    if ! tailscale status --json > /tmp/tailscale-status.json 2>/dev/null; then
        log 'ERROR: Failed to get tailscale status'
        return 1
    fi
    
    # Parse peer count and connectivity
    peer_count=$(jq '.Peer | length' /tmp/tailscale-status.json 2>/dev/null || echo 0)
    online_peers=$(jq '[.Peer[] | select(.Online==true)] | length' /tmp/tailscale-status.json 2>/dev/null || echo 0)
    
    log "Tailscale healthy: $online_peers/$peer_count peers online"
    
    # Check forDERP relay usage (indicates connectivity issues)
    derp_peers=$(jq '[.Peer[] | select(.Relay!=null)] | length' /tmp/tailscale-status.json 2>/dev/null || echo 0)
    if [ "$derp_peers" -gt 0 ]; then
        log "WARNING: $derp_peers peers using DERP relay"
    fi
    
    log 'Tailscale health check complete'
    return 0
}

main "$@"
