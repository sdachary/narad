"""Scheduler lifecycle events reach the live Collider stream."""
import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from daemon import scheduler
from daemon.api import EventType


class FakeStream:
    def __init__(self):
        self.published = []

    def _next_seq(self):
        return 7

    async def publish(self, event):
        self.published.append(event)


def test_emit_publishes_typed_event():
    stream = FakeStream()

    async def run():
        with patch.object(scheduler, "get_event_stream", return_value=stream):
            scheduler._emit(EventType.RUN_SPAWNED, 42, app_name="narad")
            await asyncio.sleep(0)

    asyncio.run(run())
    assert len(stream.published) == 1
    event = stream.published[0]
    assert event.type == EventType.RUN_SPAWNED
    assert event.run_id == 42
    assert event.payload["app_name"] == "narad"
    assert event.sequence == 7


def test_emit_is_noop_without_stream():
    async def run():
        with patch.object(scheduler, "get_event_stream", return_value=None):
            scheduler._emit(EventType.RUN_ADVANCED, 1)
            await asyncio.sleep(0)

    asyncio.run(run())  # no exception


def test_plugin_check_emits_run_advanced():
    """The live scheduler path (_run_plugin_check) emits, not the dead _run_checks_cycle."""
    stream = FakeStream()
    result = MagicMock()
    result.to_dict.return_value = {"check": "ok"}
    plugin = MagicMock()
    plugin.check = AsyncMock(return_value=[result])
    state = MagicMock()
    state.update_run = AsyncMock()

    sched = scheduler.Scheduler(state, {"health": plugin})
    sched._current_run = SimpleNamespace(id=99, started_at=datetime.now(timezone.utc))

    async def run():
        with patch.object(scheduler, "get_event_stream", return_value=stream):
            await sched._run_plugin_check(plugin, "health")
            await asyncio.sleep(0)

    asyncio.run(run())
    assert any(e.type == EventType.RUN_ADVANCED and e.run_id == 99 for e in stream.published)
