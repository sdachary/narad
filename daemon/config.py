"""
Configuration loader for Narad.
Supports YAML config files with environment variable interpolation.
"""
import json
import os
import yaml
from pathlib import Path
from typing import Any, Dict, Optional
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


# Global config loaded from config/narad.json (backward compatibility)
import json
import os
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT / "config" / "narad.json").read_text())

# Ensure TG_ALLOWED is in CFG (from TELEGRAM_ALLOWED_IDS env var)
if "TG_ALLOWED" not in CFG:
    tg_allowed = os.environ.get("TELEGRAM_ALLOWED_IDS", "")
    if tg_allowed:
        CFG["TG_ALLOWED"] = [int(x.strip()) for x in tg_allowed.split(",") if x.strip()]
    else:
        CFG["TG_ALLOWED"] = []

# Also expose as module attributes for the Telegram adapter (daemon.telegram.cfg.*)
TG_ALLOWED = CFG.get("TG_ALLOWED", [])
TG_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")

# Backward-compatibility constants (read from env with defaults)
MEMORY_DIR = Path(os.environ.get("NARAD_MEMORY_DIR", "/data/memory"))
POLL_SECONDS = int(os.environ.get("NARAD_POLL_SECONDS", "60"))
DB_PATH = os.environ.get("NARAD_DB", "/data/narad.db")
OPENCODE_BIN = os.environ.get("OPENCODE_BIN", "opencode")
WORK_DIR = Path(os.environ.get("NARAD_WORK_DIR", "/data/work"))

MODEL_ALLOWLIST = set(CFG.get("model_allowlist", []))


class RedisConfig(BaseModel):
    host: str = "redis"
    port: int = 6379
    db: int = 0


class OllamaConfig(BaseModel):
    host: str = "http://ollama:11434"
    model: str = "llama3.1:8b"
    timeout: int = 60


class AIConfig(BaseModel):
    enabled: bool = True
    strategy: str = "hybrid"  # rules, ollama, hybrid
    ollama: OllamaConfig = Field(default_factory=OllamaConfig)
    rules_enabled: bool = True
    thresholds: Dict[str, float] = Field(default_factory=lambda: {
        "cpu_percent": 80,
        "memory_percent": 85,
        "disk_percent": 90,
        "error_rate_per_min": 10,
    })


class TelegramConfig(BaseModel):
    enabled: bool = True
    bot_token: str = ""
    allowed_users: list[int] = Field(default_factory=list)
    parse_mode: str = "Markdown"


class NotificationsConfig(BaseModel):
    telegram: TelegramConfig = Field(default_factory=TelegramConfig)


class PluginConfig(BaseModel):
    enabled: bool = True
    poll_interval: int = 300
    config: Dict = Field(default_factory=dict)


class PluginsConfig(BaseModel):
    github: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=False))
    gitlab: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=False))
    k8s: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=True, poll_interval=30))
    secrets: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=True, poll_interval=3600))
    certs: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=True, poll_interval=86400))
    system: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=True, poll_interval=60))
    logs: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=True, poll_interval=60))
    health: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=True, poll_interval=30))
    security: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=True, poll_interval=3600))
    nisha: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=True, poll_interval=60))
    # Notion export: dry-run by default so an install without a Notion token is
    # still useful, and nothing is published until someone opts in.
    notion_exporter: PluginConfig = Field(
        default_factory=lambda: PluginConfig(enabled=False, poll_interval=3600,
                                            config={"dry_run": True,
                                                    "template_type": "finance_dashboard"}))
    # Finance embeddings (KAN-270): disabled by default, enable with license tier
    finance_embeddings: PluginConfig = Field(
        default_factory=lambda: PluginConfig(enabled=False, poll_interval=0,
                                            config={"cache_dir": "/data/finance_embeddings"}))


class NaradConfig(BaseModel):
    name: str = "narad-observer"
    poll_interval: int = 300
    sse_retry: int = 3000
    data_dir: str = "/data"
    log_level: str = "INFO"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        env_nested_delimiter="__",
    )
    
    narad: NaradConfig = Field(default_factory=NaradConfig)
    redis: RedisConfig = Field(default_factory=RedisConfig)
    ai: AIConfig = Field(default_factory=AIConfig)
    notifications: NotificationsConfig = Field(default_factory=NotificationsConfig)
    plugins: PluginsConfig = Field(default_factory=PluginsConfig)
    tg_allowed: list[int] = Field(default_factory=list)


