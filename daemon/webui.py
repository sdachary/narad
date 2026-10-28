"""Dashboard spine: stdlib http.server thread serving / + /api/state (2s client polling).
SSE + node graph + Framer Motion reload comes later on this same endpoint contract."""
import json
import logging
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import daemon.config as cfg

log = logging.getLogger("narad.webui")
STATE = {}  # refreshed by main loop each cycle


def snapshot(conn) -> dict:
    runs = [dict(r) for r in conn.execute(
        "SELECT id, title, status_in, started, finished, outcome FROM runs ORDER BY id DESC LIMIT 12")]
    for r in runs:
        r["age"] = (r["started"] and f'{r["started"]:.0f}') or None
    events = [dict(e) for e in conn.execute("SELECT ts, kind, text FROM events ORDER BY ts DESC LIMIT 25")]
    return {"runs": runs, "events": events, "paused": STATE.get("paused", False),
            "poll_seconds": cfg.POLL_SECONDS, "ts": STATE.get("ts", 0)}


PAGE = """<!doctype html><html><head><meta charset=utf-8><title>narad</title>
<script src=https://cdn.tailwindcss.com></script>
<style>body{background:#0a0e14;color:#aebac8;font-family:ui-monospace,monospace}
.dot{width:10px;height:10px;border-radius:50%;box-shadow:0 0 12px #34d399;}
.pulse{animation:p 2s infinite}@keyframes p{0%,100%{opacity:.4}50%{opacity:1}}
.card{background:#111823;border:1px solid #1d2838;border-radius:10px}</style></head>
<body class="p-6 max-w-5xl mx-auto">
<div class="flex items-center gap-3 mb-6">
  <div id="dot" class="dot pulse"></div>
  <h1 class="text-lg tracking-widest">N A R A D</h1>
  <span id="paused" class="text-xs ml-2"></span>
  <span class="text-xs text-slate-500 ml-auto" id="ts">cost: $0.00</span>
</div>
<div id="cur" class="card p-4 mb-6 text-sm"></div>
<h2 class="text-xs tracking-widest text-slate-500 mb-2">RUNS</h2>
<div id="runs" class="space-y-2 mb-8 text-sm"></div>
<h2 class="text-xs tracking-widest text-slate-500 mb-2">EVENT STREAM</h2>
<div id="events" class="card p-4 text-xs space-y-1"></div>
<script>
async function tick(){
  try{
    const s = await (await fetch("/api/state")).json();
    const dot=document.getElementById("dot");
    dot.style.background=s.paused?"#f59e0b":"#34d399";
    document.getElementById("paused").textContent=s.paused?"PAUSED":"ACTIVE";
    document.getElementById("ts").textContent=new Date(s.ts*1000).toLocaleTimeString();
    const running=s.runs.filter(r=>!r.finished);
    document.getElementById("cur").textContent=running[0]?
      ("RUNNING #"+running[0].id+" "+running[0].title+" ["+running[0].status_in+"]"):"IDLE — waiting for board";
    document.getElementById("runs").innerHTML=s.runs.map(r=>{
      const c=r.finished?(r.outcome&&r.outcome.startsWith("ok")?"#34d399":r.outcome&&r.outcome.startsWith("planned")?"#60a5fa":"#f87171"):"#f59e0b";
      return `<div class="card p-2 flex gap-3"><span style="color:${c}">●</span>
      <span class="flex-1 truncate">${r.title||"(no title)"} <span class="text-slate-500">[${r.status_in}]</span></span>
      <span class="text-xs text-slate-400">${String(r.outcome||"running").slice(0,40)}</span></div>`}).join("");
    document.getElementById("events").innerHTML=s.events.map(e=>
      `<div><span class="text-slate-600">${new Date(e.ts*1000).toLocaleTimeString()}</span> <span class="text-slate-300">${e.kind}</span> ${e.text}</div>`).join("")
      || "<div class=text-slate-600>(quiet)</div>";
  }catch(e){ dot.style.background="#f87171" }
}
tick(); setInterval(tick,2000);
</script></body></html>"""


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, ctype, body: bytes):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):  # noqa: N802
        if self.path.startswith("/api/state"):
            try:
                body = json.dumps(self.db_state()).encode()
                self._send(200, "application/json", body)
            except Exception as e:  # noqa: BLE001
                log.exception("state error")
                self._send(500, "application/json", json.dumps({"error": str(e)}).encode())
        else:
            self._send(200, "text/html; charset=utf-8", PAGE.encode())

    def db_state(self):
        return self.server.db_state()  # type: ignore[attr-defined]
    def log_message(self, *a):  # silence per-request noise
        return


def start_webui(conn, state) -> None:
    port = int(cfg.CFG.get("web_port", 8082))
    srv = ThreadingHTTPServer(("0.0.0.0", port), Handler)

    def loop():
        def get_state():
            snap = snapshot(conn)
            snap["paused"] = state["paused"]
            snap["ts"] = __import__("time").time()
            return snap
        srv.db_state = get_state  # type: ignore[attr-defined]
        srv.serve_forever()

    threading.Thread(target=loop, daemon=True).start()
    log.info("webui on :%s", port)
