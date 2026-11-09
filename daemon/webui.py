"""Dashboard: stdlib http.server; SSE (/api/stream) push of snapshot changes with
/api/state polling fallback. Client renders keyed rows incrementally - data changes
animate in, the page never blanks or reshuffles. /api/state contract unchanged."""
import asyncio
import json
import hashlib
import logging
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import httpx

import daemon.auth as auth
import daemon.commands as commands
import daemon.config as cfg
import daemon.db as db
from daemon.center import center_page
from daemon.theme import TOKENS_CSS

MAX_BODY = 64 * 1024

# actions a read-only surface may trigger (the hub facade asks questions, it never acts)
READ_ONLY_ACTIONS = {"status", "help"}

# SSE keepalive comment cadence (Cloudflare cuts idle streams around 100s)
HEARTBEAT_SECONDS = 15


def _qint(query: str, name: str, default: int) -> int:
    try:
        return int((parse_qs(query).get(name) or [default])[0])
    except (TypeError, ValueError):
        return default

log = logging.getLogger("narad.webui")
STATE = {}  # refreshed by main loop each cycle


# Module-level poll_seconds that can be set by the application
POLLS_SECONDS = 300

def snapshot(conn) -> dict:
    runs = [dict(r) for r in conn.execute(
        "SELECT id, title, status_in, started, finished, outcome FROM runs ORDER BY id DESC LIMIT 15")]
    events = [dict(e) for e in conn.execute("SELECT ts, kind, text FROM events ORDER BY ts DESC LIMIT 40")]
    return {"runs": runs, "events": events, "paused": STATE.get("paused", False),
            "poll_seconds": POLLS_SECONDS, "ts": STATE.get("ts", 0),
            "cycle": {"last": STATE.get("last_cycle", 0), "count": STATE.get("cycles", 0)}}


