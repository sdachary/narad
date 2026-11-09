"""
Certificate Expiry Monitoring Plugin for Narad.
Monitors Let's Encrypt, cert-manager, and internal certificates.
"""
import asyncio
import ssl
import subprocess
from typing import List, Dict, Any, Optional
from datetime import datetime, timedelta
from urllib.parse import urlparse
from .base import BasePlugin, CheckResult, RunContext, CheckStatus

try:
    from kubernetes import client, config
    from kubernetes.client.rest import ApiException
    K8S_AVAILABLE = True
except ImportError:
    K8S_AVAILABLE = False


class CertsPlugin(BasePlugin):
    """Certificate expiry monitoring for Let's Encrypt, cert-manager, and internal certs."""
    
    name = "certs"
    version = "1.0.0"
    poll_interval = 86400  # 24 hours default
    
    def __init__(self, config: Dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.kubeconfig = config.get("kubeconfig")
        self.checks = config.get("checks", ["letsencrypt", "internal", "certmanager"])
        self.domains = config.get("domains", [])
        self.poll_interval = config.get("poll_interval", 86400)
        self.thresholds = {
            "critical": config.get("critical_days", 7),
            "warning": config.get("warning_days", 30),
        }
        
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
        self._custom_objects = client.CustomObjectsApi()
    
    async def check(self, context: RunContext) -> List[CheckResult]:
        """Run all configured certificate checks."""
        results = []
        
        if "letsencrypt" in self.checks:
            results.extend(await self._check_letsencrypt(context))
        
        if "internal" in self.checks:
            results.extend(await self._check_internal_certs(context))
        
        if "certmanager" in self.checks and K8S_AVAILABLE:
            results.extend(await self._check_certmanager(context))
        
        return results
    
    async def _check_letsencrypt(self, context: RunContext) -> List[CheckResult]:
        """Check Let's Encrypt certificates via certbot or ACME."""
        results = []
        
        try:
            # Try to run certbot certificates command
            proc = await asyncio.create_subprocess_exec(
                "certbot", "certificates",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, stderr = await proc.communicate()
            
            if proc.returncode != 0:
                return [CheckResult(
                    plugin=self.name,
                    check="letsencrypt",
                    status=CheckStatus.WARNING,
                    message=f"certbot command failed: {stderr.decode()}",
                    run_id=context.run_id,
                )]
            
            # Parse certbot output
            output = stdout.decode()
            results.extend(self._parse_certbot_output(output, context.run_id))
            
        except FileNotFoundError:
            # certbot not installed
            pass
        except Exception as e:
            print(f"Error checking Let's Encrypt certs: {e}")
        
        return []
    
    def _parse_certbot_output(self, output: str, run_id: int) -> List[CheckResult]:
        """Parse certbot certificates output."""
        results = []
        lines = output.split('\n')
        current_cert = {}
        
        for line in lines:
            line = line.strip()
            if line.startswith("Certificate Name:"):
                if current_cert:
                    # Process previous cert
                    pass
                current_cert = {"name": line.split(":", 1)[1].strip()}
            elif "Expiry Date:" in line:
                date_str = line.split(":", 1)[1].strip()
                try:
                    expiry = datetime.strptime(date_str, "%b %d, %Y")
                    days = (expiry - datetime.utcnow()).days
                    if days < 0:
                        status = CheckStatus.ERROR
                        msg = f"Certificate EXPIRED ({abs(days)} days ago)"
                    elif days < 7:
                        status = CheckStatus.ERROR
                        msg = f"Certificate expires in {days} days"
                    elif days < 30:
                        status = CheckStatus.WARNING
                        msg = f"Certificate expires in {days} days"
                    else:
                        continue
                    
                    return [CheckResult(
                        plugin=self.name,
                        check="letsencrypt",
                        status=status,
                        message=f"Let's Encrypt cert expires in {days} days",
                        details={"cert_name": current_cert.get("name", "unknown"), "days_remaining": days, "expiry": str(expiry)},
                        run_id=run_id,
                    )]
                except Exception:
                    pass
        
        return []
    
    async def _check_internal_certs(self, context: RunContext) -> List[CheckResult]:
        """Check certificates on configured domains (internal check)."""
        results = []
        
        endpoints = []
        # domains: ["host.name"] or [{"name": "...", "url": "https://..."}]
        for d in (self.domains or []):
            if isinstance(d, dict):
                url = d.get("url", f"https://{d.get('name', '?')}")
                endpoints.append((d.get("name", url), url, d.get("port", 443)))
            else:
                endpoints.append((d, f"https://{d}", 443))
        
        for name, url, port in endpoints:
            try:
                results.extend(await self._check_tls_endpoint(name, url, port, context.run_id))
            except Exception as e:
                print(f"Error checking {name}: {e}")
        
        return results
    
    async def _check_tls_endpoint(self, name: str, url: str, port: int, run_id: int) -> List[CheckResult]:
        """Check TLS certificate on an endpoint."""
        results = []
        
        try:
            # For HTTPS endpoints
            if url.startswith("https://"):
                parsed = urlparse(url)
                host = parsed.hostname
                port = parsed.port or 443
                
                cert = ssl.get_server_certificate((host, port))
                
                # _test_decode_cert needs a file path, not PEM contents
                import tempfile, os
                with tempfile.NamedTemporaryFile(suffix=".pem", delete=False, mode="w") as pem:
                    pem.write(cert)
                    pem_path = pem.name
                try:
                    x509 = ssl._ssl._test_decode_cert(pem_path)
                finally:
                    os.unlink(pem_path)
                
                expiry_str = x509.get("notAfter", "")
                if expiry_str:
                    expiry = datetime.strptime(expiry_str, "%b %d %H:%M:%S %Y %Z")
                    days = (expiry - datetime.utcnow()).days
                    
                    if days < 0:
                        status = CheckStatus.ERROR
                        msg = f"Certificate for {name} EXPIRED ({abs(days)} days ago)"
                    elif days < 7:
                        status = CheckStatus.ERROR
                        msg = f"Certificate for {name} expires in {days} days"
                    elif days < 30:
                        status = CheckStatus.WARNING
                        msg = f"Certificate for {name} expires in {days} days"
                    else:
                        return []
                    
                    return [CheckResult(
                        plugin=self.name,
                        check="internal_certs",
                        status=status,
                        message=msg,
                        details={"endpoint": name, "host": host, "days_remaining": days, "expiry": str(expiry)},
                        run_id=run_id,
                    )]
        except Exception as e:
            return [CheckResult(
                plugin=self.name,
                check="internal_certs",
                status=CheckStatus.WARNING,
                message=f"Failed to check {name} certificate: {str(e)}",
                run_id=run_id,
            )]
        
        return []
    
    async def _check_certmanager(self, context: RunContext) -> List[CheckResult]:
        """Check cert-manager certificates in Kubernetes."""
        results = []
        
        try:
            from kubernetes import client, config
            config.load_incluster_config()
            custom_objects = client.CustomObjectsApi()
            
            certs = custom_objects.list_cluster_custom_object(
                "cert-manager.io", "v1", "certificates"
            )
            
            for cert in certs.get("items", []):
                metadata = cert.get("metadata", {})
                status = cert.get("status", {})
                
                # Check expiry
                if "notAfter" in status:
                    try:
                        expiry = datetime.fromisoformat(status["notAfter"].replace("Z", "+00:00"))
                        days = (expiry - datetime.utcnow()).days
                        
                        if days < 0:
                            status_level = CheckStatus.ERROR
                            msg = f"Cert-manager cert {metadata.get('name')} EXPIRED"
                        elif days < 7:
                            status_level = CheckStatus.ERROR
                            msg = f"Cert-manager cert {metadata.get('name')} expires in {days} days"
                        elif days < 30:
                            status_level = CheckStatus.WARNING
                            msg = f"Cert-manager cert {metadata.get('name')} expires in {days} days"
                        else:
                            continue
                        
                        results.append(CheckResult(
                            plugin=self.name,
                            check="certmanager",
                            status=status_level,
                            message=msg,
                            details={
                                "cert_name": metadata.get("name"),
                                "namespace": metadata.get("namespace"),
                                "days_remaining": days,
                                "expiry": status["notAfter"],
                            },
                            run_id=context.run_id,
                        ))
                    except Exception:
                        pass
                
                # Check readiness
                conditions = status.get("conditions", [])
                if not conditions:
                    results.append(CheckResult(
                        plugin=self.name,
                        check="certmanager",
                        status=CheckStatus.WARNING,
                        message=f"Certificate {metadata.get('name')} has no status conditions",
                        details={"name": metadata.get("name"), "namespace": metadata.get("namespace")},
                        run_id=context.run_id,
                    ))
                else:
                    ready = any(c.get("type") == "Ready" and c.get("status") == "True" 
                              for c in conditions)
                    if not ready:
                        results.append(CheckResult(
                            plugin=self.name,
                            check="certmanager",
                            status=CheckStatus.WARNING,
                            message=f"Certificate {metadata.get('name')} not ready",
                            details={"name": metadata.get("name"), "namespace": metadata.get("namespace")},
                            run_id=context.run_id,
                        ))
                        
        except Exception as e:
            # cert-manager might not be installed
            pass
        
        return results