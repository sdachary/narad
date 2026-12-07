"""
Plugin framework for Narad.
Base classes and interfaces for plugins.
"""
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any


class CheckStatus(str, Enum):
    OK = "ok"
    WARNING = "warning"
    ERROR = "error"
    UNKNOWN = "unknown"


@dataclass
class CheckResult:
    """Result of a single check."""
    plugin: str
    check: str
    status: CheckStatus
    message: str
    details: dict = field(default_factory=dict)
    timestamp: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    run_id: int | None = None
    
    def to_dict(self) -> dict:
        return {
            "plugin": self.plugin,
            "check": self.check,
            "status": self.status.value,
            "message": self.message,
            "details": self.details,
            "timestamp": self.timestamp.isoformat(),
            "run_id": self.run_id,
        }


@dataclass
class RunContext:
    """Context passed to plugins during a run."""
    run_id: int
    app_name: str
    environment: str
    config: dict
    state: dict
    previous_results: dict = field(default_factory=dict)


class PluginHook(ABC):
    """Base class for plugin lifecycle hooks."""
    
    @abstractmethod
    async def pre_check(self, context: RunContext) -> None:
        """Called before checks run."""
    
    @abstractmethod
    async def post_check(self, context: RunContext, results: list["CheckResult"]) -> None:
        """Called after checks run."""


class BasePlugin(ABC):
    """Base class for all Narad plugins."""
    
    name: str = ""
    version: str = "1.0.0"
    enabled: bool = True
    poll_interval: int = 300  # seconds
    
    def __init__(self, config: dict[str, Any], state_manager):
        self.config = config
        self.state = state_manager
        self._hooks: list[PluginHook] = []
    
    def add_hook(self, hook: PluginHook) -> None:
        """Add a lifecycle hook."""
        self._hooks.append(hook)
    
    @abstractmethod
    async def check(self, context: RunContext) -> list[CheckResult]:
        """Run all checks for this plugin. Must be implemented by subclasses."""
    
    async def run_hooks_pre(self, context: RunContext) -> None:
        """Run all pre-check hooks."""
        for hook in self._hooks:
            try:
                await hook.pre_check(context)
            except Exception:
                # Log but don't fail
                pass
    
    async def run_hooks_post(self, context: RunContext, results: list[CheckResult]) -> None:
        """Run all post-check hooks."""
        for hook in self._hooks:
            try:
                await hook.post_check(context, results)
            except Exception:
                # Log but don't fail
                pass
    
    def get_config(self, key: str, default: Any = None) -> Any:
        """Get plugin configuration value."""
        return self.config.get(key, default)


class PluginRegistry:
    """Registry for managing plugins."""
    
    def __init__(self):
        self._plugins: dict[str, BasePlugin] = {}
        self._plugin_classes: dict[str, type] = {}
    
    def register_class(self, plugin_class: type) -> None:
        """Register a plugin class."""
        if not hasattr(plugin_class, 'name') or not plugin_class.name:
            raise ValueError(f"Plugin class {plugin_class} must have a 'name' attribute")
        self._plugin_classes[plugin_class.name] = plugin_class
    
    def create_plugin(self, name: str, config: dict, state_manager) -> BasePlugin | None:
        """Create a plugin instance."""
        if name not in self._plugin_classes:
            return None
        plugin_class = self._plugin_classes[name]
        plugin = plugin_class(config, state_manager)
        self._plugins[name] = plugin
        return plugin
    
    def get_plugin(self, name: str) -> BasePlugin | None:
        return self._plugins.get(name)
    
    def get_all_plugins(self) -> dict[str, BasePlugin]:
        return self._plugins.copy()
    
    def get_enabled_plugins(self) -> dict[str, BasePlugin]:
        return {name: p for name, p in self._plugins.items() if p.enabled}
    
    async def run_all_checks(self, context: RunContext) -> dict[str, list]:
        """Run checks for all enabled plugins."""
        results = {}
        for name, plugin in self.get_enabled_plugins().items():
            try:
                await plugin.run_hooks_pre(context)
                results[name] = await plugin.check(context)
                await plugin.run_hooks_post(context, results[name])
            except Exception as e:
                # Log error but continue with other plugins
                print(f"Plugin {name} error: {e}")
                results[name] = []
        return results


# Global registry instance
plugin_registry = PluginRegistry()