"""Mon1: the SSE stream sends a `: ping` heartbeat even when the state is unchanged.

The old code compared the whole snapshot, but "ts" changes every second, so the
state event fired every second and the heartbeat branch was unreachable.
"""
import threading
import time

import httpx
from http.server import ThreadingHTTPServer

import daemon.webui as webui

webui.HEARTBEAT_SECONDS = 1  # keep the check fast

srv = ThreadingHTTPServer(("127.0.0.1", 0), webui.Handler)
srv.db_state = lambda: {"runs": [], "events": [], "paused": False, "ts": time.time()}
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

try:
    lines = []
    with httpx.stream("GET", f"http://127.0.0.1:{port}/api/stream", timeout=10) as r:
        assert r.status_code == 200, r.status_code
        assert r.headers["content-type"] == "text/event-stream", r.headers
        deadline = time.time() + 4
        for line in r.iter_lines():
            lines.append(line)
            if time.time() > deadline:
                break
    assert any(line.startswith(": ping") for line in lines), lines
    assert sum(1 for line in lines if line.startswith("event: state")) <= 2, lines
finally:
    srv.shutdown()
    srv.server_close()

print("test_sse: all assertions OK")
