#!/bin/bash
# Security audit script
set -euo pipefail

echo '=== Security Sweep Started ===' 
date

# Check for world-writable files
echo '--- World-writable files ---'
find / -type f -perm -0002 -not -path '/proc/*' -not -path '/sys/*' 2>/dev/null | head -20

# Check for SUID/SGID files
echo '--- SUID/SGID files ---'
find / -type f \( -perm -4000 -o -perm -2000 \) -not -path '/proc/*' 2>/dev/null | head -20

# Check SSH config
echo '--- SSH Config ---'
sshd -T 2>/dev/null | grep -E '(permitrootlogin|passwordauthentication|pubkeyauthentication|maxauthtries)' || true

# Check open ports
echo '--- Open Ports ---'
ss -tuln | grep LISTEN

# Check failed logins
echo '--- Failed Logins (last 24h) ---'
journalctl --since='24 hours ago' -u sshd | grep -i 'failed\|invalid' | tail -10

echo '=== Security Sweep Complete ===' 
date
