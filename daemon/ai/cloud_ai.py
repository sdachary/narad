"""
Cloud AI Client for Narad.
Supports multiple free-tier providers with automatic failover.
"""
import asyncio
import httpx
import json
import os
from typing import Optional, Dict, Any, List
from dataclasses import dataclass
from enum import Enum
import random


class CloudProvider(str, Enum):
    GROQ = "groq"
    TOGETHER = "together"
    OPENROUTER = "openrouter"
    OLLAMA = "ollama"


@dataclass
class ProviderConfig:
    name: CloudProvider
    base_url: str
    api_key_env: str
    models: List[str]
    default_model: str
    max_tokens: int = 4096
    timeout: int = 60
    rate_limit_rpm: int = 30  # requests per minute


# Free tier configurations for multiple providers
PROVIDER_CONFIGS = {
    CloudProvider.GROQ: ProviderConfig(
        name=CloudProvider.GROQ,
        base_url="https://api.groq.com/openai/v1",
        api_key_env="GROQ_API_KEY",
        # Groq free tier (verified 2026-11): llama-3.x removed, gpt-oss family is current
        models=["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b", "allam-2-7b"],
        default_model="openai/gpt-oss-20b",
        max_tokens=8192,
        timeout=60,
        rate_limit_rpm=30,  # Free tier: 30 RPM
    ),
    CloudProvider.TOGETHER: ProviderConfig(
        name=CloudProvider.TOGETHER,
        base_url="https://api.together.xyz/v1",
        api_key_env="TOGETHER_API_KEY",
        models=["meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo", "meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo", "mistralai/Mixtral-8x7B-Instruct-v0.1"],
        default_model="meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo",
        max_tokens=4096,
        timeout=60,
        rate_limit_rpm=60,  # Free tier: 60 RPM
    ),
    CloudProvider.OPENROUTER: ProviderConfig(
        name=CloudProvider.OPENROUTER,
        base_url="https://openrouter.ai/api/v1",
        api_key_env="OPENROUTER_API_KEY",
        # OpenRouter free tier (verified 2026-11): current :free variants
        models=["google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free", "nvidia/nemotron-3.5-lightning:free"],
        default_model="google/gemma-4-31b-it:free",
        max_tokens=4096,
        timeout=60,
        rate_limit_rpm=20,  # Free tier: 20 RPM
    ),
    CloudProvider.OLLAMA: ProviderConfig(
        name=CloudProvider.OLLAMA,
        base_url="http://ollama:11434",
        api_key_env="",
        models=["llama3.1:8b", "llama3.1:70b", "mistral:7b", "gemma2:9b"],
        default_model="llama3.1:8b",
        max_tokens=4096,
        timeout=120,
        rate_limit_rpm=1000,  # Local, no rate limit
    ),
}


class RateLimiter:
    """Simple token bucket rate limiter per provider."""
    
    def __init__(self, rpm: int):
        self.rpm = rpm
        self.tokens = rpm
        self.last_refill = asyncio.get_event_loop().time()
    
    async def acquire(self):
        while True:
            now = asyncio.get_event_loop().time()
            elapsed = now - self.last_refill
            # Refill tokens based on elapsed time
            self.tokens = min(self.rpm, self.tokens + elapsed * (self.rpm / 60.0))
            
            if self.tokens >= 1:
                self.tokens -= 1
                return
            
            # Wait for token refill
            wait_time = (1 - self.tokens) * (60.0 / self.rpm)
            await asyncio.sleep(min(wait_time, 1.0))


