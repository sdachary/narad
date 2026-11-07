"""The command center in a real browser: the script runs, the canvas renders, charts appear, controls work.

The center is narad's immersive operator surface, so "the inline script parses and runs"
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
PROBE = os.path.join(HERE, "scripts", "center_probe.mjs")

if not shutil.which("node") or not os.path.exists(PROBE):
    print("test_center_browser: skipped (no node)")
    sys.exit(0)

NOW = time.time()
STATE = {
    "runs": [
        {"id": 105, "title": "[P1.2b] Recurring detection UI", "status_in": "In Progress",
         "started": NOW - 30, "finished": NOW - 20, "outcome": "blocked:no-repo"},
        {"id": 104, "title": "[P1.2a] Recurring detection engine", "status_in": "In Progress",
         "started": NOW - 90, "finished": None, "outcome": None},
        {"id": 103, "title": "[P1.1] Dashboard redesign", "status_in": "Done",
         "started": NOW - 3600, "finished": NOW - 1800, "outcome": "ok"},
    ],
    "events": [
        {"ts": NOW - 5, "kind": "run", "text": "run 105 finished"},
        {"ts": NOW - 30, "kind": "board", "text": "card 104 picked"},
        {"ts": NOW - 60, "kind": "run", "text": "run 103 completed"},
        {"ts": NOW - 120, "kind": "action", "text": "merge approved"},
    ],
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


def probe(url, wait=10000):
    r = subprocess.run(["node", PROBE, url, str(wait)], capture_output=True, text=True, timeout=180)
    if r.returncode == 3:
        print("test_center_browser: skipped (no chrome)")
        sys.exit(0)
    if r.returncode != 0:
        print(f"probe failed: {r.returncode}")
        print(f"stderr: {r.stderr[-3000:]}")
        print(f"stdout: {r.stdout[-3000:]}")
    assert r.returncode == 0, f"probe failed: {r.returncode}\n{r.stderr[-3000:]}"
    return json.loads(r.stdout)


# --- 1. the healthy path: the script runs, the stream lands ------------------
srv, port = serve()
try:
    d = probe(f"http://127.0.0.1:{port}/center")
finally:
    srv.shutdown(); srv.server_close()

s = d["state"]
fs = d["finalState"]
assert d["errors"] == [], d["errors"]                     # no SyntaxError, no TypeError
assert s["headers"] == 1, s["headers"]                    # no duplicate <header>
assert s["duplicateIds"] == [], s["duplicateIds"]         # no duplicate ids
assert s["canvasExists"], "canvas #stage missing"
assert s["canvasWidth"] > 0 and s["canvasHeight"] > 0, "canvas has zero size"
assert fs["metaNodes"] >= 0, fs["metaNodes"]
assert fs["metaParticles"] >= 0, fs["metaParticles"]
assert fs["metaReady"] is True, "SSE never connected: " + str(fs["metaMode"])
assert fs["timelineItems"] >= 3, fs["timelineItems"]        # timeline rendered
assert fs["chartTokens"] and fs["chartLatency"] and fs["chartMem"], "charts missing"
assert fs["donutChart"], "donut chart missing"
assert fs["donutValue"] and fs["donutValue"].endswith("%"), "donut value missing"
assert fs["sliders"] >= 4, fs["sliders"]                    # sliders rendered
assert s["themeBtn"], "theme button missing"
assert s["logoutBtn"], "logout button missing"
assert s["pauseBtn"], "pause button missing"
assert s["killBtn"], "kill button missing"
assert s["cmdForm"], "console form missing"
assert s["cmdKey"] and s["cmdText"], "console inputs missing"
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

# --- 2. the Access-walled stream: the center still works ------------------
srv, port = serve(AccessWalled)
try:
    d = probe(f"http://127.0.0.1:{port}/center")
finally:
    srv.shutdown(); srv.server_close()

fs = d["finalState"]
assert d["errors"] == [], d["errors"]
assert fs["timelineItems"] >= 3, fs["timelineItems"]        # /api/state filled the page
assert d["state"]["bannerVisible"] is False, "a walled stream must not raise a false alarm"
assert fs["metaMode"] == "polling", fs["metaMode"]          # the header says what is happening

print("test_center_browser: all assertions OK")