"""
Kubernetes Health Plugin for Narad.
Monitors pods, nodes, certificates, and resources.
"""
import asyncio
from typing import List, Dict, Any, Optional
from datetime import datetime, timedelta
from .base import BasePlugin, CheckResult, RunContext, CheckStatus

try:
    from kubernetes import client, config
    from kubernetes.client.rest import ApiException
    K8S_AVAILABLE = True
except ImportError:
    K8S_AVAILABLE = False


class K8sPlugin(BasePlugin):
    """Kubernetes health and resource monitor."""
    
    name = "k8s"
    version = "1.0.0"
    poll_interval = 30
    
    def __init__(self, config: Dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.kubeconfig = config.get("kubeconfig")
        self.namespaces = config.get("namespaces", ["default"])
        self.checks = config.get("checks", ["pods", "nodes", "certificates", "resources"])
        self._v1: Optional[client.CoreV1Api] = None
        self._apps_v1: Optional[client.AppsV1Api] = None
        self._custom_objects: Optional[client.CustomObjectsApi] = None
        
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
        self._apps_v1 = client.AppsV1Api()
        self._custom_objects = client.CustomObjectsApi()
    
    async def check(self, context: RunContext) -> List[CheckResult]:
        """Run all configured K8s checks."""
        if not K8S_AVAILABLE or not self._v1:
            return [CheckResult(
                plugin=self.name,
                check="k8s",
                status=CheckStatus.WARNING,
                message="Kubernetes client not available",
                run_id=context.run_id,
            )]
        
        results = []
        
        if "pods" in self.checks:
            results.extend(await self._check_pods(context))
        if "nodes" in self.checks:
            results.extend(await self._check_nodes(context))
        if "certificates" in self.checks:
            results.extend(await self._check_certificates(context))
        if "resources" in self.checks:
            results.extend(await self._check_resources(context))
        
        return results
    
    async def _check_pods(self, context: RunContext) -> List[CheckResult]:
        results = []
        try:
            for ns in self.namespaces:
                pods = self._v1.list_namespaced_pod(ns, timeout_seconds=10)
                for pod in pods.items:
                    # Check pod phase
                    if pod.status.phase not in ["Running", "Succeeded"]:
                        results.append(CheckResult(
                            plugin=self.name,
                            check="pods",
                            status=CheckStatus.ERROR,
                            message=f"Pod {pod.metadata.name} in {ns} is {pod.status.phase}",
                            details={"namespace": ns, "pod": pod.metadata.name, "phase": pod.status.phase},
                            run_id=context.run_id,
                        ))
                    
                    # Check container restarts
                    for container_status in pod.status.container_statuses or []:
                        if container_status.restart_count > 5:
                            results.append(CheckResult(
                                plugin=self.name,
                                check="pods",
                                status=CheckStatus.WARNING,
                                message=f"Pod {pod.metadata.name} container {container_status.name} restarted {container_status.restart_count} times",
                                details={"namespace": ns, "pod": pod.metadata.name, "container": container_status.name, "restarts": container_status.restart_count},
                                run_id=context.run_id,
                            ))
                        
                        # Check container ready state
                        if not container_status.ready:
                            results.append(CheckResult(
                                plugin=self.name,
                                check="pods",
                                status=CheckStatus.WARNING,
                                message=f"Pod {pod.metadata.name} container {container_status.name} not ready",
                                details={"namespace": ns, "pod": pod.metadata.name, "container": container_status.name},
                                run_id=context.run_id,
                            ))
                    
                    # Check pod conditions
                    for condition in pod.status.conditions or []:
                        if condition.type == "Ready" and condition.status != "True":
                            results.append(CheckResult(
                                plugin=self.name,
                                check="pods",
                                status=CheckStatus.WARNING,
                                message=f"Pod {pod.metadata.name} not ready: {condition.message}",
                                details={"namespace": ns, "pod": pod.metadata.name, "condition": condition.type, "message": condition.message},
                                run_id=context.run_id,
                            ))
        except ApiException as e:
            if e.status != 404:
                print(f"Error checking pods: {e}")
        return results
    
    async def _check_nodes(self, context: RunContext) -> List[CheckResult]:
        results = []
        try:
            nodes = self._v1.list_node(timeout_seconds=10)
            for node in nodes.items:
                conditions = {c.type: c.status for c in node.status.conditions}
                
                # Check node readiness
                if conditions.get("Ready") != "True":
                    results.append(CheckResult(
                        plugin=self.name,
                        check="nodes",
                        status=CheckStatus.ERROR,
                        message=f"Node {node.metadata.name} not ready",
                        details={"node": node.metadata.name, "conditions": conditions},
                        run_id=context.run_id,
                    ))
                
                # Check resource pressure conditions
                for cond in ["MemoryPressure", "DiskPressure", "PIDPressure", "NetworkUnavailable"]:
                    if conditions.get(cond) == "True":
                        results.append(CheckResult(
                            plugin=self.name,
                            check="nodes",
                            status=CheckStatus.WARNING,
                            message=f"Node {node.metadata.name} has {cond}",
                            details={"node": node.metadata.name, "condition": cond},
                            run_id=context.run_id,
                        ))
                
                # Check node age for potential issues
                if node.metadata.creation_timestamp:
                    age = datetime.utcnow() - node.metadata.creation_timestamp.replace(tzinfo=None)
                    if age > timedelta(days=365):
                        results.append(CheckResult(
                            plugin=self.name,
                            check="nodes",
                            status=CheckStatus.WARNING,
                            message=f"Node {node.metadata.name} is over 1 year old ({age.days} days)",
                            details={"node": node.metadata.name, "age_days": age.days},
                            run_id=context.run_id,
                        ))
        except ApiException as e:
            print(f"Error checking nodes: {e}")
        return results
    
    async def _check_certificates(self, context: RunContext) -> List[CheckResult]:
        results = []
        try:
            # Check cert-manager certificates
            certs = self._custom_objects.list_cluster_custom_object(
                "cert-manager.io", "v1", "certificates", timeout_seconds=10
            )
            
            for cert in certs.get("items", []):
                spec = cert.get("spec", {})
                status = cert.get("status", {})
                metadata = cert.get("metadata", {})
                
                # Check cert expiration
                if "notAfter" in status:
                    try:
                        expiry = datetime.fromisoformat(status["notAfter"].replace("Z", "+00:00"))
                        days_remaining = (expiry - datetime.utcnow()).days
                        
                        if days_remaining < 0:
                            status_level = CheckStatus.ERROR
                            msg = f"Certificate {metadata.get('name')} in {metadata.get('namespace')} EXPIRED"
                        elif days_remaining < 7:
                            status_level = CheckStatus.ERROR
                            msg = f"Certificate {metadata.get('name')} expires in {days_remaining} days"
                        elif days_remaining < 30:
                            status_level = CheckStatus.WARNING
                            msg = f"Certificate {metadata.get('name')} expires in {days_remaining} days"
                        else:
                            continue
                        
                        results.append(CheckResult(
                            plugin=self.name,
                            check="certificates",
                            status=status_level,
                            message=msg,
                            details={
                                "cert_name": metadata.get("name"),
                                "namespace": metadata.get("namespace"),
                                "days_remaining": days_remaining,
                                "expiry": status["notAfter"],
                            },
                            run_id=context.run_id,
                        ))
                    except Exception:
                        pass
                
                # Check certificate readiness
                if not status.get("conditions", []):
                    results.append(CheckResult(
                        plugin=self.name,
                        check="certificates",
                        status=CheckStatus.WARNING,
                        message=f"Certificate {metadata.get('name')} has no status conditions",
                        details={"name": metadata.get("name"), "namespace": metadata.get("namespace")},
                        run_id=context.run_id,
                    ))
                else:
                    ready = any(c.get("type") == "Ready" and c.get("status") == "True" 
                              for c in status.get("conditions", []))
                    if not ready:
                        results.append(CheckResult(
                            plugin=self.name,
                            check="certificates",
                            status=CheckStatus.WARNING,
                            message=f"Certificate {metadata.get('name')} not ready",
                            details={"name": metadata.get("name"), "namespace": metadata.get("namespace")},
                            run_id=context.run_id,
                        ))
        except Exception as e:
            # cert-manager might not be installed
            pass
        return results
    
    async def _check_resources(self, context: RunContext) -> List[CheckResult]:
        results = []
        try:
            for ns in self.namespaces:
                pods = self._v1.list_namespaced_pod(ns, timeout_seconds=10)
                for pod in pods.items:
                    for container in pod.spec.containers:
                        if container.resources and container.resources.requests:
                            # Check if requests are set
                            if not container.resources.limits:
                                results.append(CheckResult(
                                    plugin=self.name,
                                    check="resources",
                                    status=CheckStatus.WARNING,
                                    message=f"Pod {pod.metadata.name} container {container.name} has requests but no limits",
                                    details={"namespace": ns, "pod": pod.metadata.name, "container": container.name},
                                    run_id=context.run_id,
                                ))
        except ApiException as e:
            print(f"Error checking resources: {e}")
        return results