def _deep_merge(base: Dict, override: Dict) -> Dict:
    """Recursively merge override dict into base dict."""
    result = base.copy()
    for key, value in override.items():
        if key in result and isinstance(result[key], dict) and isinstance(value, dict):
            result[key] = _deep_merge(result[key], value)
        else:
            result[key] = value
    return result


def load_config(config_dir: str = "/app/config") -> Settings:
    """
    Load configuration from YAML files with environment variable overrides.
    Priority: env vars > YAML files > defaults
    """
    config_path = Path(config_dir)
    
    if not config_path.exists():
        return Settings()
    
    # Load and merge all YAML files
    yaml_data = {}
    for yaml_file in sorted(config_path.glob("*.yaml")):
        with open(yaml_file) as f:
            data = yaml.safe_load(f) or {}
        yaml_data = _deep_merge(yaml_data, data)
    
    # Create Settings with YAML data (env vars already handled by BaseSettings)
    # We need to manually create the nested models from YAML data
    if yaml_data:
        # Build each nested config from YAML
        if "narad" in yaml_data:
            narad_cfg = NaradConfig(**yaml_data["narad"])
        else:
            narad_cfg = NaradConfig()
        
        if "redis" in yaml_data:
            redis_cfg = RedisConfig(**yaml_data["redis"])
        else:
            redis_cfg = RedisConfig()
        
        if "ai" in yaml_data:
            ai_data = yaml_data["ai"].copy()
            if "ollama" in ai_data:
                ai_data["ollama"] = OllamaConfig(**ai_data["ollama"])
            ai_cfg = AIConfig(**ai_data)
        else:
            ai_cfg = AIConfig()
        
        if "notifications" in yaml_data:
            notif_data = yaml_data["notifications"].copy()
            if "telegram" in notif_data:
                notif_data["telegram"] = TelegramConfig(**notif_data["telegram"])
            notifications_cfg = NotificationsConfig(**notif_data)
        else:
            notifications_cfg = NotificationsConfig()
        
        if "plugins" in yaml_data:
            plugins_data = yaml_data["plugins"].copy()
            for plugin_name, plugin_data in plugins_data.items():
                if isinstance(plugin_data, dict):
                    plugins_data[plugin_name] = PluginConfig(**plugin_data)
            plugins_cfg = PluginsConfig(**plugins_data)
        else:
            plugins_cfg = PluginsConfig()
        
        return Settings(
            narad=narad_cfg,
            redis=redis_cfg,
            ai=ai_cfg,
            notifications=notifications_cfg,
            plugins=plugins_cfg,
        )
    
    return Settings()

# Cost gate (C1) — fail closed before any model call
def cost_gate(model: str) -> None:
    """Raise if model is not in the free allowlist."""
    if model not in MODEL_ALLOWLIST:
        raise RuntimeError(f"Model {model!r} not in free allowlist (config/narad.json model_allowlist)")

# Environment check for agent loop (G1-G4) - Jira-native
def check_env() -> list[str]:
    """Return list of missing required env vars for the agent loop."""
    missing = []
    if not os.environ.get("GITHUB_TOKEN_NARAD"):
        missing.append("GITHUB_TOKEN_NARAD")
    if not os.environ.get("ATLASSIAN_EMAIL"):
        missing.append("ATLASSIAN_EMAIL")
    if not os.environ.get("ATLASSIAN_API_TOKEN"):
        missing.append("ATLASSIAN_API_TOKEN")
    if not os.environ.get("TELEGRAM_BOT_TOKEN"):
        missing.append("TELEGRAM_BOT_TOKEN")
    return missing

# Constants for backward compatibility
POLL_SECONDS = 60

# Database path (used by db.py)
DB_PATH = "/data/narad.db"

# License key path
LICENSE_KEY_PATH = "/data/license.json"
