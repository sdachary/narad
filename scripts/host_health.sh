#!/usr/bin/env bash
set -euo pipefail

OUTPUT_PATH=${1:-/opt/narad/data/health.json}
mkdir -p "$(dirname "$OUTPUT_PATH")"

get_docker_counts() {
    local running=0
    local total=0
    local available=true

    if command -v docker &> /dev/null; then
        running=$(docker ps -q | wc -l) || available=false
        total=$(docker ps -aq | wc -l) || available=false
    else
        available=false
    fi

    echo "$running" "$total" "$available"
}

get_memory_info() {
    local mem_total_kb=$(grep MemTotal /proc/meminfo | awk '{print $2}')
    local mem_available_kb=$(grep MemAvailable /proc/meminfo | awk '{print $2}')
    local mem_total_mb=$((mem_total_kb / 1024))
    local mem_available_mb=$((mem_available_kb / 1024))
    local mem_used_pct=$(awk -v total="$mem_total_kb" -v avail="$mem_available_kb" 'BEGIN { printf "%.1f", (1 - avail / total) * 100 }')

    echo "$mem_total_mb" "$mem_available_mb" "$mem_used_pct"
}

get_disk_info() {
    local disk_info=($(df -Pk / | tail -n 1))
    local disk_total_mb=$((disk_info[1] / 1024))
    local disk_available_mb=$((disk_info[3] / 1024))
    local disk_used_pct=$(awk -v used="${disk_info[2]}" -v avail="${disk_info[3]}" 'BEGIN { printf "%.1f", used * 100 / (used + avail) }')

    echo "$disk_total_mb" "$disk_available_mb" "$disk_used_pct"
}

get_load_avg() {
    local load_avg=($(cat /proc/loadavg))
    local load_1m=${load_avg[0]}
    local load_5m=${load_avg[1]}
    local load_15m=${load_avg[2]}

    echo "$load_1m" "$load_5m" "$load_15m"
}

ts=$(date +%s)
host=$(hostname)
read running total available <<< $(get_docker_counts)
read mem_total_mb mem_available_mb mem_used_pct <<< $(get_memory_info)
read disk_total_mb disk_available_mb disk_used_pct <<< $(get_disk_info)
read load_1m load_5m load_15m <<< $(get_load_avg)

json=$(cat <<EOF
{
    "ts": $ts,
    "host": "$host",
    "containers": {
        "running": $running,
        "total": $total,
        "available": $available
    },
    "memory": {
        "total_mb": $mem_total_mb,
        "available_mb": $mem_available_mb,
        "used_pct": $mem_used_pct
    },
    "disk": {
        "total_mb": $disk_total_mb,
        "available_mb": $disk_available_mb,
        "used_pct": $disk_used_pct
    },
    "load": {
        "1m": $load_1m,
        "5m": $load_5m,
        "15m": $load_15m
    }
}
EOF
)

echo "$json" > "${OUTPUT_PATH}.tmp"
mv "${OUTPUT_PATH}.tmp" "$OUTPUT_PATH"
