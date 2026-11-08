"""
Secret Drift Detection Plugin for Narad.
Monitors SOPS and SealedSecrets for drift from GitOps source.
"""
import asyncio
import subprocess
import json
import base64
from typing import List, Dict, Any, Optional
from datetime import datetime
from .base import BasePlugin, CheckResult, RunContext, CheckStatus

try:
    from kubernetes import client, config
    from kubernetes.client.rest import ApiException
    K8S_AVAILABLE = True
except ImportError:
    K8S_AVAILABLE = False


class SecretsPlugin(BasePlugin):
    """Secret drift detection for SOPS and SealedSecrets."""
    
    name = "secrets"
    version = "1.0.0"
    poll_interval = 3600  # 1 hour default
    
    def __init__(self, config: Dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.kubeconfig = config.get("kubeconfig")
        self.namespaces = config.get("namespaces", ["default"])
        self.method = config.get("method", "sops")  # sops, sealedsecrets, both
        self.poll_interval = config.get("poll_interval", 3600)
        
        if K8S_AVAILABLE:
            self._init_k8s()
        else:
            print("Warning: kubernetes client not available")
    
    def _init_k8s(self):
        try:
            if self.kubeconfig:
                config.load_kube_config(self.kubeconfig)
            else:
                config.load_incluster_config()
        except Exception as e:
            print(f"Warning: Failed to load kubeconfig: {e}")
        
        self._v1 = client.CoreV1Api()
        if hasattr(client, 'CustomObjectsApi'):
            self._custom_objects = client.CustomObjectsApi()
        else:
            self._custom_objects = None
    
    async def check(self, context: RunContext) -> List[CheckResult]:
        """Check for secret drift in configured namespaces."""
        if not K8S_AVAILABLE:
            return [CheckResult(
                plugin=self.name,
                check="config",
                status=CheckStatus.WARNING,
                message="Kubernetes client not available",
                run_id=context.run_id,
            )]
        
        results = []
        
        if self.method in ("sops", "both"):
            results.extend(await self._check_sops_drift(context))
        
        if self.method in ("sealedsecrets", "both"):
            results.extend(await self._check_sealedsecrets_drift(context))
        
        return results
    
    async def _check_sops_drift(self, context: RunContext) -> List[CheckResult]:
        """Check for SOPS-encrypted secret drift."""
        results = []
        
        try:
            for ns in self.namespaces:
                # Get all secrets with SOPS annotation
                secrets = self._v1.list_namespaced_secret(context.namespace, timeout_seconds=10)
                
                for secret in secrets.items:
                    # Check if this is a SOPS-managed secret
                    annotations = secret.metadata.annotations or {}
                    if "sops.k8s.io/encrypted" not in annotations:
                        continue
                    
                    # Get the expected decrypted content from Git
                    expected_data = await self._get_expected_sops_content(secret.metadata.name, context.namespace)
                    if not expected_data:
                        continue
                    
                    # Compare actual vs expected
                    actual_data = {}
                    if secret.data:
                        for k, v in secret.data.items():
                            try:
                                actual_data[k] = base64.b64decode(v).decode('utf-8')
                            except:
                                actual_data[k] = v
                    
                    drift = self._compare_secrets(actual_data, expected_data)
                    if drift:
                        results.append(CheckResult(
                            plugin=self.name,
                            check="sops_drift",
                            status=CheckStatus.ERROR,
                            message=f"SOPS secret drift detected in {context.namespace}/{secret.metadata.name}",
                            details={
                                "namespace": context.namespace,
                                "secret": secret.metadata.name,
                                "drift": drift,
                                "method": "sops",
                            },
                            run_id=context.run_id,
                        ))
        except Exception as e:
            print(f"Error checking SOPS drift: {e}")
        
        return results
    
    async def _check_sealedsecrets_drift(self, context: RunContext) -> List[CheckResult]:
        """Check for SealedSecrets drift."""
        results = []
        
        if not self._custom_objects:
            return results
        
        try:
            for ns in self.namespaces:
                sealed_secrets = self._custom_objects.list_namespaced_custom_object(
                    "bitnami.com", "v1alpha1", ns, "sealedsecrets", timeout_seconds=10
                )
                
                for sealed in sealed_secrets.get("items", []):
                    metadata = sealed.get("metadata", {})
                    spec = sealed.get("spec", {})
                    
                    # Get the expected sealed secret from Git
                    expected = await self._get_expected_sealedsecret(metadata.get("name"), context.namespace)
                    if not expected:
                        continue
                    
                    # Compare encrypted data
                    if spec.get("encryptedData") != expected.get("encryptedData"):
                        results.append(CheckResult(
                            plugin=self.name,
                            check="sealedsecrets_drift",
                            status=CheckStatus.ERROR,
                            message=f"SealedSecret drift detected in {context.namespace}/{metadata.get('name')}",
                            details={
                                "namespace": context.namespace,
                                "sealed_secret": metadata.get("name"),
                                "method": "sealedsecrets",
                            },
                            run_id=context.run_id,
                        ))
        except Exception as e:
            # SealedSecrets controller might not be installed
            pass
        
        return results
    
    async def _get_expected_sops_content(self, secret_name: str, namespace: str) -> Optional[Dict]:
        """Get expected SOPS secret content from Git repo."""
        # This would typically read from a Git repo
        # For now, return None to indicate no expected content found
        # Implementation would read .sops.yaml or decrypt from Git
        return None
    
    async def _get_expected_sealedsecret(self, name: str, namespace: str) -> Optional[Dict]:
        """Get expected SealedSecret from Git repo."""
        return None
    
    def _compare_secrets(self, actual: Dict, expected: Dict) -> Dict:
        """Compare actual vs expected secret data."""
        drift = {}
        all_keys = set(actual.keys()) | set(expected.keys())
        
        for key in all_keys:
            actual_val = actual.get(key)
            expected_val = expected.get(key)
            
            if actual_val != expected_val:
                drift[key] = {
                    "actual": actual_val[:50] + "..." if actual_val and len(actual_val) > 50 else actual_val,
                    "expected": expected_val[:50] + "..." if expected_val and len(expected_val) > 50 else expected_val,
                }
        
        return drift