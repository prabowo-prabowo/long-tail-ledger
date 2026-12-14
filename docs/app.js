'use strict';
const $ = (id) => document.getElementById(id);
const fmt$ = (n) => (n === null || n === undefined ? '—'
  : (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'));
const fmtPct = (n) => (n * 100).toFixed(1) + '%';
let pools = [], source = 'seed';

function assumptions() {
  const v = (id) => Number($(id).value);
  return {
    positionUsd: v('positionUsd'), feeBps: v('feeBps'), deadHaircutPct: v('deadHaircutPct'),
    lookbackH: v('lookbackH'), entryRetPct: v('entryRetPct'), maxRisk: v('maxRisk'),
    holdH: v('holdH'), stopLossPct: v('stopLossPct'), takeProfitPct: v('takeProfitPct'),
  };
}

let rawPools = null; // unenriched-risk pools for client-side backtest
async function loadPools() {
  const a = assumptions();
  let data;
  try {
    const r = await fetch(`/api/pools?positionUsd=${a.positionUsd}`);
    if (!r.ok) throw new Error('no api');
    data = await r.json();
    if (!data.pools) throw new Error('no api');
  } catch {
    // Static hosting (GitHub Pages): no server, so call CoinGecko's
    // Keyless Public API directly from the browser (CORS-open) and run
    // the same engine client-side. Seed only if that also fails.
    try {
      const { pools: ps, mode } = await window.LTL.fetchPools('');
      data = { source: mode, fetchedAt: new Date().toISOString(), pools: ps };
    } catch (e) {
      data = { source: 'seed', error: String(e.message || e), pools: window.LTL.seedPools() };
    }
    data.pools = data.pools.map((x) => ({ ...x, risk: window.LTL.riskScore(x, a.positionUsd) }));
  }
  rawPools = data.pools;
  pools = data.pools; source = data.source;
  const badge = $('sourceBadge');
  if (source === 'coingecko-live' || source === 'coingecko-live-keyless') {
    badge.className = 'badge live';
    badge.textContent = `● LIVE — CoinGecko API${source.endsWith('keyless') ? ' (keyless)' : ''} · ${new Date(data.fetchedAt).toLocaleTimeString()}`;
    $('seedNote').textContent = '';
  } else {
    badge.className = 'badge seed';
    badge.textContent = '● DEMO SEED DATA — set COINGECKO_API_KEY for live CoinGecko data';
    $('seedNote').textContent = 'Seed mode: fictional pools, generated deterministically, so the product runs offline. No seed number is a market result.';
    if (data.error) badge.title = data.error;
  }
  renderPools();
}

function verdictPill(v) {
  const cls = v === 'AVOID' ? 'avoid' : v === 'WATCH' ? 'watch' : 'ok';
  return `<span class="pill ${cls}">${v}</span>`;
}

function renderPools() {
  const hideDead = $('hideDead').checked;
  const q = $('filter').value.toLowerCase();
  const rows = pools
    .filter((p) => (!hideDead || !p.dead) && (p.symbol + p.dex).toLowerCase().includes(q))
    .sort((a, b) => a.risk.total - b.risk.total);
  $('poolCount').textContent = `— ${rows.length} shown, ${pools.filter((p) => p.dead).length} dead in universe`;
  $('pools').querySelector('tbody').innerHTML = rows.map((p) => `
    <tr class="pool ${p.dead ? 'dead' : ''}" data-sym="${p.symbol}">
      <td><b>${p.symbol}</b>${p.dead ? ' <span class="pill avoid">DEAD</span>' : ''}<br><span class="muted small">${p.poolAddress.slice(0, 6)}…${p.poolAddress.slice(-4)}</span></td>
      <td>${p.dex}</td><td>${fmt$(p.reserveUsd)}</td><td>${fmt$(p.volume24hUsd)}</td>
      <td>${p.ageDays ?? '—'}d</td><td>${p.top10Pct ?? '—'}${p.top10Pct != null ? '%' : ''}</td>
      <td><span class="riskbar"><i style="width:${p.risk.total}%"></i></span>${p.risk.total}</td>
      <td>${verdictPill(p.risk.verdict)}</td>
      <td><button data-paper="${p.symbol}">Paper-trade</button></td>
    </tr>
    <tr class="breakdown" id="bd-${p.symbol}" hidden><td colspan="9">
      ${p.risk.parts.map((part) => `<div class="part"><span>${part.label}</span>
        <span class="bar"><i style="width:${(part.score / part.weight) * 100}%"></i></span>
        <span>${part.score.toFixed(1)}/${part.weight}</span></div>
        <div class="muted small" style="margin:-2px 0 6px">${part.detail}</div>`).join('')}
      <div class="small">GT score: ${p.gtScore ?? '—'} · holders: ${p.holders ?? '—'} · FDV: ${fmt$(p.fdvUsd)} ·
      <a target="_blank" rel="noreferrer" href="https://www.geckoterminal.com/solana/pools/${p.poolAddress}">pool on GeckoTerminal ↗</a></div>
    </td></tr>`).join('');
  document.querySelectorAll('tr.pool').forEach((tr) => tr.addEventListener('click', (e) => {
    if (e.target.dataset.paper) return;
    const bd = $('bd-' + tr.dataset.sym);
    bd.hidden = !bd.hidden;
  }));
  document.querySelectorAll('[data-paper]').forEach((b) => b.addEventListener('click', () => paperTrade(b.dataset.paper)));
}

function drawEquity(honest, survivors) {
  const c = $('equity'), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  const series = [
    { curve: survivors.curve, color: '#fbbf24', label: 'survivors-only (biased)' },
    { curve: honest.curve, color: '#2dd4bf', label: 'honest (dead pools in)' },
  ];
  const all = series.flatMap((s) => s.curve.map((p) => p.equityUsd)).concat([0]);
  const min = Math.min(...all), max = Math.max(...all), pad = (max - min) * 0.1 + 10;
  const X = (i, n) => 50 + (i / Math.max(n - 1, 1)) * (c.width - 80);
  const Y = (v) => c.height - 34 - ((v - min + pad) / (max - min + 2 * pad)) * (c.height - 64);
  ctx.strokeStyle = '#22314a'; ctx.beginPath(); ctx.moveTo(50, Y(0)); ctx.lineTo(c.width - 30, Y(0)); ctx.stroke();
  ctx.fillStyle = '#8fa3bd'; ctx.font = '13px system-ui';
  ctx.fillText(fmt$(max), 4, Y(max) + 4); ctx.fillText(fmt$(min), 4, Y(min) + 4);
  series.forEach((s, si) => {
    ctx.strokeStyle = s.color; ctx.lineWidth = 2.5; ctx.beginPath();
    s.curve.forEach((p, i) => (i ? ctx.lineTo(X(i, s.curve.length), Y(p.equityUsd)) : ctx.moveTo(X(i, s.curve.length), Y(p.equityUsd))));
    ctx.stroke();
    ctx.fillStyle = s.color; ctx.fillText('— ' + s.label, 60, 24 + si * 20);
  });
}

async function runBacktest() {
  $('runBtn').textContent = 'Running…';
  let d;
  try {
    const r = await fetch('/api/backtest', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(assumptions()),
    });
    if (!r.ok) throw new Error('no api');
    d = await r.json();
    if (!d.honest) throw new Error('no api');
  } catch {
    const a = assumptions();
    const rule = { lookbackH: a.lookbackH, entryRet: a.entryRetPct / 100, maxRisk: a.maxRisk,
      holdH: a.holdH, stopLoss: a.stopLossPct / 100, takeProfit: a.takeProfitPct / 100 };
    d = window.LTL.survivorshipCheck(rawPools || pools, rule,
      { positionUsd: a.positionUsd, feeBps: a.feeBps, deadHaircut: a.deadHaircutPct / 100 });
  }
  $('runBtn').textContent = 'Run backtest (honest vs survivors-only)';
  $('backtestCard').hidden = false;
  const h = d.honest.summary, s = d.survivorsOnly.summary;
  $('biasBox').innerHTML =
    `Same rule, same costs. Survivors-only universe says <b class="${s.totalPnlUsd >= 0 ? 'pos' : 'neg'}">${fmt$(s.totalPnlUsd)}</b>. ` +
    `With the <b>${d.deadPools} dead pools</b> (of ${d.totalPools}) left in, it is <b class="${h.totalPnlUsd >= 0 ? 'pos' : 'neg'}">${fmt$(h.totalPnlUsd)}</b>. ` +
    `<b>Survivorship bias = ${fmt$(d.biasUsd)}</b> of imaginary profit.` +
    (d.honest.summary.deadPoolTrades === 0
      ? ` No dead-pool trades under this rule — the risk filter (max ${assumptions().maxRisk}) kept you out of every dead pool, so there was no bias to hide. Raise max risk to see what survivors-only reporting would have concealed.`
      : '');
  drawEquity(d.honest, d.survivorsOnly);
  $('btSummary').innerHTML = [
    [h.trades, 'trades (honest)'], [h.deadPoolTrades, 'in dead pools'],
    [fmtPct(h.winRate), 'win rate'], [fmt$(h.totalPnlUsd), 'total PnL (honest)'],
    [fmt$(h.maxDrawdownUsd), 'max drawdown'], [fmtPct(h.avgReturnPct), 'avg return / trade'],
  ].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  $('trades').innerHTML = `<div class="tablewrap"><table><thead><tr>
    <th>Pool</th><th>Exit</th><th>Risk</th><th>Impact in/out</th><th>Return</th><th>PnL</th></tr></thead>
    <tbody>${d.honest.trades.map((t) => `<tr><td>${t.symbol}${t.dead ? ' (dead)' : ''}</td><td>${t.reason}</td>
      <td>${t.risk}</td><td>${fmtPct(t.entryImpact)} / ${fmtPct(t.exitImpact)}</td>
      <td class="${t.returnPct >= 0 ? 'pos' : 'neg'}">${fmtPct(t.returnPct)}</td>
      <td class="${t.pnlUsd >= 0 ? 'pos' : 'neg'}">${fmt$(t.pnlUsd)}</td></tr>`).join('')}
    </tbody></table></div>`;
  $('backtestCard').scrollIntoView({ behavior: 'smooth' });
}

// Decision log — every paper decision snapshots its assumptions.
const LOG_KEY = 'long-tail-ledger-log';
const getLog = () => JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
function paperTrade(symbol) {
  const p = pools.find((x) => x.symbol === symbol);
  const log = getLog();
  log.unshift({
    at: new Date().toISOString(), symbol, dex: p.dex, poolAddress: p.poolAddress,
    risk: p.risk.total, verdict: p.risk.verdict, reserveUsd: p.reserveUsd,
    priceImpact: p.risk.impact, source, assumptions: assumptions(),
    wallet: $('walletAddr').dataset.addr || null,
  });
  localStorage.setItem(LOG_KEY, JSON.stringify(log));
  renderLog();
}
function renderLog() {
  const log = getLog();
  $('log').innerHTML = log.length ? log.map((e) => `<div class="logentry">
    <b>${e.symbol}</b> · ${e.dex} · risk ${e.risk} (${e.verdict}) · ${fmt$(e.assumptions.positionUsd)} paper ·
    impact ${fmtPct(e.priceImpact)} · fee ${e.assumptions.feeBps}bps · ${e.source} ·
    <span class="muted">${new Date(e.at).toLocaleString()}</span></div>`).join('')
    : 'No decisions logged yet. Paper-trade a pool from the screener.';
}

$('runBtn').addEventListener('click', runBacktest);
$('hideDead').addEventListener('change', renderPools);
$('filter').addEventListener('input', renderPools);
$('positionUsd').addEventListener('change', loadPools);
$('clearBtn').addEventListener('click', () => { localStorage.removeItem(LOG_KEY); renderLog(); });
$('exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(getLog(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'decision-log.json'; a.click();
});
$('connectBtn').addEventListener('click', async () => {
  const provider = window.solana;
  if (provider?.isPhantom) {
    try {
      const resp = await provider.connect();
      const addr = resp.publicKey.toString();
      $('walletAddr').textContent = addr.slice(0, 6) + '…' + addr.slice(-6);
      $('walletAddr').dataset.addr = addr;
      $('connectBtn').textContent = 'Wallet connected';
      return;
    } catch { /* fall through to paste */ }
  }
  const addr = prompt('No Phantom wallet detected. Paste a Solana address to attach to your decision log (read-only, nothing is signed):');
  if (addr && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr.trim())) {
    $('walletAddr').textContent = addr.trim().slice(0, 6) + '…' + addr.trim().slice(-6);
    $('walletAddr').dataset.addr = addr.trim();
  } else if (addr) alert('That does not look like a Solana address.');
});

loadPools().then(runBacktest);
renderLog();
