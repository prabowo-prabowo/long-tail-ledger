'use strict';
/**
 * Deterministic DEMO SEED universe, used only when no CoinGecko API key
 * is configured (or the live API is unreachable). It is labelled as seed
 * data everywhere in the UI — it is NOT market data and NOT a result.
 * Its job is to let a judge run the full product end-to-end offline,
 * including dead pools, which is the point of the tool.
 * With COINGECKO_API_KEY set, lib/coingecko.js replaces this entirely.
 */

// Small deterministic PRNG (mulberry32) so the demo is reproducible.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEXES = ['Raydium', 'Orca', 'Meteora', 'PumpSwap'];
// Fictional tickers — deliberately not real tokens.
const NAMES = [
  'ORBIT', 'KELP', 'VANTA', 'MISO', 'QUARTZ', 'LOOM', 'PIVOT', 'SABLE',
  'TUNDRA', 'HELIX', 'MARLIN', 'COBALT', 'FERN', 'ONYX', 'PRISM', 'RIDGE',
  'SOLSTICE', 'BRINE', 'CINDER', 'DELTA9', 'EMBER', 'FJORD', 'GLINT', 'HARBOR',
];

function makeOhlcv(rand, { hours, startPrice, drift, vol, diesAt }) {
  const out = [];
  const t0 = Date.now() - hours * 3600_000;
  let px = startPrice;
  const end = diesAt ? Math.floor(hours * diesAt) : hours;
  for (let h = 0; h < end; h++) {
    // Dying pools typically pump first, then collapse — that rally is
    // exactly what pulls a momentum rule in before the pool dies.
    const phase = diesAt ? h / end : 0;
    const d = diesAt ? (phase < 0.25 ? 0.02 : -0.04) : drift;
    const shock = (rand() - 0.5) * 2 * vol;
    const open = px;
    px = Math.max(px * Math.exp(d + shock), startPrice * 0.001);
    const high = Math.max(open, px) * (1 + rand() * vol * 0.6);
    const low = Math.min(open, px) * (1 - rand() * vol * 0.6);
    out.push([t0 + h * 3600_000, open, high, low, px, Math.round(rand() * 50000)]);
  }
  return out;
}

function seedPools() {
  const rand = rng(20261212);
  return NAMES.map((symbol, idx) => {
    const dead = idx % 4 === 3; // 6 of 24 pools are dead — like the real long tail
    const quality = rand(); // 0 = junk, 1 = solid
    const reserveUsd = Math.round(1500 + quality ** 2 * 480000);
    const ageDays = Math.round(1 + rand() * (dead ? 40 : 400));
    const ohlcv = makeOhlcv(rand, {
      hours: 24 * 14,
      startPrice: 0.0001 + rand() * 2,
      drift: dead ? -0.012 - rand() * 0.01 : (quality - 0.45) * 0.004,
      vol: 0.02 + (1 - quality) * 0.16,
      diesAt: dead ? 0.45 + rand() * 0.4 : null,
    });
    const lastTs = ohlcv[ohlcv.length - 1][0];
    return {
      symbol, name: `${symbol} (seed)`, dex: DEXES[idx % DEXES.length],
      poolAddress: `SeedPool${String(idx).padStart(2, '0')}1111111111111111111111111111111`,
      tokenAddress: `SeedToken${String(idx).padStart(2, '0')}111111111111111111111111111111`,
      reserveUsd,
      volume24hUsd: Math.round(reserveUsd * (dead ? 0.001 : 0.05 + rand() * 1.8)),
      fdvUsd: Math.round(reserveUsd * (3 + rand() * 40)),
      ageDays,
      holders: Math.round(40 + quality * 9000),
      top10Pct: Math.round(clampPct(88 - quality * 70 + rand() * 8)),
      mintAuthority: quality < 0.35,
      freezeAuthority: quality < 0.2,
      gtScore: Math.round(20 + quality * 75),
      dead,
      lastTradeHoursAgo: dead
        ? Math.round((Date.now() - lastTs) / 3600_000)
        : Math.round(rand() * 5),
      ohlcv,
    };
  });
}
const clampPct = (x) => Math.min(97, Math.max(3, x));

if (typeof module !== 'undefined') module.exports = { seedPools };
if (typeof window !== 'undefined') window.LTL = { ...(window.LTL || {}), seedPools };