PAGE = """<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>narad</title>
<style>
/*TOKENS*/
*{margin:0;box-sizing:border-box}
::selection{background:var(--selection)}
::-webkit-scrollbar{width:10px;height:10px}
::-webkit-scrollbar-thumb{background:var(--line-strong);border-radius:5px;border:2px solid var(--bg)}
::-webkit-scrollbar-track{background:transparent}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px;border-radius:2px}
html{-webkit-text-size-adjust:100%}
body{background:var(--bg);color:var(--fg);font:400 13.5px/1.55 var(--sans);
  max-width:860px;margin:0 auto;padding:28px 24px 64px;}
.wrap{max-width:none}
a{color:var(--info)}

/* skip navigation */
.skip-link{position:absolute;left:-1000px;top:auto;width:1px;height:1px;overflow:hidden;padding:0;margin:0;background:none;border:none;z-index:100}
.skip-link:focus{position:fixed;left:24px;top:24px;width:auto;height:auto;background:var(--panel);color:var(--fg);padding:8px 16px;z-index:100}

/* header */
header{display:flex;align-items:center;gap:14px;margin-bottom:34px}
.word{font:600 15px/1 var(--mono);letter-spacing:.01em}
.idledot{width:7px;height:7px;border-radius:50%;flex:none}
.led-run{background:var(--run);box-shadow:0 0 6px rgba(217,164,65,.55);animation:pulse 1.6s ease-in-out infinite}
.led-idle{background:var(--ok);opacity:.7}
.led-pause{background:var(--info);opacity:.8}
.led-dead{background:var(--err)}
@keyframes pulse{0%,100%{opacity:.45}50%{opacity:1}}
.status{font:500 11.5px var(--mono);color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.conn{margin-left:auto;font:400 11.5px var(--mono);color:var(--faint);display:flex;gap:14px;white-space:nowrap}
.conn b{color:var(--muted);font-weight:500;font-variant-numeric:tabular-nums}
.header-actions{margin-left:18px;display:flex;gap:8px;align-items:center}
.header-actions button{font:500 11.5px var(--mono);background:transparent;color:var(--muted);
  border:1px solid var(--line-strong);border-radius:6px;padding:5px 10px;cursor:pointer}
.header-actions button:hover{border-color:var(--focus);color:var(--focus)}
.header-actions a{font:500 11.5px var(--mono);color:var(--muted);text-decoration:none;
  border:1px solid var(--line-strong);border-radius:6px;padding:5px 10px}
.header-actions a:hover{border-color:var(--focus);color:var(--focus)}
.header-actions button.theme-toggle{padding:6px 8px;display:grid;place-items:center}
.header-actions svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.6;
  stroke-linecap:round;stroke-linejoin:round}
@media(max-width:560px){.conn{display:none}}

/* degraded banner - a real bar: the Retry button has to be clickable */
.banner{display:none;position:sticky;top:0;z-index:20;align-items:center;justify-content:flex-end;
  gap:12px;padding:9px 0;margin-bottom:18px;border-bottom:1px solid var(--err)}
.banner.show{display:flex}
.banner span{font:500 11.5px var(--mono);color:var(--err)}
.banner button{padding:4px 10px;font:500 11px var(--mono);background:transparent;color:var(--err);
  border:1px solid var(--err);border-radius:4px;cursor:pointer}
.banner button:hover{background:var(--err);color:var(--bg)}

/* current */
.current{border:1px solid var(--line);border-radius:12px;background:var(--panel);
  padding:18px 20px;margin-bottom:40px;position:relative;overflow:hidden}
.current.idle{color:var(--muted)}
.bar{position:absolute;left:0;top:0;height:1px;width:40%;background:var(--run);
  box-shadow:0 0 8px rgba(217,164,65,.4)}
.current.running .bar{animation:sweep 2.2s cubic-bezier(.4,0,.2,1) infinite}
@keyframes sweep{0%{left:-40%}100%{left:100%}}
.cur-title{font-size:14.5px;font-weight:550}
.cur-meta{margin-top:5px;font:400 11.5px var(--mono);color:var(--muted);font-variant-numeric:tabular-nums}
.cur-idle{font:400 12px var(--mono)}

/* sections */
h2{font:600 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--faint);
  margin-bottom:2px}
section{margin-bottom:44px}
/* more space above heading than below its content's sibling rows */
.rows{border-top:1px solid var(--line)}

/* run rows: flat log, hairline-separated, not cards */
.run{display:flex;align-items:baseline;gap:14px;padding:11px 2px;border-bottom:1px solid var(--line)}
.run .dot{width:8px;height:8px;border-radius:50%;flex:none;align-self:center}
.run .title{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.run .link{color:var(--muted);font:400 12px var(--mono);flex:none}
.run .outcome{font:400 12px var(--mono);color:var(--muted);flex:none;max-width:34%;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}
.c-ok{background:var(--ok)}.c-err{background:var(--err)}.c-run{background:var(--run)}
.c-info{background:var(--info)}.c-na{background:var(--faint)}
.live-run{animation:arrive .35s ease-out both}
@keyframes arrive{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}

/* event log */
.ev{display:flex;gap:12px;padding:7px 2px;border-bottom:1px solid var(--line);
  font:400 12.5px/1.5 var(--mono)}
.ev .t{color:var(--faint);flex:none;font-variant-numeric:tabular-nums}
.ev .k{flex:none;font-weight:500;min-width:74px;text-align:right}
.ev .x{color:var(--muted);min-width:0;word-break:break-word}
.ev .x b{color:var(--fg);font-weight:500}
.k-board{color:var(--info)}.k-run{color:var(--run)}.k-tg{color:var(--ok)}
.k-approve{color:var(--ok)}.k-err{color:var(--err)}.k-other{color:var(--muted)}

.empty{padding:18px 2px;color:var(--faint);font:400 12px var(--mono)}

/* owner console - the web page replaces the old TUI */
.console{border:1px solid var(--line);border-radius:10px;background:var(--panel);
  padding:13px 15px;margin-bottom:38px}
.console form{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.console input{background:transparent;color:var(--fg);border:1px solid var(--line-strong);
  border-radius:6px;padding:7px 10px;font:400 12.5px var(--mono)}
.console input:focus{outline:2px solid var(--focus);outline-offset:1px}
.console #cmdKey{width:190px;font-size:11.5px}
.console #cmdText{flex:1;min-width:200px}
.console button{font:500 11.5px var(--mono);background:transparent;color:var(--fg);
  border:1px solid var(--line-strong);border-radius:6px;padding:7px 13px;cursor:pointer}
.console button:hover{border-color:var(--focus);color:var(--focus)}
.console .out{margin-top:10px;font:400 12px/1.5 var(--mono);color:var(--muted);
  white-space:pre-wrap;word-break:break-word}
.console .out.err{color:var(--err)}

@media (prefers-reduced-motion:reduce){
  .led-run,.current.running .bar,.live-run,.arrive{animation:none}
}
</style>
<script>
"use strict";
let es=null, pollTimer=null, degraded=false, pollHits=0, lastSig="";
let runsBox, evBox, cur, led, stEl, modeEl, keyEl, cmdEl, outEl;

function fmtAgo(ts){ if(!ts) return ""; const s=Math.max(0,(Date.now()/1000)-ts);
  if(s<60) return Math.floor(s)+"s"; if(s<3600) return Math.floor(s/60)+"m";
  if(s<86400) return Math.floor(s/3600)+"h"; return Math.floor(s/86400)+"d"; }
function fmtDur(a,b){ if(!a) return ""; const s=Math.floor((b||Date.now()/1000)-a);
  if(s<60) return s+"s"; if(s<3600) return Math.floor(s/60)+"m"+("0"+(s%60)).slice(-2)+"s";
  return Math.floor(s/3600)+"h"+("0"+Math.floor(s%3600/60)).slice(-2)+"m"; }
function cls(o){ if(!o) return "c-run"; if(o.startsWith("ok"))return"c-ok";
  if(o.startsWith("planned")||o.startsWith("blocked"))return"c-info"; return"c-err"; }
function now(){ return new Date().toLocaleTimeString([], {hour12:false}); }

/* header clock keeps the page alive between pushes */
setInterval(()=>{ const el=document.getElementById("clock"); if(el) el.textContent=now(); },1000);

function renderState(s){
  // header identity
  led.className="idledot "+(s.paused?"led-pause":s.runs.some(r=>!r.finished)?"led-run":"led-idle");
  stEl.textContent=s.paused?"paused":s.runs.some(r=>!r.finished)?"working":"idle";

  const running=s.runs.filter(r=>!r.finished)[0];
  if(running){
    cur.classList.add("running");cur.classList.remove("idle");
    cur.querySelector(".cur-title").textContent=running.title||"(no title)";
    document.getElementById("curMeta").textContent="#"+running.id+" · "+running.status_in
      +" · run "+fmtDur(running.started,null)+" so far";
  } else {
    cur.classList.remove("running");cur.classList.add("idle");
    cur.querySelector(".cur-title").textContent="Waiting on the board";
    document.getElementById("curMeta").textContent="polling every "+s.poll_seconds+"s";
  }

  // runs: keyed rows, append/preorder only - no full innerHTML wipe
  const seen=new Set();
  for(const r of s.runs){
    seen.add(String(r.id));
    let row=document.querySelector('[data-run="'+r.id+'"]');
    if(!row){
      row=document.createElement("div");row.className="run live-run";row.dataset.run=r.id;
      row.innerHTML='<span class="dot"></span><span class="title"></span><span class="link"></span><span class="outcome"></span>';
      const first=runsBox.firstElementChild;
      first?runsBox.insertBefore(row,first):runsBox.appendChild(row);
    }
    row.children[0].className="dot "+cls(r.outcome||"0");
    row.children[1].textContent=r.title||"(no title)";
    row.children[2].textContent="@"+r.status_in;
    row.children[3].textContent=r.finished?fmtDur(r.started,r.finished):fmtDur(r.started,null)+" ·";
    row.children[3].classList.toggle("c-run",!r.finished);
  }
  for(const row of [...runsBox.children]) if(!seen.has(row.dataset.run)) row.remove();
  window.lastRunIds=seen;   // the poll fallback uses this to back off when nothing changed

  // events: keyed by ts, newest on top
  const eseen=new Set();
  for(const e of s.events){
    const k=String(e.ts)+"|"+e.kind; eseen.add(k);
    let row=document.querySelector('[data-ev="'+CSS.escape(k)+'"]');
    if(!row){
      row=document.createElement("div");row.className="ev live-run";row.dataset.ev=k;
      row.innerHTML='<span class="t"></span><span class="k"></span><span class="x"></span>';
      const first=evBox.firstElementChild;
      first?evBox.insertBefore(row,first):evBox.appendChild(row);
    }
    row.children[0].textContent=new Date(e.ts*1000).toLocaleTimeString([], {hour12:false});
    row.children[1].textContent=e.kind;
    row.children[1].className="k "+(e.kind.startsWith("board")?"k-board":e.kind.startsWith("run")?"k-run"
      :e.kind.startsWith("error")?"k-err":e.kind.includes("tg")||e.kind.includes("approve")?"k-tg":"k-other");
    row.children[2].textContent=e.text;
  }
  for(const row of [...evBox.children]) if(!eseen.has(row.dataset.ev.replace(/^data-ev="|"/g,""))) row.remove();

  if(!s.runs.length) runsBox.innerHTML='<div class="empty">No runs yet - the board is quiet.</div>';
  if(!s.events.length) evBox.innerHTML='<div class="empty">Quiet since start.</div>';
}

function onState(s){
  if(degraded){ degraded=false; clearBanner(); }
  renderState(s);
}

/* the banner is the operator's alarm: it must only fire when the STATE is
   unreachable, not when the push stream is. A blocked SSE with a working
   /api/state is a degraded *mode*, shown in the header, not an outage. */
function setBanner(text,label,fn){
  const b=document.getElementById("banner");
  b.querySelector("span").textContent=text;
  const btn=b.querySelector("button");
  btn.textContent=label; btn.onclick=fn;
  b.classList.add("show");
}
function clearBanner(){ document.getElementById("banner").classList.remove("show"); }
function setMode(m){ if(modeEl) modeEl.textContent=m; }

async function fetchState(){
  try{
    const r=await fetch("/api/state",{credentials:"include",cache:"no-store"});
    const ct=r.headers.get("content-type")||"";
    if(!ct.includes("json")){        // Cloudflare Access answered with its login page
      setBanner("Cloudflare Access session expired - reload to sign in","Reload",
        ()=>location.reload());
      setMode("sign-in");
      return false;
    }
    if(!r.ok) throw new Error("HTTP "+r.status);
    onState(await r.json());
    return true;
  }catch(e){
    setBanner("connection lost - retrying","Retry",retry);
    setMode("offline");
    return false;
  }
}

function startPoll(){
  if(pollTimer) return;
  pollTimer=setInterval(pollTick,4000);
}
function stopPoll(){ if(pollTimer){clearInterval(pollTimer);pollTimer=null;} }
async function pollTick(){
  const ok=await fetchState();
  if(!ok) return;
  // back off when nothing changed (the board is quiet most of the time)
  const sig=(window.lastRunIds?Array.from(window.lastRunIds).join(","):"");
  pollHits=(sig===lastSig)?pollHits+1:0;
  lastSig=sig;
  if(pollHits>=3&&pollTimer){ clearInterval(pollTimer); pollTimer=setInterval(pollTick,30000); }
}

function connect(){
  if(es) es.close();
  // relative URL: works on localhost, the tailnet origin or the public hostname
  es=new EventSource("/api/stream", {withCredentials: true});
  es.addEventListener("state",ev=>{ try{onState(JSON.parse(ev.data));}catch(e){} });
  es.onopen=()=>{ stopPoll(); degraded=false; clearBanner(); setMode("live"); };
  es.onerror=()=>{
    // Cloudflare Access answers an unauthenticated /api/stream with a 302 to its
    // login page, so the EventSource errors. The state fetch may still work:
    // poll instead, and only alarm when that fails too.
    startPoll();
    if(!degraded){ degraded=true; setMode("polling"); }
  };
}
function retry(){ fetchState(); connect(); }
function poll(){ fetchState(); }
// owner console: one POST path, the same dispatch the Telegram surface uses
function initConsole(){
  keyEl.value=sessionStorage.getItem("naradKey")||"";
  keyEl.addEventListener("input",()=>sessionStorage.setItem("naradKey",keyEl.value));
  document.getElementById("cmdForm").addEventListener("submit",async(e)=>{
    e.preventDefault();
    const raw=cmdEl.value.trim(); if(!raw) return;
    const parts=(raw.charAt(0)==="/"?raw.slice(1):raw).split(" ").filter(Boolean);
    outEl.classList.remove("err");
    try{
      const r=await fetch("/api/cmd",{method:"POST",credentials:"include",
        headers:{"Content-Type":"application/json","Authorization":"Bearer "+(keyEl.value||"")},
        body:JSON.stringify({action:parts[0],arg:parts[1]||null})});
      const j=await r.json();
      outEl.textContent=j.reply||j.error||JSON.stringify(j);
      if(!r.ok) outEl.classList.add("err");
      cmdEl.value="";
    }catch(err){ outEl.classList.add("err"); outEl.textContent="request failed: "+err; }
  });
}

// Theme management - the toggle sets data-theme on <html>; the CSS carries both palettes
function applyTheme(t){
  document.documentElement.setAttribute("data-theme",t);
  localStorage.setItem("theme",t);
  document.querySelectorAll(".theme-toggle").forEach(b=>
    b.setAttribute("aria-pressed",String(t==="dark")));
}
function toggleTheme(){
  applyTheme(document.documentElement.getAttribute("data-theme")==="dark"?"light":"dark");
}
// logout = end the Cloudflare Access session - that is what actually guards this page
function logout(){ location.href="/cdn-cgi/access/logout"; }

/* every DOM lookup happens here, after the parser finished: one null element used
   to throw and kill the whole script - and with it connect(), toggleTheme() and
   logout(), which is why the dashboard sat on "connecting" and the buttons did nothing. */
function init(){
  runsBox=document.getElementById("runs"); evBox=document.getElementById("events");
  cur=document.getElementById("current"); led=document.getElementById("led");
  stEl=document.getElementById("status"); modeEl=document.getElementById("mode");
  keyEl=document.getElementById("cmdKey"); cmdEl=document.getElementById("cmdText");
  outEl=document.getElementById("cmdOut");
  applyTheme(localStorage.getItem("theme") ||
    (window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"));
  initConsole();
  fetchState();   // paint from the snapshot first - the dashboard works even if the stream is walled
  connect();      // then switch to push
}
document.addEventListener("DOMContentLoaded",init);
</script></head>
<body>
<a href="#main" class="skip-link">Skip to content</a>
<div id="banner" class="banner"><span>connection lost - retrying</span><button onclick="retry()">Retry</button></div>
<header>
  <span class="word">narad</span>
  <span id="led" class="idledot led-dead"></span>
  <span id="status" class="status">connecting</span>
  <span class="conn" id="conn"><span id="mode">connecting</span><b id="clock"></b></span>
  <div class="header-actions">
    <a href="/center" title="the command center">Center</a>
    <button class="theme-toggle" onclick="toggleTheme()" aria-label="Toggle theme (light/dark)" aria-pressed="true">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4v16"/></svg>
    </button>
    <button class="logout-btn" onclick="logout()" aria-label="Log out of Cloudflare Access">Logout</button>
  </div>
</header>
<main id="main">
<div id="current" class="current idle">
  <div class="bar"></div>
  <div class="cur-title">Connecting</div>
  <div class="cur-meta" id="curMeta"></div>
</div>

<section class="console" aria-label="Owner console">
  <form id="cmdForm" autocomplete="off">
    <input id="cmdKey" type="password" placeholder="owner key" aria-label="Owner key (NARAD_API_TOKEN)">
    <input id="cmdText" type="text" placeholder="/status  /pause  /resume  /digest  /veto 12  /merge 12  /revert 12"
           aria-label="Command">
    <button type="submit">Send</button>
  </form>
  <div class="out" id="cmdOut" role="status"></div>
</section>

<section>
  <h2>Runs</h2>
  <div id="runs" class="rows"></div>
</section>

<section>
  <h2>Event log</h2>
  <div id="events" class="rows"></div>
</section>
</main>
</body></html>""".replace("/*TOKENS*/", TOKENS_CSS)


