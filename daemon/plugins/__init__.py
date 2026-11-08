"""
Plugin registry for Narad.
"""
from .base import PluginRegistry, plugin_registry, BasePlugin, CheckResult, RunContext, PluginHook, CheckStatus

# Import all plugins to register them
from .github import GitHubPlugin, GitLabPlugin
from .k8s import K8sPlugin
from .secrets import SecretsPlugin
from .certs import CertsPlugin
from .system import SystemPlugin
from .logs import LogsPlugin
from .health import HealthPlugin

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
    "PluginRegistry",
    "plugin_registry",
    "BasePlugin",
    "CheckResult",
    "RunContext",
    "PluginHook",
    "CheckStatus",
    "GitHubPlugin",
    "GitLabPlugin",
    "K8sPlugin",
    "SecretsPlugin",
    "CertsPlugin",
    "SystemPlugin",
    "LogsPlugin",
    "HealthPlugin",
]