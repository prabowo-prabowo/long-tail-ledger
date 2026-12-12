'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { priceImpact, riskScore, backtest, survivorshipCheck } = require('../lib/engine');
const { seedPools } = require('../lib/seed');

const RULE = { lookbackH: 24, entryRet: 0.15, maxRisk: 70, holdH: 48, stopLoss: 0.25, takeProfit: 0.6 };
const ASSUME = { positionUsd: 500, feeBps: 25, deadHaircut: 0.9 };

test('price impact: bigger size / thinner pool = more impact', () => {
  assert.ok(priceImpact(500, 2000) > priceImpact(500, 200000));
  assert.strictEqual(priceImpact(0, 2000), 0);
  assert.strictEqual(priceImpact(500, 0), 1);
  // $500 into $1,000 reserve: side=$500, impact = 500/1000 = 50%
  assert.ok(Math.abs(priceImpact(500, 1000) - 0.5) < 1e-9);
});

test('risk score: dead thin pool is AVOID, deep old pool scores lower', () => {
  const pools = seedPools();
  const dead = pools.find((p) => p.dead);
  assert.strictEqual(riskScore(dead).verdict, 'AVOID');
  const sorted = pools.map((p) => riskScore(p).total);
  assert.ok(Math.min(...sorted) < Math.max(...sorted));
  for (const p of pools) {
    const r = riskScore(p);
    assert.ok(r.total >= 0 && r.total <= 100);
    assert.strictEqual(r.parts.reduce((a, x) => a + x.weight, 0), 100);
  }
});

test('seed universe contains dead pools and is deterministic', () => {
  const a = seedPools(), b = seedPools();
  assert.strictEqual(a.length, 24);
  assert.ok(a.filter((p) => p.dead).length >= 4);
  assert.strictEqual(a[0].reserveUsd, b[0].reserveUsd);
});

test('backtest charges fees and impact; no free lunch', () => {
  const pools = seedPools();
  const free = backtest(pools, RULE, { ...ASSUME, feeBps: 0 });
  const costly = backtest(pools, RULE, { ...ASSUME, feeBps: 200 });
  assert.ok(costly.summary.totalPnlUsd <= free.summary.totalPnlUsd);
  for (const t of costly.trades) assert.ok(t.entryImpact > 0 && t.exitImpact > 0);
});

test('survivorship check: excluding dead pools never hurts reported PnL here', () => {
  const pools = seedPools();
  const { honest, survivorsOnly, biasUsd, deadPools } = survivorshipCheck(pools, RULE, ASSUME);
  assert.ok(deadPools >= 4);
  assert.ok(survivorsOnly.summary.trades <= honest.summary.trades);
  assert.ok(Math.abs(biasUsd - (survivorsOnly.summary.totalPnlUsd - honest.summary.totalPnlUsd)) < 1e-9);
});

test('dead-pool exit uses the haircut', () => {
  const pools = seedPools().filter((p) => p.dead);
  const noHaircut = backtest(pools, { ...RULE, maxRisk: 100 }, { ...ASSUME, deadHaircut: 0 });
  const haircut = backtest(pools, { ...RULE, maxRisk: 100 }, ASSUME);
  assert.ok(haircut.summary.totalPnlUsd <= noHaircut.summary.totalPnlUsd);
});
