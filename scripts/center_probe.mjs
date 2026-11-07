// Headless-Chrome probe for narad's command center - no npm dependencies (node built-ins only).
//
//   node scripts/center_probe.mjs <url> [waitMs]
//
// Prints one JSON object on stdout: console errors, the rendered state of the
// page, and verifies the canvas, particles, rail, charts, and controls.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const URL_ = process.argv[2];
const WAIT = Number(process.argv[3] || 5000);

function findChrome() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const root = join(process.env.HOME || "", ".cache", "ms-playwright");
  if (existsSync(root)) {
    for (const d of readdirSync(root).sort().reverse()) {
      for (const p of ["chrome-linux64/chrome", "chrome-linux/chrome", "chrome-headless-shell-linux64/chrome-headless-shell"]) {
        const c = join(root, d, p);
        if (existsSync(c)) return c;
      }
    }
  }
  for (const c of ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"]) {
    if (existsSync(c)) return c;
  }
  return null;
}

const CHROME = findChrome();
if (!CHROME) { console.error("no chrome found"); process.exit(3); }

const profile = mkdtempSync(join(tmpdir(), "narad-center-"));
const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage",
  "--disable-background-networking", "--disable-component-update", "--disable-sync",
  "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
], { stdio: ["ignore", "pipe", "pipe"] });

const wsUrl = await new Promise((res, rej) => {
  let buf = "";
  const t = setTimeout(() => rej(new Error("chrome did not report a devtools endpoint:\n" + buf)), 30000);
  chrome.stderr.on("data", (d) => {
    buf += d;
    const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) { clearTimeout(t); res(m[1]); }
  });
});

const port = new URL(wsUrl).port;
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res) => { ws.onopen = res; });

let id = 0;
const pending = new Map();
const errors = [];
const navs = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") {
    const d = m.params.exceptionDetails;
    errors.push("EXCEPTION: " + (d.exception?.description || d.text) + " @" + (d.url || "") + ":" + (d.lineNumber + 1));
  }
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) {
    errors.push(m.params.type.toUpperCase() + ": " + m.params.args.map((a) => a.value ?? a.description ?? a.type).join(" "));
  }
  if (m.method === "Page.frameNavigated") navs.push(m.params.frame.url);
};
const send = (method, params = {}) => new Promise((res) => {
  const mid = ++id;
  pending.set(mid, res);
  ws.send(JSON.stringify({ id: mid, method, params }));
});

await send("Runtime.enable");
await send("Page.enable");
await send("Log.enable");
await send("Page.navigate", { url: URL_ });
await new Promise((r) => setTimeout(r, WAIT));

const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) {
    return { __error: r.result.exceptionDetails.text + " " + (r.result.exceptionDetails.exception?.description || "") };
  }
  return r.result?.result?.value;
};

// --- Center-specific checks ---
const state = await evaluate(`(() => {
  const q = (s) => document.querySelector(s);
  const qa = (s) => document.querySelectorAll(s);
  const ids = [...document.querySelectorAll("[id]")].map(e => e.id);
  const dupes = ids.filter((v, i) => ids.indexOf(v) !== i);
  const meta = window.__naradCenter || {};
  return {
    title: document.title,
    status: q('#status')?.textContent,
    led: q('#led')?.className,
    mode: q('#mode')?.textContent,
    headers: document.querySelectorAll("header").length,
    duplicateIds: [...new Set(dupes)],
    canvasExists: !!q('#stage'),
    canvasWidth: q('#stage')?.width,
    canvasHeight: q('#stage')?.height,
    metaNodes: meta.nodes ?? 0,
    metaParticles: meta.particles ?? 0,
    metaSpawned: meta.spawned ?? 0,
    metaEvents: meta.events ?? 0,
    metaRuns: meta.runs ?? 0,
    metaReady: meta.ready ?? false,
    metaMode: meta.mode ?? 'unknown',
    metaErrors: meta.errors ?? [],
    timelineItems: qa('#timeline .tl-item')?.length ?? 0,
    chartTokens: !!q('#chartTokens'),
    chartLatency: !!q('#chartLatency'),
    chartMem: !!q('#chartMem'),
    donutChart: !!q('#donutChart'),
    donutValue: q('#donutValue')?.textContent,
    sliders: qa('#sliders .slider-row')?.length ?? 0,
    themeBtn: !!q('#themeBtn'),
    logoutBtn: !!q('#logoutBtn'),
    pauseBtn: !!q('#pauseBtn'),
    killBtn: !!q('#killBtn'),
    cmdForm: !!q('#cmdForm'),
    cmdKey: !!q('#cmdKey'),
    cmdText: !!q('#cmdText'),
    bannerClass: q('#banner')?.className,
    bannerVisible: q('#banner') ? getComputedStyle(q('#banner')).display !== "none" : null,
    theme: document.documentElement.getAttribute("data-theme"),
    bg: getComputedStyle(document.body).backgroundColor,
  };
})()`);

const themeBefore = await evaluate(`getComputedStyle(document.body).backgroundColor`);
await evaluate(`document.querySelector("#themeBtn")?.click()`);
await new Promise((r) => setTimeout(r, 300));
const themeAfter = await evaluate(`({ theme: document.documentElement.getAttribute("data-theme"),
  bg: getComputedStyle(document.body).backgroundColor })`);

// test banner
await evaluate(`document.getElementById("banner").classList.add("show")`);
await new Promise((r) => setTimeout(r, 200));
const retryBox = await evaluate(`(() => { const b = document.querySelector('#banner button');
  if (!b) return null; const r = b.getBoundingClientRect();
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { w: Math.round(r.width), h: Math.round(r.height), inViewport: r.top >= 0 && r.bottom <= innerHeight,
    hitTarget: top ? (top.tagName + "." + top.className) : null }; })()`);
await evaluate(`document.querySelector('#banner button')?.click()`);

// Final state capture after all async operations (before logout)
const finalState = await evaluate(`(() => {
  const q = (s) => document.querySelector(s);
  const qa = (s) => document.querySelectorAll(s);
  const meta = window.__naradCenter || {};
  const timeline = q('#timeline');
  const sliders = q('#sliders');
  return {
    metaNodes: meta.nodes ?? 0,
    metaParticles: meta.particles ?? 0,
    metaSpawned: meta.spawned ?? 0,
    metaEvents: meta.events ?? 0,
    metaRuns: meta.runs ?? 0,
    metaReady: meta.ready ?? false,
    metaMode: meta.mode ?? 'unknown',
    metaErrors: meta.errors ?? [],
    timelineItems: qa('#timeline .tl-item')?.length ?? 0,
    timelineHTML: timeline ? timeline.innerHTML.substring(0, 200) : 'no timeline',
    sliders: qa('#sliders .slider-row')?.length ?? 0,
    slidersHTML: sliders ? sliders.innerHTML.substring(0, 200) : 'no sliders',
    chartTokens: !!q('#chartTokens'),
    chartLatency: !!q('#chartLatency'),
    chartMem: !!q('#chartMem'),
    donutChart: !!q('#donutChart'),
    donutValue: q('#donutValue')?.textContent,
  };
})()`);

// test logout navigation
await evaluate(`typeof location !== "undefined" && (location.href="/cdn-cgi/access/logout")`);
await new Promise((r) => setTimeout(r, 800));

console.log(JSON.stringify({ url: URL_, errors, state, theme: { before: themeBefore, after: themeAfter }, retryBox, navs, finalState }));

ws.close();
chrome.kill("SIGKILL");
try { rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(0);