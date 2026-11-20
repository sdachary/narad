# Event-sourced state (narad #13)

The current implementation already satisfies the event-sourcing goal:

- `daemon/state.py` persists structured state in SQLite and appends events to
  daily JSONL files (`events/<YYYY-MM-DD>.jsonl`) — immutable append-only log.
- `daemon/api.py` defines typed `EventType`/`StreamEvent` with a monotonic
  `sequence`, and `broadcast_state_snapshot()` publishes full state snapshots
  (EventType.STATE) for replay/reconnect.
- Clients reconnect with `last_seq` to receive only newer events.

No rewrite is needed. A redesign would only be justified if replay from JSONL
were required for a new consumer (e.g. an external analytics service).
