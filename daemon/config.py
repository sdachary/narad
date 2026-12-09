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


def load_config(config_dir: str = "/app/config") -> Settings:
    """
    Load configuration from YAML files with environment variable overrides.
    Priority: env vars > YAML files > defaults
    """
    config_path = Path(config_dir)
    settings = Settings()
    
    if not config_path.exists():
        return settings
    
    # Load YAML files in order
    for yaml_file in sorted(config_path.glob("*.yaml")):
        with open(yaml_file) as f:
            data = yaml.safe_load(f) or {}
        # Apply to settings
        for key, value in data.items():
            if hasattr(settings, key):
                current = getattr(settings, key)
                if isinstance(current, BaseModel):
                    for sub_key, sub_value in value.items():
                        if hasattr(current, sub_key):
                            setattr(current, sub_key, sub_value)
                else:
                    setattr(settings, key, value)
    
    return settings
