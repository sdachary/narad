"""
Alert engine for Narad.
Handles alert deduplication, notification routing, and lifecycle management.
"""
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import List, Dict, Any, Optional
from collections import defaultdict


@dataclass
class Alert:
    id: str
    rule: str
    severity: str
    message: str
    data: Dict
    timestamp: datetime
    acknowledged: bool = False
    resolved: bool = False
    resolved_at: Optional[datetime] = None


class AlertEngine:
    def __init__(self, notifiers: List[Any] = None, dedup_window: int = 300):
        self.notifiers = notifiers or []
        self.dedup_window = timedelta(seconds=dedup_window)
        self.alerts: Dict[str, Alert] = {}
        self.recent_alerts: Dict[str, datetime] = {}
    
    def _dedup_key(self, alert: Dict) -> str:
        return f"{alert['rule']}:{alert['data'].get('namespace', '')}:{alert['data'].get('pod', '')}"
    
    async def process(self, alerts: List[Dict]) -> None:
        for alert_data in alerts:
            key = self._dedup_key(alert_data)
            now = datetime.utcnow()
            
            # Deduplication
            if key in self.recent_alerts:
                if now - self.recent_alerts[key] < self.dedup_window:
                    continue
            
            alert = Alert(
                id=key,
                rule=alert_data["rule"],
                severity=alert_data["severity"],
                message=alert_data["message"],
                data=alert_data["data"],
                timestamp=now
            )
            
            self.alerts[key] = alert
            self.recent_alerts[key] = now
            
            # Notify
            for notifier in self.notifiers:
                try:
                    await notifier.send(alert)
                except Exception as e:
                    print(f"Notifier error: {e}")
    
    def acknowledge(self, alert_id: str):
        if alert_id in self.alerts:
            self.alerts[alert_id].acknowledged = True
    
    def resolve(self, alert_id: str):
        if alert_id in self.alerts:
            self.alerts[alert_id].resolved = True
            self.alerts[alert_id].resolved_at = datetime.utcnow()
    
    def get_active_alerts(self) -> List[Alert]:
        return [a for a in self.alerts.values() if not a.resolved]
    
    def get_all_alerts(self) -> List[Alert]:
        return list(self.alerts.values())