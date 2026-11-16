import sys
sys.path.insert(0, "/app")
import asyncio
import httpx
import daemon.db as db
import daemon.orchestrator as orchestrator

async def test():
    client = __import__("httpx").AsyncClient()
    conn = db.open_db()
    try:
        await orchestrator.agent_run(client, conn, {"paused": False})
    except Exception as e:
        print(f"Error: {e}")
        import traceback
        traceback.print_exc()
    finally:
        await client.aclose()

asyncio.run(test())