// Tests for the page's operations: the methods the form, the buttons and the
// assistant all call. Run:  node --test tests/page.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { page } from '../site/js/page.js';
import { lastDay } from '../site/js/engine.js';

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

function freshDataset() {
  const coins = { TST: { name: 'Test coin', start: '2018-01-01', default_from: '2019-01-01', closes: wander(2400) } };
  return { coins, last_day: lastDay(coins.TST), sha256: 'test-fingerprint' };
}

const DIP = { coin: 'TST', buy: { type: 'drop', percent: 5, days: 5 }, sell: { after_days: 10 } };
const HIGH = { coin: 'TST', buy: { type: 'new_high', days: 20 }, sell: { after_days: 15, stop_loss: 10 } };

// A snapshot of everything an operation could change.
function snapshot() {
  return JSON.stringify(page.getState());
}

beforeEach(() => {
  page.useDataset(freshDataset());
});

test('the state reader returns plain data with today and the last price day in both forms', () => {
  const state = page.getState();
  assert.equal(state.ok, true);
  assert.equal(state.rule_in_form, null);
  assert.equal(state.last_result, null);
  assert.equal(state.rules_tested_this_visit, 0);
  assert.deepEqual(state.kept_results, []);
  assert.match(state.today.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(state.today.shown, /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), \d{1,2} [A-Z][a-z]{2} \d{4}$/);
  assert.equal(state.prices_to.date, freshDataset().last_day);
  // A copy, not the live objects.
  state.kept_results.push('x');
  assert.deepEqual(page.getState().kept_results, []);
});

test('setting a rule fills the form and tests nothing', () => {
  const out = page.setRule(DIP);
  assert.equal(out.ok, true);
  assert.match(out.rule_in_words, /^Buy Test coin when it has fallen 5% or more over 5 days\. Sell after 10 days\.$/);
  const state = page.getState();
  assert.equal(state.rule_in_form.coin, 'TST');
  assert.equal(state.last_result, null);
  assert.equal(state.rules_tested_this_visit, 0);
});

test('a refused rule changes nothing', () => {
  page.testRule(DIP);
  const before = snapshot();
  for (const bad of [
    { coin: 'NOPE', buy: DIP.buy, sell: DIP.sell },
    { coin: 'TST', buy: { type: 'drop', percent: -5, days: 5 }, sell: DIP.sell },
    { coin: 'TST', buy: { type: 'made_up' }, sell: DIP.sell },
    { coin: 'TST', buy: DIP.buy, sell: {} },
    'buy low, sell high',
  ]) {
    for (const call of [page.setRule, page.testRule, page.testQuietly]) {
      const out = call(bad);
      assert.equal(out.ok, false);
      assert.equal(typeof out.reason, 'string');
      assert.ok(out.reason.length > 10);
      assert.equal(snapshot(), before);
    }
  }
});

test('testing a rule shows it, counts it once and returns figures the page shows', () => {
  const out = page.testRule(DIP);
  assert.equal(out.ok, true);
  assert.equal(out.figures_to_quote.trades, out.summary.trades);
  assert.match(out.as_the_page_shows.rule_1000_became, /^\$[\d,]+$/);
  assert.match(out.as_the_page_shows.hold_return, /^([+\u2212][\d,.]+%|0%)$/);
  assert.equal(out.tested_on.price_file_sha256, 'test-fingerprint');
  assert.ok(out.link.includes('#rule='));
  assert.equal(out.trades, undefined, 'the trade list stays on the page');
  assert.equal(out.curve, undefined, 'the day-by-day curve stays on the page');
  assert.ok(JSON.stringify(out).length < 64 * 1024);

  page.testRule(DIP);
  assert.equal(page.getState().rules_tested_this_visit, 1, 'the same rule twice is one try');
  page.testRule(HIGH);
  assert.equal(page.getState().rules_tested_this_visit, 2);
  assert.equal(page.getState().last_result.rule.buy.type, 'new_high');
});

test('the opening example is shown but not counted as a try', () => {
  page.testRule(DIP, { example: true });
  assert.equal(page.lastResultIsExample(), true);
  assert.equal(page.getState().rules_tested_this_visit, 0);
  page.testRule(DIP);
  assert.equal(page.lastResultIsExample(), false);
  assert.equal(page.getState().rules_tested_this_visit, 1);
});

