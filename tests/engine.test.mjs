// Tests for the engine. Run:  node --test tests/engine.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  runTest, normalizeRule, describeRule, ruleOptions, checkClaim, resultFigures,
  canonicalJson, dayToIndex, indexToDay, CONDITIONS,
} from '../site/js/engine.js';

function dataset(closes, start = '2020-01-01') {
  return { coins: { TST: { name: 'Test coin', start, closes } } };
}

function flat(n, price = 100) {
  return new Array(n).fill(price);
}

// A repeatable wandering price, so tests don't depend on real data.
function wander(n, seed = 7) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const out = [100];
  for (let i = 1; i < n; i++) out.push(out[i - 1] * (1 + (next() - 0.48) * 0.08));
  return out;
}

test('days map to indexes and back', () => {
  const s = { start: '2020-02-27', closes: flat(10) };
  assert.equal(dayToIndex(s, '2020-03-01'), 3);
  assert.equal(indexToDay(s, 3), '2020-03-01');
});

test('a flat price never triggers a fall rule', () => {
  const r = runTest(dataset(flat(400)), { coin: 'TST', buy: { type: 'drop', percent: 10, days: 7 }, sell: { after_days: 5 } });
  assert.equal(r.ok, true);
  assert.equal(r.summary.trades, 0);
  assert.equal(r.verdict.code, 'never_bought');
  assert.equal(r.summary.rule_return_percent, 0);
  assert.equal(r.summary.hold_return_percent, -0.1);
});

test('one known trade gives the exact result, with and without a fee', () => {
  const closes = flat(400);
  closes[200] = 80;
  const rule = { coin: 'TST', buy: { type: 'drop', percent: 10, days: 1 }, sell: { after_days: 5 }, fee_percent: 0 };
  const free = runTest(dataset(closes), rule);
  assert.equal(free.summary.trades, 1);
  assert.equal(free.summary.rule_return_percent, 25);
  assert.equal(free.trades[0].buy_day, indexToDay({ start: '2020-01-01' }, 200));
  assert.equal(free.trades[0].days_held, 5);
  assert.equal(free.trades[0].ended_by, 'days were up');
  const paid = runTest(dataset(closes), { ...rule, fee_percent: 0.1 });
  assert.equal(paid.summary.rule_return_percent, 24.75);
  assert.equal(paid.summary.rule_1000_became, 1248);
});

test('a loss limit sells before the days are up', () => {
  const closes = flat(400);
  closes[200] = 80;
  closes[201] = 70;
  const r = runTest(dataset(closes), {
    coin: 'TST', buy: { type: 'drop', percent: 10, days: 1 }, sell: { after_days: 5, stop_loss: 10, take_profit: 50 }, fee_percent: 0,
  });
  assert.equal(r.trades[0].ended_by, 'loss limit');
  assert.equal(r.trades[0].result_percent, -12.5);
  assert.equal(r.trades[0].days_held, 1);
});

test('a gain target sells', () => {
  const closes = flat(400);
  closes[200] = 80;
  const r = runTest(dataset(closes), {
    coin: 'TST', buy: { type: 'drop', percent: 10, days: 1 }, sell: { take_profit: 20 }, fee_percent: 0,
  });
  assert.equal(r.trades[0].ended_by, 'gain target');
  assert.equal(r.trades[0].result_percent, 25);
});

test('it does not buy again on the day it sells', () => {
  // 2020-01-06 is a Monday. Buy on Mondays, sell after 7 days: a trade every two weeks.
  const closes = [];
  for (let i = 0; i < 400; i++) closes.push(100 + i);
  const r = runTest(dataset(closes, '2020-01-06'), {
    coin: 'TST', buy: { type: 'weekday', day: 1 }, sell: { after_days: 7 }, fee_percent: 0,
  });
  assert.equal(r.trades[0].buy_day, '2020-01-06');
  assert.equal(r.trades[0].sell_day, '2020-01-13');
  assert.equal(r.trades[1].buy_day, '2020-01-20');
});

