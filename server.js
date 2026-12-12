'use strict';
/** Long Tail Ledger server — zero dependencies, Node >= 18.
 *  Serves the UI and a small JSON API. CoinGecko key stays server-side. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { riskScore, survivorshipCheck } = require('./lib/engine');
const { seedPools } = require('./lib/seed');
const { fetchPools } = require('./lib/coingecko');

// Minimal .env loader (KEY=VALUE lines); real env wins.
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
} catch { /* no .env = seed mode */ }

const PORT = Number(process.env.PORT || 8787);
const KEY = process.env.COINGECKO_API_KEY || '';
let cache = { at: 0, pools: null, source: 'seed', error: null };

async function getPools() {
  if (cache.pools && Date.now() - cache.at < 5 * 60_000) return cache;
  if (KEY) {
    try {
      const pools = await fetchPools(KEY);
      if (pools.length) {
        cache = { at: Date.now(), pools, source: 'coingecko-live', error: null };
        return cache;
      }
      throw new Error('CoinGecko returned no pools');
    } catch (e) {
      cache = { at: Date.now(), pools: seedPools(), source: 'seed', error: String(e.message || e) };
      return cache;
    }
  }
  cache = { at: Date.now(), pools: seedPools(), source: 'seed', error: null };
  return cache;
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const json = (res, code, obj) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname === '/api/health') {
      return json(res, 200, { ok: true, keyConfigured: !!KEY, source: cache.source });
    }
    if (url.pathname === '/api/pools') {
      const { pools, source, error, at } = await getPools();
      const positionUsd = clampNum(url.searchParams.get('positionUsd'), 500, 10, 100000);
      return json(res, 200, {
        source, error, fetchedAt: new Date(at).toISOString(),
        attribution: 'Data: CoinGecko API',
        pools: pools.map((p) => ({ ...p, risk: riskScore(p, positionUsd) })),
      });
    }
    if (url.pathname === '/api/backtest' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const input = JSON.parse(body || '{}');
      const rule = {
        lookbackH: clampNum(input.lookbackH, 24, 1, 168),
        entryRet: clampNum(input.entryRetPct, 15, -50, 500) / 100,
        maxRisk: clampNum(input.maxRisk, 70, 0, 100),
        holdH: clampNum(input.holdH, 48, 1, 336),
        stopLoss: clampNum(input.stopLossPct, 25, 1, 95) / 100,
        takeProfit: clampNum(input.takeProfitPct, 60, 1, 1000) / 100,
      };
      const assumptions = {
        positionUsd: clampNum(input.positionUsd, 500, 10, 100000),
        feeBps: clampNum(input.feeBps, 25, 0, 500),
        deadHaircut: clampNum(input.deadHaircutPct, 90, 0, 100) / 100,
      };
      const { pools, source } = await getPools();
      const result = survivorshipCheck(pools, rule, assumptions);
      return json(res, 200, { source, rule, assumptions, ...result });
    }
    // Static UI
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const full = path.join(__dirname, 'public', path.normalize(file));
    if (!full.startsWith(path.join(__dirname, 'public'))) return json(res, 403, { error: 'forbidden' });
    const data = await fs.promises.readFile(full).catch(() => null);
    if (!data) return json(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': MIME[path.extname(full)] || 'application/octet-stream' });
    return res.end(data);
  } catch (e) {
    return json(res, 500, { error: String(e.message || e) });
  }
});

function clampNum(v, dflt, lo, hi) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
}

if (require.main === module) {
  server.listen(PORT, () => console.log(
    `Long Tail Ledger on http://localhost:${PORT} (${KEY ? 'CoinGecko live' : 'seed demo — set COINGECKO_API_KEY for live data'})`));
}
module.exports = server;
