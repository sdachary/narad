"""
AI layer for Narad - Rules engine and Ollama client.
"""
from .rules import RulesEngine, Rule
from .ollama import OllamaClient

__all__ = [
    "RulesEngine",
    "Rule",
    "OllamaClient",
]