class CloudAIClient:
    """
    Cloud AI Client with multi-provider support and automatic failover.
    Supports Groq, Together.ai, OpenRouter (free tiers) + Ollama (local).
    """
    
    def __init__(
        self,
        preferred_providers: List[CloudProvider] = None,
        ollama_host: str = "http://ollama:11434",
        ollama_model: str = "llama3.1:8b",
        timeout: int = 60,
        enable_fallback: bool = True,
    ):
        self.preferred_providers = preferred_providers or [
            CloudProvider.GROQ,
            CloudProvider.TOGETHER,
            CloudProvider.OPENROUTER,
            CloudProvider.OLLAMA,
        ]
        self.enable_fallback = enable_fallback
        self.timeout = timeout
        
        # Initialize provider clients
        self.clients: Dict[CloudProvider, httpx.AsyncClient] = {}
        self.rate_limiters: Dict[CloudProvider, RateLimiter] = {}
        self.provider_configs: Dict[CloudProvider, ProviderConfig] = {}
        self._available_providers: List[CloudProvider] = []
        self._provider_health: Dict[CloudProvider, bool] = {}
        
        # Initialize providers
        for provider in self.preferred_providers:
            config = PROVIDER_CONFIGS[provider]
            if provider == CloudProvider.OLLAMA:
                config.base_url = ollama_host
            else:
                api_key = os.getenv(config.api_key_env)
                if not api_key:
                    print(f"Warning: {config.api_key_env} not set, skipping {provider.value}")
                    continue
            
            self.provider_configs[provider] = config
            self.rate_limiters[provider] = RateLimiter(config.rate_limit_rpm)
            
            headers = {"Content-Type": "application/json"}
            if provider != CloudProvider.OLLAMA and os.getenv(config.api_key_env):
                headers["Authorization"] = f"Bearer {os.getenv(config.api_key_env)}"
            
            self.clients[provider] = httpx.AsyncClient(
                base_url=config.base_url,
                headers=headers,
                timeout=config.timeout,
            )
            self._available_providers.append(provider)
            self._provider_health[provider] = True
    
    def _get_available_providers(self) -> List[CloudProvider]:
        """Get list of healthy providers in priority order."""
        return [p for p in self.preferred_providers if p in self._available_providers and self._provider_health.get(p, False)]
    
    async def _request_with_retry(
        self,
        provider: CloudProvider,
        endpoint: str,
        payload: dict,
    ) -> Dict[str, Any]:
        """Make request with rate limiting and error handling."""
        config = self.provider_configs[provider]
        client = self.clients[provider]
        rate_limiter = self.rate_limiters[provider]
        
        await rate_limiter.acquire()
        
        try:
            resp = await client.post(endpoint, json=payload, timeout=config.timeout)
            resp.raise_for_status()
            self._provider_health[provider] = True
            return resp.json()
        except httpx.HTTPStatusError as e:
            self._provider_health[provider] = False
            if e.response.status_code == 429:  # Rate limited
                # Mark as temporarily unhealthy
                self._provider_health[provider] = False
            raise
        except Exception as e:
            self._provider_health[provider] = False
            raise
    
    async def generate(
        self,
        prompt: str,
        system: Optional[str] = None,
        model: Optional[str] = None,
        temperature: float = 0.1,
        max_tokens: Optional[int] = None,
        **kwargs
    ) -> str:
        """Generate text with automatic provider failover."""
        providers = self._get_available_providers()
        
        if not providers:
            # Transient failures (e.g. DNS blip) mark providers unhealthy;
            # re-probe once so they can recover
            results = await self.health_check()
            self._provider_health.update(results)
            providers = self._get_available_providers()
        
        if not providers:
            raise RuntimeError("No available AI providers configured")
        
        last_error = None
        
        for provider in providers:
            if not self._provider_health.get(provider, False):
                continue
                
            config = self.provider_configs[provider]
            model_name = model or config.default_model
            
            payload = {
                "model": model_name,
                "messages": [],
                "temperature": temperature,
                "max_tokens": max_tokens or config.max_tokens,
            }
            
            if system:
                payload["messages"].append({"role": "system", "content": system})
            payload["messages"].append({"role": "user", "content": prompt})
            
            try:
                result = await self._request_with_retry(provider, "/chat/completions", payload)
                return result["choices"][0]["message"]["content"]
            except Exception as e:
                last_error = e
                self._provider_health[provider] = False
                continue
        
        raise RuntimeError(f"All providers failed. Last error: {last_error}")
    
    async def analyze_logs(self, logs: str, context: str = "") -> Dict:
        """Analyze logs for errors, patterns, root cause."""
        prompt = f"""
        Analyze these logs for errors, anomalies, and root causes.
        Context: {context}
        
        Logs:
        {logs[:4000]}
        
        Return JSON with:
        - summary: brief summary
        - errors: list of errors found
        - anomalies: list of anomalies
        - root_cause: likely root cause
        - recommendations: list of actions
        """
        system = "You are a DevOps expert analyzing system logs. Return only valid JSON."
        response = await self.generate(prompt, system=system, temperature=0.1)
        try:
            parsed = json.loads(response)
            return parsed if isinstance(parsed, dict) else {"summary": "No summary", "raw": response}
        except Exception:
            return {"summary": "No summary", "raw": response}
    
    async def analyze_deployment_failure(self, logs: str, deployment_info: dict) -> Dict:
        """Analyze deployment failure."""
        prompt = f"""
        Analyze this deployment failure.
        Deployment: {deployment_info}
        Logs: {logs[:4000]}
        
        Return JSON with:
        - failure_type: build/deploy/runtime/config
        - root_cause: likely cause
        - fix_suggestions: list of fixes
        - severity: low/medium/high/critical
        """
        response = await self.generate(prompt, temperature=0.1)
        try:
            parsed = json.loads(response)
            return parsed if isinstance(parsed, dict) else {"raw": response}
        except Exception:
            return {"raw": response}
    
    async def health_check(self) -> Dict[CloudProvider, bool]:
        """Check health of all configured providers (including ones marked unhealthy)."""
        results = {}
        for provider in self._available_providers:
            try:
                client = self.clients.get(provider)
                if client:
                    # Relative path: httpx appends it to the client's base_url,
                    # which already includes /v1 where applicable.
                    resp = await client.get("/models", timeout=5)
                    results[provider] = resp.status_code == 200
                else:
                    results[provider] = False
            except Exception:
                results[provider] = False
        return results
    
    async def close(self):
        """Close all HTTP clients."""
        for client in self.clients.values():
            await client.aclose()


# Backward compatibility alias
OllamaClient = CloudAIClient  # For backward compatibility