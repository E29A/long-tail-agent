// Deterministic risk engine. Every factor is a heuristic screen, not an audit.
function clamp(n,a,b){return Math.max(a,Math.min(b,n))}
function scoreToken(t){
  const f=[];
  const liq=t.liquidityUsd||0, fdv=t.fdvUsd||0, vol=t.volume24hUsd||0;
  const holders=t.holderCount||0;
  const liqRatio=fdv>0?liq/fdv:0;
  // Established market: deep absolute liquidity + real turnover + broad holder
  // base (or huge FDV when holder count is unavailable). For these, ratio/age
  // readings from top pools alone are misleading — e.g. a major stablecoin's
  // FDV dwarfs any single DEX reserve, and its "oldest top pool" may be a
  // recently-created pair. Absolute depth is the exit that actually matters.
  const established=liq>=1e7&&vol>=1e6&&(holders>=10000||fdv>=1e8);
  f.push({key:'liquidity',label:'Liquidity depth',weight:25,points:Math.round(25*clamp(Math.log10(liq+1)/6,0,1)),
    value:liq,display:'$'+fmt(liq),why:'Deeper pools absorb exits with less slippage.',source:t.sources.liquidity});
  // Liquidity/FDV, floored by absolute depth: $288M of reserves is a real exit
  // even when it is only ~3% of a stablecoin-scale FDV.
  const ratioPts=20*clamp(liqRatio/0.15,0,1);
  const depthFloor=20*clamp((Math.log10(liq+1)-6)/3,0,0.75);
  f.push({key:'liq_fdv',label:'Liquidity / FDV',weight:20,points:Math.round(Math.max(ratioPts,depthFloor)),
    value:liqRatio,display:(liqRatio*100).toFixed(2)+'%',
    why:depthFloor>ratioPts?'Ratio looks thin against a huge FDV, but absolute reserves are deep enough to exit.':'Thin liquidity against a big paper valuation is the classic trap.',
    source:t.sources.fdv});
  const top10=t.top10Pct==null?null:t.top10Pct;
  // Breadth floor: millions of holders dilute top-10 concentration risk
  // (exchange/custody wallets inflate the top-10 share of major tokens).
  const breadthPts=holders>0?20*clamp(Math.log10(holders)/7,0,0.8):0;
  const concPts=top10==null?8:20*clamp(1-(top10-10)/70,0,1);
  f.push({key:'holders',label:'Holder concentration (top 10)',weight:20,
    points:Math.round(Math.max(concPts,breadthPts)),
    value:top10,display:(top10==null?'unknown':top10.toFixed(1)+'%')+(holders?' · '+fmt(holders)+' holders':''),
    why:breadthPts>concPts?'Top-10 share includes custody/exchange wallets; the broad holder base dilutes dump risk.':'Concentrated supply can be dumped by a few wallets.',
    source:t.sources.holders});
  const age=t.poolAgeDays||0;
  // Top-pool age understates maturity for established tokens (new pairs get
  // created constantly); deep liquidity + turnover is itself survival evidence.
  const agePts=Math.max(15*clamp(age/90,0,1),established?12:0);
  f.push({key:'age',label:'Pool age / market maturity',weight:15,points:Math.round(agePts),
    value:age,display:age.toFixed(0)+' days (oldest top pool)'+(established?' · established market':''),
    why:established&&age<90?'Oldest top pool is young, but deep liquidity and turnover show an established market.':'Surviving pools have passed the first rug window.',
    source:t.sources.pools});
  const vr=liq>0?vol/liq:0;
  f.push({key:'volume',label:'24h volume / liquidity',weight:10,
    points:Math.round(10*(vr<=0?0:vr<0.05?vr/0.05:vr<=2?1:clamp(1-(vr-2)/8,0.2,1))),
    value:vr,display:vr.toFixed(2)+'x',why:'Some turnover is healthy; extreme churn can be wash trading.',source:t.sources.volume});
  // Authority penalties scale with exit options: live mint/freeze on a thin
  // launch is unilateral control with no way out; on an established token it
  // is still a control risk, but holders can actually leave.
  const authPenalty=established?2:5;
  let auth=10; const flags=[];
  if(t.mintAuthority){auth-=authPenalty;flags.push('Mint authority still live — supply can be inflated.')}
  if(t.freezeAuthority){auth-=authPenalty;flags.push('Freeze authority still live — wallets can be frozen.')}
  if(t.isHoneypot){
    if(liq>=1e6&&vol>=1e5){
      // A true honeypot cannot sustain deep two-way volume; aggregator flags
      // misfire on tokens with transfer restrictions (e.g. stablecoins).
      auth-=2;flags.push('Aggregator honeypot flag is contradicted by deep liquidity and active volume — treated as unverified, verify before trading.');
    }else{auth=0;flags.push('Honeypot flag reported by CoinGecko.')}
  }
  auth=Math.max(auth,0);
  f.push({key:'authority',label:'Mint / freeze authority',weight:10,points:auth,
    value:auth,display:(t.mintAuthority?'mint live':'mint revoked')+', '+(t.freezeAuthority?'freeze live':'freeze revoked'),
    why:'Live authorities are unilateral control over holders.',source:t.sources.info});
  const score=f.reduce((s,x)=>s+x.points,0);
  if(liq<10000)flags.push('Liquidity under $10k — even a small exit moves price hard.');
  if(liqRatio>0&&liqRatio<0.02&&liq<1e7)flags.push('Liquidity is under 2% of FDV.');
  if(top10!=null&&top10>50&&!established)flags.push('Top 10 holders control over half the supply.');
  if(age<7&&!established)flags.push('Oldest pool is under a week old.');
  const verdict=score>=75?'SOLID SCREEN':score>=55?'CAUTION':score>=35?'RISKY':'AVOID';
  return {score,verdict,factors:f,flags};
}
function exitTest(liquidityUsd,sizes=[100,1000,10000]){
  // Constant-product approximation against half the pool reserve on one side.
  const reserve=Math.max(liquidityUsd/2,0);
  return sizes.map(size=>{
    if(reserve<=0)return{size,received:0,slippagePct:100};
    const received=reserve*size/(reserve+size);
    return{size,received:+received.toFixed(2),slippagePct:+((1-received/size)*100).toFixed(2)};
  });
}
function fmt(n){if(n>=1e9)return(n/1e9).toFixed(2)+'B';if(n>=1e6)return(n/1e6).toFixed(2)+'M';if(n>=1e3)return(n/1e3).toFixed(1)+'K';return(+n).toFixed(2)}
module.exports={scoreToken,exitTest,fmt};
