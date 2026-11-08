"""
Ollama client for Narad.
Local LLM integration for log analysis and failure analysis.
"""
import httpx
import json
from typing import Optional, Dict, Any


class OllamaClient:
    def __init__(self, host: str = "http://ollama:11434", model: str = "llama3.1:8b", timeout: int = 60):
        self.host = host.rstrip("/")
        self.model = model
        self.timeout = timeout
        self.client = httpx.AsyncClient(timeout=timeout)
    
    async def generate(self, prompt: str, system: str = None, **kwargs) -> str:
        payload = {
            "model": self.model,
            "prompt": prompt,
            "stream": False,
            **kwargs
        }
        if system:
            payload["system"] = system
        
        resp = await self.client.post(f"{self.host}/api/generate", json=payload)
        resp.raise_for_status()
        return resp.json().get("response", "")
    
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
            return json.loads(response)
        except:
            return {"summary": "Analysis failed", "raw": response}
    
    async def analyze_deployment_failure(self, logs: str, deployment_info: dict) -> Dict:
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
            return json.loads(response)
        except:
            return {"failure_type": "unknown", "raw": response}
    
    async def health_check(self) -> bool:
        try:
            resp = await self.client.get(f"{self.host}/api/tags", timeout=5)
            return resp.status_code == 200
        except:
            return False