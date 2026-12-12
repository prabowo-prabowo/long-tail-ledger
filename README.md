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

## Run it

Requires Node ≥ 18. No dependencies to install.

```sh
cp .env.example .env   # paste your CoinGecko Analyst API key into .env
npm start              # http://localhost:8787
npm test               # engine unit tests (6)
```

**No key yet? It still runs.** Without `COINGECKO_API_KEY` the app serves a
deterministic, clearly-labelled **demo seed** universe (24 fictional pools,
6 of them dead) so a judge can exercise the full product offline. The UI
badge says `DEMO SEED DATA` in that mode and no seed number is presented as a
market result. With a key, the badge switches to `LIVE — CoinGecko API` and
seed data is not used at all. If the live API errors, it falls back to seed
and says so.

## How CoinGecko API is used

CoinGecko data is the product's core — pool universe, prices, and security
signals all come from it (server-side; the key never reaches the browser):

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/trending_pools?include_inactive_source=true` | pool universe |
| `GET /onchain/networks/solana/new_pools?include_inactive_source=true` | fresh long-tail pools |
| `GET /onchain/networks/solana/pools/{address}/ohlcv/hour` | 14 days of hourly OHLCV for volatility, drawdown and the backtest |
| `GET /onchain/networks/solana/tokens/{address}/info` | holder count + top-10 concentration, mint/freeze authority, GT score |

`include_inactive_source=true` is load-bearing: it is what keeps dead pools
in the universe instead of letting them vanish — the entire point of the
tool. A pool with no trade in 72h (via `last_trade_timestamp`) is classified
dead. Base URL `https://pro-api.coingecko.com/api/v3`, key sent as
`x-cg-pro-api-key` from the `COINGECKO_API_KEY` environment variable.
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

- Live universe is trending + new pools (24 max) — a screener, not a full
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
