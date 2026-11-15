"""
Rules engine for Narad.
Evaluates conditions against data and generates alerts.
"""
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any


@dataclass
class Rule:
    name: str
    condition: Callable[[dict], bool]
    severity: str  # info, warning, critical
    message: str
    action: str = "alert"  # alert, log, escalate


class RulesEngine:
    def __init__(self):
        self.rules: list[Rule] = []
        self._register_default_rules()
    
    def _register_default_rules(self):
        # System rules
        self.add_rule(Rule(
            name="high_cpu",
            condition=lambda d: d.get("cpu_percent", 0) > 80,
            severity="warning",
            message="High CPU usage: {cpu_percent}%"
        ))
        self.add_rule(Rule(
            name="critical_cpu",
            condition=lambda d: d.get("cpu_percent", 0) > 95,
            severity="critical",
            message="Critical CPU usage: {cpu_percent}%"
        ))
        self.add_rule(Rule(
            name="high_memory",
            condition=lambda d: d.get("memory_percent", 0) > 85,
            severity="warning",
            message="High memory usage: {memory_percent}%"
        ))
        self.add_rule(Rule(
            name="high_disk",
            condition=lambda d: d.get("disk_percent", 0) > 90,
            severity="critical",
            message="Disk almost full: {disk_percent}%"
        ))
        self.add_rule(Rule(
            name="high_error_rate",
            condition=lambda d: d.get("error_rate_per_min", 0) > 10,
            severity="warning",
            message="High error rate: {error_rate_per_min}/min"
        ))
        self.add_rule(Rule(
            name="pod_crash_loop",
            condition=lambda d: d.get("pod_restarts", 0) > 10,
            severity="critical",
            message="Pod {pod_name} crash looping: {pod_restarts} restarts"
        ))
        self.add_rule(Rule(
            name="cert_expiring",
            condition=lambda d: d.get("cert_days_remaining", 365) < 14,
            severity="warning",
            message="Certificate {cert_name} expires in {cert_days_remaining} days"
        ))
        self.add_rule(Rule(
            name="secret_drift",
            condition=lambda d: d.get("secret_drift", False),
            severity="critical",
            message="Secret drift detected in {namespace}/{secret_name}"
        ))
    
    def add_rule(self, rule: Rule):
        self.rules.append(rule)
    
    def evaluate(self, data: dict[str, Any]) -> list[dict]:
        """Evaluate all rules against data."""
        alerts = []
        for rule in self.rules:
            try:
                if rule.condition(data):
                    alerts.append({
                        "rule": rule.name,
                        "severity": rule.severity,
                        "message": rule.message.format(**data),
                        "action": rule.action,
                        "timestamp": datetime.utcnow().isoformat(),
                        "data": data
                    })
            except Exception:
                pass  # Log error
        return alerts