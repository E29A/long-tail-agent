const http=require('http'),fs=require('fs'),path=require('path');
const {scoreToken,exitTest}=require('./lib');
const PORT=process.env.PORT||8787;
// Tier detection per coingecko-api skill: pro key -> pro base + x-cg-pro-api-key,
// demo key -> demo base + x-cg-demo-api-key, none -> keyless demo base (stricter limits).
const PRO_KEY=process.env.COINGECKO_PRO_API_KEY||'';
// COINGECKO_API_KEY may hold an Analyst (pro-tier) or Demo key: try pro base
// first, fall back to demo base with the same key (see cg()).
const API_KEY=process.env.COINGECKO_API_KEY||process.env.COINGECKO_DEMO_API_KEY||'';
const KEY=PRO_KEY||API_KEY;
const TIER=KEY?'keyed':'keyless';
const HELIUS_KEY=process.env.HELIUS_API_KEY||'';
const SOLANA_RPC=process.env.SOLANA_RPC_URL||'https://api.mainnet-beta.solana.com';
const cache=new Map();
async function cg(p){
  const hit=cache.get(p); if(hit&&Date.now()-hit.at<60000)return hit.data;
  const attempts=KEY?[
    ['https://pro-api.coingecko.com/api/v3','x-cg-pro-api-key'],
    ['https://api.coingecko.com/api/v3','x-cg-demo-api-key']]
    :[['https://api.coingecko.com/api/v3',null]];
  let r=null;
  for(const[base,hdr]of attempts){
    const headers={accept:'application/json'}; if(hdr)headers[hdr]=KEY;
    r=await fetch(base+p,{headers});
    if(r.ok)break;
  }
  if(!r.ok)throw new Error('CoinGecko '+r.status+' on '+p);
  const data=await r.json(); cache.set(p,{at:Date.now(),data}); return data;
}
// Solana cross-check: read the mint account directly. SPL mint layout:
// mintAuthority COption at bytes 0-35, freezeAuthority COption at 46-81.
// Uses Helius RPC when HELIUS_API_KEY is set, else public RPC. Read-only, fail-soft.
async function solanaMintCheck(addr){
  try{
    const url=HELIUS_KEY?`https://mainnet.helius-rpc.com/?api-key=${HELIUS_KEY}`:SOLANA_RPC;
    const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getAccountInfo',params:[addr,{encoding:'base64'}]})});
    if(!r.ok)return null;
    const j=await r.json(); const v=j.result&&j.result.value;
    if(!v||!v.data)return null;
    const buf=Buffer.from(v.data[0],'base64');
    if(buf.length<82)return null;
    return{mintAuthority:buf.readUInt32LE(0)===1,freezeAuthority:buf.readUInt32LE(46)===1,
      source:HELIUS_KEY?'Helius RPC getAccountInfo':'Solana public RPC getAccountInfo'};
  }catch(e){return null}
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
  // On-chain authority cross-check overrides aggregator flags when available.
  const mintCheck=mode==='live'?await solanaMintCheck(addr):null;
  if(mintCheck){t.mintAuthority=mintCheck.mintAuthority;t.freezeAuthority=mintCheck.freezeAuthority;
    t.sources.info={endpoint:mintCheck.source,url:'https://solana.com/docs/rpc/http/getaccountinfo'}}
  const r=scoreToken(t);
  return {mode,tier:TIER,solanaCheck:mintCheck,fetchedAt:new Date().toISOString(),token:t,...r,exitTest:exitTest(t.liquidityUsd),
    attribution:'Data by CoinGecko API'};
}
const handler=async(req,res)=>{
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
};
const server=http.createServer(handler);
if(require.main===module)server.listen(PORT,()=>console.log('Long Tail Agent on http://localhost:'+PORT+' mode='+(KEY?'live':'demo')));
module.exports=handler; module.exports.analyze=analyze; module.exports.server=server; module.exports.handler=handler; module.exports.solanaMintCheck=solanaMintCheck;
