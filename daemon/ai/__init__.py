"""
AI layer for Narad - Rules engine, Ollama client, and Cloud AI client.
"""
from .cloud_ai import CloudAIClient, CloudProvider
from .cloud_ai import CloudAIClient as CloudAIClientClass
from .ollama import OllamaClient
from .rules import Rule, RulesEngine

__all__ = [
    "CloudAIClient",
    "CloudAIClientClass",
    "CloudProvider",
    "OllamaClient",
    "Rule",
    "RulesEngine",
]