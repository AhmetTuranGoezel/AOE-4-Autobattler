"use strict";

// Shared plumbing for the tests that drive the real app in real browsers:
// find Chrome, start the dev session server, open a tab, talk CDP to it.
//
// Extracted from two-client-test.js when a five-seat test needed the same
// machinery. Nothing here knows anything about the game - it opens pages and
// evaluates expressions in them.

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const HEADED = process.argv.includes("--headed");
const {findBrowser,requireBrowser}=require('./browser-discovery');
const CHROME = findBrowser();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  return new Promise((resolve, reject) => {
    const probe = http.createServer();
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(() => {
        const child = spawn(process.execPath,
          [path.join(__dirname, "dev-session-server.mjs"), String(port)],
          { stdio: ["ignore", "pipe", "pipe"] });
        let out = "";
        const settle = (good) => good
          ? resolve({ child, port })
          : reject(new Error("server failed:\n" + out));
        child.stdout.on("data", (b) => {
          out += b;
          if (/listening|http:\/\//i.test(String(b))) settle(true);
        });
        child.stderr.on("data", (b) => { out += b; });
        setTimeout(() => { if (!/listening|http:/i.test(out)) settle(false); }, 12000);
      });
    });
  });
}

async function attach(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    const timer=setTimeout(()=>{ws.close();rej(new Error('Browser debugger connection timed out'));},10000);
    ws.onopen=()=>{clearTimeout(timer);res();};ws.onerror=e=>{clearTimeout(timer);rej(e);};
  });
  const api = { ws, id: 0, pending: new Map(), errors: [] };
  const rejectPending=message=>{
    for(const {reject,timer} of api.pending.values()){clearTimeout(timer);reject(new Error(message));}
    api.pending.clear();
  };
  ws.onclose=()=>rejectPending('Browser debugger connection closed');
  ws.onerror=()=>rejectPending('Browser debugger connection failed');
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && api.pending.has(m.id)) {
      const { resolve, reject, timer } = api.pending.get(m.id);
      clearTimeout(timer);
      api.pending.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    } else if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      api.errors.push(d.exception?.description || d.text || "error");
    } else if (m.method === 'Inspector.targetCrashed') {
      api.errors.push('Browser renderer crashed');
      rejectPending('Browser renderer crashed');
    }
  };
  api.send = (method, params) => new Promise((resolve, reject) => {
    const id = ++api.id;
    const timer=setTimeout(()=>{api.pending.delete(id);reject(new Error('Browser command timed out: '+method));},45000);
    api.pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
  api.eval = async (expr) => {
    const r = await api.send("Runtime.evaluate", {
      expression: `(async () => { try { return JSON.stringify(await (${expr})); } catch (e) { return JSON.stringify({__err: String(e && e.stack || e)}); } })()`,
      awaitPromise: true, returnByValue: true
    });
    if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'Browser evaluation failed');
    const raw = r.result?.value;
    if (raw === undefined) return undefined;
    const v = JSON.parse(raw);
    if (v && v.__err) throw new Error(v.__err);
    return v;
  };
  await api.send("Runtime.enable");
  return api;
}

class Tab {
  constructor(name, proc, cdp, profileDir) {
    this.name = name;
    this.proc = proc;
    this.cdp = cdp;
    this.errors = cdp.errors;
    this.profileDir = profileDir;
    this.closed = false;
  }
  static async open(name, url) {
    requireBrowser();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "civ-tab-"));
    const args = ["--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run",
      "--no-default-browser-check", "--disable-extensions", "--disable-gpu", "--mute-audio",
      "--window-size=1280,800"];
    if (!HEADED) args.push("--headless=new");
    args.push(url);
    const proc = spawn(CHROME, args, { stdio: ["ignore", "pipe", "pipe"] });
    let ws = null;
    let launchError=null;
    proc.on('error',error=>{launchError=error;});
    proc.stderr.on("data", (b) => {
      const m = String(b).match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) ws = m[1];
    });
    const t0 = Date.now();
    while (!ws && !launchError && proc.exitCode===null && Date.now() - t0 < 25000) await sleep(150);
    if (!ws) {proc.kill();throw new Error(name + ': required browser failed to start: '+(launchError?.message || 'no DevTools endpoint'));}
    const hostPort = ws.split("/devtools/")[0].replace("ws://", "");
    let target = null;
    for (let i = 0; i < 60 && !target; i++) {
      try {
        const list = await (await fetch(`http://${hostPort}/json/list`)).json();
        target = list.find((t) => t.type === "page" && t.url.startsWith("http://127.0.0.1"));
      } catch { /* not up yet */ }
      if (!target) await sleep(150);
    }
    if (!target) throw new Error(name + ": no page target");
    return new Tab(name, proc, await attach(target.webSocketDebuggerUrl), dir);
  }
  eval(expr) { return this.cdp.eval(expr); }
  reload() { return this.cdp.send("Page.reload"); }
  close() {
    if (this.closed) return;
    this.closed = true;
    const cleanup = () => {
      const target = path.resolve(this.profileDir);
      // Only the exact disposable directory this Tab created, never a caller's
      // profile, a symlink or the Temp root itself. Wait for Chrome to exit.
      if (path.dirname(target) !== path.resolve(os.tmpdir()) ||
          !/^civ-tab-[A-Za-z0-9]+$/.test(path.basename(target))) return;
      try { if (fs.lstatSync(target).isSymbolicLink()) return; } catch { return; }
      fs.rm(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }, (error) => {
        if (error) console.error(`Temporary test profile cleanup failed: ${target}: ${error.code}`);
      });
    };
    if (this.proc.exitCode !== null || this.proc.signalCode !== null) { cleanup(); return; }
    this.proc.once("exit", cleanup);
    try { this.proc.kill(); } catch { /* exit listener owns cleanup */ }
  }
}

async function waitUntil(fn, ms, step = 150) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return Date.now() - t0;
    await sleep(step);
  }
  return -1;
}

// A small PASS/FAIL recorder, so each test reports the same way.
function reporter() {
  const lines = [];
  const state = { pass: 0, fail: 0 };
  const show = (d) => d === undefined ? "" : (typeof d === "string" ? d : JSON.stringify(d));
  return {
    lines,
    get pass() { return state.pass; },
    get fail() { return state.fail; },
    ok(name, cond, detail) {
      if (cond) { state.pass++; lines.push(["PASS", name, ""]); }
      else { state.fail++; lines.push(["FAIL", name, show(detail)]); }
      return !!cond;
    },
    info(name, detail) { lines.push(["INFO", name, String(detail)]); },
    print() {
      for (const [tag, name, detail] of lines) {
        console.log(`  ${tag} ${name}${detail ? "  [" + detail + "]" : ""}`);
      }
      console.log(`  ${state.pass} passed, ${state.fail} failed`);
    }
  };
}

module.exports = { CHROME, HEADED, sleep, startServer, attach, Tab, waitUntil, reporter };
