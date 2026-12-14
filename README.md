# Long Tail Ledger

**Backtest Solana long-tail strategies with the dead pools left in — and see, in dollars, how much survivorship bias was flattering you.**

Most DEX backtests quietly drop pools that died. The universe you test on is
the survivors, so every strategy looks better than it was. Long Tail Ledger
keeps dead pools in the universe, charges real costs, and runs the same rule
twice — honest universe vs survivors-only — so the bias is a number, not a
footnote.

Built for the **Long Tail hackathon (CoinGecko × Superteam), Trading &
Financial Markets track**, during the hackathon window (from 1 Dec 2026).
It is a new, separate build: earlier token-launch research informed the risk
model's shape, but the screener, backtester, bias check and decision log here
were written for this hackathon.

![Screener](screenshots/1-screener.png)
![Backtest](screenshots/2-backtest.png)
![Risk breakdown](screenshots/3-risk-breakdown.png)

## What it does

1. **Risk screener** — Solana pools scored 0–100 (higher = riskier) from six
   exposed components: liquidity vs *your* position size (constant-product
   price impact), holder concentration, mint/freeze authority, pool age,
   volatility + max drawdown from OHLCV, and activity/staleness. Every score
   expands into its reasons. Verdicts: `PAPER-OK` / `WATCH` / `AVOID`.
2. **Survivorship-bias backtester** — a momentum rule (lookback, entry
   threshold, max risk, hold, stop-loss, take-profit) run over the whole
   universe **including dead pools**. A position open when a pool dies exits
   at last price × (1 − haircut). Entry fills at the next candle close (no
   lookahead). The same rule is then re-run on survivors only; the PnL gap is
   reported as **"survivorship bias = $X of imaginary profit"**, with both
   equity curves plotted.
3. **Decision log** — paper-trade any pool from the screener; the log entry
   snapshots the risk score, price impact, fee and every assumption in force,
   plus your wallet address if connected. Exportable as JSON. Paper only —
   nothing is signed or sent.

All assumptions (position size, DEX fee bps, dead-pool haircut, rule
parameters) are visible and editable at the top of the page and apply
everywhere. Slippage model: `impact = size / (reserve/2 + size)`, charged on
entry and exit. Trade PnLs are summed per trade; trades may overlap in time,
so treat totals as per-trade accounting, not a portfolio equity account.

## Live demo

**https://prabowo-prabowo.github.io/long-tail-ledger/** — static build
(`docs/`) calling CoinGecko's Keyless Public API directly from the browser;
first load takes ~30s while pools enrich. Demo video: `demo/demo.mp4`.

## Run it

Requires Node ≥ 18. No dependencies to install.

```sh
npm start              # http://localhost:8787 — live data, no key needed
npm test               # engine unit tests (6)
cp .env.example .env   # optional: paste a CoinGecko Analyst API key for higher limits
```

**Live out of the box.** Without a key the app uses CoinGecko's
[Keyless Public API](https://docs.coingecko.com/docs/keyless-public-api)
(GeckoTerminal onchain endpoints, ~5 calls/min shared pool — first load
takes ~30s while pools are enriched sequentially, then it is cached for
15 minutes). With `COINGECKO_API_KEY` set it uses the Analyst plan on
pro-api instead: parallel calls, more pools enriched, 5-minute cache.
Either way the badge says `LIVE — CoinGecko API`. Only if the live API is
unreachable does it fall back to a deterministic, clearly-labelled
**demo seed** universe (24 fictional pools, 6 of them dead) so the product
still runs offline; the badge then says `DEMO SEED DATA` and no seed number
is presented as a market result.

## How CoinGecko API is used

CoinGecko data is the product's core — pool universe, prices, and security
signals all come from it (server-side; the key never reaches the browser):

| Endpoint | Used for |
|---|---|
| `GET /networks/solana/trending_pools?include_inactive_source=true` | pool universe |
| `GET /networks/solana/new_pools?include_inactive_source=true&page=1..3` | fresh long-tail pools; pages 2–3 are where already-dead pools sit |
| `GET /networks/solana/pools/{address}/ohlcv/hour` | 14 days of hourly OHLCV for volatility, drawdown and the backtest |
| `GET /networks/solana/tokens/{address}/info` | holder count + top-10 concentration, mint/freeze authority, GT score |

`include_inactive_source=true` is load-bearing: it is what keeps dead pools
in the universe instead of letting them vanish — the entire point of the
tool. A pool with no trade in 72h (via `last_trade_timestamp`, keyed mode)
is classified dead; keyless responses omit that field, so dust-reserve
pools (< $100) are classified dead there instead. Two transports serve the
same paths: keyed mode prefixes `/onchain` on
`https://pro-api.coingecko.com/api/v3` with the key sent as
`x-cg-pro-api-key` from the `COINGECKO_API_KEY` environment variable;
keyless mode uses `https://api.geckoterminal.com/api/v2` (CoinGecko's
Keyless Public API) with sequential throttled calls and 429 backoff.
Data attributed in the UI footer: "Data: CoinGecko API".

## How Solana is used

- The universe is **Solana onchain data** end to end: Solana DEX pools
  (Raydium, Orca, Meteora, …) via CoinGecko's `solana` network, with pool
  addresses linking out to GeckoTerminal.
- **Wallet connect**: Phantom (`window.solana`) connect, or paste any Solana
  address (base58-validated) to attach to your decision log. Read-only —
  the app never requests a signature and never sends a transaction; paper
  trading is deliberate, so users can build a track record before risking
  funds.
- Risk inputs are Solana-specific: mint/freeze authority, holder
  concentration, pool reserve depth on Solana DEXes.

## Honest limitations

- Live universe is trending + three pages of new pools (36 max, dead pools never capped out) — a screener, not a full
  historical census. The bias check is exact for the universe shown.
- Constant-product impact is an approximation for concentrated-liquidity
  pools (Orca/Meteora); it is shown next to every result so users can judge.
- Unknown security fields (API gaps) score neutral and display as "unknown",
  never as "safe".

## Layout

```
server.js          zero-dep HTTP server + JSON API (key stays server-side)
lib/engine.js      risk score, slippage, backtester, survivorship check
lib/coingecko.js   CoinGecko API client + response mapping
lib/seed.js        deterministic demo seed (labelled, fictional)
public/            UI (vanilla JS/CSS, canvas equity curves)
test/              node:test unit tests
demo/              demo video + script + the numbers behind it
screenshots/       UI screenshots (seed mode, labelled)
```

MIT licensed.
