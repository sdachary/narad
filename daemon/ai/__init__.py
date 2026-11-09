"""
AI layer for Narad - Rules engine, Ollama client, and Cloud AI client.
"""
from .rules import RulesEngine, Rule
from .ollama import OllamaClient
from .cloud_ai import CloudAIClient, CloudProvider, CloudAIClient as CloudAIClientClass

__all__ = [
    "RulesEngine",
    "Rule",
    "OllamaClient",
    "CloudAIClient",
    "CloudProvider",
    "CloudAIClientClass",
]