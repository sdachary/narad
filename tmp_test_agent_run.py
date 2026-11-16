import sys
sys.path.insert(0, "/app")
import asyncio
import daemon.config as cfg
import daemon.db as db
from daemon.api import get_event_stream, init_event_stream
from daemon import orchestrator
import daemon.db as db
import daemon.state as state

async def main():
    # Initialize state
    state_mgr = state.StateManager("/data")
    await state_mgr.initialize()

    # Initialize event stream
    init_event_stream(state.StateManager("/data"))
    
    # Open database
    conn = db.open_db()
    print("Database connection:", conn)
    
    # Test individual functions
    import daemon.orchestrator as orchestrator
    
    # Test that we can call the functions without error
    print("Testing orchestrator functions...")
    
    # Test pick_next
    from daemon.orchestrator import pick_next
    import daemon.notion as notion
    
    client = __import__("httpx").AsyncClient()
    try:
        pages = await notion.fetch_open_tasks(client)
        print(f"Fetched {len(pages)} pages from Notion")
        
        page = pick_next(pages, conn, cfg.CFG["status_priority"])
        if page:
            print(f"Picked page: {page.get('title', 'N/A')}")
        else:
            print("No page to pick")
        
        # Test checkwatch.tick (not async)
        import daemon.checkwatch as checkwatch
        checkwatch.tick(conn, lambda msg: print(f"Checkwatch: {msg}"))
        print("Checkwatch tick completed")
        
        # Test needsyou
        import daemon.needsyou as ny
        ny.init_schema()
        await ny.send_daily_ping(client)
        print("Needsyou ping test completed")
        
    except Exception as e:
        print(f"Error: {e}")
        import traceback
        traceback.print_exc()
    finally:
        pass

asyncio.run(main())