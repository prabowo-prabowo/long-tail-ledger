# Submit pack — Long Tail Ledger (Trading & Financial Markets)

Deadline: **15 Dec 2026 23:59 UTC (16 Dec 06:59 WIB)**. Results 22 Dec.
Cash USDC 1st–3rd only: $3,000 / $2,000 / $1,250.

- **Live app:** https://prabowo-prabowo.github.io/long-tail-ledger/
  (static build, CoinGecko Keyless Public API from the browser; first load ~30s)
- **Repo:** https://github.com/prabowo-prabowo/long-tail-ledger
- **Demo video:** `demo/demo.mp4` in repo (76s) — upload to YouTube/Loom/X
  before submitting; listing requires a video link viewable by anyone.
- **Track:** Trading & Financial Markets (one project, one track)

## Pitch (paste-ready)

Long Tail Ledger backtests Solana long-tail strategies with the dead pools
left in — and prices, in dollars, how much survivorship bias was flattering
you. Most DEX backtests quietly drop pools that died, so every strategy
looks better than it was. Here the same momentum rule runs twice over a
live CoinGecko universe (trending + three pages of new Solana pools,
inactive sources included so dead pools stay visible): honest universe vs
survivors-only, same fees, same constant-product slippage, dead-pool exits
at last price × (1 − haircut). The PnL gap is reported as "survivorship
bias = $X of imaginary profit", both equity curves plotted. Around it: a
risk screener scoring every pool 0–100 from six exposed components
(liquidity vs your position size, holder concentration, mint/freeze
authority, age, volatility/drawdown, staleness) and a decision log that
snapshots every assumption behind each paper trade. CoinGecko onchain data
is the core; Solana wallet connect (Phantom or paste address) attaches your
address to the log — read-only, paper only, nothing signed. Live without an
API key via CoinGecko's Keyless Public API; Analyst key optional for higher
limits. Zero dependencies, 6/6 engine tests.

## Honest notes for judges (already in README)

- Live universe 36 pools max; bias check exact for the universe shown.
  When the risk filter keeps the rule out of every dead pool, bias is $0
  and the UI says why; the labelled demo-seed universe shows the $604 gap.
- Constant-product impact approximates concentrated-liquidity pools.
- Built during the hackathon window from 1 Dec 2026; earlier token-launch
  research informed the risk model's shape only.

## Remaining before submit

1. Superteam Earn profile (user login — only user-only step).
2. Upload demo video to YouTube/Loom/X, paste link.
3. Submit on the listing before 15 Dec 23:59 UTC.