test('prices before the first day are used to judge the first day', () => {
  const closes = [];
  for (let i = 0; i < 500; i++) closes.push(100 + i);
  const r = runTest(dataset(closes), {
    coin: 'TST', from: '2020-06-01', buy: { type: 'above_average', days: 50 }, sell: { when: { type: 'below_average', days: 50 } }, fee_percent: 0,
  });
  assert.equal(r.trades[0].buy_day, '2020-06-01');
  assert.equal(r.summary.still_holding_at_end, true);
});

test('the worst fall is measured from the highest point', () => {
  const closes = flat(400);
  for (let i = 100; i < 200; i++) closes[i] = 200;
  for (let i = 200; i < 300; i++) closes[i] = 100;
  for (let i = 300; i < 400; i++) closes[i] = 150;
  const r = runTest(dataset(closes), { coin: 'TST', buy: { type: 'weekday', day: 1 }, sell: { after_days: 1 }, fee_percent: 0 });
  assert.equal(r.summary.hold_worst_fall_percent, -50);
});

test('the yearly results multiply up to the total', () => {
  const r = runTest(dataset(wander(1500)), {
    coin: 'TST', buy: { type: 'drop', percent: 5, days: 5 }, sell: { after_days: 10, stop_loss: 12 },
  });
  assert.equal(r.ok, true);
  assert.ok(r.years.length >= 4);
  const total = r.years.reduce((a, y) => a * (1 + y.rule_percent / 100), 1);
  assert.ok(Math.abs((total - 1) * 100 - r.summary.rule_return_percent) < 0.2);
  const holdTotal = r.years.reduce((a, y) => a * (1 + y.hold_percent / 100), 1);
  assert.ok(Math.abs((holdTotal - 1) * 100 - r.summary.hold_return_percent) < 0.2);
});

test('the trades multiply up to the total', () => {
  const r = runTest(dataset(wander(1500, 11)), {
    coin: 'TST', buy: { type: 'rsi_below', period: 14, level: 35 }, sell: { when: { type: 'rsi_above', period: 14, level: 60 } },
  });
  assert.ok(r.summary.trades > 3);
  const total = r.trades.reduce((a, t) => a * (1 + t.result_percent / 100), 1);
  assert.ok(Math.abs((total - 1) * 100 - r.summary.rule_return_percent) < 0.5);
});

test('the same rule gives the same result every time', () => {
  const d = dataset(wander(2000, 3));
  const rule = { coin: 'TST', buy: { type: 'fast_above_slow', fast: 20, slow: 60 }, sell: { when: { type: 'fast_below_slow', fast: 20, slow: 60 } } };
  const a = runTest(d, rule);
  const b = runTest(d, rule);
  assert.equal(canonicalJson({ s: a.summary, c: a.checks, v: a.verdict }), canonicalJson({ s: b.summary, c: b.checks, v: b.verdict }));
});

test('every check reports a status and a sentence', () => {
  const r = runTest(dataset(wander(2500, 5)), {
    coin: 'TST', buy: { type: 'drop', percent: 6, days: 5 }, sell: { after_days: 8 },
  });
  const ids = r.checks.map((c) => c.id);
  for (const id of ['enough_trades', 'against_holding', 'worst_fall', 'both_halves', 'without_best_trade', 'higher_costs', 'nearby_rules', 'against_random_days']) {
    assert.ok(ids.includes(id), `missing ${id}`);
  }
  for (const c of r.checks) {
    assert.ok(['ok', 'weak', 'fail', 'note'].includes(c.status));
    assert.ok(c.text.length > 10);
  }
  const luck = r.checks.find((c) => c.id === 'against_random_days');
  assert.ok(luck.random_tries_at_least_as_good_percent >= 0 && luck.random_tries_at_least_as_good_percent <= 100);
});

test('every condition type runs and can be said in words', () => {
  const d = dataset(wander(1200, 9));
  for (const type of Object.keys(CONDITIONS)) {
    const r = runTest(d, { coin: 'TST', buy: { type }, sell: { after_days: 5 } });
    assert.equal(r.ok, true, type);
    assert.ok(r.rule_in_words.startsWith('Buy Test coin when '), type);
    const s = runTest(d, { coin: 'TST', buy: { type: 'weekday', day: 2 }, sell: { when: { type }, after_days: 30 } });
    assert.equal(s.ok, true, `sell ${type}`);
  }
});

