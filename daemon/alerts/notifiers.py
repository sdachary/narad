"""
Alert notifiers for Narad.
"""
import httpx
from typing import List
from .engine import Alert


class Notifier:
    """Base notifier class."""
    
    async def send(self, alert: 'Alert') -> None:
        raise NotImplementedError


class TelegramNotifier(Notifier):
    """Telegram bot notifier."""
    
    def __init__(self, bot_token: str, allowed_users: List[int] = None, parse_mode: str = "Markdown"):
        self.bot_token = bot_token
        self.allowed_users = allowed_users or []
        self.parse_mode = parse_mode
        self._client = None
    
    async def _get_client(self):
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=10.0)
        return self._client
    
    async def send(self, alert) -> None:
        """Send alert to all allowed users."""
        if not self.allowed_users:
            return
        
        # Format message based on severity
        severity_emoji = {
            "info": "ℹ️",
            "warning": "⚠️",
            "critical": "🚨",
        }
        emoji = severity_emoji.get(alert.severity, "🔔")
        
        message = f"{emoji} *{alert.severity.upper()}*\n"
        message += f"*Rule:* {alert.rule}\n"
        message += f"*Message:* {alert.message}\n"
        message += f"*Time:* {alert.timestamp.strftime('%Y-%m-%d %H:%M:%S UTC')}\n"
        
        if alert.data:
            message += "\n*Details:*\n"
            for k, v in alert.data.items():
                message += f"`{k}`: `{v}`\n"
        
        client = await self._get_client()
        
        for user_id in self.allowed_users:
            try:
                await client.post(
                    f"https://api.telegram.org/bot{self.bot_token}/sendMessage",
                    json={
                        "chat_id": user_id,
                        "text": message,
                        "parse_mode": "Markdown",
                    }
                )
            except Exception as e:
                print(f"Telegram send error to {user_id}: {e}")