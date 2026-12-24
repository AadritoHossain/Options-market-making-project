# Options market making and dynamic delta hedging

[Open the trading lab](https://aadritohossain.com/options-market-making/) · [Working paper](https://aadritohossain.com/options-market-making/research.html) · [PDF](Options_Market_Making_Working_Paper.pdf)

How much directional risk can an options dealer remove by trading the underlying, and how much does that hedge cost?

The simulation follows a dealer quoting six European options for 30 trading days. Potential customer orders arrive at random, with the probability of a fill depending on the dealer's quote. After fills, the dealer can rebalance its stock position. At expiry the options settle and the stock position closes. Profit is reconciled to cash, not estimated from Greeks.

This is a synthetic experiment, not a historical backtest. There are no real exchange quotes, calibrated arrival intensities or live orders.

## Run the project

Requirements: Node.js 18+ and a browser. Python 3 is only needed for regenerating the HTML paper.

```sh
npm test
npm run verify
npm run research
python3 make_paper.py
python3 -m http.server 8000
```

Open http://localhost:8000 to use the simulator locally. No packages, API keys or installation steps are needed. The test command checks the engine; verify regenerates results in a temporary directory and compares them with the versioned data. The research command overwrites the frozen output files, so use verify first if you only intend to reproduce the paper.

## Start with these three files

| File | Purpose |
| --- | --- |
| [engine.js](engine.js) | Option pricing, arrival model, position limits, stock hedge, settlement and cash accounting. Start at `sim()`. |
| [experiment.js](experiment.js) | Fixed scenario grid, deterministic seeds and paired comparison across hedge schedules. |
| [dashboard.js](dashboard.js) | Browser UI, plots, ledger, scenario controls and CSV export. |

`test.js` contains the financial and ledger regression tests. `verify_research.js` runs the frozen-data comparison. `make_paper.py` generates [research.html](research.html) from the reported tables and interpretive text. `results.json` and `research_paths.csv` record the published experiment. See [the model walkthrough](docs/model-walkthrough.md) for a worked trade and interview practice.

## What the experiment says

The matched-volatility case uses IV = realized diffusion volatility = 24%, a $0.08 half-spread and 2 bps stock execution cost.

| Hedge policy | Mean terminal P&L | Terminal P&L SD | Mean execution fees |
| --- | ---: | ---: | ---: |
| None | $614 | $2,786 | $66 |
| Every 5 trading days | $650 | $1,446 | $92 |
| Daily | $644 | $673 | $128 |
| Every step (four per day) | $581 | $152 | $175 |

These figures use 600 paths per policy. The study has 24 scenarios and 14,400 scenario episodes in total; paths are paired across conditions rather than 14,400 independent market observations. Reducing dispersion did not maximize mean P&L. In the stress case, frequent hedging still produced losses in about 31% of paths.

The 94.5% reduction quoted on the site compares the matched-regime unhedged and every-step standard deviations. It is not a realized return, a hedge-effectiveness claim for real markets or a guaranteed outcome.

## Modeling decisions

- One engine for both the research runner and the browser. This avoids maintaining two pricing and simulation implementations that could produce different results.
- Fixed spot, three strikes and a common expiry; Black-Scholes marks use one fixed IV. Actual volatility in the simulated spot process can differ from marking IV. The stress mode adds independent symmetric log jumps.
- Dealer fills use three separate random uniforms for arrival, direction and acceptance. They are consumed even when a position limit prevents a fill. Otherwise risk limits could change the price shocks used later, invalidating a paired policy comparison.
- Quote skew is a simple inventory heuristic, not an optimal-control solution. It moves bid and ask down when inventory is long.
- P&L comes from the signed cash ledger and marked positions. The stock hedge is fractional, option positions are integer contracts, and cash earns or pays the same 4% funding rate. One contract represents 100 shares.
- Time is measured in trading years: 252 days, four steps per day. Vega is dollars per volatility percentage point; theta is dollars per trading day. Portfolio delta is measured in shares.

## Where the model breaks

Arrival probabilities are uncalibrated and do not include informed traders, queue priority, latency or competition. This makes the modeled spread capture optimistic relative to real execution. No margin, capital constraint, market impact beyond proportional stock trading cost, dividend yield, American exercise or cross-strike arbitrage check is modeled. The flat IV assumption also rules out volatility surface risk. Because initial equity is zero and borrowing is unrestricted, dollar P&L cannot be interpreted as an investment return or annualized Sharpe ratio.

A stronger empirical version would calibrate the arrival model and spreads to historical option NBBO data and test on held-out market sessions. That is a proposed extension, not part of this study.

## How it was built and reviewed

The initial simulator and paper were developed using ChatGPT in response to a project brief for Aadrito Hossain's portfolio and published on the personal website. The original version is traceable to [the website repository commit](https://github.com/AadritoHossain/AadritoHossain.github.io/commit/272087182f1b217415c9148928173962d8a06554). This repository imports that version, then records separate AI-assisted review/refactoring changes in real commits as they were made. It does not represent an independently hand-written development history.

The first engine was difficult to read because pricing, trading, cash accounting and statistics were compressed together. The refactor separated those tasks without changing event order or the PRNG sequence. A subsequent review also found that option expiry transfers were present in cash but missing from the visible execution ledger, and that edge cases in the IV solver and input validation needed explicit handling. The ledger now includes settlement transfers, and the tests replay cash from every trade and funding interval. The 14,400-episode results were regenerated before and after this review and found to be byte-for-byte unchanged.

The next step for anyone presenting this project is to run the tests, reproduce the experiment and explain the assumptions in their own words. The [walkthrough](docs/model-walkthrough.md) provides concrete checkpoints rather than a script to memorize.

## Website deployment

This repository is the source of truth. The website's `options-market-making/` directory is a static deployment copy of the HTML, CSS, engine, dashboard, paper and research data. When changing the model, run the tests and verify, review paper claims if results change, then copy the published assets into the corresponding website folder. The original PDF edition is retained unchanged for research provenance.

## References

The [working paper](research.html) includes the complete bibliographic references and source DOI links. The key literature is Black and Scholes (1973), Merton (1973), Boyle and Emanuel (1980), Leland (1985), and Avellaneda and Stoikov (2008).
