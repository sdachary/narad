"""
Plugin registry for Narad.
"""
from .base import (
    BasePlugin,
    CheckResult,
    CheckStatus,
    PluginHook,
    PluginRegistry,
    RunContext,
    plugin_registry,
)
from .certs import CertsPlugin

# Import all plugins to register them
from .github import GitHubPlugin, GitLabPlugin
from .health import HealthPlugin
from .k8s import K8sPlugin
from .logs import LogsPlugin
from .secrets import SecretsPlugin
from .system import SystemPlugin

# Register all plugin classes
plugin_registry.register_class(GitHubPlugin)
plugin_registry.register_class(GitLabPlugin)
plugin_registry.register_class(K8sPlugin)
plugin_registry.register_class(SecretsPlugin)
plugin_registry.register_class(CertsPlugin)
plugin_registry.register_class(SystemPlugin)
plugin_registry.register_class(LogsPlugin)
plugin_registry.register_class(HealthPlugin)

__all__ = [
    "BasePlugin",
    "CertsPlugin",
    "CheckResult",
    "CheckStatus",
    "GitHubPlugin",
    "GitLabPlugin",
    "HealthPlugin",
    "K8sPlugin",
    "LogsPlugin",
    "PluginHook",
    "PluginRegistry",
    "RunContext",
    "SecretsPlugin",
    "SystemPlugin",
    "plugin_registry",
]