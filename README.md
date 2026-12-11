# Long Tail Agent — Solana Token Due Diligence

Paste a Solana mint address. The agent fetches CoinGecko onchain data, scores the token with a deterministic, explainable risk model, and writes a memo where **every figure links back to the CoinGecko endpoint it came from** — plus an exit test showing what selling $100 / $1,000 / $10,000 actually costs in slippage.

Built from scratch during the CoinGecko × Superteam **Long Tail** hackathon (1–15 Dec 2026), AI Agents track. New project, not an existing one.

**Data by CoinGecko API**

## Run it

```bash
node server.js          # http://localhost:8787 — demo mode, no key needed
```

Demo mode uses clearly-labelled sample figures so judges can run it offline. For live data:

```bash
cp .env.example .env    # fill in your key, then:
COINGECKO_API_KEY=your_key COINGECKO_PLAN=pro node server.js
```

No dependencies. Node 18+ (uses global `fetch`). Tests: `node test/lib.test.js`.

## How CoinGecko API is used

CoinGecko onchain data is the core of every answer (network `solana`, server-side only, key never reaches the browser):

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | price, FDV, total liquidity (reserve), 24h volume, pool count and oldest-pool age |
| `GET /onchain/networks/solana/tokens/{address}/info` | GT Score, holder count and top-10 distribution, mint/freeze authority, honeypot flag |

Responses are cached 60s server-side. Every memo figure renders its source endpoint next to the number, with the fetch timestamp on screen.

## How Solana is used

The subject is Solana onchain markets: SPL token mints, DEX pool reserves, holder distribution and mint/freeze authorities on Solana, resolved by mint address. The agent loop — fetch → assess → memo → watchlist re-check with score-change log — is built for Solana's long tail of new launches, where thin liquidity and concentrated supply are the main traps.

## Methodology (heuristic screen, not an audit)

Score /100, six weighted factors, each explained in the UI: liquidity depth (25), liquidity/FDV (20), top-10 holder concentration (20), pool age / market maturity (15), volume/liquidity sanity (10), mint/freeze authority (10). Verdict line first: SOLID SCREEN / CAUTION / RISKY / AVOID. The exit test is a constant-product approximation against current reserves — a screen, not a quote. Volume can be wash-traded; the model says so in the UI.

Established-market adjustment: for tokens with deep absolute liquidity (≥$10M), real turnover (≥$1M/day) and a broad holder base, ratio and top-pool-age readings are floored by absolute depth — a major stablecoin's FDV dwarfs any single DEX reserve, and its oldest *top* pool may be a recently created pair. An aggregator honeypot flag contradicted by deep two-way volume is reported as unverified instead of zeroing the authority factor; on thin tokens the same flag still zeroes it. Live check after this fix: USDC 82/100 SOLID SCREEN (was 52 RISKY), a brand-new thin launch 8/100 AVOID.

## Screenshots

Live app, live CoinGecko data:

![USDC — SOLID SCREEN 82/100 with sourced memo and exit test](screenshots/01-usdc-solid-screen.png)

![Thin new launch — AVOID 8/100, honeypot flag and exit test](screenshots/02-thin-token-avoid.png)

![Wrapped SOL](screenshots/03-wrapped-sol.png)

## Framework choice

Deliberately no agent framework (ElizaOS / SendAI solana-agent-kit / etc.): this agent is **read-only** — it never holds a wallet, signs, or trades, so a signing framework would add attack surface for zero benefit. Node stdlib only, deterministic scoring, every figure cited. Solana usage is real on-chain reads: the mint account is fetched via `getAccountInfo` (Helius RPC if `HELIUS_API_KEY` is set, else public RPC) and mint/freeze authority is parsed from the SPL mint layout, cross-checking the aggregator flags. CoinGecko tier is auto-detected from the key present (pro vs demo base URL + header), with demo-base fallback on pro-tier restriction errors.