ETAG = 'W/"narad-' + hashlib.sha256(PAGE.encode()).hexdigest()[:16] + '"'
CENTER_HTML = center_page()
CENTER_ETAG = 'W/"narad-center-' + hashlib.sha256(CENTER_HTML.encode()).hexdigest()[:16] + '"'
class Handler(BaseHTTPRequestHandler):
    def _send(self, code, ctype, body: bytes, extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):  # noqa: N802
        # Health check endpoint
        if self.path == "/health":
            self._send(200, "text/plain", b"healthy")
            return
        if self.path == "/api/healthz":  # liveness: no I/O, safe for monitors
            self._send(200, "application/json", b'{"ok":true}')
            return
        if self.path.startswith("/api/stats"):
            self._send(200, "application/json",
                       json.dumps(db.stats(self.server.conn)).encode())
            return
        if self.path.startswith("/api/lessons"):
            after = _qint(urlparse(self.path).query, "after", 0)
            limit = _qint(urlparse(self.path).query, "limit", 200)
            rows = db.read_lessons(after=after)
            hi = max([int(r.get("seq") or 0) for r in rows], default=after)
            self._send(200, "application/json",
                       json.dumps({"count": len(rows), "high_water": hi,
                                   "lessons": rows[-limit:] if limit > 0 else rows}).encode())
            return
        if self.path.startswith("/api/cards"):
            q = parse_qs(urlparse(self.path).query)
            want = (q.get("status") or [""])[0].strip().lower()
            limit = _qint(urlparse(self.path).query, "limit", 50)
            try:
                cards = asyncio.run(_cards())
            except Exception as e:  # noqa: BLE001 - Notion down must not kill the dashboard
                log.exception("cards failed")
                self._send(502, "application/json", json.dumps({"error": str(e)[:300]}).encode())
                return
            if want:
                cards = [c for c in cards if want in str(c.get("status", "")).lower()]
            self._send(200, "application/json",
                       json.dumps({"total": len(cards), "cards": cards[:max(limit, 0)]}).encode())
            return
        # ETag / If-None-Match conditional GET for main page
        if self.path == "/":
            if_none_match = self.headers.get('If-None-Match')
            if if_none_match == ETAG:
                self.send_response(304, 'OK')
                self.send_header("Content-type", "text/html")
                self.end_headers()
                return
        if self.path == "/center":
            if self.headers.get('If-None-Match') == CENTER_ETAG:
                self.send_response(304, 'OK')
                self.send_header("Content-type", "text/html")
                self.end_headers()
                return
            self._send(200, "text/html; charset=utf-8", CENTER_HTML.encode(),
                       extra={
                           "Cache-Control": "no-cache, no-store, must-revalidate",
                           "Pragma": "no-cache",
                           "Expires": "0",
                           "ETag": CENTER_ETAG
                       })
            return
        if self.path.startswith("/api/stream"):
            self._stream()
        elif self.path.startswith("/api/state"):
            try:
                body = json.dumps(self.db_state()).encode()
                # ETag for API conditional GET
                body_hash = hashlib.sha256(body).hexdigest()[:16]
                etag = f'W/"narad-state-{body_hash}"'
                if_none_match = self.headers.get('If-None-Match')
                if if_none_match == etag:
                    self.send_response(304, 'OK')
                    self.send_header("Content-type", "application/json")
                    self.end_headers()
                    return
                self._send(200, "application/json", body, extra={"ETag": etag})
            except Exception:  # noqa: BLE001
                log.exception("state error")
                self._send(500, "application/json", b'{"error":"state error"}')
        else:
            self._send(200, "text/html; charset=utf-8", PAGE.encode(),
                       extra={
                           "Cache-Control": "no-cache, no-store, must-revalidate",
                           "Pragma": "no-cache",
                           "Expires": "0",
                           "ETag": ETAG
                       })

    def do_POST(self):  # noqa: N802
        """Control API. Fail-closed: without NARAD_API_TOKEN set this answers 503."""
        if not auth.token():
            self._send(503, "application/json", b'{"error":"control API disabled (no token)"}')
            return
        if not auth.check(self.headers.get("Authorization")):
            self._send(401, "application/json", b'{"error":"unauthorized"}')
            return
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = 0
        if n > MAX_BODY:
            self._send(413, "application/json", b'{"error":"body too large"}')
            return
        try:
            body = json.loads(self.rfile.read(n) or b"{}") if n else {}
        except ValueError:
            self._send(400, "application/json", b'{"error":"invalid json"}')
            return
        conn, pause = self.server.conn, self.server.pause
        path = self.path.split("?")[0].rstrip("/") or "/"
        try:
            if path == "/api/cmd":
                out = asyncio.run(commands.execute(conn, pause, str(body.get("action", "")),
                                                  body.get("arg"), reply=str(body.get("reply") or "")))
            elif path.startswith("/api/approve/"):
                out = asyncio.run(commands.execute(conn, pause, "approve", path.rsplit("/", 1)[1]))
            elif path.startswith("/api/reject/"):
                out = asyncio.run(commands.execute(conn, pause, "reject", path.rsplit("/", 1)[1]))
            elif path == "/api/ask":
                out = asyncio.run(_ask(conn, pause, str(body.get("text") or ""),
                                       read_only=bool(body.get("read_only"))))
            elif path == "/api/card":
                out = asyncio.run(_card(str(body.get("title") or ""), str(body.get("desc") or "")))
            else:
                self._send(404, "application/json", b'{"error":"unknown route"}')
                return
        except Exception as e:  # noqa: BLE001 - one bad action must not kill the handler
            log.exception("POST %s failed", path)
            self._send(500, "application/json", json.dumps({"error": str(e)[:300]}).encode())
            return
        self._send(200 if out.get("ok") else 400, "application/json", json.dumps(out).encode())

    def _stream(self):
        import time

        # SSE needs framing: stdlib defaults to HTTP/1.0 (no Content-Length on a
        # never-ending response) -> caddy/Cloudflare buffer the whole "body"
        # until the handler ends, so the browser never sees the 200 + type and
        # the UI sits in Connecting. Chunked HTTP/1.1 makes each write
        # immediately relayable end to end.
        self.protocol_version = "HTTP/1.1"
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Transfer-Encoding", "chunked")
        self.end_headers()

        def chunk(data: bytes) -> None:
            self.wfile.write(hex(len(data))[2:].encode() + b"\r\n" + data + b"\r\n")

        last = None
        try:
            chunk(b"retry: 3000\n\n")  # client reconnects fast after a drop
            self.wfile.flush()
            last_ping = time.time()
            while True:  # ponytail: 1 client, sqlite scan of ~55 rows per tick is fine
                snap = self.db_state()
                # compare without the volatile timestamp: "ts" changes every second,
                # so comparing the whole snapshot made the state event fire every
                # second and the heartbeat branch below unreachable (no : ping ever).
                key = json.dumps({k: v for k, v in snap.items() if k != "ts"}, sort_keys=True)
                if key != last:
                    last = key
                    chunk(f"event: state\ndata: {json.dumps(snap)}\n\n".encode())
                if time.time() - last_ping > HEARTBEAT_SECONDS:
                    chunk(b": ping\n\n")  # SSE comment keepalive (CF ~100s idle cut)
                    last_ping = time.time()
                self.wfile.flush()
                time.sleep(1)
        except Exception:  # noqa: BLE001 - disconnect: end the handler thread
            try:
                chunk(b"")  # terminal chunk so caddy closes the relay
            except Exception:  # noqa: BLE001 - peer already gone
                pass
            return

    def db_state(self):
        return self.server.db_state()  # type: ignore[attr-defined]

    def log_message(self, *a):  # silence per-request noise
        return


