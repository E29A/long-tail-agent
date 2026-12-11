const assert=require('assert');const {scoreToken,exitTest}=require('../lib');
const src={liquidity:{},fdv:{},holders:{},pools:{},volume:{},info:{}};
const solid=scoreToken({liquidityUsd:5e8,fdvUsd:8e10,volume24hUsd:2e8,top10Pct:18,poolAgeDays:1400,mintAuthority:false,freezeAuthority:false,sources:src});
const thin=scoreToken({liquidityUsd:8400,fdvUsd:2.1e6,volume24hUsd:39000,top10Pct:63,poolAgeDays:3,mintAuthority:true,freezeAuthority:false,sources:src});
assert(solid.score>thin.score+30,'solid must outscore thin: '+solid.score+' vs '+thin.score);
assert(thin.flags.length>=3);
const ex=exitTest(8400);assert(ex[2].slippagePct>50,'big exit from thin pool must slip hard');
assert(exitTest(5e8)[2].slippagePct<1);
// USDC-like established stablecoin: live authorities + aggregator honeypot
// flag + young top pool + low liq/FDV must not read as RISKY.
const usdc=scoreToken({liquidityUsd:2.88e8,fdvUsd:8.4e9,volume24hUsd:5.16e8,top10Pct:55,holderCount:9643061,poolAgeDays:6,mintAuthority:true,freezeAuthority:true,isHoneypot:true,sources:src});
assert(usdc.score>=70,'established token must score sane: '+usdc.score);
assert(usdc.flags.some(x=>x.includes('unverified')),'honeypot flag must be marked unverified');
// Thin honeypot still nukes authority points.
const trap=scoreToken({liquidityUsd:20000,fdvUsd:5e5,volume24hUsd:8000,top10Pct:40,poolAgeDays:20,mintAuthority:false,freezeAuthority:false,isHoneypot:true,sources:src});
assert(trap.factors.find(x=>x.key==='authority').points===0,'thin honeypot authority must be 0');
assert(trap.score<55,'thin honeypot must stay flagged: '+trap.score);
console.log('PASS solid='+solid.score+' thin='+thin.score+' usdcLike='+usdc.score+' trap='+trap.score+' exit10kThin='+ex[2].slippagePct+'%');
