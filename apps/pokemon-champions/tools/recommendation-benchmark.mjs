import fs from "node:fs";
import { performance } from "node:perf_hooks";
import { selectMetaDataset } from "../src/meta-model.js";
import { rankTypingRecommendations } from "../src/team-analysis.js";
import { recommendationFixtures } from "./recommendation-fixtures.mjs";

const data = JSON.parse(fs.readFileSync(new URL("../champions-data.json", import.meta.url), "utf8"));
data.tournamentMeta = JSON.parse(fs.readFileSync(new URL("../champions-meta.json", import.meta.url), "utf8"));
selectMetaDataset(data, data.tournamentMeta.defaultRegulation);
data.tournamentTeams = JSON.parse(fs.readFileSync(new URL("../champions-teams.json", import.meta.url), "utf8"));
const engineUrl = new URL("../src/recommendation-engine.js", import.meta.url);
const engine = fs.existsSync(engineUrl) && !process.argv.includes("--baseline-only") ? await import(engineUrl) : null;
const fixtures = recommendationFixtures(data);
const teams = { ...fixtures, fullSix: [...fixtures.balanced, ...fixtures.rain], battleFour: [...fixtures.balanced, ...fixtures.rain] };
for (const [archetype, team] of Object.entries(teams)) {
  const activeTeam = archetype === "battleFour" ? team.slice(0, 4) : team;
  const scope = archetype === "battleFour" ? "battle" : "full";
  const old = rankTypingRecommendations({ data, activeTeam: team, fullTeam: team, limit: 3 });
  let current = null;
  if (engine) {
    const start = performance.now();
    const result = engine.rankBuildRecommendations({ data, activeTeam, fullTeam: team, scope, limit: 3 });
    const coldMs = performance.now() - start;
    const warmStart = performance.now();
    const cached = engine.rankBuildRecommendations({ data, activeTeam, fullTeam: team, scope, limit: 3 });
    current = { best: result.best.map(row => ({ slug: row.build.slug, score: +row.score.toFixed(3),
      action: row.action, reason: row.reasons[0], source: row.build.source.quality })),
      creative: result.creative.map(row => row.build.slug), defensive: result.defensive.map(row => row.build.slug),
      coldMs: +coldMs.toFixed(1), warmMs: +(performance.now() - warmStart).toFixed(1),
      cachedIdentity: result === cached, performance: result.performance };
  }
  console.log(JSON.stringify({ archetype, oldDefensive: old.defensive.map(row => row.representative.mon.slug),
    oldPressure: old.offensive.map(row => row.representative.mon.slug), current }));
}
