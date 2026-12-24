/* node experiment.js -- writes the frozen research outputs. */
const fs=require("node:fs"),M=require("./engine.js"),n=600;
const key=(regime,hedge,cost,skew,halfSpread=.08)=>[regime,hedge,cost,skew,...(halfSpread===.08?[]:[halfSpread])].join("/");
const results={}, raw=[];
function run(regime,hedge,cost,skew=.015,halfSpread=.08){
 const x=M.batch({...M.MODES[regime],hedgeEvery:hedge,hedgeBps:cost,skew,halfSpread},n);
 const k=key(regime,hedge,cost,skew,halfSpread);results[k]={regime,hedge,cost,skew,halfSpread,...x};delete results[k].pnls;raw.push([k,x.pnls]);return x;
}
for(const regime of Object.keys(M.MODES))for(const hedge of [0,1,4,20])run(regime,hedge,2);
for(const cost of [0,10])for(const hedge of [1,4,20])run("matched",hedge,cost);
for(const hedge of [1,4])run("matched",hedge,2,0);
for(const spread of [.04,.16])for(const hedge of [1,4])run("matched",hedge,2,.015,spread);
const lookup=Object.fromEntries(raw),paired={};
for(const regime of Object.keys(M.MODES)){const a=lookup[key(regime,1,2,.015)],b=lookup[key(regime,4,2,.015)];paired[regime]=M.stats(a.map((v,i)=>v-b[i]));}
const payload={version:"1.0",n,base:M.BASE,regimes:M.MODES,results,paired};
fs.writeFileSync(__dirname+"/results.json",JSON.stringify(payload,null,2));
fs.writeFileSync(__dirname+"/research_paths.csv","scenario,path,terminal_pnl_usd\n"+raw.flatMap(([k,v])=>v.map((x,i)=>[k,i,x.toFixed(8)].join(","))).join("\n")+"\n");
console.log(JSON.stringify(Object.values(results).map(x=>({r:x.regime,h:x.hedge,c:x.cost,k:x.skew,mean:x.stats.mean,sd:x.stats.sd,loss:x.stats.loss,meanCost:x.meanCost,fills:x.meanFills,dd:x.meanDD,p05:x.stats.p05,ci:[x.stats.ciLow,x.stats.ciHigh]})),null,2));