async def _ask(conn, pause, text: str, read_only: bool = False) -> dict:
    """Free text -> the intent classifier -> the one dispatch path.
    Stage P2 replaces the classifier here with a real 'discuss' action.
    `read_only=True` (the hub facade) refuses any action that would change state."""
    import daemon.intent as intent
    async with httpx.AsyncClient() as client:
        parsed = await intent.intent(client, conn, None, text, pause)
        if not parsed:
            return await commands.execute(conn, pause, "status", client=client)
        action = parsed["action"] if parsed["action"] in commands.ACTIONS else "status"
        if read_only and action not in READ_ONLY_ACTIONS:
            return {"ok": False, "action": action,
                    "reply": f"that would run /{action} - this surface is read-only; "
                             "use Telegram or the dashboard for owner actions"}
        return await commands.execute(conn, pause, action, parsed.get("id"),
                                      reply=parsed.get("reply") or "", client=client)


async def _cards() -> list[dict]:
    """Notion cards, read through narad's adapter (the hub never talks to Notion)."""
    import daemon.notion as notion
    async with httpx.AsyncClient(timeout=10) as client:
        return await notion.fetch_open_tasks(client)


async def _card(title: str, desc: str) -> dict:
    """Create a card in Proposed. The shared validator runs FIRST (D6/S3), so a card
    that is not cold-pickable is refused with its problems instead of landing on the board."""
    import daemon.cardcheck as cardcheck
    import daemon.notion as notion
    ok, problems = cardcheck.validate_card({"title": title, "desc": desc})
    if not ok:
        return {"ok": False, "action": "card", "reply": "card not cold-pickable", "problems": problems}
    async with httpx.AsyncClient() as client:
        page = await notion.create_task(client, title, desc)
    return {"ok": True, "action": "card", "reply": f"created card (Proposed): {page.get('id', '')}"}


def start_webui(conn, state) -> None:
    """Start the web UI server using the new FastAPI app."""
    import uvicorn
    from types import SimpleNamespace
    from .state import StateManager
    import asyncio
    
    def run_server():
        async def init_app():
            state_manager = StateManager("/data")
            await state_manager.initialize()
            
            narad_app = SimpleNamespace(
                state=state_manager,
                config=SimpleNamespace(
                    narad=SimpleNamespace(poll_interval=300),
                    ai=SimpleNamespace(enabled=False),
                    notifications=SimpleNamespace(telegram=SimpleNamespace(enabled=False))
                )
            )
            from .api import create_webui_app
            app = create_webui_app(narad_app)
            return app
        
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        app = loop.run_until_complete(init_app())
        
        config = uvicorn.Config(
            app,
            host="0.0.0.0",
            port=8082,
            log_level="info",
            loop="asyncio",
        )
        server = uvicorn.Server(config)
        loop.run_until_complete(server.serve())

    thread = threading.Thread(target=run_server, daemon=True)
    thread.start()
    
    log.info("webui on :8082 (FastAPI)")


# For backward compatibility, also export the old Handler class
# (some tests might depend on it)
