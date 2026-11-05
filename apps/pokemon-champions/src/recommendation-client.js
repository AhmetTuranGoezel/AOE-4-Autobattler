import { rankBuildRecommendations } from "./recommendation-engine.js";

// Worker is presentation infrastructure only. The pure engine remains callable
// offline in tests and in browsers without module-worker support. No network AI.
export function createRecommendationClient() {
  let worker = null, failed = false, generation = null, snapshot = null, regulation = null, id = 0;
  const waiting = new Map();
  function fallback() {
    failed = true;
    worker?.terminate(); worker = null;
    for (const job of waiting.values()) {
      try { job.resolve(rankBuildRecommendations(job.options)); }
      catch (error) { job.reject(error); }
    }
    waiting.clear();
  }
  return {
    rank(options) {
      if (!failed && !worker && typeof Worker !== "undefined") {
        try {
          worker = new Worker(new URL("./recommendation-worker.js", import.meta.url), { type: "module" });
          worker.onmessage = ({ data }) => {
            const job = waiting.get(data.id);
            if (!job) return;
            // A worker failure must not leave the Team screen with a one-off
            // error. The engine is deliberately pure and available on the
            // main thread, so retry every queued job through that safe path.
            if (data.error) { fallback(); return; }
            waiting.delete(data.id);
            job.resolve(data.result);
          };
          worker.onerror = fallback;
          worker.onmessageerror = fallback;
        } catch { failed = true; }
      }
      if (!worker) return Promise.resolve().then(() => rankBuildRecommendations(options));
      const { data } = options;
      if (generation !== data || snapshot !== data.tournamentTeams || regulation !== data.metaRegulation) {
        generation = data; snapshot = data.tournamentTeams; regulation = data.metaRegulation;
        // Strip raw HTML / aggregate reports from the worker copy; retain all
        // mechanics, exact source sets and provenance used by the pure engine.
        const fields = ["slug", "name", "dex", "formLabel", "isMega", "available", "stats", "types", "abilities", "moves", "weight", "learnset", "sprite", "artwork", "off"];
        const pokemon = data.pokemon.map(mon => Object.fromEntries(fields.map(key => [key, mon[key]])));
        const teamFields = ["id", "kind", "regulation", "date", "fetchedAt", "publishedSource", "source", "members", "title"];
        const teams = data.tournamentTeams ? { teams: data.tournamentTeams.teams.map(team => Object.fromEntries(teamFields.map(key => [key, team[key]]))) } : undefined;
        worker.postMessage({ type: "data", data: { pokemon, moves: data.moves, abilities: data.abilities, typeChart: data.typeChart,
          meta: data.meta, metaRegulation: data.metaRegulation, tournamentTeams: teams } });
      }
      const build = entry => ({ slug: entry.mon?.slug || entry.slug, moves: entry.moveIds || entry.moves,
        ability: entry.ability, item: entry.item, nature: entry.nature, spread: entry.spread, picked: entry.picked });
      return new Promise((resolve, reject) => {
        const requestId = ++id;
        waiting.set(requestId, { resolve, reject, options });
        worker.postMessage({ type: "rank", id: requestId, options: { scope: options.scope, limit: options.limit,
          activeTeam: options.activeTeam.map(build), fullTeam: options.fullTeam.map(build) } });
      });
    },
  };
}
