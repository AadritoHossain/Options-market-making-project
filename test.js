const assert=require("node:assert/strict"),M=require("./engine.js");
const close=(a,b,t=1e-4)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
let c=M.bs(100,100,1,.05,.2,"C"),p=M.bs(100,100,1,.05,.2,"P");
close(c.price,10.45058);close(p.price,5.57352);close(c.price-p.price,100-100*Math.exp(-.05));close(c.delta-p.delta,1);
close(M.implied(c.price,100,100,1,.05,"C"),.2,1e-7);
close(M.bs(110,100,0,.05,.2,"C").price,10);
close((M.bs(100.01,100,1,.05,.2,"C").price-M.bs(99.99,100,1,.05,.2,"C").price)/.02,c.delta,1e-4);
for(const regime of Object.keys(M.MODES))for(const hedgeEvery of [0,1,4,20])for(let i=0;i<10;i++){
 const cfg={...M.MODES[regime],hedgeEvery,seed:i},a=M.sim(cfg),b=M.sim(cfg,false);
 close(a.pnl,b.pnl,1e-8);close(a.reconciliation,0,1e-7);close(a.terminal.stock,0);assert.ok(a.terminal.inventory.every(v=>v===0));assert.ok(a.rows.every(r=>r.gross<=a.config.grossLimit&&r.inventory.every(v=>Math.abs(v)<=a.config.limit)));assert.ok(a.rows.every(r=>Number.isFinite(r.pnl)));assert.ok(a.rows.every(r=>r.quotes.every(q=>q.ask>q.bid&&q.bid>=0)));if(hedgeEvery===0)assert.equal(a.hedges,0);else assert.ok(a.rows.slice(0,-1).filter(r=>r.step%hedgeEvery===0).every(r=>Math.abs(r.delta)<1e-8));
 const other=M.sim({...cfg,hedgeEvery:1});assert.deepEqual(a.rows.map(r=>r.spot),other.rows.map(r=>r.spot));
}
close(M.sim({fillRate:0}).pnl,0);assert.throws(()=>M.sim({iv:0}));assert.deepEqual(M.sim(),M.sim());console.log("PASS: pricing, IV, parity, delta, reproducibility, limits, no-fill, common paths, hedge timing, settlement, P&L reconciliation (120 scenarios).");
