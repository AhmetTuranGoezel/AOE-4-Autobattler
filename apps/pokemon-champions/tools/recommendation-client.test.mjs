import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRecommendationClient } from "../src/recommendation-client.js";

const data = JSON.parse(readFileSync(new URL("../champions-data.json", import.meta.url), "utf8"));
const byName = new Map(Object.entries(data.moves).map(([id, move]) => [move.name, Number(id)]));
const zero = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const steelix = {
  slug: "steelix", ability: "sturdy", item: "none", nature: "brave", spread: zero,
  moves: ["Heavy Slam", "Earthquake", "Body Press", "Protect"].map(name => byName.get(name)),
};

// A worker might load but then reject a request (for example after a browser
// extension or a transient module-worker error). The Team view must re-use the
// pure local engine rather than leave a permanent analysis error.
const originalWorker = globalThis.Worker;
let brokenWorker;
class BrokenWorker {
  constructor() { brokenWorker = this; }
  postMessage(message) {
    if (message.type === "rank") queueMicrotask(() => this.onmessage?.({ data: { id: message.id, error: "simulated worker failure" } }));
  }
  terminate() { this.terminated = true; }
}
globalThis.Worker = BrokenWorker;
try {
  const client = createRecommendationClient();
  const result = await client.rank({ data, activeTeam: [steelix], fullTeam: [steelix], scope: "full", limit: 1 });
  assert.ok(brokenWorker.terminated, "failed worker is retired before the local fallback runs");
  assert.ok(result.ranked.length > 0, "worker error falls back to the pure recommendation engine");
  assert.equal(result.error, undefined);
} finally {
  if (originalWorker === undefined) delete globalThis.Worker;
  else globalThis.Worker = originalWorker;
}

console.log("Recommendation worker fallback passed");
