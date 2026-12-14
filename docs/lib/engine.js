'use strict';
/**
 * Long Tail Ledger engine — pure functions, no I/O.
 * Risk scoring, constant-product slippage, and a backtester that
 * deliberately keeps dead pools in the universe (no survivorship bias).
 */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Price impact of a market buy/sell of `sizeUsd` against one side of a
 *  constant-product pool holding `reserveUsd` total (half per side).
 *  impact = size / (side + size). Returns fraction 0..1. */
function priceImpact(sizeUsd, reserveUsd) {
  const side = Math.max(reserveUsd, 0) / 2;
  if (sizeUsd <= 0) return 0;
  if (side <= 0) return 1;
  return sizeUsd / (side + sizeUsd);
}

function ohlcvStats(ohlcv) {
  if (!ohlcv || ohlcv.length < 2) return { ret: 0, vol: 0, maxDrawdown: 0, last: 0 };
  const closes = ohlcv.map((c) => c[4]);
  const ret = closes[0] > 0 ? closes[closes.length - 1] / closes[0] - 1 : 0;
  const rets = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0) rets.push(Math.log(closes[i] / closes[i - 1]));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / Math.max(rets.length, 1);
  const vol = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(rets.length, 1));
  let peak = closes[0], maxDrawdown = 0;
  for (const c of closes) {
    peak = Math.max(peak, c);
    if (peak > 0) maxDrawdown = Math.max(maxDrawdown, 1 - c / peak);
  }
  return { ret, vol, maxDrawdown, last: closes[closes.length - 1] };
}

/**
 * Risk score 0 (safest) .. 100 (riskiest), with every component exposed
 * so the UI can show *why*, not just a number.
 * pool: {reserveUsd, volume24hUsd, fdvUsd, ageDays, holders, top10Pct,
 *        mintAuthority, freezeAuthority, gtScore, lastTradeHoursAgo, dead, ohlcv}
 */
function riskScore(pool, positionUsd = 500) {
  const stats = ohlcvStats(pool.ohlcv);
  const impact = priceImpact(positionUsd, pool.reserveUsd);
  const churn = pool.reserveUsd > 0 ? pool.volume24hUsd / pool.reserveUsd : 0;
  const parts = [
    {
      key: 'liquidity', label: 'Liquidity vs your size', weight: 25,
      // $500 into a $2k pool is a trap; into $200k it is noise.
      score: clamp(impact / 0.25, 0, 1) * 25,
      detail: `$${positionUsd} moves price ~${(impact * 100).toFixed(1)}% (reserve $${Math.round(pool.reserveUsd).toLocaleString('en-US')})`,
    },
    {
      key: 'holders', label: 'Holder concentration', weight: 20,
      score: clamp(((pool.top10Pct ?? 50) - 10) / 80, 0, 1) * 20,
      detail: `top-10 wallets hold ${pool.top10Pct ?? '—'}% · ${pool.holders ?? '—'} holders`,
    },
    {
      key: 'authority', label: 'Mint / freeze authority', weight: 15,
      score: (pool.mintAuthority === null ? 4.5 : pool.mintAuthority ? 9 : 0)
        + (pool.freezeAuthority === null ? 3 : pool.freezeAuthority ? 6 : 0),
      detail: `mint ${pool.mintAuthority === null ? 'unknown' : pool.mintAuthority ? 'LIVE' : 'revoked'} · freeze ${pool.freezeAuthority === null ? 'unknown' : pool.freezeAuthority ? 'LIVE' : 'revoked'}`,
    },
    {
      key: 'age', label: 'Pool age', weight: 10,
      score: clamp(1 - Math.log10(1 + (pool.ageDays ?? 0)) / 2, 0, 1) * 10,
      detail: `${pool.ageDays ?? '—'} days old`,
    },
    {
      key: 'volatility', label: 'Volatility + drawdown', weight: 15,
      score: clamp(stats.vol / 0.35, 0, 1) * 8 + clamp(stats.maxDrawdown, 0, 1) * 7,
      detail: `hourly σ ${(stats.vol * 100).toFixed(1)}% · max drawdown ${(stats.maxDrawdown * 100).toFixed(0)}%`,
    },
    {
      key: 'activity', label: 'Activity / staleness', weight: 15,
      score: pool.dead ? 15
        : clamp(((pool.lastTradeHoursAgo ?? 0) - 1) / 71, 0, 1) * 9
          + clamp(1 - churn / 2, 0, 1) * 6,
      detail: pool.dead
        ? `DEAD — last trade ${pool.lastTradeHoursAgo}h ago`
        : `last trade ${pool.lastTradeHoursAgo}h ago · 24h vol/reserve ${churn.toFixed(2)}×`,
    },
  ];
  const total = Math.round(parts.reduce((a, p) => a + p.score, 0));
  const verdict = pool.dead || total >= 65 ? 'AVOID' : total >= 40 ? 'WATCH' : 'PAPER-OK';
  return { total, verdict, parts, impact, stats };
}

