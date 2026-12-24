"use strict";

const $ = id => document.getElementById(id);
const dollars = value => (value < 0 ? "−$" : "$") + fmt(Math.abs(value), 0);
const percent = value => fmt(value * 100, 1) + "%";
const direction = value => value < 0 ? "negative" : "positive";

const inputIds = [
  "iv", "rv", "halfSpread", "hedgeBps", "skew", "limit",
  "fillRate", "jumpProb", "band", "seed", "hedgeEvery"
];
const asPercent = new Set(["iv", "rv", "fillRate", "jumpProb"]);
const policies = [[0, "Unhedged"], [1, "Every step"], [4, "Daily"], [20, "5 days"]];

let result;
let mcResults = null;
let busy = false;

function fmt(value, digits = 2) {
  return Number(value).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

function readSettings() {
  const config = {};
  for (const key of inputIds) {
    const field = $(key);
    const value = Number(field.value);
    if (field.value === "" || !Number.isFinite(value) || !field.checkValidity()) {
      throw Error("Check " + field.parentElement.textContent.trim());
    }
    config[key] = asPercent.has(key) ? value / 100 : value;
  }
  return config;
}

function setField(key, value) {
  $(key).value = asPercent.has(key) ? value * 100 : value;
}

function applyPreset(regime) {
  if (regime === "custom") return;
  for (const [key, value] of Object.entries(MM.MODES[regime])) {
    setField(key, value);
  }
}

function reset() {
  inputIds.forEach(key => setField(key, MM.BASE[key]));
  $("regime").value = "matched";
  run();
}

function run() {
  if (busy) return;
  try {
    result = MM.sim(readSettings());
    mcResults = null;
    $("mcChart").hidden = true;
    $("mcRows").innerHTML = '<tr><td colspan="7">Run the experiment to compare policies.</td></tr>';
    $("mcStatus").textContent = "Uses current applied market and cost settings; ignores the selected hedge interval.";
    $("status").textContent = "Computed · seed " + result.config.seed;
    $("time").max = result.rows.length - 1;
    $("time").value = 0;
    render();
  } catch (error) {
    $("status").textContent = error.message;
  }
}

function renderMetrics() {
  const r = result;
  const metrics = [
    ["Terminal P&L", dollars(r.pnl), "After costs", direction(r.pnl)],
    ["Max drawdown", dollars(r.maxDD), "Peak-to-trough", ""],
    ["Options filled", fmt(r.contracts, 0), "Contracts traded", ""],
    ["Execution fees", dollars(-r.attr.optionFees - r.attr.hedgeCosts),
      r.hedges + " stock rebalances", ""]
  ];

  $("metrics").innerHTML = metrics.map(([label, value, caption, cls]) =>
    `<div class="metric"><span>${label}</span><b class="${cls}">${value}</b><span>${caption}</span></div>`
  ).join("");
}

function renderAttribution() {
  const labels = {
    spread: "Spread capture",
    optionMark: "Option marks",
    stockMark: "Stock hedge",
    funding: "Cash financing",
    optionFees: "Option fees",
    hedgeCosts: "Stock costs"
  };
  const terms = Object.entries(result.attr);
  const scale = Math.max(1, ...terms.map(([, value]) => Math.abs(value)));

  $("attr").innerHTML = terms.map(([key, value]) => {
    const width = 50 * Math.abs(value) / scale;
    const left = value < 0 ? 50 - width : 50;
    return `<div class="attrrow"><span>${labels[key]}</span>
      <div class="track"><div class="fill ${value < 0 ? "neg" : ""}"
      style="left:${left}%;width:${width}%"></div></div>
      <b class="${direction(value)}">${dollars(value)}</b></div>`;
  }).join("");

  const total = terms.reduce((sum, [, value]) => sum + value, 0);
  $("reconciliation").textContent =
    "Sum of components: " + dollars(total) +
    " · Residual: $" + Math.abs(result.reconciliation).toFixed(8);
}

function render() {
  renderMetrics();
  renderAttribution();
  inspect();
}

function prepareCanvas(id) {
  const canvas = $(id);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return null;

  // Draw in CSS pixels rather than device pixels so fonts stay readable.
  const dpr = devicePixelRatio || 1;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  return { ctx, width, height };
}

function horizontalLine(ctx, x1, x2, y, color) {
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
}

function plot(id, values, color, includeZero = false, marker = null) {
  const canvas = prepareCanvas(id);
  if (!canvas) return;
  const { ctx, width, height } = canvas;
  const left = width < 340 ? 43 : 62;
  const right = 12, top = 12, bottom = 25;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;

  let low = Math.min(...values);
  let high = Math.max(...values);
  if (includeZero) {
    low = Math.min(0, low);
    high = Math.max(0, high);
  }
  const padding = (high - low || 1) * 0.1;
  low -= padding;
  high += padding;

  const x = i => left + plotWidth * i / (values.length - 1);
  const y = value => top + plotHeight * (high - value) / (high - low);

  ctx.font = "10px system-ui";
  ctx.textAlign = "right";
  ctx.fillStyle = "#607382";
  for (let i = 0; i <= 4; i++) {
    const value = low + (high - low) * i / 4;
    const Y = y(value);
    horizontalLine(ctx, left, width - right, Y, "#e7eeee");
    ctx.fillText(fmt(value, Math.abs(high - low) < 20 ? 1 : 0), left - 6, Y + 3);
  }

  ctx.textAlign = "center";
  for (let i = 0; i <= 3; i++) {
    const day = Math.round(result.config.days * i / 3);
    ctx.fillText(day + "d", left + plotWidth * i / 3, height - 6);
  }
  if (low < 0 && high > 0) {
    horizontalLine(ctx, left, width - right, y(0), "#aabbbb");
  }

  ctx.beginPath();
  values.forEach((value, i) => {
    if (i === 0) ctx.moveTo(x(i), y(value));
    else ctx.lineTo(x(i), y(value));
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();

  if (marker !== null) {
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = "#819899";
    ctx.beginPath();
    ctx.moveTo(x(marker), top);
    ctx.lineTo(x(marker), height - bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x(marker), y(values[marker]), 3.8, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function renderBook(row, expired) {
  $("book").innerHTML = row.quotes.map(q => `<tr>
    <td>${q.kind} ${fmt(q.K, 0)}</td>
    <td>${fmt(q.price)}</td>
    <td>${expired ? "—" : fmt(q.bid)}</td>
    <td>${expired ? "—" : fmt(q.ask)}</td>
    <td>${expired ? "—" : fmt(q.delta, 3)}</td>
    <td>${fmt(q.gamma, 3)}</td>
    <td>${fmt(q.vega, 3)}</td>
    <td>${fmt(q.theta, 3)}</td>
    <td class="${direction(q.inventory)}">${q.inventory}</td>
    </tr>`).join("");

  const trades = result.trades.filter(trade => trade.step <= row.step).reverse();
  $("ledger").innerHTML = trades.length ? trades.map(trade =>
    `<tr><td>${fmt(trade.step / result.config.stepsPerDay, 2)}</td>
      <td>${trade.type}</td><td>${trade.contract}</td>
      <td>${fmt(trade.quantity, 2)}</td><td>${fmt(trade.price)}</td>
      <td>${fmt(trade.fee)}</td></tr>`
  ).join("") : '<tr><td colspan="6">No executions yet.</td></tr>';
}

function inspect() {
  if (!result) return;
  const step = Number($("time").value);
  const row = result.rows[step];
  const expired = step === result.rows.length - 1;

  $("timeDisplay").textContent = "Day " + fmt(row.day, 2) + (expired ? " · settled" : "");
  $("prev").disabled = step === 0;
  $("next").disabled = expired;

  const risks = [
    ["Net delta after hedge (shares)", row.delta],
    ["Delta before hedge (shares)", row.deltaBeforeHedge],
    ["Stock shares", row.stock],
    ["Gamma (shares/$)", row.gamma],
    ["Vega ($/vol pt)", row.vega],
    ["Theta ($/day)", row.theta]
  ];
  $("risks").innerHTML = risks.map(([label, value]) =>
    `<div><strong>${fmt(value, 1)}</strong><span>${label}</span></div>`
  ).join("");

  renderBook(row, expired);
  plot("pnl", result.rows.map(r => r.pnl), "#176d73", true, step);
  plot("spot", result.rows.map(r => r.spot), "#476d96", false, step);
  plot("delta", result.rows.map(r => r.delta), "#a66e3c", true, step);
}

function download(name, rows) {
  const keys = Object.keys(rows[0] || {});
  if (!keys.length) return;

  const escapeCell = value => '"' + String(value ?? "").replaceAll('"', '""') + '"';
  const lines = rows.map(row => keys.map(key => escapeCell(row[key])).join(","));
  const blob = new Blob([keys.join(",") + "\n" + lines.join("\n")], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function drawMonteCarloChart() {
  if (!mcResults) return;
  const canvas = prepareCanvas("mcChart");
  if (!canvas) return;
  const { ctx, width, height } = canvas;
  const left = 65, right = 15, top = 15, bottom = 36;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;

  let low = Math.min(0, ...mcResults.map(r => r.stats.ciLow));
  let high = Math.max(0, ...mcResults.map(r => r.stats.ciHigh));
  const padding = (high - low || 1) * 0.12;
  low -= padding;
  high += padding;
  const y = value => top + plotHeight * (high - value) / (high - low);

  ctx.font = "11px system-ui";
  ctx.fillStyle = "#607382";
  ctx.textAlign = "right";
  for (let i = 0; i <= 4; i++) {
    const value = low + (high - low) * i / 4;
    ctx.fillText(dollars(value), left - 6, y(value) + 4);
    horizontalLine(ctx, left, width - right, y(value), "#e6eeee");
  }

  ctx.textAlign = "center";
  mcResults.forEach((row, i) => {
    const X = left + plotWidth * (i + 0.5) / mcResults.length;
    const stats = row.stats;
    ctx.fillStyle = "#b7d6d5";
    ctx.fillRect(X - 16, Math.min(y(0), y(stats.mean)), 32, Math.abs(y(stats.mean) - y(0)));

    ctx.strokeStyle = "#176d73";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(X, y(stats.ciLow));
    ctx.lineTo(X, y(stats.ciHigh));
    for (const limit of [stats.ciLow, stats.ciHigh]) {
      ctx.moveTo(X - 8, y(limit));
      ctx.lineTo(X + 8, y(limit));
    }
    ctx.stroke();
    ctx.fillStyle = "#142c3b";
    ctx.fillText(row.label, X, height - 13);
  });
}

function setBusy(value) {
  busy = value;
  for (const id of ["mc", "run", "reset"]) $(id).disabled = value;
}

async function monteCarlo() {
  if (!result || busy) return;
  setBusy(true);

  try {
    const rows = [];
    for (const [interval, label] of policies) {
      $("mcStatus").textContent = "Computing " + label + "…";
      // Let the browser paint the status before each synchronous batch.
      await new Promise(resolve => setTimeout(resolve, 20));
      const run = MM.batch({ ...result.config, hedgeEvery: interval }, 200);
      rows.push({ label, ...run });
    }

    mcResults = rows;
    $("mcRows").innerHTML = rows.map(({ label, stats, meanCost }) =>
      `<tr><td>${label}</td><td class="${direction(stats.mean)}">${dollars(stats.mean)}</td>
        <td>${dollars(stats.ciLow)} to ${dollars(stats.ciHigh)}</td>
        <td>${dollars(stats.sd)}</td><td>${dollars(stats.p05)}</td>
        <td>${percent(stats.loss)}</td><td>${dollars(meanCost)}</td></tr>`
    ).join("");
    $("mcStatus").textContent =
      "800 episodes · 200 per policy · approximate confidence intervals for simulated mean, not predictive ranges.";
    $("mcChart").hidden = false;
    drawMonteCarloChart();
  } catch (error) {
    $("mcStatus").textContent = error.message;
  } finally {
    setBusy(false);
  }
}

function solveImpliedVol(event) {
  event.preventDefault();
  const iv = MM.implied(
    Number($("ivPrice").value),
    Number($("ivS").value),
    Number($("ivK").value),
    Number($("ivDays").value) / 252,
    MM.BASE.rate,
    $("ivKind").value
  );
  $("ivResult").textContent = iv === null
    ? "No solution in the supported range: check price, maturity, no-arbitrage bounds and the 0.001%–500% volatility bracket."
    : "Implied volatility: " + percent(iv) + " annualized · risk-free rate 4%.";
}

// Form event handlers are kept separate from calculations so the engine can
// also be used from the command-line research runner without a DOM.
$("run").onclick = run;
$("reset").onclick = reset;
function markSettingsChanged() {
  $("status").textContent = "Settings changed · run simulation to apply";
}

$("regime").onchange = event => {
  applyPreset(event.target.value);
  markSettingsChanged();
};
for (const key of inputIds) {
  $(key).oninput = () => {
    if (["iv", "rv", "jumpProb"].includes(key)) $("regime").value = "custom";
    markSettingsChanged();
  };
}

$("time").oninput = inspect;
$("prev").onclick = () => { $("time").value = Number($("time").value) - 1; inspect(); };
$("next").onclick = () => { $("time").value = Number($("time").value) + 1; inspect(); };
$("mc").onclick = monteCarlo;
$("ivForm").onsubmit = solveImpliedVol;

$("csv").onclick = () => download("dealer_path.csv", result.rows.map(
  ({ quotes, inventory, ...row }) => ({ ...row, inventory: inventory.join("|") })
));
$("trades").onclick = () => {
  if (!result.trades.length) {
    $("status").textContent = "No executions to export";
    return;
  }
  download("dealer_executions.csv", result.trades);
};

window.addEventListener("resize", () => {
  inspect();
  drawMonteCarloChart();
});

run();
$("ivForm").requestSubmit();
