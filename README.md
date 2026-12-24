# Options Market Making & Dynamic Delta Hedging

A synthetic market microstructure experiment and interactive dealer simulator for Aadrito Hossain's quantitative research portfolio. No live prices, historical options quotes or real executions are used.

## Run locally

Open `index.html` in a browser. All simulation and plots run locally; no API keys or external dependencies. Alternatively, serve the folder using `python3 -m http.server 8000` and visit http://localhost:8000.

From this directory, using Node.js 18+:

```sh
node test.js
node experiment.js
```

The latter regenerates `results.json` and `research_paths.csv` from the model and 600 deterministic paths for each of 24 scenarios (14,400 scenario episodes, common seeds across conditions). The CSV contains every scenario's terminal P&L with path index; the summary contains descriptive statistics, pointwise Monte Carlo confidence intervals, and paired differences. A path index corresponds to seed (20261224 + 7919 × index) modulo 2^32. The paper's tables are rounded summaries of these frozen results. Run python3 make_paper.py to regenerate HTML tables; review and update the interpretive prose manually after changes.

## Files

- `engine.js`: pricing, IV inversion, Greeks, synthetic order flow, position limits, cash ledger, settlement, delta hedging, performance metrics, Monte Carlo.
- `index.html`, `style.css`, `dashboard.js`: responsive interactive dashboard, controls, execution inspection and exports.
- `research.html`: full cited working paper, printable using the browser print dialog.
- `Options_Market_Making_Working_Paper.pdf`: PDF edition of the working paper.
- `make_paper.py`: builds the HTML paper and tables from the frozen summary.
- `experiment.js`, `test.js`: research pipeline and deterministic regression/invariant tests.
- `results.json`, `research_paths.csv`: frozen research outputs.

## Conventions and assumptions

Six synthetic cash-settled European series (calls/puts, strikes 95/100/105, common 30-trading-day expiry), multiplier 100, four steps per trading day, 252 days/year, no dividends, 4% funding/drift. Model mids use fixed annualized Black–Scholes IV. Diffusion volatility is separately specified; stress adds independent symmetric log jumps, so total realized variance may exceed the diffusion input. Fill arrival is Bernoulli, one potential contract per series per step; a separate uniform draws side and another accepts based on distance from theoretical mid. Inventory skew is a simple heuristic, not a calibrated order-book model or optimal Avellaneda–Stoikov policy. Quotes are nonnegative but not constrained by cross-strike/put-call arbitrage. Costs include $0.65 per option execution and stock trading bps; the stock hedge executes at current spot plus proportional cost. Fractional stock holdings, symmetric borrowing/lending, no margin restrictions or capital requirement. At expiry the option book is cash-settled and stock is flattened. P&L is dollars, not a return on capital. Positive results are conditional on stylized fills and should not be interpreted as deployable alpha.

## Validation

`test.js` checks the standard Black–Scholes benchmark, parity, IV roundtrip, finite-difference delta, intrinsic-settlement price, reproducibility, zero-fill P&L, matched spot paths across hedge policies, delta-neutral scheduled hedges, position limits, valid quotes, fully flattened settlement, and exact component reconciliation across 120 scenarios. The simulation itself also checks reconciliation on every run.

## References

See working paper for bibliographic references and linked DOI records.
