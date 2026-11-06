// Headless-Chrome probe for narad's dashboard - no npm dependencies (node built-ins only).
//
//   node scripts/dashboard_probe.mjs <url> [waitMs]
//
// Prints one JSON object on stdout: console errors, the rendered state of the
// page, and what the three header/banner buttons actually do. Used by
// test_dashboard_browser.py - the dashboard is the operator surface, so "the
// script parses and runs" has to be proven in a real browser, not asserted.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const URL_ = process.argv[2];
const WAIT = Number(process.argv[3] || 4000);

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

const profile = mkdtempSync(join(tmpdir(), "narad-dash-"));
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

const state = await evaluate(`(() => {
  const q = (s) => document.querySelector(s);
  const ids = [...document.querySelectorAll("[id]")].map(e => e.id);
  const dupes = ids.filter((v, i) => ids.indexOf(v) !== i);
  return {
    title: document.title,
    status: q('#status')?.textContent,
    led: q('#led')?.className,
    mode: q('#mode')?.textContent,
    headers: document.querySelectorAll("header").length,
    duplicateIds: [...new Set(dupes)],
    runRows: document.querySelectorAll("#runs .run").length,
    evRows: document.querySelectorAll("#events .ev").length,
    bannerClass: q("#banner")?.className,
    bannerText: q("#banner span")?.textContent,
    bannerVisible: q("#banner") ? getComputedStyle(q("#banner")).display !== "none" : null,
    sseReadyState: (typeof es !== "undefined" && es) ? es.readyState : null,
    theme: document.documentElement.getAttribute("data-theme"),
    bg: getComputedStyle(document.body).backgroundColor,
    themeBtn: !!q(".theme-toggle"),
    logoutBtn: !!q(".logout-btn"),
  };
})()`);

const themeBefore = await evaluate(`getComputedStyle(document.body).backgroundColor`);
await evaluate(`document.querySelector(".theme-toggle")?.click()`);
await new Promise((r) => setTimeout(r, 300));
const themeAfter = await evaluate(`({ theme: document.documentElement.getAttribute("data-theme"),
  bg: getComputedStyle(document.body).backgroundColor })`);

await evaluate(`document.getElementById("banner").classList.add("show")`);
await new Promise((r) => setTimeout(r, 200));
const retryBox = await evaluate(`(() => { const b = document.querySelector('#banner button');
  if (!b) return null; const r = b.getBoundingClientRect();
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { w: Math.round(r.width), h: Math.round(r.height), inViewport: r.top >= 0 && r.bottom <= innerHeight,
    hitTarget: top ? (top.tagName + "." + top.className) : null }; })()`);
await evaluate(`document.querySelector('#banner button')?.click()`);

await evaluate(`typeof logout === "function" && logout()`);
await new Promise((r) => setTimeout(r, 800));

console.log(JSON.stringify({ url: URL_, errors, state, theme: { before: themeBefore, after: themeAfter }, retryBox, navs }));

ws.close();
chrome.kill("SIGKILL");
try { rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(0);
