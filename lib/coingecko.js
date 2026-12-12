'use strict';
/**
 * CoinGecko API client (Analyst plan, pro-api host).
 * Docs: https://docs.coingecko.com/docs/querying-onchain-data
 * Onchain endpoints use GeckoTerminal network IDs — Solana is "solana".
 * The key comes from COINGECKO_API_KEY in the environment, never from code.
 */
const BASE = 'https://pro-api.coingecko.com/api/v3';

async function cg(path, key) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'x-cg-pro-api-key': key, accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`CoinGecko ${path} -> HTTP ${res.status}`);
  return res.json();
}

const num = (x) => (x === null || x === undefined || x === '' ? null : Number(x));

function mapPool(item) {
  const a = item.attributes || {};
  const rel = item.relationships || {};
  const baseToken = rel.base_token?.data?.id?.split('_').slice(1).join('_') || null;
  const created = a.pool_created_at ? Date.parse(a.pool_created_at) : null;
  const lastTrade = a.last_trade_timestamp ? Date.parse(a.last_trade_timestamp) : null;
  const reserve = num(a.reserve_in_usd) ?? 0;
  const vol24 = num(a.volume_usd?.h24) ?? 0;
  return {
    symbol: (a.name || '?').split(' / ')[0].trim(),
    name: a.name || 'unknown pool',
    dex: rel.dex?.data?.id || 'unknown',
    poolAddress: a.address,
    tokenAddress: baseToken,
    reserveUsd: reserve,
    volume24hUsd: vol24,
    fdvUsd: num(a.fdv_usd),
    ageDays: created ? Math.max(0, Math.round((Date.now() - created) / 86400_000)) : null,
    holders: null, top10Pct: null, mintAuthority: null, freezeAuthority: null,
    gtScore: num(a.gt_score),
    // A pool with no trades in 72h is treated as dead for backtest purposes;
    // include_inactive_source keeps such pools in the universe at all.
    dead: lastTrade ? Date.now() - lastTrade > 72 * 3600_000 : reserve < 100,
    lastTradeHoursAgo: lastTrade ? Math.round((Date.now() - lastTrade) / 3600_000) : null,
    ohlcv: [],
  };
}

/** Trending + new Solana pools, inactive sources included so dead pools
 *  stay in the universe instead of silently vanishing (survivorship bias). */
async function fetchPools(key, { withOhlcv = 12 } = {}) {
  const [trending, fresh] = await Promise.all([
    cg('/onchain/networks/solana/trending_pools?include_inactive_source=true&page=1', key),
    cg('/onchain/networks/solana/new_pools?include_inactive_source=true&page=1', key),
  ]);
  const byAddr = new Map();
  for (const item of [...(trending.data || []), ...(fresh.data || [])]) {
    const p = mapPool(item);
    if (p.poolAddress && !byAddr.has(p.poolAddress)) byAddr.set(p.poolAddress, p);
  }
  const pools = [...byAddr.values()].slice(0, 24);
  // OHLCV + token security for the pools we will actually score/backtest.
  await Promise.all(pools.slice(0, withOhlcv).map(async (p) => {
    try {
      const o = await cg(
        `/onchain/networks/solana/pools/${p.poolAddress}/ohlcv/hour?aggregate=1&limit=336&include_inactive_source=true`, key);
      const list = o.data?.attributes?.ohlcv_list || [];
      p.ohlcv = list.map((c) => [c[0] * 1000, c[1], c[2], c[3], c[4], c[5]])
        .sort((x, y) => x[0] - y[0]);
    } catch { /* pool stays, backtest skips short history */ }
    if (p.tokenAddress) {
      try {
        const info = await cg(`/onchain/networks/solana/tokens/${p.tokenAddress}/info`, key);
        const a = info.data?.attributes || {};
        p.holders = num(a.holders?.count);
        const dist = a.holders?.distribution_percentage || {};
        p.top10Pct = dist.top_10 !== undefined ? Math.round(Number(dist.top_10)) : null;
        p.mintAuthority = a.mint_authority ? true : false;
        p.freezeAuthority = a.freeze_authority ? true : false;
        if (a.gt_score !== undefined) p.gtScore = num(a.gt_score);
      } catch { /* security fields stay null = shown as unknown, scored neutral */ }
    }
  }));
  return pools;
}

module.exports = { fetchPools };
