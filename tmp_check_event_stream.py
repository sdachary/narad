import sys
sys.path.insert(0, "/app")
import asyncio
import daemon.config as cfg
import daemon.db as db
from daemon.api import get_event_stream, init_event_stream
from daemon.api import create_webui_app
import daemon.state as state

async def main():
    # Initialize state
    state_mgr = state.StateManager("/data")
    await state_mgr.initialize()

    # Initialize event stream
    es = init_event_stream(state.StateManager("/data"))
    print("Event stream:", es)
    print("Subscribers:", len(es._subscribers))

asyncio.run(main())