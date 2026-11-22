"""
Rules engine for Narad.
Evaluates conditions against data and generates alerts.
Enhanced with more sophisticated rules, thresholds, and fallback strategies.
"""
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

logger = logging.getLogger("narad.rules")


@dataclass
class Rule:
    name: str
    condition: Callable[[dict], bool]
    severity: str  # info, warning, critical
    message: str
    action: str = "alert"  # alert, log, escalate
    cooldown: int = 300  # seconds
    enabled: bool = True
    tags: list[str] = field(default_factory=list)


class RulesEngine:
    def __init__(self):
        self.rules: list[Rule] = []
        self._last_triggered: dict[str, datetime] = {}
        self._register_default_rules()
    
    def _register_default_rules(self):
        # System rules
        self.add_rule(Rule(
            name="high_cpu",
            condition=lambda d: d.get("cpu_percent", 0) > 80,
            severity="warning",
            message="High CPU usage: {cpu_percent}%",
            tags=["system", "cpu"]
        ))
        self.add_rule(Rule(
            name="critical_cpu",
            condition=lambda d: d.get("cpu_percent", 0) > 95,
            severity="critical",
            message="Critical CPU usage: {cpu_percent}%",
            cooldown=60,
            tags=["system", "cpu"]
        ))
        self.add_rule(Rule(
            name="high_memory",
            condition=lambda d: d.get("memory_percent", 0) > 85,
            severity="warning",
            message="High memory usage: {memory_percent}%",
            tags=["system", "memory"]
        ))
        self.add_rule(Rule(
            name="critical_memory",
            condition=lambda d: d.get("memory_percent", 0) > 95,
            severity="critical",
            message="Critical memory usage: {memory_percent}%",
            cooldown=60,
            tags=["system", "memory"]
        ))
        self.add_rule(Rule(
            name="high_disk",
            condition=lambda d: d.get("disk_percent", 0) > 90,
            severity="critical",
            message="Disk almost full: {disk_percent}%",
            tags=["system", "disk"]
        ))
        self.add_rule(Rule(
            name="high_error_rate",
            condition=lambda d: d.get("error_rate_per_min", 0) > 10,
            severity="warning",
            message="High error rate: {error_rate_per_min}/min",
            tags=["application", "errors"]
        ))
        self.add_rule(Rule(
            name="pod_crash_loop",
            condition=lambda d: d.get("pod_restarts", 0) > 10,
            severity="critical",
            message="Pod {pod_name} crash looping: {pod_restarts} restarts",
            tags=["kubernetes", "pods"]
        ))
        self.add_rule(Rule(
            name="cert_expiring",
            condition=lambda d: d.get("cert_days_remaining", 365) < 14,
            severity="warning",
            message="Certificate {cert_name} expires in {cert_days_remaining} days",
            cooldown=86400,  # 24 hours
            tags=["security", "certificates"]
        ))
        self.add_rule(Rule(
            name="cert_expiring_soon",
            condition=lambda d: d.get("cert_days_remaining", 365) < 30,
            severity="info",
            message="Certificate {cert_name} expires in {cert_days_remaining} days (30-day warning)",
            cooldown=86400,
            tags=["security", "certificates"]
        ))
        self.add_rule(Rule(
            name="secret_drift",
            condition=lambda d: d.get("secret_drift", False),
            severity="critical",
            message="Secret drift detected in {namespace}/{secret_name}",
            tags=["security", "secrets"]
        ))
        
        # Service health rules
        self.add_rule(Rule(
            name="service_down",
            condition=lambda d: d.get("health_status") == "down",
            severity="critical",
            message="Service {service_name} is DOWN",
            tags=["health", "services"]
        ))
        self.add_rule(Rule(
            name="service_degraded",
            condition=lambda d: d.get("health_status") == "degraded",
            severity="warning",
            message="Service {service_name} is DEGRADED: {details}",
            tags=["health", "services"]
        ))
        self.add_rule(Rule(
            name="high_latency",
            condition=lambda d: d.get("response_time_ms", 0) > 5000,
            severity="warning",
            message="High latency for {endpoint}: {response_time_ms}ms",
            tags=["performance", "latency"]
        ))
        self.add_rule(Rule(
            name="very_high_latency",
            condition=lambda d: d.get("response_time_ms", 0) > 15000,
            severity="critical",
            message="Very high latency for {endpoint}: {response_time_ms}ms",
            cooldown=60,
            tags=["performance", "latency"]
        ))
        
        # Deployment rules
        self.add_rule(Rule(
            name="deployment_failed",
            condition=lambda d: d.get("deployment_status") == "failed",
            severity="critical",
            message="Deployment {deployment_name} failed: {error_details}",
            tags=["deployment", "ci_cd"]
        ))
        self.add_rule(Rule(
            name="deployment_pending",
            condition=lambda d: d.get("deployment_status") == "pending" and d.get("pending_duration_seconds", 0) > 300,
            severity="warning",
            message="Deployment {deployment_name} pending for {pending_duration_seconds}s",
            tags=["deployment", "ci_cd"]
        ))
        
        # Database rules
        self.add_rule(Rule(
            name="db_connections_high",
            condition=lambda d: d.get("db_connection_usage_percent", 0) > 80,
            severity="warning",
            message="Database connections at {db_connection_usage_percent}% capacity",
            tags=["database", "connections"]
        ))
        self.add_rule(Rule(
            name="db_slow_queries",
            condition=lambda d: d.get("slow_query_count", 0) > 10,
            severity="warning",
            message="High slow query count: {slow_query_count}",
            tags=["database", "performance"]
        ))
        
        # Security rules
        self.add_rule(Rule(
            name="failed_login_spike",
            condition=lambda d: d.get("failed_logins_per_min", 0) > 50,
            severity="warning",
            message="Failed login spike: {failed_logins_per_min}/min",
            tags=["security", "auth"]
        ))
        self.add_rule(Rule(
            name="suspicious_activity",
            condition=lambda d: d.get("suspicious_activity_score", 0) > 0.8,
            severity="critical",
            message="Suspicious activity detected: {details}",
            cooldown=300,
            tags=["security", "anomaly"]
        ))
        
        # Custom threshold rules (configurable)
        self.add_rule(Rule(
            name="custom_threshold_warning",
            condition=lambda d: self._check_custom_threshold(d, "warning"),
            severity="warning",
            message="Custom threshold warning: {metric_name} = {metric_value} (threshold: {threshold})",
            tags=["custom", "threshold"]
        ))
        self.add_rule(Rule(
            name="custom_threshold_critical",
            condition=lambda d: self._check_custom_threshold(d, "critical"),
            severity="critical",
            message="Custom threshold critical: {metric_name} = {metric_value} (threshold: {threshold})",
            cooldown=60,
            tags=["custom", "threshold"]
        ))
    
    def _check_custom_threshold(self, data: dict, level: str) -> bool:
        """Check custom thresholds defined in data."""
        thresholds = data.get("custom_thresholds", {})
        for metric_name, config in thresholds.items():
            value = data.get(metric_name)
            if value is None:
                continue
            threshold = config.get(level)
            if threshold is not None:
                operator = config.get("operator", ">")
                if operator == ">" and value > threshold:
                    data["metric_name"] = metric_name
                    data["metric_value"] = value
                    data["threshold"] = threshold
                    return True
                elif operator == "<" and value < threshold:
                    data["metric_name"] = metric_name
                    data["metric_value"] = value
                    data["threshold"] = threshold
                    return True
                elif operator == ">=" and value >= threshold:
                    data["metric_name"] = metric_name
                    data["metric_value"] = value
                    data["threshold"] = threshold
                    return True
                elif operator == "<=" and value <= threshold:
                    data["metric_name"] = metric_name
                    data["metric_value"] = value
                    data["threshold"] = threshold
                    return True
        return False
    
    def add_rule(self, rule: Rule):
        self.rules.append(rule)
    
    def remove_rule(self, name: str) -> bool:
        """Remove a rule by name."""
        for i, rule in enumerate(self.rules):
            if rule.name == name:
                self.rules.pop(i)
                return True
        return False
    
    def enable_rule(self, name: str) -> bool:
        """Enable a rule by name."""
        for rule in self.rules:
            if rule.name == name:
                rule.enabled = True
                return True
        return False
    
    def disable_rule(self, name: str) -> bool:
        """Disable a rule by name."""
        for rule in self.rules:
            if rule.name == name:
                rule.enabled = False
                return True
        return False
    
    def _check_cooldown(self, rule: Rule) -> bool:
        """Check if rule is in cooldown period."""
        last = self._last_triggered.get(rule.name)
        if last is None:
            return False
        elapsed = (datetime.utcnow() - last).total_seconds()
        return elapsed < rule.cooldown
    
    def evaluate(self, data: dict[str, Any]) -> list[dict]:
        """Evaluate all rules against data."""
        alerts = []
        for rule in self.rules:
            if not rule.enabled:
                continue
            if self._check_cooldown(rule):
                continue
            try:
                if rule.condition(data):
                    alert = {
                        "rule": rule.name,
                        "severity": rule.severity,
                        "message": rule.message.format(**data),
                        "action": rule.action,
                        "timestamp": datetime.utcnow().isoformat(),
                        "data": data,
                        "tags": rule.tags
                    }
                    alerts.append(alert)
                    self._last_triggered[rule.name] = datetime.utcnow()
                    logger.info(f"Rule triggered: {rule.name} ({rule.severity})")
            except KeyError as e:
                logger.warning(f"Rule {rule.name} missing format key: {e}")
            except Exception as e:
                logger.error(f"Rule {rule.name} evaluation error: {e}")
        return alerts
    
    def get_rules(self) -> list[dict]:
        """Get all rules with their configuration."""
        return [
            {
                "name": rule.name,
                "severity": rule.severity,
                "message": rule.message,
                "action": rule.action,
                "cooldown": rule.cooldown,
                "enabled": rule.enabled,
                "tags": rule.tags
            }
            for rule in self.rules
        ]
    
    def get_rules_by_tag(self, tag: str) -> list[dict]:
        """Get rules filtered by tag."""
        return [
            {
                "name": rule.name,
                "severity": rule.severity,
                "message": rule.message,
                "action": rule.action,
                "cooldown": rule.cooldown,
                "enabled": rule.enabled,
                "tags": rule.tags
            }
            for rule in self.rules if tag in rule.tags
        ]