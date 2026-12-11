const assert=require('assert');const {scoreToken,exitTest}=require('../lib');
const src={liquidity:{},fdv:{},holders:{},pools:{},volume:{},info:{}};
const solid=scoreToken({liquidityUsd:5e8,fdvUsd:8e10,volume24hUsd:2e8,top10Pct:18,poolAgeDays:1400,mintAuthority:false,freezeAuthority:false,sources:src});
const thin=scoreToken({liquidityUsd:8400,fdvUsd:2.1e6,volume24hUsd:39000,top10Pct:63,poolAgeDays:3,mintAuthority:true,freezeAuthority:false,sources:src});
assert(solid.score>thin.score+30,'solid must outscore thin: '+solid.score+' vs '+thin.score);
assert(thin.flags.length>=3);
const ex=exitTest(8400);assert(ex[2].slippagePct>50,'big exit from thin pool must slip hard');
assert(exitTest(5e8)[2].slippagePct<1);
console.log('PASS solid='+solid.score+' thin='+thin.score+' exit10kThin='+ex[2].slippagePct+'%');
