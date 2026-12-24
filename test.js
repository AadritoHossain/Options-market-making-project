const assert = require("node:assert/strict");
const market = require("./engine.js");

function close(actual, expected, tolerance = 1e-4) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
}

function testPricing() {
  const c = market.bs(100, 100, 1, 0.05, 0.2, "C");
  const p = market.bs(100, 100, 1, 0.05, 0.2, "P");

  close(c.price, 10.45058);
  close(p.price, 5.57352);
  close(c.price - p.price, 100 - 100 * Math.exp(-0.05)); // Put-call parity.
  close(c.delta - p.delta, 1);
  close(market.implied(c.price, 100, 100, 1, 0.05, "C"), 0.2, 1e-7);
  close(market.bs(110, 100, 0, 0.05, 0.2, "C").price, 10);

  const bump = 0.01;
  const up = market.bs(100 + bump, 100, 1, 0.05, 0.2, "C");
  const down = market.bs(100 - bump, 100, 1, 0.05, 0.2, "C");
  close((up.price - down.price) / (2 * bump), c.delta);
}

function testInvalidInputs() {
  assert.equal(market.implied(101, 100, 100, 1, 0.05, "C"), null);
  assert.equal(market.implied(10, 100, 100, 0, 0.05, "C"), null);
  assert.equal(market.implied(1, -100, 100, 1, 0.05, "P"), null);
  assert.equal(market.implied(NaN, 100, 100, 1, 0.05, "C"), null);
  assert.equal(market.implied(10, 100, 100, 1, 0.05, "X"), null);
  // Valid no-arbitrage price but below the minimum modeled IV.
  assert.equal(market.implied(0.000001, 100, 100, 1, 0, "C"), null);

  assert.throws(() => market.sim({ iv: 0 }));
  assert.throws(() => market.sim({ seed: -1 }), /seed/);
  assert.throws(() => market.sim({ seed: 1.5 }), /seed/);
  assert.throws(() => market.sim({ seed: 4294967296 }), /seed/);
  assert.throws(() => market.batch({}, 0), /Path count/);
  assert.throws(() => market.batch({}, 1.5), /Path count/);
  assert.throws(() => market.stats([]), /observations/);
  assert.throws(() => market.quant([1, 2], 1.1), /probability/);
}

function replayCash(run) {
  // Replay the independent transaction ledger, including expiry transfers.
  // Settlement is not an option fill or a fee. Its signed quantity closes the
  // position and its price is intrinsic value; share hedges use multiplier 1.
  const { rows, trades, config } = run;
  const dt = 1 / (252 * config.stepsPerDay);
  let cash = 0;
  let cursor = 0;

  for (const row of rows) {
    if (row.step > 0) cash += cash * Math.expm1(config.rate * dt);
    while (cursor < trades.length && trades[cursor].step === row.step) {
      const trade = trades[cursor++];
      const multiplier = trade.type === "HEDGE" ? 1 : config.multiplier;
      cash -= trade.quantity * trade.price * multiplier + trade.fee;
    }
    close(cash, row.cash, 1e-7);
  }

  assert.equal(cursor, trades.length);
  close(cash, run.terminal.cash, 1e-7);

  const fills = trades.filter(t => t.type === "BUY" || t.type === "SELL");
  assert.equal(fills.length, run.contracts);
  assert.ok(trades.filter(t => t.type === "SETTLE").every(
    t => t.step === rows.length - 1 && t.fee === 0));
}

function testScenario(config) {
  const run = market.sim(config);
  const summary = market.sim(config, false);

  close(run.pnl, summary.pnl, 1e-8);
  close(run.reconciliation, 0, 1e-7);
  close(run.terminal.stock, 0);
  assert.ok(run.terminal.inventory.every(position => position === 0));
  assert.ok(run.rows.every(row =>
    row.gross <= run.config.grossLimit &&
    row.inventory.every(position => Math.abs(position) <= run.config.limit)));
  assert.ok(run.rows.every(row => Number.isFinite(row.pnl)));
  assert.ok(run.rows.every(row =>
    row.quotes.every(q => q.ask > q.bid && q.bid >= 0)));

  if (config.hedgeEvery === 0) {
    assert.equal(run.hedges, 0);
  } else if (run.config.band === 0) {
    assert.ok(run.rows.slice(0, -1)
      .filter(row => row.step % config.hedgeEvery === 0)
      .every(row => Math.abs(row.delta) < 1e-8));
  }

  const frequent = market.sim({ ...config, hedgeEvery: 1 });
  assert.deepEqual(run.rows.map(row => row.spot), frequent.rows.map(row => row.spot));

  // A separate check of every ledger row catches omitted cash flows even when
  // the P&L attribution itself happens to reconcile.
  replayCash(run);
}

testPricing();
testInvalidInputs();
for (const regime of Object.values(market.MODES)) {
  for (const hedgeEvery of [0, 1, 4, 20]) {
    for (let seed = 0; seed < 10; seed++) testScenario({ ...regime, hedgeEvery, seed });
  }
}
close(market.sim({ fillRate: 0 }).pnl, 0);
assert.deepEqual(market.sim(), market.sim());

console.log("PASS: pricing, IV bounds, validation, deterministic paths, " +
  "position limits, delta hedges, settlement, full cash ledger replay, " +
  "and P&L reconciliation across 120 scenarios.");
