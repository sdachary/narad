"""
Main entry point for Narad.
"""
import asyncio
import logging
import signal
import sys
from typing import Optional

from .config import load_config
from .state import StateManager
from .scheduler import Scheduler
from .api import create_webui_app as create_app
from .plugins import plugin_registry
from .plugins.github import GitHubPlugin, GitLabPlugin
from .ai import RulesEngine, OllamaClient
from .alerts import AlertEngine, TelegramNotifier
from .api import create_webui_app

logger = logging.getLogger("narad")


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
        self.ollama_client: Optional[OllamaClient] = None
        self.alert_engine: Optional[Any] = None
        self.telegram_notifier: Optional[Any] = None
        
        # Plugin registry
        self.plugins = {}
    
    async def initialize(self):
        """Initialize all components."""
        # Setup logging
        logging.basicConfig(
            level=getattr(logging, self.config.narad.log_level),
            format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
        )
        
        # Initialize state manager
        self.state = StateManager(self.config.narad.data_dir)
        await self.state.initialize()
        
        # Initialize AI components
        if self.config.ai.enabled:
            self.rules_engine = RulesEngine()
            
            if self.config.ai.strategy in ("ollama", "hybrid"):
                self.ollama_client = OllamaClient(
                    host=self.config.ai.ollama.host,
                    model=self.config.ai.ollama.model,
                    timeout=self.config.ai.ollama.timeout,
                )
        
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
        
        # Initialize scheduler
        self.scheduler = Scheduler(
            state_manager=self.state,
            plugins=self.plugins,
            rules_engine=self.rules_engine,
            ollama_client=self.ollama_client,
            alert_engine=self.alert_engine,
            config=self.config,
        )
        
        # Create web app
        self.app = create_webui_app(self)
        
        logger.info("Narad initialized successfully")
    
    async def _initialize_plugins(self):
        """Initialize all enabled plugins."""
        from .plugins.github import GitHubPlugin, GitLabPlugin
        
        # Register plugin classes
        from .plugins import plugin_registry
        plugin_registry.register_class(GitHubPlugin)
        plugin_registry.register_class(GitLabPlugin)
        # TODO: Register other plugins
        
        # Create plugin instances from config
        plugin_configs = {
            "github": self.config.plugins.github,
            "gitlab": self.config.plugins.gitlab,
            # TODO: Add other plugins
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
        
        logger.info("Narad started on port 8082")
        
        # Wait for shutdown signal
        try:
            await server_task
        except asyncio.CancelledError:
            pass
    
    async def shutdown(self):
        """Graceful shutdown."""
        logger.info("Shutting down Narad...")
        self.running = False
        
        if self.scheduler:
            await self.scheduler.stop()
        
        if self.state:
            await self.state.close()
        
        logger.info("Narad shutdown complete")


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
        loop.close()


if __name__ == "__main__":
    main()