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
    nisha: PluginConfig = Field(default_factory=lambda: PluginConfig(enabled=True, poll_interval=60))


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


def load_config(config_dir: str = "/app/config") -> Settings:
    """
    Load configuration from YAML files with environment variable overrides.
    Priority: env vars > YAML files > defaults
    """
    config_dir = Path(config_dir)
    
    global_config_path = config_dir / "narad.yaml"
    if global_config_path.exists():
        with open(global_config_path) as f:
            yaml_config = _walk_env(yaml.safe_load(f) or {})
        settings = Settings(**yaml_config)
    else:
        settings = Settings()
    
    # Load optional per-plugin config files (config/plugins/<name>.yaml)
    plugins_dir = config_dir / "plugins"
    if plugins_dir.exists():
        for plugin_file in plugins_dir.glob("*.yaml"):
            plugin_name = plugin_file.stem
            with open(plugin_file) as f:
                plugin_config = _walk_env(yaml.safe_load(f) or {})
                if hasattr(settings.plugins, plugin_name):
                    plugin_config_obj = getattr(settings.plugins, plugin_name)
                    plugin_config_obj.config = plugin_config.get(plugin_name, {}).get("config", {})
                    plugin_config_obj.enabled = plugin_config.get(plugin_name, {}).get("enabled", plugin_config_obj.enabled)
                    plugin_config_obj.poll_interval = plugin_config.get(plugin_name, {}).get("poll_interval", plugin_config_obj.poll_interval)
    
    return settings


def _walk_env(node: Any) -> Any:
    """Expand ${VAR} in every string of a config tree; unset vars become empty string."""
    if isinstance(node, dict):
        return {k: _walk_env(v) for k, v in node.items()}
    if isinstance(node, list):
        return [_walk_env(v) for v in node]
    if isinstance(node, str) and "${" in node:
        import re
        return re.sub(
            r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}",
            lambda m: os.environ.get(m.group(1), ""),
            node,
        )
    return node


def get_plugin_config(settings: Settings, plugin_name: str) -> Optional[PluginConfig]:
    """Get plugin configuration by name."""
    return getattr(settings.plugins, plugin_name, None)


# --- v2 agent loop (orchestrator/github-tasks/telegram/db/checkwatch) -----------
# Restored from the skeleton config (2a7995f): the observer loader above and
# these constants coexist - Settings serves the plugins, CFG the agent loop.
ROOT = Path(__file__).resolve().parent.parent
CFG = json.loads((ROOT / "config" / "narad.json").read_text())

NARAD_HUB_URL = os.environ.get("NARAD_HUB_URL", "http://127.0.0.1:3000/mcp/")

# Jira Cloud config (replaces GitHub Project #4, closed 2026-12-01)
JIRA_BASE_URL = os.environ.get("JIRA_BASE_URL", "https://vayalabs.atlassian.net/rest/api/3")
JIRA_PROJECT_KEY = os.environ.get("JIRA_PROJECT_KEY", "KAN")
JIRA_PROJECT_TITLE = os.environ.get("JIRA_PROJECT_TITLE", "VayaLabs (KAN)")
JIRA_CLOUD_ID = os.environ.get("JIRA_CLOUD_ID", "d09733fc-219b-40b5-8576-eae135028a34")
TG_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")
TG_ALLOWED = {int(x) for x in os.environ.get("TELEGRAM_ALLOWED_IDS", "").split(",") if x.strip()}
WORK_DIR = Path(os.environ.get("NARAD_WORK_DIR", str(Path.home() / "Work")))
DB_PATH = os.environ.get("NARAD_DB", "/data/narad.db")
MEMORY_DIR = Path(os.environ.get("NARAD_MEMORY_DIR", "/data/memory"))
POLL_SECONDS = int(os.environ.get("NARAD_POLL_SECONDS", "60"))
OPENCODE_BIN = os.environ.get("OPENCODE_BIN", "opencode")

MODEL_ALLOWLIST = set(CFG["model_allowlist"])


def cost_gate(model: str) -> None:
    """Fail closed: anything not explicitly on the free allowlist is blocked."""
    if model not in MODEL_ALLOWLIST:
        raise PermissionError(f"model {model!r} not on free allowlist - refused")


def check_env() -> list[str]:
    missing = [k for k, v in [("TELEGRAM_BOT_TOKEN", TG_TOKEN)] if not v]
    missing += [k for k in ("ATLASSIAN_EMAIL", "ATLASSIAN_API_TOKEN") if not os.environ.get(k)]
    if os.environ.get("TELEGRAM_ALLOWED_IDS") and not TG_ALLOWED:
        missing.append("TELEGRAM_ALLOWED_IDS(unparsable)")
    return missing

async def fetch_jira_components() -> list[str]:
    """Fetch valid repo components from Jira project metadata (dynamic, no hardcoded list)."""
    try:
        import urllib.request
        import urllib.error
        import base64
        import json
        EMAIL = os.environ.get("ATLASSIAN_EMAIL", "")
        TOKEN = os.environ.get("ATLASSIAN_API_TOKEN", "")
        if not EMAIL or not TOKEN:
            return []
        raw = base64.b64encode(f"{EMAIL}:{TOKEN}".encode()).decode()
        headers = {"Authorization": f"Basic {raw}", "Accept": "application/json"}
        url = f"https://{JIRA_CLOUD_ID}.atlassian.net/rest/api/3/project/{JIRA_PROJECT_KEY}/components"
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode())
        return [c["name"] for c in data if c.get("name")]
    except Exception:
        return list(CFG.get("repos", {}).keys())