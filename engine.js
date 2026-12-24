// A dependency-free engine: the browser and the Node research runner share it.
(function (root, factory) {
  const engine = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = engine;
  } else {
    root.MM = engine;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const TRADING_DAYS = 252;
  const BASIS_POINTS = 10000;
  const STRIKE_RATIOS = [0.95, 1, 1.05];
  const FILL_SENSITIVITY = 5;

  const BASE = {
    seed: 20261224,
    spot: 100,
    days: 30,
    stepsPerDay: 4,
    rate: 0.04,
    drift: 0.04,
    iv: 0.24,
    rv: 0.24,
    halfSpread: 0.08,
    hedgeBps: 2,
    optionFee: 0.65,
    fillRate: 0.22,
    skew: 0.015,
    limit: 12,
    grossLimit: 40,
    hedgeEvery: 4,
    band: 0,
    jumpProb: 0,
    jumpSize: 0.06,
    multiplier: 100
  };

  const MODES = {
    calm: { iv: 0.20, rv: 0.15, jumpProb: 0 },
    matched: { iv: 0.24, rv: 0.24, jumpProb: 0 },
    stress: { iv: 0.30, rv: 0.45, jumpProb: 0.012 }
  };

  function rng(seed) {
    let state = seed >>> 0;
    return function uniform() {
      state = (state + 0x6D2B79F5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Box-Muller transform. Consume two uniforms even when the first is zero.
  function normal(uniform) {
    return Math.sqrt(-2 * Math.log(Math.max(uniform(), 1e-15))) *
      Math.cos(2 * Math.PI * uniform());
  }

  function cdf(x) {
    const a = Math.abs(x);
    const t = 1 / (1 + 0.2316419 * a);
    const p = 1 - Math.exp(-a * a / 2) / Math.sqrt(2 * Math.PI) *
      t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 +
      t * (-1.821255978 + t * 1.330274429))));
    return x >= 0 ? p : 1 - p;
  }

  // Price and Greeks per share, for a European option with no dividends.
  // T is in trading years; vega is per vol point and theta per trading day.
  function bs(S, K, T, r, sigma, kind) {
    const call = kind === "C";
    const sign = call ? 1 : -1;

    if (T <= 0) {
      const intrinsic = sign * (S - K);
      return {
        price: Math.max(intrinsic, 0),
        delta: S === K ? sign * 0.5 : sign * (intrinsic > 0 ? 1 : 0),
        gamma: 0,
        vega: 0,
        theta: 0
      };
    }

    const discount = Math.exp(-r * T);
    const sqrtT = Math.sqrt(T);
    const d1 = (Math.log(S / K) + (r + sigma * sigma / 2) * T) /
      (sigma * sqrtT);
    const d2 = d1 - sigma * sqrtT;
    const density = Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI);

    return {
      price: Math.max(0, sign * (S * cdf(sign * d1) -
        K * discount * cdf(sign * d2))),
      delta: call ? cdf(d1) : cdf(d1) - 1,
      gamma: density / (S * sigma * sqrtT),
      vega: S * density * sqrtT / 100,
      theta: (-S * density * sigma / (2 * sqrtT) -
        sign * r * K * discount * cdf(sign * d2)) / TRADING_DAYS
    };
  }

  // IV inversion on a bounded search interval. Return null when there is no
  // solution rather than returning an arbitrary implied volatility.
  function implied(price, S, K, T, r, kind) {
    if (![price, S, K, T, r].every(Number.isFinite) ||
        S <= 0 || K <= 0 || T <= 0 || !["C", "P"].includes(kind)) return null;

    const discountedStrike = K * Math.exp(-r * T);
    const isCall = kind === "C";
    const lowerBound = Math.max(0, isCall ? S - discountedStrike : discountedStrike - S);
    const upperBound = isCall ? S : discountedStrike;
    if (T <= 0 || price <= lowerBound || price >= upperBound) return null;

    let low = 0.00001;
    let high = 5;
    // The lower numerical bound also matters for prices almost at intrinsic.
    // Otherwise a price outside the bracket is silently reported as 0.001% IV.
    if (bs(S, K, T, r, low, kind).price > price ||
        bs(S, K, T, r, high, kind).price < price) return null;

    for (let i = 0; i < 70; i++) {
      const mid = (low + high) / 2;
      if (bs(S, K, T, r, mid, kind).price < price) {
        low = mid;
      } else {
        high = mid;
      }
    }
    return (low + high) / 2;
  }

  function validate(config) {
    for (const key of Object.keys(BASE)) {
      if (!Number.isFinite(config[key])) throw Error("Invalid " + key);
    }

    const {
      spot, iv, rv, days, stepsPerDay, limit, grossLimit, multiplier,
      hedgeEvery, halfSpread, fillRate, hedgeBps, optionFee, skew, band,
      jumpProb, jumpSize
    } = config;

    if (spot <= 0 || iv <= 0 || rv < 0 || days < 1 || days > TRADING_DAYS ||
        stepsPerDay < 1 || stepsPerDay > 24 || limit < 1 || grossLimit < 1 ||
        multiplier < 1 || hedgeEvery < 0 || halfSpread < 0 ||
        fillRate < 0 || fillRate > 1 || hedgeBps < 0 || optionFee < 0 ||
        skew < 0 || band < 0 || jumpProb < 0 || jumpProb > 1 || jumpSize < 0) {
      throw Error("Parameters out of range");
    }

    if (!Number.isInteger(config.seed) || config.seed < 0 || config.seed > 0xffffffff) {
      throw Error("seed must be an unsigned 32-bit integer");
    }

    for (const key of ["days", "stepsPerDay", "limit", "grossLimit", "hedgeEvery"]) {
      if (!Number.isInteger(config[key])) throw Error(key + " must be an integer");
    }
  }

  function chain(config) {
    return STRIKE_RATIOS.flatMap(ratio =>
      ["C", "P"].map(kind => ({ K: config.spot * ratio, kind }))
    );
  }

  function quote(mark, inventory, config) {
    // If the dealer is long, both quotes move down to encourage dealer sells.
    const center = mark.price - config.skew * inventory;
    const bid = Math.max(0, center - config.halfSpread);
    const ask = Math.max(0.01, center + config.halfSpread, bid + 0.01);
    return { bid, ask };
  }

  function sim(config = {}, trace = true) {
    const params = { ...BASE, ...config };
    validate(params);

    const uniform = rng(params.seed);
    const totalSteps = params.days * params.stepsPerDay;
    const dt = 1 / (TRADING_DAYS * params.stepsPerDay);
    const series = chain(params);
    const multiplier = params.multiplier;

    let spot = params.spot;
    let cash = 0;
    let stock = 0;
    let inventory = series.map(() => 0);
    let previousMarks = marksAt(spot, totalSteps * dt);

    let peak = 0;
    let maxDD = 0;
    let turnover = 0;
    let contracts = 0;
    let hedges = 0;
    let maxGross = 0;
    let lastEquity = 0;

    const attr = {
      spread: 0,
      optionMark: 0,
      stockMark: 0,
      funding: 0,
      optionFees: 0,
      hedgeCosts: 0
    };
    const rows = [];
    const trades = [];

    function marksAt(currentSpot, timeLeft) {
      return series.map(option =>
        bs(currentSpot, option.K, timeLeft, params.rate, params.iv, option.kind)
      );
    }

    function optionExposure(marks, field) {
      return inventory.reduce((sum, position, i) =>
        sum + position * multiplier * marks[i][field], 0);
    }

    function equity(marks) {
      return cash + stock * spot + optionExposure(marks, "price");
    }

    function advanceMarket() {
      const oldSpot = spot;
      const interest = cash * Math.expm1(params.rate * dt);
      cash += interest;
      attr.funding += interest;

      // Always draw the jump variables, including in the no-jump regimes.
      // Otherwise changing a regime would shift the rest of the RNG sequence.
      const z = normal(uniform);
      const jumpDraw = uniform();
      const jumpSign = uniform() < 0.5 ? -1 : 1;
      const jump = jumpDraw < params.jumpProb ? jumpSign * params.jumpSize : 0;
      spot *= Math.exp((params.drift - params.rv * params.rv / 2) * dt +
        params.rv * Math.sqrt(dt) * z + jump);
      attr.stockMark += stock * (spot - oldSpot);
    }

    function markExistingOptions(marks) {
      // This is the inventory held BEFORE today's arrivals, not the new book.
      attr.optionMark += inventory.reduce((sum, position, i) =>
        sum + position * multiplier * (marks[i].price - previousMarks[i].price), 0);
    }

    function tryOptionFill(index, mark, step) {
      // Consume three uniforms whether or not a limit blocks the order.
      // Common random numbers make the policy comparison a paired experiment.
      const arrival = uniform();
      const side = uniform() < 0.5 ? 1 : -1; // Dealer buys +1, sells -1.
      const accept = uniform();

      const marketQuote = quote(mark, inventory[index], params);
      const price = side === 1 ? marketQuote.bid : marketQuote.ask;
      const distance = side === 1 ? mark.price - price : price - mark.price;
      const fillProbability = Math.min(1, Math.exp(-FILL_SENSITIVITY * distance));

      const nextPosition = inventory[index] + side;
      const nextGross = inventory.reduce((sum, position, i) =>
        sum + Math.abs(i === index ? nextPosition : position), 0);

      if (arrival >= params.fillRate || accept >= fillProbability ||
          Math.abs(nextPosition) > params.limit ||
          nextGross > params.grossLimit || price <= 0) return;

      cash -= side * price * multiplier + params.optionFee;
      inventory[index] = nextPosition;
      contracts++;

      // Signed spread contribution can be negative on an aggressive exit.
      attr.spread += side * (mark.price - price) * multiplier;
      attr.optionFees -= params.optionFee;
      if (trace) {
        trades.push({
          step,
          type: side === 1 ? "BUY" : "SELL",
          contract: series[index].kind + series[index].K.toFixed(1),
          quantity: side,
          price,
          fee: params.optionFee
        });
      }
    }

    function hedge(target, step) {
      const change = target - stock;
      if (Math.abs(change) < 1e-9) return;

      const notional = Math.abs(change) * spot;
      const cost = notional * params.hedgeBps / BASIS_POINTS;
      cash -= change * spot + cost;
      stock = target;
      attr.hedgeCosts -= cost;
      turnover += notional;
      hedges++;

      if (trace) {
        trades.push({
          step, type: "HEDGE", contract: "Stock",
          quantity: change, price: spot, fee: cost
        });
      }
    }

    function settleAtExpiry(marks, step) {
      // The last mark is intrinsic value. Move it from the option book to cash,
      // without adding P&L a second time.
      for (let i = 0; i < series.length; i++) {
        const position = inventory[i];
        const price = marks[i].price;
        cash += position * multiplier * price;
        if (trace && position !== 0) {
          trades.push({
            step,
            type: "SETTLE",
            contract: series[i].kind + series[i].K.toFixed(1),
            quantity: -position,
            price,
            fee: 0
          });
        }
      }
      inventory = inventory.map(() => 0);
      const exposureBeforeLiquidation = stock;
      hedge(0, step);
      return exposureBeforeLiquidation;
    }

    function record(step, marks, deltaBeforeHedge) {
      const markedEquity = equity(marks);
      const netDelta = stock + optionExposure(marks, "delta");
      peak = Math.max(peak, markedEquity);
      maxDD = Math.max(maxDD, peak - markedEquity);
      lastEquity = markedEquity;

      const gross = inventory.reduce((sum, position) => sum + Math.abs(position), 0);
      maxGross = Math.max(maxGross, gross);
      if (!trace) return;

      rows.push({
        step,
        day: step / params.stepsPerDay,
        spot,
        pnl: markedEquity,
        delta: netDelta,
        deltaBeforeHedge,
        stock,
        gross,
        gamma: optionExposure(marks, "gamma"),
        vega: optionExposure(marks, "vega"),
        theta: optionExposure(marks, "theta"),
        spread: attr.spread,
        costs: -attr.optionFees - attr.hedgeCosts,
        cash,
        inventory: [...inventory],
        quotes: marks.map((mark, i) => ({
          ...series[i], ...mark, ...quote(mark, inventory[i], params),
          inventory: inventory[i]
        }))
      });
    }

    // Event order matters: carry and revalue yesterday's book first, process
    // new option fills at the current mark, then rebalance the stock hedge.
    // At expiry the book settles instead of accepting any more orders.
    for (let step = 0; step <= totalSteps; step++) {
      if (step > 0) advanceMarket();

      const marks = marksAt(spot, (totalSteps - step) * dt);
      if (step > 0) markExistingOptions(marks);

      if (step === totalSteps) {
        const exposureBeforeLiquidation = settleAtExpiry(marks, step);
        record(step, marks, exposureBeforeLiquidation);
        break;
      }

      for (let i = 0; i < series.length; i++) {
        tryOptionFill(i, marks[i], step);
      }

      const target = -optionExposure(marks, "delta");
      const deltaBeforeHedge = stock - target;
      const scheduled = params.hedgeEvery > 0 && step % params.hedgeEvery === 0;
      if (scheduled && Math.abs(target - stock) >= params.band) {
        hedge(target, step);
      }
      record(step, marks, deltaBeforeHedge);
      previousMarks = marks;
    }

    const attribution = Object.values(attr).reduce((sum, term) => sum + term, 0);
    const reconciliation = lastEquity - attribution;
    if (Math.abs(reconciliation) >
        1e-6 * Math.max(1, Math.abs(lastEquity), Math.abs(cash))) {
      throw Error("P&L reconciliation failed");
    }

    return {
      config: params, pnl: lastEquity, maxDD, turnover, contracts, hedges,
      maxGross, attr, rows, trades, reconciliation,
      terminal: { cash, stock, inventory }
    };
  }

  function mean(values) {
    return values.reduce((sum, x) => sum + x, 0) / values.length;
  }

  function quant(values, probability) {
    if (!values.length || !Number.isFinite(probability) || probability < 0 || probability > 1) {
      throw Error("quantile requires observations and a probability between 0 and 1");
    }
    const sorted = [...values].sort((a, b) => a - b);
    const index = (sorted.length - 1) * probability;
    const lower = Math.floor(index);
    return sorted[lower] +
      (sorted[Math.min(lower + 1, sorted.length - 1)] - sorted[lower]) * (index - lower);
  }

  function stats(values) {
    if (!values.length || !values.every(Number.isFinite)) throw Error("stats requires finite observations");
    const average = mean(values);
    const sd = Math.sqrt(values.reduce((sum, x) => sum + (x - average) ** 2, 0) /
      Math.max(1, values.length - 1));
    const n = values.length;

    // This interval describes Monte Carlo error in the MEAN, not the P&L of
    // a future episode. Use percentiles for the spread of individual outcomes.
    return {
      n, mean: average, sd,
      ciLow: average - 1.96 * sd / Math.sqrt(n),
      ciHigh: average + 1.96 * sd / Math.sqrt(n),
      p05: quant(values, 0.05),
      median: quant(values, 0.5),
      p95: quant(values, 0.95),
      loss: values.filter(x => x < 0).length / n,
      ratio: sd ? average / sd : null
    };
  }

  function batch(config = {}, n = 100) {
    if (!Number.isInteger(n) || n < 1) throw Error("Path count must be a positive integer");
    validate({ ...BASE, ...config });
    const results = [];
    for (let i = 0; i < n; i++) {
      const seed = ((config.seed ?? BASE.seed) + i * 7919) >>> 0;
      results.push(sim({ ...config, seed }, false));
    }

    const pnls = results.map(result => result.pnl);
    return {
      stats: stats(pnls),
      meanDD: mean(results.map(result => result.maxDD)),
      meanTurnover: mean(results.map(result => result.turnover)),
      meanCost: mean(results.map(result => -result.attr.optionFees - result.attr.hedgeCosts)),
      meanFills: mean(results.map(result => result.contracts)),
      meanMaxGross: mean(results.map(result => result.maxGross)),
      meanAttr: Object.fromEntries(Object.keys(results[0].attr).map(key =>
        [key, mean(results.map(result => result.attr[key]))])),
      pnls
    };
  }

  return { BASE, MODES, rng, bs, implied, quote, chain, sim, batch, stats, quant };
});
