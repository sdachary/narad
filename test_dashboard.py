"""The dashboard page: structure, theme, banner, logout and the ETag.

Guards the defect that froze the page on 2026-11-06: one missing ")" in the
inline theme line made the WHOLE inline script fail to parse, so connect(),
toggleTheme() and logout() never existed, the banner CSS never matched the
markup (it styled .banner, the markup had id="banner"), and the page sat on
"connecting" with an empty Runs + Event log.

No network: the server is a loopback ThreadingHTTPServer.
"""
import hashlib
import re
import shutil
import subprocess
import tempfile
import threading
from http.server import ThreadingHTTPServer

import httpx

import daemon.webui as webui

PAGE = webui.PAGE

# --- structure: one header, one of each id, no orphan markup -----------------
assert PAGE.count("<header>") == 1, PAGE.count("<header>")
assert PAGE.count("</header>") == 1, PAGE.count("</header>")
for _id in ("led", "status", "conn", "banner", "runs", "events", "mode"):
    assert PAGE.count(f'id="{_id}"') == 1, f"id={_id}: {PAGE.count(f'id=\"{_id}\"')}"
# the banner CSS selector and the markup must agree, or the bar is always visible
assert '<div id="banner" class="banner">' in PAGE, "banner element lost its class"

# --- theme: the toggle sets data-theme, so a light palette must exist --------
assert ':root[data-theme="light"]' in PAGE, "no light theme variables"
assert 'html.setAttribute("data-theme"' in PAGE or 'setAttribute("data-theme"' in PAGE, "toggle does not set data-theme"
assert "function toggleTheme()" in PAGE, "no theme toggle"

# --- logout: the wall is Cloudflare Access, so log out of Access -------------
assert '"/cdn-cgi/access/logout"' in PAGE, "logout does not end the Access session"
assert "will be enabled in next release" not in PAGE, "logout is still a stub"

# --- banner: a real bar, its Retry button has to be clickable ----------------
_banner_css = re.search(r"\.banner\{([^}]*)\}", PAGE).group(1)
assert "height:2px" not in _banner_css, "the banner clips its own content: " + _banner_css
assert "padding" in _banner_css, "the banner has no padding: " + _banner_css
assert 'onclick="retry()"' in PAGE, "the Retry button is not wired"

# --- every element the script reaches for must exist in the markup -----------
for _id in set(re.findall(r'getElementById\("([^"]+)"\)', PAGE)):
    assert f'id="{_id}"' in PAGE, f"script reaches for #{_id}, the markup has no such id"

# --- the inline script must parse (node is optional; the browser test is the
#     real proof, this is the cheap early warning) ---------------------------
_m = re.search(r"<script>(.*?)</script>", PAGE, re.S)
assert _m, "no inline script"
if shutil.which("node"):
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as _f:
        _f.write(_m.group(1))
        _name = _f.name
    _r = subprocess.run(["node", "--check", _name], capture_output=True, text=True)
    assert _r.returncode == 0, "the inline script does not parse:\n" + _r.stderr

# --- the ETag must follow the content, or browsers keep a stale page --------
assert webui.ETAG != 'W/"narad-console-20261105"', "the ETag is still a constant"
assert webui.ETAG == 'W/"narad-' + hashlib.sha256(PAGE.encode()).hexdigest()[:16] + '"', webui.ETAG

srv = ThreadingHTTPServer(("127.0.0.1", 0), webui.Handler)
srv.db_state = lambda: {"runs": [], "events": [], "paused": False, "ts": 0}
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
try:
    with httpx.Client(timeout=10) as c:
        r = c.get(f"http://127.0.0.1:{port}/")
        assert r.status_code == 200, r.status_code
        assert r.text == PAGE, "the served page differs from PAGE"
        etag = r.headers["etag"]
        assert etag == webui.ETAG, etag

        # a browser holding the old hardcoded ETag must get the new page
        r2 = c.get(f"http://127.0.0.1:{port}/", headers={"If-None-Match": 'W/"narad-console-20261105"'})
        assert r2.status_code == 200, f"stale ETag served a 304: {r2.status_code}"

        # the current ETag still revalidates
        r3 = c.get(f"http://127.0.0.1:{port}/", headers={"If-None-Match": etag})
        assert r3.status_code == 304, r3.status_code
finally:
    srv.shutdown()
    srv.server_close()

print("test_dashboard: all assertions OK")
