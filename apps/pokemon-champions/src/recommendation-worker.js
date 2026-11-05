import { rankBuildRecommendations } from "./recommendation-engine.js";

let data;
self.addEventListener("message", ({ data: request }) => {
  if (request.type === "data") { data = request.data; return; }
  if (request.type !== "rank") return;
  try { self.postMessage({ id: request.id, result: rankBuildRecommendations({ ...request.options, data }) }); }
  catch (error) { self.postMessage({ id: request.id, error: error.message }); }
});