/**
 * Backtest a simple momentum rule across a pool universe.
 * The universe is taken as given — pass dead pools in and they stay in:
 * a position open in a pool that dies exits at last price × (1 − deadHaircut).
 * Costs: feeBps per side + constant-product price impact per side.
 *
 * rule: {lookbackH, entryRet, maxRisk, holdH, stopLoss, takeProfit}
 * assumptions: {positionUsd, feeBps, deadHaircut}
 */
function backtest(pools, rule, assumptions) {
  const { positionUsd, feeBps, deadHaircut } = assumptions;
  const fee = feeBps / 10000;
  const trades = [];
  for (const pool of pools) {
    const o = pool.ohlcv || [];
    if (o.length < rule.lookbackH + 2) continue;
    const risk = riskScore(pool, positionUsd).total;
    let i = rule.lookbackH;
    while (i < o.length - 1) {
      const base = o[i - rule.lookbackH][4];
      const px = o[i][4];
      const mom = base > 0 ? px / base - 1 : 0;
      if (mom < rule.entryRet || risk > rule.maxRisk) { i++; continue; }
      // Enter at next candle close (no lookahead).
      const entryIdx = i + 1;
      const entryPx = o[entryIdx][4];
      const entryImpact = priceImpact(positionUsd, pool.reserveUsd);
      const effEntry = entryPx * (1 + entryImpact) * (1 + fee);
      let exitIdx = Math.min(entryIdx + rule.holdH, o.length - 1);
      let reason = 'time';
      for (let j = entryIdx + 1; j <= exitIdx; j++) {
        const r = o[j][4] / effEntry - 1;
        if (r <= -rule.stopLoss) { exitIdx = j; reason = 'stop'; break; }
        if (r >= rule.takeProfit) { exitIdx = j; reason = 'take-profit'; break; }
      }
      let exitPx = o[exitIdx][4];
      const diedWhileOpen = pool.dead && exitIdx >= o.length - 1;
      if (diedWhileOpen) { exitPx *= 1 - deadHaircut; reason = 'pool-died'; }
      const exitImpact = priceImpact(positionUsd, pool.reserveUsd);
      const effExit = exitPx * (1 - exitImpact) * (1 - fee);
      const pnlUsd = positionUsd * (effExit / effEntry - 1);
      trades.push({
        symbol: pool.symbol, dex: pool.dex, dead: !!pool.dead, risk,
        entryTs: o[entryIdx][0], exitTs: o[exitIdx][0], reason,
        entryPx, exitPx, entryImpact, exitImpact, feeBps,
        returnPct: effExit / effEntry - 1, pnlUsd,
      });
      i = exitIdx + 1;
    }
  }
  trades.sort((a, b) => a.entryTs - b.entryTs);
  let equity = 0, peak = 0, maxDrawdownUsd = 0;
  const curve = trades.map((t) => {
    equity += t.pnlUsd;
    peak = Math.max(peak, equity);
    maxDrawdownUsd = Math.max(maxDrawdownUsd, peak - equity);
    return { ts: t.exitTs, equityUsd: equity };
  });
  const wins = trades.filter((t) => t.pnlUsd > 0).length;
  return {
    trades, curve,
    summary: {
      trades: trades.length,
      deadPoolTrades: trades.filter((t) => t.dead).length,
      winRate: trades.length ? wins / trades.length : 0,
      totalPnlUsd: equity,
      maxDrawdownUsd,
      avgReturnPct: trades.length
        ? trades.reduce((a, t) => a + t.returnPct, 0) / trades.length : 0,
    },
  };
}

/** Run the same rule twice: honest universe vs survivors-only.
 *  The gap between the two PnLs is the survivorship bias, in dollars. */
function survivorshipCheck(pools, rule, assumptions) {
  const honest = backtest(pools, rule, assumptions);
  const survivorsOnly = backtest(pools.filter((p) => !p.dead), rule, assumptions);
  return {
    honest, survivorsOnly,
    biasUsd: survivorsOnly.summary.totalPnlUsd - honest.summary.totalPnlUsd,
    deadPools: pools.filter((p) => p.dead).length,
    totalPools: pools.length,
  };
}

if (typeof module !== 'undefined') module.exports = { clamp, priceImpact, ohlcvStats, riskScore, backtest, survivorshipCheck };
if (typeof window !== 'undefined') window.LTL = { ...(window.LTL || {}), riskScore, survivorshipCheck };
