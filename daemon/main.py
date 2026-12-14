"""
Main entry point for Narad.
"""
import asyncio
import logging
import os
import json
import signal
from typing import Optional, Any

from .config import load_config
from . import config as cfg
from .state import StateManager
from .scheduler import Scheduler
from .plugins import plugin_registry
from .ai import RulesEngine, CloudAIClient, CloudProvider
from .alerts import AlertEngine, TelegramNotifier
from .api import create_webui_app

logger = logging.getLogger("narad")


def _build_license_manager(config, data_dir):
    """A LicenseManager, or a disabled one when no public key is compiled in."""
    from .license import LicenseManager

    pubkey_hex = (os.environ.get("NARAD_LICENSE_PUBKEY")
                  or getattr(getattr(config, "narad", None), "license_pubkey", "")
                  or "")
    if not pubkey_hex:
        logger.info("no NARAD_LICENSE_PUBKEY configured; licence checks disabled (free tier)")
        return LicenseManager(b"")
    try:
        pubkey = bytes.fromhex(pubkey_hex)
    except ValueError:
        logger.error("NARAD_LICENSE_PUBKEY is not hex; licence checks disabled")
        return LicenseManager(b"")
    return LicenseManager(pubkey, state_path=os.path.join(str(data_dir), "license.json"))


