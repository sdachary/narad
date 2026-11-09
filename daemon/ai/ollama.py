"""
Ollama Client for Narad - Backward Compatibility Wrapper.

This module provides backward compatibility for code that imports OllamaClient.
It now uses the CloudAIClient which supports multiple providers including Ollama.
"""
import httpx
import json
from typing import Optional, Dict, Any
from .cloud_ai import CloudAIClient, CloudProvider


class OllamaClient(CloudAIClient):
    """
    Backward compatible OllamaClient that uses CloudAIClient under the hood.
    This maintains backward compatibility for code that imports OllamaClient directly.
    """
    
    def __init__(
        self, 
        host: str = "http://ollama:11434", 
        model: str = "llama3.1:8b", 
        timeout: int = 60,
        **kwargs
    ):
        # Initialize with Ollama as preferred provider, but allow fallback
        super().__init__(
            preferred_providers=[CloudProvider.OLLAMA],
            ollama_host=host,
            ollama_model=model,
            timeout=timeout,
            enable_fallback=True,
        )
    
    async def generate(self, prompt: str, system: str = None, **kwargs) -> str:
        """Generate text using Ollama (with fallback to cloud providers)."""
        return await super().generate(prompt, system=system, **kwargs)
    
    async def analyze_logs(self, logs: str, context: str = "") -> Dict:
        """Analyze logs for errors, patterns, root cause."""
        return await super().analyze_logs(logs, context)
    
    async def analyze_deployment_failure(self, logs: str, deployment_info: dict) -> Dict:
        """Analyze deployment failure."""
        return await super().analyze_deployment_failure(logs, deployment_info)
    
    async def health_check(self) -> bool:
        """Check if Ollama is healthy."""
        try:
            async with httpx.AsyncClient(timeout=5) as client:
                resp = await client.get(f"{self.provider_configs[CloudProvider.OLLAMA].base_url}/api/tags")
                return resp.status_code == 200
        except Exception:
            return False