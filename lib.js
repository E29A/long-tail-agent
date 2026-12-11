// Deterministic risk engine. Every factor is a heuristic screen, not an audit.
function clamp(n,a,b){return Math.max(a,Math.min(b,n))}
function scoreToken(t){
  const f=[];
  const liq=t.liquidityUsd||0, fdv=t.fdvUsd||0, vol=t.volume24hUsd||0;
  const liqRatio=fdv>0?liq/fdv:0;
  f.push({key:'liquidity',label:'Liquidity depth',weight:25,points:Math.round(25*clamp(Math.log10(liq+1)/6,0,1)),
    value:liq,display:'$'+fmt(liq),why:'Deeper pools absorb exits with less slippage.',source:t.sources.liquidity});
  f.push({key:'liq_fdv',label:'Liquidity / FDV',weight:20,points:Math.round(20*clamp(liqRatio/0.15,0,1)),
    value:liqRatio,display:(liqRatio*100).toFixed(2)+'%',why:'Thin liquidity against a big paper valuation is the classic trap.',source:t.sources.fdv});
  const top10=t.top10Pct==null?null:t.top10Pct;
  f.push({key:'holders',label:'Holder concentration (top 10)',weight:20,
    points:top10==null?8:Math.round(20*clamp(1-(top10-10)/70,0,1)),
    value:top10,display:top10==null?'unknown':top10.toFixed(1)+'%',
    why:'Concentrated supply can be dumped by a few wallets.',source:t.sources.holders});
  const age=t.poolAgeDays||0;
  f.push({key:'age',label:'Oldest pool age',weight:15,points:Math.round(15*clamp(age/90,0,1)),
    value:age,display:age.toFixed(0)+' days',why:'Surviving pools have passed the first rug window.',source:t.sources.pools});
  const vr=liq>0?vol/liq:0;
  f.push({key:'volume',label:'24h volume / liquidity',weight:10,
    points:Math.round(10*(vr<=0?0:vr<0.05?vr/0.05:vr<=2?1:clamp(1-(vr-2)/8,0.2,1))),
    value:vr,display:vr.toFixed(2)+'x',why:'Some turnover is healthy; extreme churn can be wash trading.',source:t.sources.volume});
  let auth=10; const flags=[];
  if(t.mintAuthority){auth-=5;flags.push('Mint authority still live — supply can be inflated.')}
  if(t.freezeAuthority){auth-=5;flags.push('Freeze authority still live — wallets can be frozen.')}
  if(t.isHoneypot){auth=0;flags.push('Honeypot flag reported by CoinGecko.')}
  f.push({key:'authority',label:'Mint / freeze authority',weight:10,points:auth,
    value:auth,display:(t.mintAuthority?'mint live':'mint revoked')+', '+(t.freezeAuthority?'freeze live':'freeze revoked'),
    why:'Live authorities are unilateral control over holders.',source:t.sources.info});
  const score=f.reduce((s,x)=>s+x.points,0);
  if(liq<10000)flags.push('Liquidity under $10k — even a small exit moves price hard.');
  if(liqRatio>0&&liqRatio<0.02)flags.push('Liquidity is under 2% of FDV.');
  if(top10!=null&&top10>50)flags.push('Top 10 holders control over half the supply.');
  if(age<7)flags.push('Oldest pool is under a week old.');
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