class Narad:
    """Main Narad application."""
    
    def __init__(self, config_dir: str = "/app/config", data_dir: str = "/data"):
        self.config = load_config(config_dir)
        self.data_dir = data_dir
        self.state: Optional[StateManager] = None
        self.scheduler: Optional[Scheduler] = None
        self.app = None
        self.running = False
        
        # Components
        self.rules_engine: Optional[RulesEngine] = None
        self.cloud_ai_client: Optional[Any] = None
        self.alert_engine: Optional[Any] = None
        self.telegram_notifier: Optional[Any] = None
        
        # Plugin registry
        self.plugins = {}
        self.pause = {"paused": False}
    
    async def initialize(self):
        """Initialize all components."""
        # Setup logging
        # Structured logs: JSON by default so Loki/Promtail can parse them.
        # Set LOG_FORMAT=text for human-readable local dev.
        _logfmt = os.environ.get("LOG_FORMAT", "json")
        class _JSONFormatter(logging.Formatter):
            def format(self, record):
                payload = {"ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
                           "level": record.levelname, "logger": record.name,
                           "msg": record.getMessage()}
                if record.exc_info:
                    payload["exc"] = self.formatException(record.exc_info)
                return json.dumps(payload, default=str)
        logging.basicConfig(
            level=logging.INFO,
            format="%(message)s",
            handlers=[logging.StreamHandler()],
        )
        if _logfmt == "json":
            for h in logging.getLogger().handlers:
                h.setFormatter(_JSONFormatter())
        # Optional OTLP traces: emit minimal span records to the configured
        
        # Initialize state manager
        self.state = StateManager(self.config.narad.data_dir)

        # Licence: verified offline from a public key compiled in, so startup
        # never waits on the network. The phone-home runs in the background and
        # only refreshes last_seen/revocation; a failure there is a warning, not
        # an error. See daemon/license.py for the fail-open/fail-closed split.
        self.license = _build_license_manager(self.config, self.data_dir)
        await self.state.initialize()
        
        # Initialize AI components - Multi-provider with fallback
        if self.config.ai.enabled:
            self.rules_engine = RulesEngine()
            
            if self.config.ai.strategy in ("cloud", "hybrid", "ollama"):
                # Build preferred provider list from config
                preferred = []
                provider_order = getattr(self.config.ai, "provider_order", ["groq", "openrouter", "ollama"])
                
                for provider_name in provider_order:
                    try:
                        provider = CloudProvider(provider_name)
                        preferred.append(provider)
                    except ValueError:
                        logger.warning(f"Unknown AI provider: {provider_name}")
                
                if not preferred:
                    # Default fallback order
                    preferred = [CloudProvider.GROQ, CloudProvider.OPENROUTER, CloudProvider.OLLAMA]
                
                self.cloud_ai_client = CloudAIClient(
                    preferred_providers=preferred,
                    ollama_host=self.config.ai.ollama.host,
                    ollama_model=self.config.ai.ollama.model,
                    timeout=self.config.ai.ollama.timeout,
                    enable_fallback=self.config.ai.strategy in ("hybrid", "cloud"),
                )
                
                # Health check providers
                health = await self.cloud_ai_client.health_check()
                healthy = [p.value for p, h in health.items() if h]
                logger.info(f"AI Providers healthy: {healthy}")
        
        # Initialize alert engine
        self.telegram_notifier = TelegramNotifier(
            bot_token=self.config.notifications.telegram.bot_token,
            allowed_users=self.config.notifications.telegram.allowed_users,
            parse_mode=self.config.notifications.telegram.parse_mode,
        )
        
        self.alert_engine = AlertEngine(
            notifiers=[self.telegram_notifier],
            dedup_window=300,
        )
        
        # Initialize plugins
        await self._initialize_plugins()
        
        # Initialize scheduler - pass cloud_ai_client as ollama_client for backward compatibility
        self.scheduler = Scheduler(
            state_manager=self.state,
            plugins=self.plugins,
            rules_engine=self.rules_engine,
            ollama_client=self.cloud_ai_client,  # Pass cloud_ai_client as ollama_client for backward compatibility
            alert_engine=self.alert_engine,
            config=self.config,
        )
        
        # Create web app
        self.app = create_webui_app(self)
        
        logger.info("Narad initialized successfully")
    
    async def _initialize_plugins(self):
        """Initialize all enabled plugins."""
        
        # Plugin classes are discovered automatically by daemon.plugins (narad #12).
        
        # Create plugin instances from config
        plugin_configs = {
            "github": self.config.plugins.github,
            "gitlab": self.config.plugins.gitlab,
            "k8s": self.config.plugins.k8s,
            "secrets": self.config.plugins.secrets,
            "certs": self.config.plugins.certs,
            "system": self.config.plugins.system,
            "logs": self.config.plugins.logs,
            "health": self.config.plugins.health,
            "security": self.config.plugins.security,
            "nisha": self.config.plugins.nisha,
        }
        
        for name, plugin_config in plugin_configs.items():
            if plugin_config.enabled:
                plugin = plugin_registry.create_plugin(name, plugin_config.config, self.state)
                if plugin:
                    self.plugins[name] = plugin
                    logger.info(f"Initialized plugin: {name}")
    
    async def start(self):
        """Start the application."""
        self.running = True

        # Licence refresh off the critical path: a slow or dead licence server
        # must never delay the dashboard. The offline check already ran during
        # initialize(), so this only refreshes last_seen and learns revocations.
        asyncio.create_task(self._refresh_license())
        
        # Start scheduler
        await self.scheduler.start()
        
        # Start web server
        import uvicorn
        config = uvicorn.Config(
            self.app,
            host="0.0.0.0",
            port=8082,
            log_level="info",
        )
        server = uvicorn.Server(config)
        
        # Run server in background
        server_task = asyncio.create_task(server.serve())

        # v2 agent loop (G1-G4): Notion poll -> act -> check-watcher + Telegram
        # commands. Fail-safe: missing creds disables the agent, observer runs on.
        missing = cfg.check_env()
        if missing:
            logger.warning("agent loop disabled - missing env: %s", ", ".join(missing))
        else:
            import httpx
            import daemon.db as agent_db
            import daemon.orchestrator as orchestrator

            self._agent_client = httpx.AsyncClient()
            conn = agent_db.open_db()
            self._agent_task = asyncio.create_task(
                orchestrator.agent_run(self._agent_client, conn, {"paused": False}))
            logger.info("agent loop started (GitHub Project poll %ss, check-watcher 600s)",
                        cfg.POLL_SECONDS)

        logger.info("Narad started on port 8082")
        
        # Wait for shutdown signal
        try:
            await server_task
        except asyncio.CancelledError:
            pass
    
    async def shutdown(self):
        """Graceful shutdown."""
        if getattr(self, "_shutting_down", False):
            logger.info("Shutdown already in progress")
            return
        self._shutting_down = True
        logger.info("Shutting down Narad...")
        self.running = False
        
        # Cancel agent task first
        agent = getattr(self, "_agent_task", None)
        if agent:
            agent.cancel()
            client = getattr(self, "_agent_client", None)
            if client:
                await client.aclose()
            # Wait for agent task to finish its cleanup
            try:
                await agent
            except asyncio.CancelledError:
                pass
        
        # Then stop scheduler (which may finish current run)
        if self.scheduler:
            await self.scheduler.stop()
        
        if self.state:
            await self.state.close()
        
        if hasattr(self, 'cloud_ai_client') and self.cloud_ai_client:
            await self.cloud_ai_client.close()
        
        logger.info("Narad shutdown complete")


    async def _refresh_license(self):
        """Phone home without blocking or raising. Log the outcome, move on."""
        try:
            status = await asyncio.to_thread(self.license.phone_home)
            if status.licensed:
                logger.info("licence ok: tier=%s state=%s", status.tier, status.state)
            else:
                logger.warning("licence %s: %s", status.state, status.message)
        except Exception as error:  # noqa: BLE001 - a licence check never breaks the daemon
            logger.warning("licence refresh failed (ignored): %s", error)

    def license_status(self) -> dict:
        """Current licence view, for /api/license and the 402 guard."""
        return self.license.status().to_dict()


def main():
    """Main entry point."""
    import argparse
    
    parser = argparse.ArgumentParser(description="Narad - Security & DevOps Observer")
    parser.add_argument("--config-dir", default="/app/config", help="Config directory")
    parser.add_argument("--data-dir", default="/data", help="Data directory")
    args = parser.parse_args()
    
    narad = Narad(config_dir=args.config_dir, data_dir=args.data_dir)
    
    # Handle shutdown signals
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    
    def signal_handler():
        logger.info("Received shutdown signal")
        asyncio.create_task(narad.shutdown())
    
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, signal_handler)
    
    try:
        loop.run_until_complete(narad.initialize())
        loop.run_until_complete(narad.start())
    except KeyboardInterrupt:
        pass
    finally:
        loop.run_until_complete(narad.shutdown())
        # Give background DB operations time to flush
        asyncio.set_event_loop(loop)
        loop.run_until_complete(asyncio.sleep(0.5))
        loop.close()


if __name__ == "__main__":
    main()