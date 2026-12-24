// Rebuild the fixed results accompanying the working paper: node experiment.js
const fs = require("node:fs");
const path = require("node:path");
const market = require("./engine.js");

const PATHS = 600;
const HEDGE_INTERVALS = [0, 1, 4, 20];
const results = {};
const raw = [];

// v1.0 stores the baseline half-spread in the key only if it differs from .08.
// Keep this convention so the paper generator can read old and new files.
function scenarioKey(regime, hedge, cost, skew, halfSpread = 0.08) {
  const parts = [regime, hedge, cost, skew];
  if (halfSpread !== 0.08) parts.push(halfSpread);
  return parts.join("/");
}

function run(regime, hedge, cost, skew = 0.015, halfSpread = 0.08) {
  const config = {
    ...market.MODES[regime],
    hedgeEvery: hedge,
    hedgeBps: cost,
    skew,
    halfSpread
  };
  const { pnls, ...summary } = market.batch(config, PATHS);
  const key = scenarioKey(regime, hedge, cost, skew, halfSpread);
  results[key] = { regime, hedge, cost, skew, halfSpread, ...summary };
  raw.push([key, pnls]);
}

// Main comparison: vary the regime and hedge frequency.
for (const regime of Object.keys(market.MODES)) {
  for (const hedge of HEDGE_INTERVALS) run(regime, hedge, 2);
}

// Sensitivities: change one parameter at a time in the matched regime.
for (const cost of [0, 10]) {
  for (const hedge of [1, 4, 20]) run("matched", hedge, cost);
}
for (const hedge of [1, 4]) run("matched", hedge, 2, 0);
for (const spread of [0.04, 0.16]) {
  for (const hedge of [1, 4]) run("matched", hedge, 2, 0.015, spread);
}

const lookup = Object.fromEntries(raw);
const paired = {};
for (const regime of Object.keys(market.MODES)) {
  const step = lookup[scenarioKey(regime, 1, 2, 0.015)];
  const daily = lookup[scenarioKey(regime, 4, 2, 0.015)];
  // Index i uses the same price innovations and potential arrivals in both runs.
  paired[regime] = market.stats(step.map((pnl, i) => pnl - daily[i]));
}

const payload = {
  version: "1.0",
  n: PATHS,
  base: market.BASE,
  regimes: market.MODES,
  results,
  paired
};

fs.writeFileSync(path.join(__dirname, "results.json"), JSON.stringify(payload, null, 2));

const csv = ["scenario,path,terminal_pnl_usd"];
for (const [scenario, pnls] of raw) {
  pnls.forEach((pnl, index) => csv.push([scenario, index, pnl.toFixed(8)].join(",")));
}
fs.writeFileSync(path.join(__dirname, "research_paths.csv"), csv.join("\n") + "\n");

console.log("Wrote " + Object.keys(results).length + " scenarios / " +
  (Object.keys(results).length * PATHS) + " simulated episodes.");
console.table(Object.values(results).map(result => ({
  regime: result.regime,
  hedge: result.hedge,
  cost: result.cost,
  skew: result.skew,
  spread: result.halfSpread,
  mean: result.stats.mean.toFixed(2),
  sd: result.stats.sd.toFixed(2),
  loss: (result.stats.loss * 100).toFixed(1) + "%"
})));
