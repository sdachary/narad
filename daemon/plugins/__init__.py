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
# Dynamic discovery: import every sibling module and register any BasePlugin
# subclass it exports. New plugins need no change here (narad #12).
import inspect as _inspect
import pkgutil as _pkgutil

import importlib as _importlib

for _mod in _pkgutil.iter_modules(__path__):
    if _mod.name in {"base"}:
        continue
    _module = _importlib.import_module(f"{__name__}.{_mod.name}")
    for _name, _obj in vars(_module).items():
        if (_inspect.isclass(_obj) and issubclass(_obj, BasePlugin)
                and _obj is not BasePlugin and _obj.__module__ == _module.__name__):
            plugin_registry.register_class(_obj)

__all__ = [
    "NishaPlugin",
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
    
    "SecurityPlugin",
    "SystemPlugin",
    "plugin_registry",
]
# Explicit registration for nisha plugin (auto-discovery has issues with module __name__)
try:
    from .nisha import NishaPlugin
    plugin_registry.register_class(NishaPlugin)
except ImportError:
    pass
