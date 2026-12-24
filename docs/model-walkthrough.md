# Model walkthrough

Read this with engine.js open. The goal is to understand the code, find a case that breaks it, and be able to explain the assumptions without relying on canned answers.

## 1. Step through one trade manually

The following is a hypothetical unit example, not a reported simulation path.

Suppose a call has a $3.50 theoretical mark and delta 0.55. The dealer is flat and buys one contract at a $3.42 bid. Contract size is 100, half-spread is $0.08 and the commission is $0.65.

- Cash change from the fill: -$342.65.
- Option inventory: +1; marked value: +$350.
- Dealer equity immediately after the fill: $7.35.
- Gross spread contribution: $8.00; option fee: -$0.65.
- Option delta: +55 shares; target stock holding: -55 shares.
- If spot is $100, selling 55 shares at 2 bps costs $1.10 and generates $5,498.90 net cash.
- Post-hedge stock mark: -$5,500. Total dealer equity: $6.25.
- Net delta at this moment: 0 shares.

Now allow spot and time to change while keeping the old option count and stock position. The next step must mark those old holdings before allowing trades. Delta neutrality at the previous step does not imply neutrality to gamma, an IV change or a jump.

Find the corresponding code in tryOptionFill(), hedge(), markExistingOptions(), and record(). Check whether the sign conventions agree.

## 2. The simulation event order

1. Accrue interest on **previous** cash and generate the next underlying price.
2. Reprice each option at current spot and remaining time; attribute marks to **previous** holdings.
3. Generate potential option fills and update the cash and option book.
4. If this is a scheduled hedge instant, choose stock target = negative portfolio option delta.
5. Record equity and Greeks.

At expiry there are no new orders. The last option mark is its payoff. Settlement transfers the payoff into cash and resets the inventory; the final stock close follows. The option mark had already booked the price change, so settlement itself is not extra profit.

## 3. Why seeded comparisons use the same draws

Try these commands from the repo root:

```sh
node -e 'const M=require("./engine"); for (const h of [0,1,4,20]) console.log(h,M.sim({hedgeEvery:h}).pnl)'
node -e 'const M=require("./engine"); const a=M.sim({hedgeEvery:0}),b=M.sim({hedgeEvery:1}); console.log(a.rows.every((r,i)=>r.spot===b.rows[i].spot))'
```

Every policy uses the same price path and latent potential orders for the seed. In this model hedge frequency does not affect option inventory or fill decisions, so option fills are the same as well. This would not be true for a constrained margin model where stock holdings affect fill capacity.

Three random numbers are consumed for each potential order. Moving the draw inside a conditional limit check would accidentally change the subsequent price path. Run npm test after such a change and examine the failing common-path assertion; then revert the experiment unless you intentionally design separate RNG streams.

## 4. Why the paper reports reduced dispersion rather than an investment return

There is no capital denominator. The simulation starts from zero wealth and permits unlimited symmetric financing. P&L is expressed in dollars. The standard deviation in the paper is the spread of terminal P&L values across 600 paths, not a time-series volatility or a Sharpe ratio.

The 95% Monte Carlo mean interval is approximately mean ±1.96 × sample SD / sqrt(n). It measures sampling error under the assumed model. The fifth percentile describes a tail of individual outcomes. A paired standard error should use the SD of per-seed policy differences rather than treating policies as independent samples.

## 5. Validate with a small experiment

- Run a single episode and check result.reconciliation == approximately zero.
- Set fillRate to zero and explain why P&L must be zero.
- Increase the stock fee from 2 to 10 bps without changing the seed or hedge frequency. Why are option fills identical?
- Compare IV = 24%, realized diffusion vol = 24%, against IV = 24%, realized vol = 45%. Keep jump probability zero to isolate the diffusion component.
- Set skew to zero, then check how average gross inventory and quote locations change.
- Inspect expiry trades. SETTLE is a cash transfer at intrinsic value, not a customer fill. Confirm its quantity closes the option position and its fee is zero.

## 6. Interview questions to answer yourself

- Why is Black-Scholes used as a mark, and when would the price be unreliable?
- What would a stochastic volatility process change in delta hedging?
- How do you derive the stock hedge target from contract quantities and per-share Greeks?
- What is the difference between inventory skew and spread width?
- Where are transaction costs accounted for, and why is there a cost at liquidation?
- Which assumptions create optimistic spread capture? What real data would help calibrate fills?
- Why can net delta be zero after rebalancing yet P&L still be negative?
- Could the study support a claim of real-world trading alpha? Why not?

If you cannot explain a function in the repo, run a minimal case and trace its inputs and outputs. Do not claim authorship or implementation details you cannot defend.
