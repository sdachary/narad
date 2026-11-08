"""
System Metrics Plugin for Narad.
Monitors disk, CPU, memory, load, and network.
"""
import asyncio
import psutil
import shutil
from typing import List, Dict, Any
from datetime import datetime
from .base import BasePlugin, CheckResult, RunContext, CheckStatus


class SystemPlugin(BasePlugin):
    """System metrics monitor (disk, CPU, memory, load, network)."""
    
    name = "system"
    version = "1.0.0"
    poll_interval = 60
    
    def __init__(self, config: Dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.checks = config.get("checks", ["disk", "cpu", "memory", "load", "network"])
        self.poll_interval = config.get("poll_interval", 60)
        self.thresholds = {
            "disk_percent": config.get("disk_percent", 90),
            "cpu_percent": config.get("cpu_percent", 80),
            "memory_percent": config.get("memory_percent", 85),
            "load_per_core": config.get("load_per_core", 2.0),
        }
    
    async def check(self, context: RunContext) -> List[CheckResult]:
        """Run all configured system checks."""
        results = []
        
        if "disk" in self.checks:
            results.extend(await self._check_disk(context))
        
        if "cpu" in self.checks:
            results.extend(await self._check_cpu(context))
        
        if "memory" in self.checks:
            results.extend(await self._check_memory(context))
        
        if "load" in self.checks:
            results.extend(await self._check_load(context))
        
        if "network" in self.checks:
            results.extend(await self._check_network(context))
        
        return results
    
    async def _check_disk(self, context: RunContext) -> List[CheckResult]:
        results = []
        
        try:
            partitions = psutil.disk_partitions()
            
            for partition in partitions:
                try:
                    usage = shutil.disk_usage(partition.mountpoint)
                    percent = (usage.used / usage.total) * 100
                    
                    if percent >= 95:
                        status = CheckStatus.ERROR
                        msg = f"Disk {partition.mountpoint} critically full: {percent:.1f}%"
                    elif percent >= 90:
                        status = CheckStatus.ERROR
                        msg = f"Disk {partition.mountpoint} nearly full: {percent:.1f}%"
                    elif percent >= 80:
                        status = CheckStatus.WARNING
                        msg = f"Disk {partition.mountpoint} getting full: {percent:.1f}%"
                    else:
                        continue
                    
                    results.append(CheckResult(
                        plugin=self.name,
                        check="disk",
                        status=status,
                        message=msg,
                        details={
                            "mountpoint": partition.mountpoint,
                            "device": partition.device,
                            "fstype": partition.fstype,
                            "total_gb": round(usage.total / (1024**3), 2),
                            "used_gb": round(usage.used / (1024**3), 2),
                            "free_gb": round(usage.free / (1024**3), 2),
                            "percent": round(percent, 1),
                        },
                        run_id=context.run_id,
                    ))
                except PermissionError:
                    continue
                except Exception as e:
                    print(f"Error checking disk {partition.mountpoint}: {e}")
        
        except Exception as e:
            print(f"Error checking disks: {e}")
        
        return []
    
    async def _check_cpu(self, context: RunContext) -> List[CheckResult]:
        results = []
        
        try:
            # CPU percent over 1 second interval
            cpu_percent = psutil.cpu_percent(interval=1)
            cpu_count = psutil.cpu_count()
            
            if cpu_percent >= 95:
                status = CheckStatus.ERROR
                msg = f"Critical CPU usage: {cpu_percent:.1f}%"
            elif cpu_percent >= 80:
                status = CheckStatus.ERROR
                msg = f"High CPU usage: {cpu_percent:.1f}%"
            elif cpu_percent >= 60:
                status = CheckStatus.WARNING
                msg = f"Elevated CPU usage: {cpu_percent:.1f}%"
            else:
                return []
            
            results.append(CheckResult(
                plugin=self.name,
                check="cpu",
                status=CheckStatus.ERROR if cpu_percent >= 80 else CheckStatus.WARNING,
                message=f"CPU usage: {cpu_percent:.1f}% ({cpu_count} cores)",
                details={
                    "cpu_percent": cpu_percent,
                    "cpu_count": cpu_count,
                    "per_cpu": psutil.cpu_percent(interval=0.1, percpu=True),
                },
                run_id=context.run_id,
            ))
        
        except Exception as e:
            print(f"Error checking CPU: {e}")
        
        return []
    
    async def _check_memory(self, context: RunContext) -> List[CheckResult]:
        results = []
        
        try:
            mem = psutil.virtual_memory()
            swap = psutil.swap_memory()
            
            mem_percent = mem.percent
            swap_percent = swap.percent
            
            if mem_percent >= 95:
                status = CheckStatus.ERROR
                msg = f"Critical memory usage: {mem_percent:.1f}%"
            elif mem_percent >= 85:
                status = CheckStatus.ERROR
                msg = f"High memory usage: {mem_percent:.1f}%"
            elif mem_percent >= 75:
                status = CheckStatus.WARNING
                msg = f"Elevated memory usage: {mem_percent:.1f}%"
            else:
                return []
            
            results.append(CheckResult(
                plugin=self.name,
                check="memory",
                status=CheckStatus.ERROR if mem_percent >= 85 else CheckStatus.WARNING,
                message=f"Memory usage: {mem_percent:.1f}% (swap: {swap_percent:.1f}%)",
                details={
                    "total_gb": round(mem.total / (1024**3), 2),
                    "available_gb": round(mem.available / (1024**3), 2),
                    "used_gb": round(mem.used / (1024**3), 2),
                    "percent": mem.percent,
                    "swap_total_gb": round(swap.total / (1024**3), 2),
                    "swap_used_gb": round(swap.used / (1024**3), 2),
                    "swap_percent": swap.percent,
                },
                run_id=context.run_id,
            ))
        
        except Exception as e:
            print(f"Error checking memory: {e}")
        
        return []
    
    async def _check_load(self, context: RunContext) -> List[CheckResult]:
        results = []
        
        try:
            load1, load5, load15 = psutil.getloadavg()
            cpu_count = psutil.cpu_count()
            
            load_per_core_1 = load1 / cpu_count
            load_per_core_5 = load5 / cpu_count
            load_per_core_15 = load15 / cpu_count
            
            # Check 1-minute load
            if load_per_core_1 >= 4.0:
                status = CheckStatus.ERROR
                msg = f"Critical load: {load1:.2f} ({load_per_core_1:.2f} per core)"
            elif load_per_core_1 >= 2.0:
                status = CheckStatus.ERROR
                msg = f"High load: {load1:.2f} ({load_per_core_1:.2f} per core)"
            elif load_per_core_1 >= 1.0:
                status = CheckStatus.WARNING
                msg = f"Elevated load: {load1:.2f} ({load_per_core_1:.2f} per core)"
            else:
                return []
            
            results.append(CheckResult(
                plugin=self.name,
                check="load",
                status=CheckStatus.ERROR if load_per_core_1 >= 2.0 else CheckStatus.WARNING,
                message=f"Load avg: {load1:.2f}, {load5:.2f}, {load15:.2f} ({cpu_count} cores)",
                details={
                    "load1": load1,
                    "load5": load5,
                    "load15": load15,
                    "cpu_count": cpu_count,
                    "per_core_1m": round(load_per_core_1, 2),
                    "per_core_5m": round(load_per_core_5, 2),
                    "per_core_15m": round(load_per_core_15, 2),
                },
                run_id=context.run_id,
            ))
        
        except Exception as e:
            print(f"Error checking load: {e}")
        
        return []
    
    async def _check_network(self, context: RunContext) -> List[CheckResult]:
        """Check network interfaces for errors and saturation."""
        results = []
        
        try:
            net_io = psutil.net_io_counters(pernic=True)
            
            for interface, stats in net_io.items():
                # Skip loopback and virtual interfaces
                if interface.startswith(('lo', 'docker', 'veth', 'br-', 'cni', 'flannel', 'cali')):
                    continue
                
                # Check for errors
                if stats.errin > 0 or stats.errout > 0:
                    results.append(CheckResult(
                        plugin=self.name,
                        check="network",
                        status=CheckStatus.WARNING,
                        message=f"Network errors on {interface}: in={stats.errin}, out={stats.errout}",
                        details={
                            "interface": interface,
                            "errors_in": stats.errin,
                            "errors_out": stats.errout,
                            "drops_in": stats.dropin,
                            "drops_out": stats.dropout,
                        },
                        run_id=context.run_id,
                    ))
                
                # Check for saturation (would need baseline)
                # Could add bandwidth utilization check here
        
        except Exception as e:
            print(f"Error checking network: {e}")
        
        return []