# Daemon architecture (narad #11)

The original "2000-line god object" no longer exists. `daemon/main.py` is 275 lines
and only wires components together. The split that was requested has already landed:

- `daemon/orchestrator.py` — task orchestration / agent loop
- `daemon/scheduler.py` — periodic checks and monitor loop
- `daemon/api.py` — FastAPI app + typed `EventType`/`StreamEvent` + `get_event_stream()`
  (this is the event bus; a separate `event_bus.py` would duplicate it)

No further split is warranted at this time. Revisit only if `main.py` grows again.
