"""
Scheduler for Narad.
Manages periodic plugin checks and run lifecycle with per-plugin poll intervals.
"""
import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime, timezone, timedelta
from typing import Any

from .api import EventType, StreamEvent, get_event_stream
from .plugins import plugin_registry
from .plugins.base import RunContext
from .state import Run

logger = logging.getLogger("narad.scheduler")


def _emit(event_type: EventType, run_id: int | None = None, **payload) -> None:
    """Publish a scheduler lifecycle event to the live Collider stream."""
    stream = get_event_stream()
    if not stream:
        return
    event = StreamEvent(
        type=event_type,
        run_id=run_id,
        payload=payload,
        sequence=stream._next_seq(),
    )
    asyncio.create_task(stream.publish(event))


@dataclass
class PluginSchedule:
    """Tracks scheduling state for a plugin."""
    name: str
    interval: int  # seconds
    last_run: datetime | None = None
    next_run: datetime | None = None
    enabled: bool = True
    
    def should_run(self, now: datetime) -> bool:
        if not self.enabled:
            return False
        if self.next_run is None:
            return True
        return now >= self.next_run
    
    def mark_run(self, now: datetime):
        self.last_run = now
        self.next_run = now + timedelta(seconds=self.interval)


class Scheduler:
    """Manages periodic plugin checks with per-plugin poll intervals."""
    
    def __init__(
        self,
        state_manager,
        plugins: dict[str, Any],
        rules_engine: Any | None = None,
        ollama_client: Any | None = None,
        alert_engine: Any | None = None,
        config: Any | None = None,
    ):
        self.state = state_manager
        self.plugins = plugins
        self.rules_engine = rules_engine
        self.ollama_client = ollama_client
        self.alert_engine = alert_engine
        self.config = config
        
        self.running = False
        self._tasks: list[asyncio.Task] = []
        self._current_run = None
        
        # Per-plugin scheduling
        self.plugin_schedules: dict[str, PluginSchedule] = {}
        self._init_schedules()
        
        # Default global poll interval from config
        self.global_poll_interval = 300
        if config and hasattr(config, 'narad'):
            self.global_poll_interval = config.narad.poll_interval
    
    def _init_schedules(self):
        """Initialize plugin schedules from config."""
        if not self.config or not hasattr(self.config, 'plugins'):
            return
            
        for plugin_name, plugin_config in self.config.plugins.__dict__.items():
            if isinstance(plugin_config, object) and hasattr(plugin_config, 'enabled'):
                if plugin_config.enabled:
                    getattr(plugin_config, 'poll_interval', 300)
                    self.plugin_schedules[plugin_config.name if hasattr(plugin_config, 'name') else plugin_name] = PluginSchedule(
                        name=plugin_name,
                        interval=plugin_config.poll_interval if hasattr(plugin_config, 'poll_interval') else 300,
                    )
    
    async def start(self):
        """Start the scheduler."""
        logger.info("Starting scheduler")
        
        # Create initial run
        await self._create_run()
        
        # Start periodic tasks
        self._tasks.append(asyncio.create_task(self._run_loop()))
        self._tasks.append(asyncio.create_task(self._monitor_loop()))
        
        logger.info("Scheduler started")
    
    async def stop(self):
        """Stop the scheduler."""
        if getattr(self, "_stopping", False):
            logger.info("Scheduler already stopping")
            return
        self._stopping = True
        logger.info("Stopping scheduler")
        
        # Cancel all tasks
        for task in self._tasks:
            task.cancel()
        
        # Wait for tasks to complete
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        
        # Finish current run
        if self._current_run:
            await self.state.finish_run(
                self._current_run.id,
                outcome="interrupted",
                details={"reason": "shutdown"}
            )
        
        logger.info("Scheduler stopped")
    
    async def _run_loop(self):
        """Main scheduler loop - checks every 10 seconds for due plugins."""
        while True:
            try:
                await asyncio.sleep(10)  # Check every 10 seconds
                
                # Runs span one global cycle, then close and reopen
                if self._current_run and (datetime.now(timezone.utc) - self._current_run.started_at).total_seconds() >= self.global_poll_interval:
                    finished_id = self._current_run.id
                    await self.state.finish_run(
                        finished_id,
                        outcome="ok",
                        details={"reason": "cycle_complete"},
                    )
                    _emit(EventType.RUN_COMPLETED, finished_id, outcome="ok", details={"reason": "cycle_complete"})
                    await self._create_run()
                
                # Check each plugin if it's due to run
                for plugin_name, schedule in self.plugin_schedules.items():
                    if schedule.should_run(datetime.now(timezone.utc)):
                        plugin = self.plugins.get(plugin_name)
                        if plugin:
                            logger.debug(f"Running scheduled check for {plugin_name}")
                            await self._run_plugin_check(plugin, plugin_name)
                            schedule.mark_run(datetime.now(timezone.utc))
                
                # Also run a full cycle periodically for any plugins not in schedule
                # or for global checks
                
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"Scheduler loop error: {e}")
                await asyncio.sleep(10)
    
    async def _run_plugin_check(self, plugin, plugin_name: str):
        """Run checks for a single plugin."""
        if not self._current_run:
            await self._create_run()
        
        
        context = RunContext(
            run_id=self._current_run.id,
            app_name="narad",
            environment="production",
            config={},
            state={},
        )
        
        logger.info(f"Running checks for {plugin_name} (run #{self._current_run.id})")
        
        try:
            results = await plugin.check(context)
            
            # Store results in run
            plugin_results_dict = {plugin_name: [r.to_dict() for r in results]}
            await self.state.update_run(
                self._current_run.id,
                plugin_results=plugin_results_dict,
            )
            
            # Evaluate rules for this plugin's results
            if self.rules_engine:
                rule_data = self._collect_rule_data({plugin_name: results})
                alerts = self.rules_engine.evaluate(rule_data)
                
                if alerts:
                    await self._process_alerts(alerts)
            
            # Run Ollama analysis for errors (if hybrid mode)
            if self.ollama_client:
                await self._run_ollama_analysis({plugin_name: results})
            
            _emit(EventType.RUN_ADVANCED, self._current_run.id, station=3, state="verify",
                  message=f"{plugin_name}: {len(results)} results")
            logger.info(f"Completed checks for {plugin_name} (run #{self._current_run.id}): {len(results)} results")
            
        except Exception as e:
            logger.error(f"Error in plugin check for {plugin_name}: {e}")
    
    async def _create_run(self) -> None:
        """Create a new monitoring run."""
        
        run = Run(
            app_name="narad",
            environment="production",
            status="running",
            details={"scheduler_started": True},
        )
        
        run_id = await self.state.create_run(run)
        self._current_run = await self.state.get_run(run_id)
        _emit(EventType.RUN_SPAWNED, run_id, app_name="narad", environment="production")
        logger.info(f"Created run #{run_id}")
    
    async def _run_checks_cycle(self):
        """Run a full cycle of plugin checks."""
        if not self._current_run:
            await self._create_run()
        
        run_id = self._current_run.id
        
        context = RunContext(
            run_id=run_id,
            app_name="narad",
            environment="production",
            config={},
            state={},
        )
        
        logger.info(f"Running checks for run #{run_id}")
        
        try:
            results = await plugin_registry.run_all_checks(context)
            
            # Process results
            all_results = []
            for plugin_results in results.values():
                all_results.extend(plugin_results)
            
            # Evaluate rules
            if self.rules_engine:
                rule_data = self._collect_rule_data(results)
                alerts = self.rules_engine.evaluate(rule_data)
                
                if alerts:
                    await self._process_alerts(alerts)
            
            # Run Ollama analysis for errors (if hybrid mode)
            if self.ollama_client:
                await self._run_ollama_analysis(results)
            
            # Store results in run
            plugin_results_dict = {name: [r.to_dict() for r in res] for name, res in results.items()}
            await self.state.update_run(
                run_id,
                plugin_results=plugin_results_dict,
            )
            
            logger.info(f"Completed checks for run #{run_id}: {len(all_results)} results")
            
        except Exception as e:
            logger.error(f"Error in checks cycle: {e}")
    
    def _collect_rule_data(self, results: dict[str, list]) -> dict:
        """Collect data for rules evaluation."""
        data = {}
        
        for plugin_results in results.values():
            for result in plugin_results:
                if result.details:
                    data.update(result.details)
        
        return data
    
    async def _process_alerts(self, alerts: list[dict]):
        """Process and send alerts."""
        if self.alert_engine:
            await self.alert_engine.process(alerts)
    
    async def _run_ollama_analysis(self, results: dict[str, list]):
        """Run Ollama analysis on error results."""
        error_logs = []
        for plugin_name, plugin_results in results.items():
            for result in plugin_results:
                if result.status.value in ("error", "warning"):
                    error_logs.append(f"[{plugin_name}] {result.message}: {result.details}")
        
        if error_logs and self.ollama_client:
            logs_text = "\n".join(error_logs)
            try:
                analysis = await self.ollama_client.analyze_logs(logs_text)
                logger.info(f"Ollama analysis: {analysis.get('summary', 'No summary')}")
            except Exception as e:
                logger.error(f"Ollama analysis failed: {e}")
    
    async def _monitor_loop(self):
        """Monitor loop for health checks."""
        while True:
            try:
                await asyncio.sleep(300)  # 5 minutes
                
                # Check if current run has been running too long
                if self._current_run:
                    elapsed = (datetime.now(timezone.utc) - self._current_run.started_at).total_seconds()
                    if elapsed > 3600:  # 1 hour max
                        logger.info("Run exceeded max duration, creating new run")
                        await self.state.finish_run(
                            self._current_run.id,
                            outcome="timeout",
                            details={"reason": "max_duration_exceeded"}
                        )
                        await self._create_run()
                        
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"Monitor loop error: {e}")
                await asyncio.sleep(60)
