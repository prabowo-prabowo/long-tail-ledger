'use strict';
/**
 * CoinGecko onchain data client — two transports, same response shape:
 *
 * 1. Keyed (preferred): Analyst plan on pro-api.coingecko.com,
 *    /onchain/... paths, key from COINGECKO_API_KEY, never from code.
 * 2. Keyless: CoinGecko's Keyless Public API (GeckoTerminal onchain DEX,
 *    api.geckoterminal.com/api/v2) — no account, no key, ~5 calls/min
 *    shared IP pool, so calls are sequential with 429 backoff and fewer
 *    pools are enriched. Docs: https://docs.coingecko.com/docs/keyless-public-api
 *
 * Onchain endpoints use GeckoTerminal network IDs — Solana is "solana".
 */
const PRO_BASE = 'https://pro-api.coingecko.com/api/v3/onchain';
const KEYLESS_BASE = 'https://api.geckoterminal.com/api/v2';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, headers) {
  const res = await fetch(url, {
    headers: { accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const e = new Error(`CoinGecko ${url} -> HTTP ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}

/** Returns a `get(path)` for the chosen transport. Keyless get() throttles
 *  itself (gap between calls) and retries 429s with backoff. */
function transport(key) {
  if (key) {
    return {
      mode: 'coingecko-live',
      enrich: 12,
      get: (path) => getJson(`${PRO_BASE}${path}`, { 'x-cg-pro-api-key': key }),
      parallel: true,
    };
  }
  let last = 0;
  return {
    mode: 'coingecko-live-keyless',
    enrich: 8,
    parallel: false,
    get: async (path) => {
      for (let attempt = 0; ; attempt++) {
        const wait = Math.max(0, last + 900 - Date.now());
        if (wait) await sleep(wait);
        last = Date.now();
        try {
          return await getJson(`${KEYLESS_BASE}${path}`, {});
        } catch (e) {
          if (e.status === 429 && attempt < 3) {
            await sleep([5000, 15000, 30000][attempt]);
            continue;
          }
          throw e;
        }
      }
    },
  };
}

const num = (x) => (x === null || x === undefined || x === '' ? null : Number(x));

/** Authority fields come back as an address, null, or the string "no"
 *  (keyless token info). Only a real address means the authority is live. */
const authorityLive = (v) =>
  v === null || v === undefined ? null : v !== 'no' && v !== false && v !== '';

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
    // Keyless responses omit last_trade_timestamp; fall back to reserve dust.
    dead: lastTrade ? Date.now() - lastTrade > 72 * 3600_000 : reserve < 100,
    lastTradeHoursAgo: lastTrade ? Math.round((Date.now() - lastTrade) / 3600_000) : null,
    ohlcv: [],
  };
}

async function enrichPool(get, p) {
  try {
    const o = await get(
      `/networks/solana/pools/${p.poolAddress}/ohlcv/hour?aggregate=1&limit=336&include_inactive_source=true`);
    const list = o.data?.attributes?.ohlcv_list || [];
    p.ohlcv = list.map((c) => [c[0] * 1000, c[1], c[2], c[3], c[4], c[5]])
      .sort((x, y) => x[0] - y[0]);
  } catch { /* pool stays, backtest skips short history */ }
  if (p.tokenAddress) {
    try {
      const info = await get(`/networks/solana/tokens/${p.tokenAddress}/info`);
      const a = info.data?.attributes || {};
      p.holders = num(a.holders?.count);
      const dist = a.holders?.distribution_percentage || {};
      p.top10Pct = dist.top_10 !== undefined ? Math.round(Number(dist.top_10)) : null;
      p.mintAuthority = authorityLive(a.mint_authority);
      p.freezeAuthority = authorityLive(a.freeze_authority);
      if (a.gt_score !== undefined) p.gtScore = num(a.gt_score);
    } catch { /* security fields stay null = shown as unknown, scored neutral */ }
  }
}

/** Trending + new Solana pools, inactive sources included so dead pools
 *  stay in the universe instead of silently vanishing (survivorship bias).
 *  Works with an Analyst key or keyless; returns { pools, mode }. */
async function fetchPools(key) {
  const t = transport(key);
  // Trending + three pages of new pools. Pages 2-3 are where pools that
  // already died sit (dust reserves) — page 1 alone is nearly all
  // survivors, which would hide the very bias this tool exists to price.
  const paths = [
    '/networks/solana/trending_pools?include_inactive_source=true&page=1',
    '/networks/solana/new_pools?include_inactive_source=true&page=1',
    '/networks/solana/new_pools?include_inactive_source=true&page=2',
    '/networks/solana/new_pools?include_inactive_source=true&page=3',
  ];
  const pages = t.parallel
    ? await Promise.all(paths.map(t.get))
    : [await t.get(paths[0]), await t.get(paths[1]), await t.get(paths[2]), await t.get(paths[3])];
  const byAddr = new Map();
  for (const item of pages.flatMap((x) => x.data || [])) {
    const p = mapPool(item);
    if (p.poolAddress && !byAddr.has(p.poolAddress)) byAddr.set(p.poolAddress, p);
  }
  const all = [...byAddr.values()];
  // Cap the universe but never cap the dead pools out of it.
  const pools = [...all.filter((x) => x.dead), ...all.filter((x) => !x.dead)].slice(0, 36);
  // OHLCV + token security for the pools we will actually score/backtest.
  // Reserve up to half the enrich slots for dead pools: if only trending
  // survivors get OHLCV, the backtest universe is survivors-only by
  // construction and the bias check can never see a dead pool.
  const dead = pools.filter((x) => x.dead);
  const alive = pools.filter((x) => !x.dead);
  const targets = [...dead.slice(0, Math.ceil(t.enrich / 2)), ...alive]
    .slice(0, t.enrich);
  for (const x of pools) if (!targets.includes(x) && targets.length < t.enrich) targets.push(x);
  if (t.parallel) {
    await Promise.all(targets.map((p) => enrichPool(t.get, p)));
  } else {
    for (const p of targets) await enrichPool(t.get, p);
  }
  return { pools, mode: t.mode };
}

if (typeof module !== 'undefined') module.exports = { fetchPools };
if (typeof window !== 'undefined') window.LTL = { ...(window.LTL || {}), fetchPools };
