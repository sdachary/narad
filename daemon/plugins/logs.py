"""
Log Error Rate Monitoring Plugin for Narad.
Monitors system logs, application logs for error patterns.
"""
import asyncio
import re
import subprocess
from typing import List, Dict, Any, Optional
from datetime import datetime, timedelta
from collections import defaultdict
from .base import BasePlugin, CheckResult, RunContext, CheckStatus


class LogsPlugin(BasePlugin):
    """Log error rate monitoring from journald and log files."""
    
    name = "logs"
    version = "1.0.0"
    poll_interval = 60
    
    def __init__(self, config: Dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.sources = config.get("sources", [
            {"type": "journal", "units": ["docker", "kubelet", "nginx"]},
            {"type": "file", "paths": ["/var/log/nginx/error.log", "/var/log/app/*.log"]},
        ])
        self.patterns = config.get("patterns", [
            "ERROR",
            "FATAL",
            "CRITICAL",
            "Exception",
            "Traceback",
            "Failed",
            "Error",
            "timeout",
            "connection refused",
            "connection reset",
        ])
        self.poll_interval = config.get("poll_interval", 60)
        self.error_threshold = config.get("error_threshold_per_min", 10)
        
        # Track error counts per source
        self._error_counts = defaultdict(int)
        self._last_check = {}
    
    async def check(self, context: RunContext) -> List[CheckResult]:
        """Check all configured log sources for errors."""
        results = []
        total_errors = 0
        
        for source in self.sources:
            source_type = source.get("type")
            
            if source_type == "journal":
                results.extend(await self._check_journal(source, context))
            elif source_type == "file":
                results.extend(await self._check_log_files(source, context))
        
        # Check overall error rate
        if total_errors > 0:
            self._error_counts["total"] += total_errors
            
            # Check error rate
            if total_errors >= self.error_threshold:
                results.append(CheckResult(
                    plugin=self.name,
                    check="error_rate",
                    status=CheckStatus.ERROR,
                    message=f"High error rate: {total_errors} errors in last minute",
                    details={
                        "errors_per_minute": total_errors,
                        "threshold": self.error_threshold,
                    },
                    run_id=context.run_id,
                ))
            elif total_errors >= self.error_threshold / 2:
                results.append(CheckResult(
                    plugin=self.name,
                    check="error_rate",
                    status=CheckStatus.WARNING,
                    message=f"Elevated error rate: {total_errors} errors in last minute",
                    details={
                        "errors_per_minute": total_errors,
                        "threshold": self.error_threshold,
                    },
                    run_id=context.run_id,
                ))
        
        return results
    
    async def _check_journal(self, source: Dict, context: RunContext) -> List[CheckResult]:
        """Check systemd journal for errors."""
        results = []
        units = source.get("units", ["docker", "kubelet", "nginx"])
        since = self._last_check.get("journal", datetime.utcnow() - timedelta(minutes=1))
        
        for unit in units:
            try:
                # Use journalctl to get recent logs
                since_str = since.strftime("%Y-%m-%d %H:%M:%S")
                cmd = [
                    "journalctl", "-u", unit,
                    "--since", since.strftime("%Y-%m-%d %H:%M:%S"),
                    "--no-pager", "-o", "cat"
                ]
                
                proc = await asyncio.create_subprocess_exec(
                    *cmd,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                )
                stdout, stderr = await asyncio.wait_for(
                    proc.communicate(), timeout=10
                )
                
                if proc.returncode != 0:
                    continue
                
                logs = stdout.decode().strip().split('\n')
                error_count = self._count_errors(logs)
                
                if error_count > 0:
                    # Store for rate calculation
                    self._error_counts[f"journal:{unit}"] += error_count
                    
                    if error_count > 5:
                        return [CheckResult(
                            plugin=self.name,
                            check=f"journal:{unit}",
                            status=CheckStatus.WARNING if error_count < 20 else CheckStatus.ERROR,
                            message=f"{error_count} errors in {unit} logs",
                            details={
                                "unit": unit,
                                "error_count": error_count,
                                "source": "journal",
                            },
                            run_id=context.run_id,
                        )]
                
                self._last_check["journal"] = datetime.utcnow()
                
            except asyncio.TimeoutError:
                print(f"Timeout checking journal for {unit}")
            except Exception as e:
                print(f"Error checking journal for {unit}: {e}")
        
        return []
    
    async def _check_log_files(self, source: Dict, context: RunContext) -> List[CheckResult]:
        """Check log files for errors."""
        results = []
        paths = source.get("paths", ["/var/log/nginx/error.log"])
        
        for path_pattern in paths:
            # Handle glob patterns
            import glob
            paths_to_check = glob.glob(path_pattern)
            
            for path in paths_to_check:
                try:
                    results.extend(await self._check_single_log_file(path, context))
                except Exception as e:
                    print(f"Error checking log file {path}: {e}")
        
        return []
    
    async def _check_single_log_file(self, path: str, context: RunContext) -> List[CheckResult]:
        """Check a single log file for new errors."""
        try:
            # Get file size to track position
            stat = os.stat(path)
            last_pos = self._last_check.get(f"file:{path}", 0)
            
            if stat.st_size < last_pos:
                # File rotated
                last_pos = 0
            
            if stat.st_size == last_pos:
                return []
            
            # Read new lines
            with open(path, 'r') as f:
                f.seek(last_pos)
                new_lines = f.readlines()
            
            if not new_lines:
                return []
            
            self._last_check[f"file:{path}"] = stat.st_size
            
            # Count errors in new lines
            error_lines = []
            for line in new_lines:
                if self._is_error_line(line):
                    self._error_counts[f"file:{path}"] += 1
                    error_lines.append(line.strip()[:200])
            
            if error_lines:
                return [CheckResult(
                    plugin=self.name,
                    check=f"log_file:{os.path.basename(path)}",
                    status=CheckStatus.WARNING if len(error_lines) < 10 else CheckStatus.ERROR,
                    message=f"{len(error_lines)} errors in {path}",
                    details={
                        "file": path,
                        "error_count": len(error_lines),
                        "sample_errors": error_lines[:5],
                    },
                    run_id=context.run_id,
                )]
        
        except Exception as e:
            print(f"Error reading log file {path}: {e}")
        
        return []
    
    def _count_errors(self, lines: List[str]) -> int:
        """Count error lines matching patterns."""
        count = 0
        for line in lines:
            if self._is_error_line(line):
                return 1
        return count
    
    def _is_error_line(self, line: str) -> bool:
        """Check if line matches error patterns."""
        line_lower = line.lower()
        for pattern in self.patterns:
            if pattern.lower() in line_lower:
                return True
        return False


# Import required modules
from datetime import timedelta
from collections import defaultdict
import os