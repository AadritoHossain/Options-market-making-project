/* Reproducible, dependency-free synthetic options dealer. Runs in Node and browsers. */
(function(root, factory) {
  const api=factory(); if(typeof module==="object" && module.exports) module.exports=api; else root.MM=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const BASE={seed:20261224,spot:100,days:30,stepsPerDay:4,rate:.04,drift:.04,iv:.24,rv:.24,halfSpread:.08,hedgeBps:2,optionFee:.65,fillRate:.22,skew:.015,limit:12,grossLimit:40,hedgeEvery:4,band:0,jumpProb:0,jumpSize:.06,multiplier:100};
const MODES={calm:{iv:.20,rv:.15,jumpProb:0},matched:{iv:.24,rv:.24,jumpProb:0},stress:{iv:.30,rv:.45,jumpProb:.012},};
function rng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
function normal(u){return Math.sqrt(-2*Math.log(Math.max(u(),1e-15)))*Math.cos(2*Math.PI*u());}
function cdf(x){const a=Math.abs(x),t=1/(1+.2316419*a),v=1-Math.exp(-a*a/2)/Math.sqrt(2*Math.PI)*t*(.319381530+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return x>=0?v:1-v;}
function bs(S,K,T,r,v,kind){
 const call=kind==="C",sgn=call?1:-1;if(T<=0)return {price:Math.max(sgn*(S-K),0),delta:S===K?sgn*.5:sgn*(sgn*(S-K)>0?1:0),gamma:0,vega:0,theta:0};
 const df=Math.exp(-r*T),rt=Math.sqrt(T),d1=(Math.log(S/K)+(r+v*v/2)*T)/(v*rt),d2=d1-v*rt,pdf=Math.exp(-d1*d1/2)/Math.sqrt(2*Math.PI);
 return {price:Math.max(0,sgn*(S*cdf(sgn*d1)-K*df*cdf(sgn*d2))),delta:call?cdf(d1):cdf(d1)-1,gamma:pdf/(S*v*rt),vega:S*pdf*rt/100,theta:(-S*pdf*v/(2*rt)-sgn*r*K*df*cdf(sgn*d2))/252};
}
function implied(price,S,K,T,r,kind){const low=Math.max(0,kind==="C"?S-K*Math.exp(-r*T):K*Math.exp(-r*T)-S),high=kind==="C"?S:K*Math.exp(-r*T);if(T<=0||price<=low||price>=high)return null;let a=.00001,b=5;if(bs(S,K,T,r,b,kind).price<price)return null;for(let i=0;i<70;i++){let m=(a+b)/2;if(bs(S,K,T,r,m,kind).price<price)a=m;else b=m;}return (a+b)/2;}
function validate(p){for(const key of Object.keys(BASE))if(!Number.isFinite(p[key]))throw Error("Invalid "+key);if(p.spot<=0||p.iv<=0||p.rv<0||p.days<1||p.days>252||p.stepsPerDay<1||p.stepsPerDay>24||p.limit<1||p.grossLimit<1||p.multiplier<1||p.hedgeEvery<0||p.halfSpread<0||p.fillRate<0||p.fillRate>1||p.hedgeBps<0||p.optionFee<0||p.skew<0||p.band<0||p.jumpProb<0||p.jumpProb>1||p.jumpSize<0)throw Error("Parameters out of range");for(const k of ["days","stepsPerDay","limit","grossLimit","hedgeEvery"])if(!Number.isInteger(p[k]))throw Error(k+" must be an integer");}
function chain(p){return [.95,1,1.05].flatMap(m=>["C","P"].map(kind=>({K:p.spot*m,kind})))}
function quote(g,q,p){const h=p.halfSpread,center=g.price-p.skew*q;return {bid:Math.max(0,center-h),ask:Math.max(.01,center+h,Math.max(0,center-h)+.01)};}
function sim(config={},trace=true){
 const p={...BASE,...config};validate(p);const u=rng(p.seed),N=p.days*p.stepsPerDay,dt=1/(252*p.stepsPerDay),cs=chain(p),m=p.multiplier;
 let S=p.spot,cash=0,stock=0,q=cs.map(()=>0),last=cs.map(c=>bs(S,c.K,N*dt,p.rate,p.iv,c.kind)),peak=0,maxDD=0,turnover=0,contracts=0,hedges=0,maxGross=0,lastEquity=0;
 let attr={spread:0,optionMark:0,stockMark:0,funding:0,optionFees:0,hedgeCosts:0},rows=[],trades=[];
 const equity=gs=>cash+stock*S+q.reduce((z,n,j)=>z+n*m*gs[j].price,0);
 function hedge(target,t){let change=target-stock;if(Math.abs(change)<1e-9)return;let notional=Math.abs(change)*S,cost=notional*p.hedgeBps/10000;cash-=change*S+cost;stock=target;attr.hedgeCosts-=cost;turnover+=notional;hedges++;if(trace)trades.push({step:t,type:"HEDGE",contract:"Stock",quantity:change,price:S,fee:cost});}
 function record(t,gs){const e=equity(gs),netDelta=stock+q.reduce((z,n,j)=>z+n*m*gs[j].delta,0);peak=Math.max(peak,e);maxDD=Math.max(maxDD,peak-e);lastEquity=e;
  const gross=q.reduce((z,n)=>z+Math.abs(n),0);maxGross=Math.max(maxGross,gross);
  if(trace)rows.push({step:t,day:t/p.stepsPerDay,spot:S,pnl:e,delta:netDelta,stock,gross,gamma:q.reduce((z,n,j)=>z+n*m*gs[j].gamma,0),vega:q.reduce((z,n,j)=>z+n*m*gs[j].vega,0),theta:q.reduce((z,n,j)=>z+n*m*gs[j].theta,0),spread:attr.spread,costs:-attr.optionFees-attr.hedgeCosts,cash,inventory:[...q],quotes:gs.map((g,j)=>({...cs[j],...g,...quote(g,q[j],p),inventory:q[j]}))});
 }
 for(let t=0;t<=N;t++){
  if(t>0){const oldS=S,interest=cash*Math.expm1(p.rate*dt);cash+=interest;attr.funding+=interest;
    const z=normal(u),jumpU=u(),jumpSign=u()<.5?-1:1;
    S*=Math.exp((p.drift-p.rv*p.rv/2)*dt+p.rv*Math.sqrt(dt)*z+(jumpU<p.jumpProb?jumpSign*p.jumpSize:0));attr.stockMark+=stock*(S-oldS);
  }
  const T=(N-t)*dt,gs=cs.map(c=>bs(S,c.K,T,p.rate,p.iv,c.kind));
  if(t>0)attr.optionMark+=q.reduce((z,n,j)=>z+n*m*(gs[j].price-last[j].price),0);
  if(t===N){ // cash-settle and flatten; expiry value is already in option mark
   for(let j=0;j<cs.length;j++)cash+=q[j]*m*gs[j].price;q=q.map(()=>0);hedge(0,t);record(t,gs);break;
  }
  for(let j=0;j<cs.length;j++){
    // Fixed number of uniforms even when risk limits bind: common random numbers.
    const arrival=u(),side=u()<.5?1:-1,accept=u(),g=gs[j],qt=quote(g,q[j],p),px=side===1?qt.bid:qt.ask;
    const distance=side===1?g.price-px:px-g.price;
    const prob=Math.min(1,Math.exp(-5*distance));
    const next=q[j]+side,gross=q.reduce((s,n,k)=>s+Math.abs(k===j?next:n),0);
    if(arrival<p.fillRate && accept<prob && Math.abs(next)<=p.limit && gross<=p.grossLimit && px>0){
      cash-=side*px*m+p.optionFee;q[j]=next;contracts++;attr.spread+=side*(g.price-px)*m;attr.optionFees-=p.optionFee;
      if(trace)trades.push({step:t,type:side===1?"BUY":"SELL",contract:cs[j].kind+cs[j].K.toFixed(1),quantity:side,price:px,fee:p.optionFee});
    }
  }
  const target=-q.reduce((z,n,j)=>z+n*m*gs[j].delta,0);
  if(p.hedgeEvery>0 && t%p.hedgeEvery===0 && Math.abs(target-stock)>=p.band)hedge(target,t);
  record(t,gs);last=gs;
 }
 const attribution=Object.values(attr).reduce((a,b)=>a+b,0);
 if(Math.abs(attribution-lastEquity)>1e-6*Math.max(1,Math.abs(lastEquity),Math.abs(cash)))throw Error("P&L reconciliation failed");
 return {config:p,pnl:lastEquity,maxDD,turnover,contracts,hedges,maxGross,attr,rows,trades,reconciliation:lastEquity-attribution,terminal:{cash,stock,inventory:q}};
}
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function quant(a,p){let b=[...a].sort((x,y)=>x-y),i=(b.length-1)*p,k=Math.floor(i);return b[k]+(b[Math.min(k+1,b.length-1)]-b[k])*(i-k);}
function stats(a){const m=mean(a),sd=Math.sqrt(a.reduce((z,x)=>z+(x-m)**2,0)/Math.max(1,a.length-1));return {n:a.length,mean:m,sd,ciLow:m-1.96*sd/Math.sqrt(a.length),ciHigh:m+1.96*sd/Math.sqrt(a.length),p05:quant(a,.05),median:quant(a,.5),p95:quant(a,.95),loss:a.filter(x=>x<0).length/a.length,ratio:sd?m/sd:null};}
function batch(config={},n=100){let results=[];for(let i=0;i<n;i++)results.push(sim({...config,seed:((config.seed??BASE.seed)+i*7919)>>>0},false));return {stats:stats(results.map(x=>x.pnl)),meanDD:mean(results.map(x=>x.maxDD)),meanTurnover:mean(results.map(x=>x.turnover)),meanCost:mean(results.map(x=>-x.attr.optionFees-x.attr.hedgeCosts)),meanFills:mean(results.map(x=>x.contracts)),meanMaxGross:mean(results.map(x=>x.maxGross)),meanAttr:Object.fromEntries(Object.keys(results[0].attr).map(k=>[k,mean(results.map(x=>x.attr[k]))])),pnls:results.map(x=>x.pnl)};}
return {BASE,MODES,rng,bs,implied,quote,chain,sim,batch,stats,quant};
});