test('a rule is said in plain words', () => {
  const d = dataset(flat(400));
  const n = normalizeRule({ coin: 'tst', buy: { type: 'drop', percent: 10, days: 7 }, sell: { after_days: 14, stop_loss: 15 } }, d);
  assert.equal(n.ok, true);
  assert.equal(describeRule(n.rule, d), 'Buy Test coin when it has fallen 10% or more over 7 days. Sell after 14 days or at a loss of 15%, whichever comes first.');
});

test('bad rules are refused with a reason and nothing runs', () => {
  const d = dataset(flat(400));
  const cases = [
    [{ coin: 'NOPE', buy: { type: 'drop' }, sell: { after_days: 5 } }, /no prices/],
    [{ coin: 'TST', buy: { type: 'moon' }, sell: { after_days: 5 } }, /can't test/],
    [{ coin: 'TST', buy: { type: 'drop' } }, /way out/],
    [{ coin: 'TST', buy: { type: 'drop', percent: 500 }, sell: { after_days: 5 } }, /between 0.5 and 95/],
    [{ coin: 'TST', buy: { type: 'drop', days: 2.5 }, sell: { after_days: 5 } }, /whole number/],
    [{ coin: 'TST', buy: { type: 'fast_above_slow', fast: 50, slow: 20 }, sell: { after_days: 5 } }, /fewer days/],
    [{ coin: 'TST', from: '2020-12-01', buy: { type: 'drop' }, sell: { after_days: 5 } }, /at least 180 days/],
    [{ coin: 'TST', from: 'last spring', buy: { type: 'drop' }, sell: { after_days: 5 } }, /Dates must look like/],
    [{ coin: 'TST', buy: { type: 'drop' }, sell: { after_days: 5 }, fee_percent: 9 }, /between 0 and 2/],
    [null, /A rule is needed/],
  ];
  for (const [rule, pattern] of cases) {
    const r = runTest(d, rule);
    assert.equal(r.ok, false);
    assert.match(r.reason, pattern);
  }
});

test('a year works as a start and as an end', () => {
  const d = dataset(wander(1500), '2019-03-01');
  const r = runTest(d, { coin: 'TST', from: 2020, to: '2021', buy: { type: 'drop', percent: 5, days: 5 }, sell: { after_days: 5 } });
  assert.equal(r.period.from, '2020-01-01');
  assert.equal(r.period.to, '2021-12-31');
  const early = runTest(d, { coin: 'TST', from: 2015, buy: { type: 'drop', percent: 5, days: 5 }, sell: { after_days: 5 } });
  assert.equal(early.period.from, '2019-03-01');
  assert.match(early.notes[0], /start on 2019-03-01/);
});

test('a quoted figure is checked against a fresh run', () => {
  const d = dataset(wander(1500, 21));
  const rule = { coin: 'TST', buy: { type: 'drop', percent: 5, days: 5 }, sell: { after_days: 10 } };
  const figures = resultFigures(runTest(d, rule));
  const good = checkClaim(d, rule, { rule_return_percent: figures.rule_return_percent, trades: figures.trades });
  assert.equal(good.ok, true);
  assert.equal(good.matches, true);
  const bad = checkClaim(d, rule, { rule_return_percent: figures.rule_return_percent + 40 });
  assert.equal(bad.matches, false);
  assert.equal(bad.compared[0].desk, figures.rule_return_percent);
  assert.equal(checkClaim(d, rule, { sharpe: 2 }).ok, false);
  assert.equal(checkClaim(d, rule, {}).ok, false);
});

test('the options list every condition and its limits', () => {
  const o = ruleOptions(dataset(flat(400)));
  assert.equal(o.conditions.length, Object.keys(CONDITIONS).length);
  assert.equal(o.coins[0].code, 'TST');
  assert.equal(o.coins[0].prices_to, '2021-02-03');
  assert.equal(runTest(dataset(wander(4000)), { ...o.example_rule, coin: 'TST', from: undefined }).ok, true);
});
