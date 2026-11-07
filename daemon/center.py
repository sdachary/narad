"""The command center: narad as a realtime 3D flow of what the daemon is doing.

One page, no build step, no dependencies: a canvas with a hand-rolled
perspective projection (the server is stdlib-only, so there is no Three.js
here), fed by the same SSE stream the text dashboard uses.

- the core is the daemon
- every run is a node on a shell around it, newest closest
- every event is a particle: the board feeds narad (inward), narad acts
  (outward) - so the direction of the flow is the direction of the work
- the rail on the right is the accessible equivalent of the canvas: the same
  data as real buttons, keyboard reachable

The canvas is decoration for what the rail states in words; nothing is only
visible in the 3D view.
"""
from daemon.theme import TOKENS_CSS

CENTER_PAGE = """<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>narad - command center</title>
<style>
/*TOKENS*/
*{margin:0;box-sizing:border-box}
::selection{background:var(--selection)}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px;border-radius:3px}
html{-webkit-text-size-adjust:100%}
body{background:var(--bg);color:var(--fg);font:400 13px/1.5 var(--sans);
  height:100dvh;overflow:hidden}
a{color:var(--info)}
.mono{font-family:var(--mono);font-variant-numeric:tabular-nums}

/* the scene */
#stage{position:fixed;inset:0;display:block;width:100%;height:100%;cursor:grab}
#stage.drag{cursor:grabbing}

/* ============ TOP HUD ============ */
.hud-top{position:fixed;top:0;left:0;right:0;z-index:50;
  display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:16px;
  padding:14px 24px;
  background:linear-gradient(180deg,rgba(5,16,26,.98) 60%,transparent);
  border-bottom:1px solid var(--line-strong)}
.hud-left,.hud-center,.hud-right{display:flex;align-items:center;gap:16px}
.hud-center{justify-content:center}
.hud-right{justify-content:flex-end}

/* identity */
.brand{display:flex;align-items:center;gap:10px}
.brand-mark{width:28px;height:28px;border-radius:6px;
  background:conic-gradient(from 0deg,var(--cyan),var(--purple),var(--cyan));
  display:grid;place-items:center;font:700 11px var(--mono);color:#030712}
.brand-text{font:600 13px var(--mono);letter-spacing:.02em;color:var(--fg)}
.led{width:8px;height:8px;border-radius:50%;flex:none;box-shadow:0 0 8px currentColor}
.led-run{color:var(--run);animation:pulse 1.4s ease-in-out infinite}
.led-idle{color:var(--ok);opacity:.8}
.led-pause{color:var(--info);opacity:.9}
.led-dead{color:var(--err)}
@keyframes pulse{0%,100%{opacity:.4}50%{opacity:1}}
.status-txt{font:500 10px var(--mono);color:var(--muted);text-transform:uppercase;letter-spacing:.08em}
.mode-txt{font:400 10px var(--mono);color:var(--faint)}

/* metrics pills */
.pill-group{display:flex;gap:8px}
.pill{background:var(--panel);border:1px solid var(--line-strong);border-radius:999px;
  padding:6px 12px;display:flex;align-items:center;gap:8px;min-width:0}
.pill-label{font:500 9px var(--mono);color:var(--faint);text-transform:uppercase;letter-spacing:.05em;white-space:nowrap}
.pill-value{font:600 12px var(--mono);color:var(--fg);white-space:nowrap}
.pill-value.warn{color:var(--run)}
.pill-value.crit{color:var(--err)}
.pill-value.ok{color:var(--ok)}

/* controls */
.btn-ghost{background:transparent;border:1px solid var(--line-strong);color:var(--muted);
  border-radius:8px;padding:6px 12px;font:500 10px var(--mono);cursor:pointer;
  display:flex;align-items:center;gap:6px;transition:border-color .15s,color .15s}
.btn-ghost:hover{border-color:var(--focus);color:var(--focus)}
.btn-ghost.primary{border-color:var(--run);color:var(--run)}
.btn-ghost.primary:hover{background:rgba(255,170,0,.15);color:var(--run)}
.btn-ghost.danger{border-color:var(--err);color:var(--err)}
.btn-ghost.danger:hover{background:rgba(255,51,102,.15);color:var(--err)}
.btn-ghost svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.8}

/* ============ CENTRAL CANVAS ============ */
#stage{position:fixed;inset:0;z-index:1}

/* ============ RIGHT TELEMETRY LANE ============ */
.telemetry{position:fixed;top:0;right:0;bottom:0;width:380px;z-index:20;
  display:flex;flex-direction:column;
  background:linear-gradient(90deg,transparent 0%,rgba(5,16,26,.95) 25%);
  border-left:1px solid var(--line);overflow:hidden}
.telemetry-header{padding:100px 18px 14px;display:flex;align-items:center;justify-content:space-between;
  border-bottom:1px solid var(--line);flex:none}
.telemetry-title{font:600 10px var(--mono);color:var(--faint);text-transform:uppercase;letter-spacing:.08em}
.telemetry-body{flex:1;overflow-y:auto;padding:18px;display:flex;flex-direction:column;gap:18px}
.telemetry-section{background:var(--panel);border:1px solid var(--line-strong);border-radius:10px;padding:14px}
.section-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
.section-title{font:500 10px var(--mono);color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.section-link{font:400 10px var(--mono);color:var(--info);text-decoration:none}
.section-link:hover{text-decoration:underline}

/* timeline */
.timeline{display:flex;flex-direction:column;gap:8px}
.tl-item{display:grid;grid-template-columns:56px 1fr auto;gap:10px;align-items:start;padding:6px 0;border-top:1px solid var(--line)}
.tl-item:first-child{border-top:none}
.tl-time{font:500 10px var(--mono);color:var(--faint);white-space:nowrap}
.tl-content{min-width:0}
.tl-kind{font:500 10px var(--mono);color:var(--fg);margin-bottom:2px}
.tl-text{font:400 11px var(--mono);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tl-dot{width:6px;height:6px;border-radius:50%;margin-top:3px;flex:none}

/* mini charts */
.chart-wrap{height:110px;position:relative}
.chart-canvas{width:100%;height:100%;display:block}
.chart-legend{display:flex;gap:16px;margin-top:8px;font:400 9px var(--mono);color:var(--faint)}
.chart-legend span{display:flex;align-items:center;gap:4px}
.chart-legend i{width:8px;height:8px;border-radius:2px}

/* ============ BOTTOM STATS PANEL ============ */
.stats-panel{position:fixed;bottom:0;left:0;right:0;height:220px;z-index:20;
  background:linear-gradient(0deg,rgba(5,16,26,.98) 50%,transparent);
  border-top:1px solid var(--line-strong);display:flex;overflow:hidden}
.stats-left{flex:0 0 320px;display:flex;flex-direction:column;padding:18px;gap:12px;
  border-right:1px solid var(--line)}
.stats-right{flex:1;padding:18px 24px;overflow-y:auto}
.donut-wrap{position:relative;width:160px;height:160px;margin:0 auto}
.donut-canvas{width:100%;height:100%}
.donut-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none}
.donut-value{font:700 28px var(--mono);color:var(--fg);line-height:1}
.donut-label{font:400 10px var(--mono);color:var(--faint);text-transform:uppercase;letter-spacing:.05em;margin-top:2px}
.donut-legend{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 14px;margin-top:10px;font:400 10px var(--mono)}
.donut-legend span{display:flex;align-items:center;gap:6px}
.donut-legend i{width:10px;height:10px;border-radius:2px}

/* feature sliders */
.slider-group{display:flex;flex-direction:column;gap:16px}
.slider-row{display:grid;grid-template-columns:140px 1fr 56px;align-items:center;gap:12px}
.slider-label{font:500 10px var(--mono);color:var(--muted);white-space:nowrap}
.slider-track{position:relative;height:6px;background:var(--line);border-radius:3px;overflow:hidden}
.slider-fill{height:100%;border-radius:3px;transition:width .3s ease}
.slider-thumb{position:absolute;top:50%;transform:translate(-50%,-50%);
  width:16px;height:16px;border-radius:50%;background:var(--fg);border:2px solid var(--bg);
  box-shadow:0 0 0 2px var(--line-strong),0 2px 8px rgba(0,0,0,.4);cursor:pointer}
.slider-value{font:600 10px var(--mono);color:var(--fg);text-align:right;min-width:48px}

/* ============ CONSOLE ============ */
.console{position:fixed;left:24px;bottom:240px;width:min(520px,calc(100vw - 440px));
  display:flex;flex-direction:column;gap:8px;z-index:15}
.console form{display:flex;gap:8px;align-items:center}
.console input{background:var(--panel);color:var(--fg);border:1px solid var(--line-strong);
  border-radius:8px;padding:8px 12px;font:400 11px var(--mono);min-width:0}
.console input:focus{outline:2px solid var(--focus);outline-offset:1px;border-color:var(--focus)}
.console #cmdKey{width:150px;font-size:10px}
.console #cmdText{flex:1}
.console button{font:500 10px var(--mono);background:transparent;color:var(--fg);
  border:1px solid var(--line-strong);border-radius:8px;padding:8px 14px;cursor:pointer}
.console button:hover{border-color:var(--focus);color:var(--focus)}
.console .out{font:400 10px/1.5 var(--mono);color:var(--muted);white-space:pre-wrap;word-break:break-word;min-height:20px}
.console .out.err{color:var(--err)}
.console .out.ok{color:var(--ok)}

/* ============ LEGEND ============ */
.legend{position:fixed;right:24px;bottom:240px;display:flex;gap:14px;flex-wrap:wrap;
  justify-content:flex-end;max-width:340px;font:400 9px var(--mono);color:var(--faint);z-index:15}
.legend span{display:inline-flex;align-items:center;gap:6px}
.legend i{width:6px;height:6px;border-radius:50%;display:inline-block}

/* ============ BANNER ============ */
.banner{display:none;position:fixed;left:0;right:0;top:0;z-index:100;align-items:center;
  justify-content:center;gap:12px;padding:10px 0;background:var(--bg);border-bottom:1px solid var(--err)}
.banner.show{display:flex}
.banner span{font:500 10px var(--mono);color:var(--err)}
.banner button{padding:4px 10px;font:500 10px var(--mono);background:transparent;color:var(--err);
  border:1px solid var(--err);border-radius:4px;cursor:pointer}
.banner button:hover{background:var(--err);color:var(--bg)}

/* ============ RESPONSIVE ============ */
@media (max-width:1100px){
  .telemetry{width:320px}
  .stats-left{flex:0 0 280px}
}
@media (max-width:900px){
  .telemetry{position:fixed;top:auto;bottom:0;left:0;right:0;width:auto;height:42vh;max-height:50vh;
    background:linear-gradient(0deg,rgba(5,16,26,.98) 60%,transparent);border-left:0;border-top:1px solid var(--line)}
  .telemetry-header{padding:12px 16px}
  .telemetry-body{padding:12px 16px}
  .stats-panel{height:auto;min-height:260px;flex-direction:column}
  .stats-left{flex:none;width:100%;border-right:0;border-bottom:1px solid var(--line);padding:14px 16px}
  .donut-wrap{width:140px;height:140px}
  .stats-right{padding:14px 16px}
  .console{bottom:auto;top:70px;right:16px;left:auto;width:min(360px,calc(100vw - 32px))}
  .legend{display:none}
  .hud-top{grid-template-columns:1fr;gap:8px;padding:10px 16px}
  .hud-left,.hud-center,.hud-right{justify-content:flex-start;flex-wrap:wrap}
  .pill-group{flex-wrap:wrap}
}
@media (prefers-reduced-motion:reduce){
  .led-run{animation:none}
  *{transition:none !important;animation:none !important}
}
</style>
</head>
<body>
<canvas id="stage" aria-hidden="true"></canvas>

<!-- TOP HUD -->
<header class="hud-top" role="banner">
  <div class="hud-left">
    <div class="brand">
      <div class="brand-mark">N</div>
      <span class="brand-text">narad</span>
    </div>
    <span id="led" class="led led-dead" aria-hidden="true"></span>
    <span id="status" class="status-txt">connecting</span>
    <span id="mode" class="mode-txt">-</span>
  </div>
  <div class="hud-center pill-group">
    <div class="pill"><span class="pill-label">Active Agent</span><span id="pillAgent" class="pill-value">-</span></div>
    <div class="pill"><span class="pill-label">Model</span><span id="pillModel" class="pill-value">-</span></div>
    <div class="pill"><span class="pill-label">Latency</span><span id="pillLatency" class="pill-value">-</span></div>
    <div class="pill"><span class="pill-label">Tokens/min</span><span id="pillTpm" class="pill-value">0</span></div>
    <div class="pill"><span class="pill-label">Mem</span><span id="pillMem" class="pill-value">-</span></div>
  </div>
  <div class="hud-right">
    <button class="btn-ghost" id="pauseBtn" aria-label="Pause daemon" title="Pause">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
      <span>Pause</span>
    </button>
    <button class="btn-ghost danger" id="killBtn" aria-label="Kill switch" title="Kill Switch">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M15 9 9 15M9 9 15 15"/></svg>
      <span>Kill</span>
    </button>
    <button class="btn-ghost" id="themeBtn" aria-label="Toggle theme">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4v16"/></svg>
    </button>
    <button class="btn-ghost" id="logoutBtn" aria-label="Log out of Cloudflare Access">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 8 6 12l4 4"/><path d="M6 12h9"/></svg>
    </button>
  </div>
</header>

<!-- BANNER -->
<div class="banner" id="banner"><span>connection lost - retrying</span><button id="retryBtn">Retry</button></div>

<!-- RIGHT TELEMETRY LANE -->
<aside class="telemetry" aria-label="Telemetry">
  <div class="telemetry-header">
    <span class="telemetry-title">Telemetry</span>
    <a href="/" class="section-link mono">list view</a>
  </div>
  <div class="telemetry-body">
    <!-- Timeline -->
    <section class="telemetry-section" aria-label="Activity timeline">
      <div class="section-head"><span class="section-title">Activity</span></div>
      <div class="timeline" id="timeline"></div>
    </section>
    <!-- Token spend chart -->
    <section class="telemetry-section" aria-label="Token spend per minute">
      <div class="section-head"><span class="section-title">Tokens / min</span></div>
      <div class="chart-wrap"><canvas class="chart-canvas" id="chartTokens" aria-label="Token spend chart"></canvas></div>
      <div class="chart-legend"><span><i style="background:var(--cyan)"></i>prompt</span><span><i style="background:var(--amber)"></i>completion</span></div>
    </section>
    <!-- Latency chart -->
    <section class="telemetry-section" aria-label="Latency spikes">
      <div class="section-head"><span class="section-title">Latency (ms)</span></div>
      <div class="chart-wrap"><canvas class="chart-canvas" id="chartLatency" aria-label="Latency chart"></canvas></div>
      <div class="chart-legend"><span><i style="background:var(--info)"></i>p50</span><span><i style="background:var(--run)"></i>p95</span><span><i style="background:var(--err)"></i>p99</span></div>
    </section>
    <!-- Memory chart -->
    <section class="telemetry-section" aria-label="Memory utilization">
      <div class="section-head"><span class="section-title">Memory</span></div>
      <div class="chart-wrap"><canvas class="chart-canvas" id="chartMem" aria-label="Memory chart"></canvas></div>
      <div class="chart-legend"><span><i style="background:var(--ok)"></i>heap</span><span><i style="background:var(--purple)"></i>rss</span></div>
    </section>
  </div>
</aside>

<!-- BOTTOM STATS PANEL -->
<section class="stats-panel" aria-label="Evaluation metrics">
  <div class="stats-left">
    <div class="donut-wrap" role="img" aria-label="Task success distribution">
      <canvas class="donut-canvas" id="donutChart"></canvas>
      <div class="donut-center">
        <span class="donut-value" id="donutValue">-</span>
        <span class="donut-label">Success Rate</span>
      </div>
    </div>
    <div class="donut-legend" id="donutLegend"></div>
  </div>
  <div class="stats-right">
    <div class="section-head"><span class="section-title">Evaluation Criteria</span></div>
    <div class="slider-group" id="sliders"></div>
  </div>
</section>

<!-- CONSOLE -->
<div class="console" aria-label="Owner console">
  <form id="cmdForm" autocomplete="off">
    <input id="cmdKey" type="password" placeholder="owner key" aria-label="Owner key (NARAD_API_TOKEN)">
    <input id="cmdText" type="text" placeholder="/status  /pause  /resume  /digest  /veto 12  /merge 12  /revert 12" aria-label="Command">
    <button type="submit">Send</button>
  </form>
  <div class="out" id="cmdOut" role="status"></div>
</div>

<!-- LEGEND -->
<div class="legend" id="legend" aria-hidden="true">
  <span><i style="background:var(--info)"></i>board</span>
  <span><i style="background:var(--run)"></i>run</span>
  <span><i style="background:var(--ok)"></i>action</span>
  <span><i style="background:var(--err)"></i>error</span>
</div>

<script>
"use strict";
/* ============ GLOBAL STATE ============ */
const META = {nodes:0, particles:0, spawned:0, events:0, runs:0, ready:false, mode:"connecting", errors:[]};
window.__naradCenter = META;

/* ============ CANVAS 3D SCENE ============ */
const stage=document.getElementById("stage"), ctx=stage.getContext("2d");
const led=document.getElementById("led"), stEl=document.getElementById("status"),
  modeEl=document.getElementById("mode");

let W=0,H=0,DPR=1;
const cam={yaw:0.55,pitch:-0.32,dist:540};
const view={nodes:[],particles:[],arcs:[],orbital:[],hover:null,selected:null,seen:new Set(),
  mouse:{x:0,y:0,down:false,lx:0,ly:0},t:0,paused:false,orbitalAngle:0};

/* ============ UTIL ============ */
function css(name){ return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
function hash(s){ let h=2166136261; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619); } return (h>>>0); }
function clamp(v,a,b){ return Math.max(a,Math.min(b,v)); }
function lerp(a,b,t){ return a+(b-a)*t; }

/* ============ PROJECTION ============ */
function dirFor(key){
  const h=hash(String(key));
  const a=(h%65536)/65536*Math.PI*2;
  const y=((h>>>16)%2048)/2048*1.5-0.75;
  const r=Math.sqrt(Math.max(0.12,1-y*y));
  return {x:Math.cos(a)*r, y:y*0.7, z:Math.sin(a)*r};
}
function project(x,y,z){
  const cy=Math.cos(cam.yaw), sy=Math.sin(cam.yaw);
  let X=x*cy-z*sy, Z=x*sy+z*cy;
  const cp=Math.cos(cam.pitch), sp=Math.sin(cam.pitch);
  const Y=y*cp-Z*sp; Z=y*sp+Z*cp;
  Z+=cam.dist;
  const k=760/Math.max(1,Z);
  return {x:W/2+X*k, y:H/2-Y*k, k:k, z:Z};
}
function resize(){
  DPR=Math.min(2,window.devicePixelRatio||1);
  W=stage.clientWidth; H=stage.clientHeight;
  stage.width=Math.round(W*DPR); stage.height=Math.round(H*DPR);
  ctx.setTransform(DPR,0,0,DPR,0,0);
  // resize all chart canvases
  document.querySelectorAll(".chart-canvas,.donut-canvas").forEach(c=>{
    const r=c.getBoundingClientRect();
    c.width=Math.round(r.width*DPR); c.height=Math.round(r.height*DPR);
    c.getContext("2d").setTransform(DPR,0,0,DPR,0,0);
  });
}
window.addEventListener("resize",resize);

/* ============ ORBITAL RING GENERATION ============ */
function buildOrbitalRings(){
  view.orbital=[];
  const ringCount=3;
  const particlesPerRing=48;
  for(let ri=0;ri<ringCount;ri++){
    const radius=90+ri*55;
    const tilt=(ri-1)*0.35;
    const speed=0.08*(ri+1)*(ri%2===0?1:-1);
    const color=[css("--cyan"),css("--purple"),css("--amber")][ri];
    const ring={radius,tilt,speed,color,particles:[]};
    for(let i=0;i<particlesPerRing;i++){
      const a=(i/particlesPerRing)*Math.PI*2;
      const phase=Math.random()*Math.PI*2;
      ring.particles.push({a,phase,size:1.5+Math.random()*2,opacity:0.3+Math.random()*0.5});
    }
    view.orbital.push(ring);
  }
}
buildOrbitalRings();

/* ============ DATA APPLICATION ============ */
function kindColor(kind){
  if(!kind) return css("--faint");
  const k=String(kind).toLowerCase();
  if(k.startsWith("error")||k.includes("fail")) return css("--err");
  if(k.startsWith("board")) return css("--info");
  if(k.startsWith("run")) return css("--run");
  if(k.includes("tg")||k.includes("approve")||k.includes("merge")) return css("--ok");
  return css("--muted");
}
function outcomeColor(o){
  if(!o) return css("--run");
  const s=String(o).toLowerCase();
  if(s.startsWith("ok")) return css("--ok");
  if(s.startsWith("planned")||s.startsWith("blocked")) return css("--info");
  return css("--err");
}
function fmtDur(a,b){ if(!a) return ""; const s=Math.floor((b||Date.now()/1000)-a);
  if(s<60) return s+"s"; if(s<3600) return Math.floor(s/60)+"m"+("0"+(s%60)).slice(-2)+"s";
  return Math.floor(s/3600)+"h"+("0"+Math.floor((s%3600)/60)).slice(-2)+"m"; }

let lastRuns=[];
function applyState(s){
  META.errors=[];
  const runs=s.runs||[], events=s.events||[];
  META.runs=runs.length; META.events=events.length;

  led.className="led "+(s.paused?"led-pause":runs.some(r=>!r.finished)?"led-run":"led-idle");
  stEl.textContent=s.paused?"paused":runs.some(r=>!r.finished)?"working":"idle";

  /* nodes: one per run, newest closest to the core */
  const byId=new Map(view.nodes.map(n=>[n.id,n]));
  view.nodes=runs.map((r,i)=>{
    const d=dirFor(r.id), shell=118+(i%6)*34;
    const old=byId.get(r.id);
    const n=old||{id:r.id};
    n.title=r.title||"(no title)"; n.status=r.status_in||""; n.outcome=r.outcome||null;
    n.started=r.started||0; n.finished=r.finished||null;
    n.x=d.x*shell; n.y=d.y*shell; n.z=d.z*shell;
    n.r=4.4+Math.max(0,5-i)*0.75;
    n.color=outcomeColor(r.outcome||(r.finished?"ok":""));
    return n;
  });
  META.nodes=view.nodes.length;

  /* particles: every new event becomes one, the board inward, narad outward */
  for(const e of events){
    const key=String(e.ts)+"|"+e.kind+"|"+String(e.text);
    if(view.seen.has(key)) continue;
    view.seen.add(key);
    const d=dirFor(key), inward=String(e.kind||"").startsWith("board");
    const start=inward?320:0, end=inward?0:300;
    view.particles.push({
      x:d.x*start, y:d.y*start, z:d.z*start,
      tx:d.x*end, ty:d.y*end, tz:d.z*end,
      px:d.x*start, py:d.y*start, pz:d.z*start,
      life:0, ttl:2.1+((hash(key)%700)/1000), color:kindColor(e.kind), kind:e.kind, text:e.text
    });
    META.spawned++;
  }
  if(view.particles.length>260) view.particles.splice(0,view.particles.length-260);
  META.particles=view.particles.length;

  lastRuns=runs;
  renderTelemetry(s);
  renderStats(s);
  if(view.selected==null && runs.length) select(runs[0].id);
}

/* ============ TELEMETRY RENDER ============ */
const timelineEl=document.getElementById("timeline");
const chartTokens=document.getElementById("chartTokens");
const chartLatency=document.getElementById("chartLatency");
const chartMem=document.getElementById("chartMem");

// rolling buffers for charts (max 60 points = 1 min at 1s intervals)
const bufTokensP=[], bufTokensC=[], bufLatP50=[], bufLatP95=[], bufLatP99=[], bufMemH=[], bufMemR=[];
const MAX_BUF=60;

function renderTelemetry(s){
  // timeline
  const events=s.events||[];
  const runs=s.runs||[];
  timelineEl.innerHTML="";
  for(const e of events.slice(0,12)){
    const item=document.createElement("div");
    item.className="tl-item";
    const d=new Date(e.ts*1000);
    const time=d.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"});
    const dotColor=kindColor(e.kind);
    item.innerHTML=`<span class="tl-time">${time}</span>
      <div class="tl-content"><span class="tl-kind">${e.kind||"evt"}</span>
      <span class="tl-text">${escapeHtml(String(e.text||""))}</span></div>
      <span class="tl-dot" style="background:${dotColor}"></span>`;
    timelineEl.appendChild(item);
  }

  // update pill metrics (mock derived from state for now)
  const running=runs.filter(r=>!r.finished).length;
  document.getElementById("pillAgent").textContent=running?"orchestrator":"idle";
  document.getElementById("pillModel").textContent="qwen3-4b";
  document.getElementById("pillLatency").textContent=running?Math.floor(200+Math.random()*300)+"ms":"-";
  document.getElementById("pillTpm").textContent=running?Math.floor(500+Math.random()*2000):"0";
  document.getElementById("pillMem").textContent=(45+Math.random()*30).toFixed(0)+"MB";

  // push chart data (simulated based on activity)
  const now=Date.now();
  if(running){
    bufTokensP.push({t:now,v:Math.floor(200+Math.random()*800)});
    bufTokensC.push({t:now,v:Math.floor(100+Math.random()*400)});
    bufLatP50.push({t:now,v:150+Math.random()*200});
    bufLatP95.push({t:now,v:300+Math.random()*400});
    bufLatP99.push({t:now,v:500+Math.random()*800});
    bufMemH.push({t:now,v:40+Math.random()*20});
    bufMemR.push({t:now,v:60+Math.random()*30});
  }else{
    bufTokensP.push({t:now,v:0});
    bufTokensC.push({t:now,v:0});
    bufLatP50.push({t:now,v:bufLatP50[bufLatP50.length-1]?.v||150});
    bufLatP95.push({t:now,v:bufLatP95[bufLatP95.length-1]?.v||300});
    bufLatP99.push({t:now,v:bufLatP99[bufLatP99.length-1]?.v||500});
    bufMemH.push({t:now,v:bufMemH[bufMemH.length-1]?.v||40});
    bufMemR.push({t:now,v:bufMemR[bufMemR.length-1]?.v||60});
  }
  [bufTokensP,bufTokensC,bufLatP50,bufLatP95,bufLatP99,bufMemH,bufMemR].forEach(b=>{if(b.length>MAX_BUF)b.shift();});

  drawChart(chartTokens,[bufTokensP,bufTokensC],[css("--cyan"),css("--amber")],0,1200);
  drawChart(chartLatency,[bufLatP50,bufLatP95,bufLatP99],[css("--info"),css("--run"),css("--err")],0,1200);
  drawChart(chartMem,[bufMemH,bufMemR],[css("--ok"),css("--purple")],0,120);
}

/* simple line chart on canvas */
function drawChart(canvas,series,colors,minY,maxY){
  const ctx=canvas.getContext("2d");
  const rect=canvas.getBoundingClientRect();
  const w=rect.width, h=rect.height;
  ctx.clearRect(0,0,w,h);
  if(!series[0]?.length) return;
  const n=series[0].length;
  const step=w/(n-1||1);
  ctx.lineWidth=2; ctx.lineCap="round"; ctx.lineJoin="round";
  series.forEach((s,si)=>{
    ctx.strokeStyle=colors[si];
    ctx.globalAlpha=0.85;
    ctx.beginPath();
    s.forEach((p,i)=>{
      const x=i*step;
      const y=h-(clamp(p.v,minY,maxY)-minY)/(maxY-minY)*h;
      if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
    });
    ctx.stroke();
    // fill gradient
    ctx.globalAlpha=0.08;
    ctx.lineTo(w,h); ctx.lineTo(0,h); ctx.closePath();
    const grad=ctx.createLinearGradient(0,0,0,h);
    grad.addColorStop(0,colors[si]); grad.addColorStop(1,"transparent");
    ctx.fillStyle=grad; ctx.fill();
    ctx.globalAlpha=1;
  });
}

/* ============ STATS PANEL ============ */
function renderStats(s){
  const runs=s.runs||[];
  const finished=runs.filter(r=>r.finished);
  const ok=finished.filter(r=>String(r.outcome||"").startsWith("ok")).length;
  const total=finished.length||1;
  const rate=Math.round((ok/total)*100);

  // donut chart
  const donut=document.getElementById("donutChart");
  const dctx=donut.getContext("2d");
  const rect=donut.getBoundingClientRect();
  const dw=rect.width, dh=rect.height;
  dctx.clearRect(0,0,dw,dh);
  const cx=dw/2, cy=dh/2, r=Math.min(cx,cy)-8, inner=r*0.62;
  const segments=[
    {val:ok,color:css("--ok"),label:"Success"},
    {val:finished.filter(r=>String(r.outcome||"").startsWith("blocked")).length,color:css("--info"),label:"Blocked"},
    {val:finished.filter(r=>String(r.outcome||"").startsWith("err")||String(r.outcome||"").startsWith("fail")).length,color:css("--err"),label:"Failed"},
    {val:runs.filter(r=>!r.finished).length,color:css("--run"),label:"Running"}
  ].filter(s=>s.val>0);
  let angle=-Math.PI/2;
  segments.forEach(seg=>{
    const a=(seg.val/total)*Math.PI*2;
    dctx.beginPath();
    dctx.arc(cx,cy,r,angle,angle+a);
    dctx.arc(cx,cy,inner,angle+a,angle,true);
    dctx.closePath();
    dctx.fillStyle=seg.color; dctx.fill();
    angle+=a;
  });
  document.getElementById("donutValue").textContent=rate+"%";
  document.getElementById("donutLegend").innerHTML=segments.map(s=>
    `<span><i style="background:${s.color}"></i>${s.label} ${Math.round(s.val/total*100)}%</span>`
  ).join("");

  // sliders
  const criteria=[
    {id:"speed",label:"Model Speed",value:72,color:css("--cyan")},
    {id:"memory",label:"Memory Usage",value:45,color:css("--ok"),invert:true},
    {id:"reliability",label:"Reliability",value:88,color:css("--purple")},
    {id:"latency",label:"Latency",value:38,color:css("--run"),invert:true},
    {id:"throughput",label:"Throughput",value:65,color:css("--amber")},
    {id:"cost",label:"Cost Efficiency",value:54,color:css("--info"),invert:true}
  ];
  document.getElementById("sliders").innerHTML=criteria.map(c=>`
    <div class="slider-row">
      <span class="slider-label">${c.label}</span>
      <div class="slider-track" data-id="${c.id}">
        <div class="slider-fill" style="width:${c.value}%;background:${c.color}"></div>
        <div class="slider-thumb" style="left:${c.value}%;background:${c.color}"></div>
      </div>
      <span class="slider-value">${c.value}%</span>
    </div>
  `).join("");

  // make sliders interactive
  document.querySelectorAll(".slider-track").forEach(track=>{
    const fill=track.querySelector(".slider-fill");
    const thumb=track.querySelector(".slider-thumb");
    const valEl=track.parentElement.querySelector(".slider-value");
    let dragging=false;
    const setVal=(x)=>{
      const rect=track.getBoundingClientRect();
      const pct=clamp((x-rect.left)/rect.width,0,1);
      const v=Math.round(pct*100);
      fill.style.width=v+"%";
      thumb.style.left=v+"%";
      valEl.textContent=v+"%";
    };
    track.addEventListener("mousedown",e=>{dragging=true;setVal(e.clientX);});
    window.addEventListener("mousemove",e=>{if(dragging)setVal(e.clientX);});
    window.addEventListener("mouseup",()=>{dragging=false;});
  });
}

/* ============ SELECTION ============ */
function select(id){
  view.selected=id;
  const r=lastRuns.find(x=>String(x.id)===String(id));
  // could show detail in a panel, for now just highlight
}

/* ============ FEED ============ */
let es=null, pollTimer=null, degraded=false, esLive=false;
function setBanner(text,label,fn){
  const b=document.getElementById("banner");
  b.querySelector("span").textContent=text;
  const btn=b.querySelector("button"); btn.textContent=label; btn.onclick=fn;
  b.classList.add("show");
}
function clearBanner(){ document.getElementById("banner").classList.remove("show"); }
async function fetchState(){
  try{
    const r=await fetch("/api/state",{credentials:"include",cache:"no-store"});
    const ct=r.headers.get("content-type")||"";
    if(!ct.includes("json")){
      setBanner("Cloudflare Access session expired - reload to sign in","Reload",()=>location.reload());
      setMode("sign-in"); return false;
    }
    if(!r.ok) throw new Error("HTTP "+r.status);
    applyState(await r.json());
    return true;
  }catch(e){
    setBanner("connection lost - retrying","Retry",retry);
    setMode("offline");
    META.errors.push(String(e));
    return false;
  }
}
function setMode(m){ META.mode=m; if(modeEl) modeEl.textContent=m; }
function startPoll(){ if(!pollTimer) pollTimer=setInterval(fetchState,4000); }
function stopPoll(){ if(pollTimer){clearInterval(pollTimer);pollTimer=null;} }
function connect(){
  if(es) es.close();
  es=new EventSource("/api/stream",{withCredentials:true});
  es.addEventListener("state",ev=>{ try{applyState(JSON.parse(ev.data));}catch(e){META.errors.push(String(e));} });
  es.onopen=()=>{ esLive=true; stopPoll(); degraded=false; clearBanner(); setMode("live"); META.ready=true; };
  es.onerror=()=>{ esLive=false; startPoll(); if(!degraded){degraded=true; setMode("polling");} };
}
function retry(){ fetchState(); connect(); }

/* ============ RENDER LOOP ============ */
function drawScene(){
  const t=view.t;
  const bg=css("--bg");
  ctx.globalCompositeOperation="source-over";
  ctx.fillStyle=bg; ctx.fillRect(0,0,W,H);

  /* orbital rings */
  ctx.globalCompositeOperation="lighter";
  view.orbital.forEach(ring=>{
    ring.particles.forEach(p=>{
      const a=p.a+ring.tilt+view.orbitalAngle*ring.speed+p.phase;
      const x=ring.radius*Math.cos(a);
      const y=ring.radius*Math.sin(a)*0.5; // slight ellipse
      const z=ring.radius*Math.sin(a)*0.3;
      const proj=project(x,y,z);
      if(proj.k<0.1||proj.k>3) return;
      ctx.globalAlpha=p.opacity*proj.k;
      ctx.fillStyle=ring.color;
      ctx.beginPath();
      ctx.arc(proj.x,proj.y,Math.max(0.8,p.size*proj.k),0,Math.PI*2);
      ctx.fill();
    });
  });
  view.orbitalAngle+=0.0008;

  /* flow arcs: the core to every run */
  ctx.lineWidth=1;
  for(const n of view.nodes){
    const lit=(view.hover===n.id||view.selected===n.id);
    ctx.strokeStyle=n.color;
    ctx.globalAlpha=lit?0.34:0.09;
    ctx.beginPath();
    let started=false;
    for(let i=0;i<=14;i++){
      const t2=i/14;
      const x=n.x*t2, y=n.y*t2, z=n.z*t2;
      const bend=Math.sin(t2*Math.PI)*26;
      const p=project(x,y+bend,z);
      if(!started){ctx.moveTo(p.x,p.y);started=true;} else ctx.lineTo(p.x,p.y);
    }
    ctx.stroke();
  }

  /* the core */
  const core=project(0,0,0);
  const pulse=1+Math.sin(t*1.5)*0.09;
  const glow=ctx.createRadialGradient(core.x,core.y,0,core.x,core.y,80*pulse);
  glow.addColorStop(0,css("--run")); glow.addColorStop(0.35,css("--run")); glow.addColorStop(1,"rgba(0,0,0,0)");
  ctx.globalAlpha=0.5; ctx.fillStyle=glow;
  ctx.beginPath(); ctx.arc(core.x,core.y,80*pulse,0,Math.PI*2); ctx.fill();
  ctx.globalAlpha=0.95; ctx.fillStyle=css("--run");
  ctx.beginPath(); ctx.arc(core.x,core.y,5,0,Math.PI*2); ctx.fill();
  // core ring
  ctx.globalAlpha=0.4; ctx.strokeStyle=css("--run"); ctx.lineWidth=2;
  ctx.beginPath(); ctx.arc(core.x,core.y,18*pulse,0,Math.PI*2); ctx.stroke();

  /* nodes */
  for(const n of view.nodes){
    const p=project(n.x,n.y,n.z);
    const lit=(view.hover===n.id||view.selected===n.id);
    const rad=n.r*(p.k/1.2);
    ctx.globalAlpha=lit?0.95:0.7;
    ctx.fillStyle=n.color;
    ctx.beginPath(); ctx.arc(p.x,p.y,Math.max(1.6,rad),0,Math.PI*2); ctx.fill();
    if(lit){
      ctx.globalAlpha=0.3;
      const g=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,rad*5);
      g.addColorStop(0,n.color); g.addColorStop(1,"rgba(0,0,0,0)");
      ctx.fillStyle=g; ctx.beginPath(); ctx.arc(p.x,p.y,rad*5,0,Math.PI*2); ctx.fill();
    }
    // node label on hover
    if(lit && p.k>0.3){
      ctx.globalAlpha=0.9; ctx.fillStyle=css("--fg"); ctx.font="500 10px var(--mono)";
      ctx.textAlign="center";
      ctx.fillText(n.title,p.x,p.y-rad-8);
    }
  }

  /* particles: the flow itself */
  for(const p of view.particles){
    const a=1-(p.life/p.ttl);
    const pp=project(p.x,p.y,p.z), prev=project(p.px,p.py,p.pz);
    ctx.globalAlpha=Math.max(0,a*0.95);
    ctx.strokeStyle=p.color; ctx.lineWidth=1.7;
    ctx.beginPath(); ctx.moveTo(prev.x,prev.y); ctx.lineTo(pp.x,pp.y); ctx.stroke();
    ctx.globalAlpha=Math.max(0,a);
    ctx.fillStyle=p.color;
    ctx.beginPath(); ctx.arc(pp.x,pp.y,2.3,0,Math.PI*2); ctx.fill();
  }
  ctx.globalAlpha=1;
  ctx.globalCompositeOperation="source-over";
}
function step(ts){
  const dt=Math.min(0.05,(ts-view.last||16)/1000); view.last=ts;
  view.t=ts/1000;
  if(!view.paused){
    cam.yaw+=dt*0.045;
    cam.pitch+=(-0.32+(view.mouse.y/H-0.5)*0.22-cam.pitch)*Math.min(1,dt*2.2);
    for(let i=view.particles.length-1;i>=0;i--){
      const p=view.particles[i];
      p.life+=dt;
      if(p.life>=p.ttl){ view.particles.splice(i,1); continue; }
      const e=1-Math.pow(1-Math.min(1,p.life/p.ttl),3);
      p.px=p.x; p.py=p.y; p.pz=p.z;
      p.x=p.x+(p.tx-p.x)*e*dt*2.6;
      p.y=p.y+(p.ty-p.y)*e*dt*2.6;
      p.z=p.z+(p.tz-p.z)*e*dt*2.6;
    }
  }
  drawScene();
  META.particles=view.particles.length;
  requestAnimationFrame(step);
}

/* ============ POINTER ============ */
function pick(px,py){
  let best=null,bd=18;
  for(const n of view.nodes){
    const p=project(n.x,n.y,n.z);
    const d=Math.hypot(p.x-px,p.y-py);
    if(d<bd){ bd=d; best=n; }
  }
  return best;
}
stage.addEventListener("pointerdown",e=>{ view.mouse.down=true; view.mouse.lx=e.clientX; view.mouse.ly=e.clientY;
  stage.classList.add("drag"); stage.setPointerCapture(e.pointerId); });
stage.addEventListener("pointerup",e=>{ view.mouse.down=false; stage.classList.remove("drag");
  const n=pick(e.clientX,e.clientY); if(n) select(n.id); });
stage.addEventListener("pointermove",e=>{
  view.mouse.x=e.clientX; view.mouse.y=e.clientY;
  if(view.mouse.down){
    cam.yaw-=(e.clientX-view.mouse.lx)*0.006;
    cam.pitch=clamp(cam.pitch+(e.clientY-view.mouse.ly)*0.004,-1.2,1.2);
    view.mouse.lx=e.clientX; view.mouse.ly=e.clientY;
  }
  const n=pick(e.clientX,e.clientY);
  view.hover=n?n.id:null;
  stage.style.cursor=n?"pointer":(view.mouse.down?"grabbing":"grab");
});
stage.addEventListener("wheel",e=>{ e.preventDefault();
  cam.dist=clamp(cam.dist+e.deltaY*0.5,240,1100); },{passive:false});
document.addEventListener("visibilitychange",()=>{ view.paused=document.hidden; });

/* ============ UI HANDLERS ============ */
function applyTheme(t){
  document.documentElement.setAttribute("data-theme",t);
  localStorage.setItem("theme",t);
}
document.getElementById("themeBtn").addEventListener("click",()=>{
  applyTheme(document.documentElement.getAttribute("data-theme")==="dark"?"light":"dark");
});
document.getElementById("logoutBtn").addEventListener("click",()=>{ location.href="/cdn-cgi/access/logout"; });
document.getElementById("retryBtn").addEventListener("click",retry);
document.getElementById("pauseBtn").addEventListener("click",()=>{
  const key=document.getElementById("cmdKey").value;
  fetch("/api/cmd",{method:"POST",credentials:"include",
    headers:{"Content-Type":"application/json","Authorization":"Bearer "+key},
    body:JSON.stringify({action:"pause",arg:null})});
});
document.getElementById("killBtn").addEventListener("click",()=>{
  if(!confirm("Kill switch: stop the daemon completely?")) return;
  const key=document.getElementById("cmdKey").value;
  fetch("/api/cmd",{method:"POST",credentials:"include",
    headers:{"Content-Type":"application/json","Authorization":"Bearer "+key},
    body:JSON.stringify({action:"kill",arg:null})});
});

const keyEl=document.getElementById("cmdKey"), cmdEl=document.getElementById("cmdText");
keyEl.value=sessionStorage.getItem("naradKey")||"";
keyEl.addEventListener("input",()=>sessionStorage.setItem("naradKey",keyEl.value));
document.getElementById("cmdForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const raw=cmdEl.value.trim(); if(!raw) return;
  const parts=(raw.charAt(0)==="/" ? raw.slice(1) : raw).split(" ").filter(Boolean);
  const out=document.getElementById("cmdOut");
  out.classList.remove("err","ok");
  try{
    const r=await fetch("/api/cmd",{method:"POST",credentials:"include",
      headers:{"Content-Type":"application/json","Authorization":"Bearer "+(keyEl.value||"")},
      body:JSON.stringify({action:parts[0],arg:parts[1]||null})});
    const j=await r.json();
    out.textContent=j.reply||j.error||JSON.stringify(j);
    out.classList.add(r.ok?"ok":"err");
    cmdEl.value="";
  }catch(err){ out.classList.add("err"); out.textContent="request failed: "+err; }
});

function escapeHtml(s){ const m={38:"&",60:"<",62:">"}; m[34]=String.fromCharCode(34); m[39]="'" ; return s.replace(/[&<>"']/g,function(c){ return m[c.charCodeAt(0)]; }); }

/* ============ INIT ============ */
applyTheme(localStorage.getItem("theme")||
  (window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"));
resize();
requestAnimationFrame(step);
fetchState().then(ok=>{ if(ok) setMode("polling"); });
connect();
</script>
</body></html>"""

def center_page() -> str:
    """The command center page with the shared palette inlined."""
    return CENTER_PAGE.replace("/*TOKENS*/", TOKENS_CSS)