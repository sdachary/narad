"""The dashboard in a real browser: the script runs, the stream lands, the buttons work.

The dashboard is narad's operator surface, so "the inline script parses and runs"
has to be proven in a browser - a structural test cannot see a thrown TypeError.
Headless Chrome over the DevTools protocol, loopback only, no network.

Skips (not fails) when node or a chrome binary is missing.
"""
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from http.server import ThreadingHTTPServer

import daemon.webui as webui

HERE = os.path.dirname(os.path.abspath(__file__))
PROBE = os.path.join(HERE, "scripts", "dashboard_probe.mjs")

if not shutil.which("node") or not os.path.exists(PROBE):
    print("test_dashboard_browser: skipped (no node)")
    sys.exit(0)

NOW = time.time()
STATE = {
    "runs": [{"id": 105, "title": "[P1.2b] Recurring detection UI", "status_in": "In Progress",
              "started": NOW - 30, "finished": NOW - 20, "outcome": "blocked:no-repo"},
             {"id": 104, "title": "[P1.2a] Recurring detection engine", "status_in": "In Progress",
              "started": NOW - 90, "finished": None, "outcome": None}],
    "events": [{"ts": NOW - 5, "kind": "run", "text": "run 105 finished"},
               {"ts": NOW - 30, "kind": "board", "text": "card 104 picked"}],
    "paused": False, "poll_seconds": 60, "ts": NOW, "cycle": {"last": NOW, "count": 3},
}


def serve(handler=webui.Handler):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    srv.db_state = lambda: dict(STATE, ts=time.time())
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


class AccessWalled(webui.Handler):
    """Cloudflare Access answers an unauthenticated /api/stream with a 302."""

    def do_GET(self):  # noqa: N802
        if self.path.startswith("/api/stream"):
            self.send_response(302)
            self.send_header("Location", "/cdn-cgi/access/login?kid=x")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        return webui.Handler.do_GET(self)


def probe(url, wait=4000):
    r = subprocess.run(["node", PROBE, url, str(wait)], capture_output=True, text=True, timeout=120)
    if r.returncode == 3:
        print("test_dashboard_browser: skipped (no chrome)")
        sys.exit(0)
    assert r.returncode == 0, f"probe failed: {r.returncode}\n{r.stderr[-2000:]}"
    return json.loads(r.stdout)


# --- 1. the healthy path: the script runs, the stream lands ------------------
srv, port = serve()
try:
    d = probe(f"http://127.0.0.1:{port}/")
finally:
    srv.shutdown(); srv.server_close()

s = d["state"]
assert d["errors"] == [], d["errors"]                     # no SyntaxError, no TypeError
assert s["headers"] == 1, s["headers"]                    # no duplicate <header>
assert s["duplicateIds"] == [], s["duplicateIds"]         # no duplicate id=led / id=status
assert s["runRows"] == 2, s["runRows"]                    # Runs rendered
assert s["evRows"] == 2, s["evRows"]                      # Event log rendered
assert s["status"] in ("idle", "working"), s["status"]     # the header left "connecting"
assert s["sseReadyState"] == 1, s["sseReadyState"]        # the EventSource is open
assert s["bannerVisible"] is False, s["bannerClass"]      # no false "connection lost"

# theme: the toggle must change the palette, not just an attribute
assert d["theme"]["before"] != d["theme"]["after"]["bg"], d["theme"]
assert d["theme"]["after"]["theme"] in ("light", "dark"), d["theme"]

# retry: the button must be a real, clickable target
rb = d["retryBox"]
assert rb and rb["h"] >= 16 and rb["w"] >= 40, rb        # not clipped to a 2px bar
assert rb["inViewport"] and rb["hitTarget"].startswith("BUTTON"), rb

# logout: it must end the Cloudflare Access session
assert any("/cdn-cgi/access/logout" in u for u in d["navs"]), d["navs"]

# --- 2. the Access-walled stream: the dashboard still works ------------------
srv, port = serve(AccessWalled)
try:
    d = probe(f"http://127.0.0.1:{port}/")
finally:
    srv.shutdown(); srv.server_close()

s = d["state"]
assert d["errors"] == [], d["errors"]
assert s["runRows"] == 2, s["runRows"]                    # /api/state filled the page
assert s["bannerVisible"] is False, "a walled stream must not raise a false alarm"
assert s["mode"] == "polling", s["mode"]                  # the header says what is happening

print("test_dashboard_browser: all assertions OK")