test('a quiet test and a claim check leave the page as it was', () => {
  page.testRule(DIP);
  const before = snapshot();
  const quiet = page.testQuietly(HIGH);
  assert.equal(quiet.ok, true);
  assert.equal(snapshot(), before);

  const claim = page.checkClaim(HIGH, { trades: quiet.summary.trades, rule_return_percent: quiet.summary.rule_return_percent });
  assert.equal(claim.ok, true);
  assert.equal(claim.matches, true);
  assert.equal(snapshot(), before);
  const wrong = page.checkClaim(HIGH, { rule_return_percent: quiet.summary.rule_return_percent + 50 });
  assert.equal(wrong.ok, true);
  assert.equal(wrong.matches, false);
  assert.equal(snapshot(), before);
  const unknown = page.checkClaim(HIGH, { sharpe: 2 });
  assert.equal(unknown.ok, false);
  assert.equal(snapshot(), before);
});

test('a quiet test gives the same figures as a shown test', () => {
  const quiet = page.testQuietly(HIGH);
  const shown = page.testRule(HIGH);
  assert.deepEqual(quiet.figures_to_quote, shown.figures_to_quote);
  assert.deepEqual(quiet.checks, shown.checks);
});

test('keeping needs a result, refuses a repeat and raises the version', () => {
  assert.equal(page.keepResult().ok, false);
  page.testRule(DIP);
  const first = page.keepResult();
  assert.equal(first.ok, true);
  assert.equal(first.kept, 1);
  assert.equal(first.kept_version, 1);
  const before = snapshot();
  const again = page.keepResult();
  assert.equal(again.ok, false);
  assert.equal(snapshot(), before);
  page.testRule(HIGH);
  assert.equal(page.keepResult().kept_version, 2);
  assert.equal(page.getState().kept_results.length, 2);
});

test('removing one kept result refuses an unknown one', () => {
  page.testRule(DIP);
  page.keepResult();
  const before = snapshot();
  assert.equal(page.removeKept('not there').ok, false);
  assert.equal(snapshot(), before);
  const id = page.kept()[0].id;
  const out = page.removeKept(id);
  assert.equal(out.ok, true);
  assert.equal(out.kept, 0);
});

test('removing all kept results checks first and refuses a stale version', () => {
  assert.equal(page.checkRemoveAllKept().ok, false, 'nothing to remove');
  assert.equal(page.removeAllKept().ok, false);

  page.testRule(DIP);
  page.keepResult();
  page.testRule(HIGH);
  page.keepResult();
  const version = page.getState().kept_version;

  const check = page.checkRemoveAllKept(version);
  assert.equal(check.ok, true);
  assert.equal(check.would_remove, 2);
  assert.equal(page.getState().kept_results.length, 2, 'the check removes nothing');

  const before = snapshot();
  for (const stale of [version - 1, version + 1]) {
    const out = page.removeAllKept(stale);
    assert.equal(out.ok, false);
    assert.equal(snapshot(), before);
  }
  const done = page.removeAllKept(version);
  assert.equal(done.ok, true);
  assert.equal(done.removed, 2);
  assert.deepEqual(page.getState().kept_results, []);
  assert.equal(page.getState().kept_version, version + 1);
});

test('the list of kept results is bounded', () => {
  let kept = 0;
  for (let days = 3; days < 40 && kept < 25; days++) {
    const out = page.testRule({ coin: 'TST', buy: { type: 'drop', percent: 5, days }, sell: { after_days: 10 } });
    assert.equal(out.ok, true);
    const k = page.keepResult();
    if (!k.ok) {
      assert.match(k.reason, /holds 20 results/);
      break;
    }
    kept++;
  }
  assert.equal(kept, 20);
});

test('listeners hear each change once', () => {
  const heard = [];
  const stop = page.subscribe((what) => heard.push(what));
  page.setRule(DIP);
  page.testRule(DIP);
  page.keepResult();
  page.testQuietly(HIGH);
  page.checkClaim(HIGH, { trades: 1 });
  stop();
  page.testRule(HIGH);
  assert.deepEqual(heard, ['rule', 'result', 'kept']);
});
