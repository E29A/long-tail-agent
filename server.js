const http=require('http'),fs=require('fs'),path=require('path');
const {scoreToken,exitTest}=require('./lib');
const PORT=process.env.PORT||8787;
const KEY=process.env.COINGECKO_API_KEY||'';
const PLAN=(process.env.COINGECKO_PLAN||'pro').toLowerCase();
const BASE=PLAN==='demo'?'https://api.coingecko.com/api/v3':'https://pro-api.coingecko.com/api/v3';
const HDR=PLAN==='demo'?'x-cg-demo-api-key':'x-cg-pro-api-key';
const cache=new Map();
async function cg(p){
  const hit=cache.get(p); if(hit&&Date.now()-hit.at<60000)return hit.data;
  const r=await fetch(BASE+p,{headers:{[HDR]:KEY,accept:'application/json'}});
  if(!r.ok)throw new Error('CoinGecko '+r.status+' on '+p);
  const data=await r.json(); cache.set(p,{at:Date.now(),data}); return data;
}
const S=(endpoint)=>({endpoint,url:'https://docs.coingecko.com/reference/onchain-networks-token-info'});
function sources(addr){return{
  liquidity:S(`GET /onchain/networks/solana/tokens/${addr}?include=top_pools`),
  fdv:S(`GET /onchain/networks/solana/tokens/${addr}?include=top_pools`),
  volume:S(`GET /onchain/networks/solana/tokens/${addr}?include=top_pools`),
  pools:S(`GET /onchain/networks/solana/tokens/${addr}?include=top_pools`),
  holders:S(`GET /onchain/networks/solana/tokens/${addr}/info`),
  info:S(`GET /onchain/networks/solana/tokens/${addr}/info`)}}
const DEMO={
 'So11111111111111111111111111111111111111112':{name:'Wrapped SOL (sample)',symbol:'SOL',priceUsd:142.5,liquidityUsd:480000000,fdvUsd:82000000000,volume24hUsd:210000000,top10Pct:18,poolAgeDays:1400,mintAuthority:false,freezeAuthority:false,isHoneypot:false,gtScore:98},
 'DEMOthin1111111111111111111111111111111111':{name:'ThinLaunch (sample)',symbol:'THIN',priceUsd:0.00042,liquidityUsd:8400,fdvUsd:2100000,volume24hUsd:39000,top10Pct:63,poolAgeDays:3,mintAuthority:true,freezeAuthority:false,isHoneypot:false,gtScore:31}};
async function analyze(addr){
  let t,mode;
  if(KEY){
    mode='live';
    const [tok,info]=await Promise.all([
      cg(`/onchain/networks/solana/tokens/${addr}?include=top_pools`),
      cg(`/onchain/networks/solana/tokens/${addr}/info`).catch(()=>null)]);
    const a=tok.data.attributes, pools=(tok.included||[]).filter(x=>x.type==='pool');
    const oldest=pools.map(p=>Date.parse(p.attributes.pool_created_at)).filter(Boolean).sort((x,y)=>x-y)[0];
    const ia=info&&info.data?info.data.attributes:{};
    const dist=ia.holders&&ia.holders.distribution_percentage;
    t={name:a.name,symbol:a.symbol,priceUsd:+a.price_usd||0,
      liquidityUsd:+a.total_reserve_in_usd||0,fdvUsd:+a.fdv_usd||0,
      volume24hUsd:a.volume_usd?+a.volume_usd.h24||0:0,
      top10Pct:dist&&dist.top_10!=null?+dist.top_10:null,
      holderCount:ia.holders?ia.holders.count:null,
      poolAgeDays:oldest?(Date.now()-oldest)/864e5:0,poolCount:pools.length,
      mintAuthority:!!ia.mint_authority,freezeAuthority:!!ia.freeze_authority,
      isHoneypot:!!ia.is_honeypot,gtScore:ia.gt_score??null};
  }else{
    mode='demo';
    t=DEMO[addr]||{...DEMO['DEMOthin1111111111111111111111111111111111'],name:'Sample token (demo mode)',symbol:'DEMO'};
  }
  t.address=addr; t.sources=sources(addr);
  const r=scoreToken(t);
  return {mode,fetchedAt:new Date().toISOString(),token:t,...r,exitTest:exitTest(t.liquidityUsd),
    attribution:'Data by CoinGecko API'};
}
const server=http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://x');
  if(u.pathname==='/api/analyze'){
    const addr=(u.searchParams.get('address')||'').trim();
    if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)){res.writeHead(400,{'content-type':'application/json'});return res.end(JSON.stringify({error:'Enter a valid Solana mint address (base58, 32-44 chars).'}))}
    try{const out=await analyze(addr);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(out))}
    catch(e){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({error:String(e.message||e)}))}
    return;
  }
  if(u.pathname==='/api/health'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({ok:true,mode:KEY?'live':'demo'}))}
  const file=u.pathname==='/'?'index.html':u.pathname.slice(1);
  const fp=path.join(__dirname,'public',path.basename(file));
  fs.readFile(fp,(e,d)=>{if(e){res.writeHead(404);return res.end('not found')}
    res.writeHead(200,{'content-type':fp.endsWith('.js')?'text/javascript':'text/html'});res.end(d)});
});
if(require.main===module)server.listen(PORT,()=>console.log('Long Tail Agent on http://localhost:'+PORT+' mode='+(KEY?'live':'demo')));
module.exports={analyze,server};
