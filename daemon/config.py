"""
Configuration loader for Narad.
Supports YAML config files with environment variable interpolation.
"""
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