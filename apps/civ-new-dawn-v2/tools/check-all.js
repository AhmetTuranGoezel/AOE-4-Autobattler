#!/usr/bin/env node
"use strict";

// One command for every gate on this app, so "is the tree green?" has a single
// answer instead of five remembered invocations.
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const appDir = path.resolve(__dirname, "..");
const node = process.execPath;
if(process.env.CIV_SKIP_SOAK || process.env.CIV_TEST_MUTATION)throw new Error('Full verification refuses skipped soak tests or enabled fault mutations.');

const steps = [
  ["syntax", null],
  ["browser discovery", "browser-discovery.test.cjs"],
  ["session store", "../session-store.test.cjs"],
  ["integrity", "integrity-test.js"],
  ["independent rules", "independent-rules-test.js"],
  ["backup service", "../../../netlify/functions-tests/civ-session-core.test.mjs"],
  ["rules harness", "rule-test-runner.js"],
  ["playtest rules", "playtest-rules-test.js"],
  ["coverage matrix", "coverage-matrix.js"],
  ["authorization", "authorization-test.js"],
  ["net protocol", "net-protocol-test.js"],
  ["lobby contract", "lobby-contract-test.js"],
  ["sync contract", "sync-contract-test.js"],
  ["heartbeat session", "heartbeat-session-test.js"],
  ["state size", "state-size.js"],
  ["production rules", "production-rules-test.js"],
  ["reliability rules", "reliability-rules-test.js"],
  ["art index", "verify-art.js"],
  ["focus layout", "focus-layout-test.js"],
  // Last because it is the slow one: it starts the dev session server, drives a
  // real Chrome, and plays a turn. Everything above proves the engine agrees
  // with itself; this proves the page a person actually opens still works.
  ["browser smoke", "browser-smoke.js"],
  // Slowest of all: two browsers, one room, turns passed both ways. It is the
  // only thing here that can catch a client not being told the turn changed.
  ["two clients", "two-client-test.js"],
  ["five clients", "five-client-test.js"],
  ["oxford browser", "oxford-browser-test.js"],
  ["astronomy browser", "astronomy-browser-test.js"],
  ["indonesia browser", "indonesia-browser-test.js"],
  ["dice browser", "dice-browser-test.js"],
  ["dice observer", "dice-observer-browser-test.js"],
  ["actor colours", "actor-colour-browser-test.js"],
  ["ibrahim browser", "ibrahim-browser-test.js"],
  ["waiting capital", "setup-waiting-browser-test.js"],
  ["astronomy peers", "astronomy-multiplayer-browser-test.js"],
  ["wonder tooltip", "natural-wonder-browser-test.js"],
  ["district order", "district-order-browser-test.js"],
  ["production browser", "production-browser-test.js"],
  ["movement reconnect", "movement-reconnect-browser-test.js"],
  ["reliability browser", "reliability-browser-test.js"],
  ["client safety", "client-safety-browser-test.js"],
  ["host takeover", "takeover-browser-test.js"],
  ["victory peers", "victory-browser-test.js"],
  ["friends interface", "friends-browser-test.js"]
];

const SOURCES = ["game.js", "ui.js", "rules-data.js", "card-art.js", "tile-art.js",
  "net.js", "session-store.js", "assets/art-data.js"];

let failed = 0;
for (const [label, script] of steps) {
  process.stdout.write(label.padEnd(18));
  try {
    if (!script) {
      for (const file of SOURCES) {
        const full = path.join(appDir, file);
        if (fs.existsSync(full)) execFileSync(node, ["--check", full], { stdio: "pipe" });
      }
      console.log("ok");
      continue;
    }
    const args=[path.join(__dirname,script),...(label==='coverage matrix'?['--require-all']:[])];
    const out = execFileSync(node, args, { stdio: "pipe",timeout:label==='friends interface'?1200000:600000,maxBuffer:8*1024*1024 })
      .toString().trim().split("\n");
    if(out.some(l=>/^\s*(?:SKIP\b|.*\bskipping .*test|.*\bskipped [1-9]\d*)/i.test(l)))throw new Error('Required gate skipped checks: '+out.join('\n'));
    console.log(out[out.length - 1]);
  } catch (err) {
    failed++;
    const text = [err.message,err.stdout && err.stdout.toString(), err.stderr && err.stderr.toString()]
      .filter(Boolean).join("\n").trim();
    console.log("FAILED");
    text.split("\n").filter((l) => /FAIL|!|Error/.test(l)).slice(0, 8)
      .forEach((l) => console.log("    " + l));
  }
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks green");
process.exitCode = failed ? 1 : 0;
