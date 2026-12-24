// Tests for the assistant's actions: each one is registered the way the
// runtime expects and calls the same page operation as the page itself.
// Run:  node --test tests/actions.test.mjs
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { page } from '../site/js/page.js';
import { lastDay } from '../site/js/engine.js';
import { registerActions } from '../site/site-actions.js';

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

// The schema keywords the runtime accepts (site_actions.md, "Register actions").
const KEYWORDS = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'minimum', 'maximum',
  'minLength', 'maxLength', 'minItems', 'maxItems', 'format', 'title', 'description', 'default']);

function checkSchema(schema, where, depth = 1) {
  assert.ok(depth <= 8, `${where}: deeper than 8`);
  for (const key of Object.keys(schema)) {
    assert.ok(KEYWORDS.has(key) || key.startsWith('x-'), `${where}: keyword "${key}" is not accepted`);
  }
  if ('additionalProperties' in schema) assert.equal(schema.additionalProperties, false, `${where}: additionalProperties`);
  if (schema.type === 'object') {
    assert.equal(schema.additionalProperties, false, `${where}: an object must refuse extra keys`);
    for (const [name, child] of Object.entries(schema.properties || {})) {
      assert.equal(typeof child.description, 'string', `${where}.${name}: needs a description`);
      checkSchema(child, `${where}.${name}`, depth + 1);
    }
    for (const name of schema.required || []) assert.ok(name in (schema.properties || {}), `${where}: required "${name}" is not a property`);
  }
  if (schema.items) checkSchema(schema.items, `${where}[]`, depth + 1);
}

const registered = new Map();
const registry = {
  register(definition) {
    assert.ok(!registered.has(definition.name), `"${definition.name}" registered twice`);
    registered.set(definition.name, definition);
  },
};

function call(name, args = {}) {
  return registered.get(name).execute(args, {});
}

function snapshot() {
  return JSON.stringify(page.getState());
}

before(async () => {
  page.useDataset(freshDataset());
  await registerActions(registry);
});

beforeEach(() => {
  page.useDataset(freshDataset());
});

test('six actions are registered with valid names, effects and schemas', () => {
  assert.deepEqual([...registered.keys()].sort(), [
    'check_claim', 'get_desk_state', 'get_rule_options', 'keep_result', 'remove_all_kept_results', 'test_rule',
  ]);
  for (const [name, def] of registered) {
    assert.match(name, /^[A-Za-z][A-Za-z0-9_-]{0,79}$/);
    assert.ok(['read', 'write', 'irreversible'].includes(def.effect), `${name}: effect`);
    assert.equal(def.availability, undefined, `${name}: stays local-only`);
    assert.ok(def.description.length > 60 && def.description.length < 700, `${name}: description length ${def.description.length}`);
    assert.equal(def.inputSchema.type, 'object');
    const { description, ...schema } = def.inputSchema;
    checkSchema(schema, name);
    assert.equal(typeof def.execute, 'function');
  }
  const effects = Object.fromEntries([...registered].map(([n, d]) => [n, d.effect]));
  assert.deepEqual(effects, {
    get_rule_options: 'read', get_desk_state: 'read', check_claim: 'read',
    test_rule: 'write', keep_result: 'write', remove_all_kept_results: 'irreversible',
  });
});

test('the tool definitions stay small enough to send with every model call', () => {
  const sent = [...registered.values()].map((d) => JSON.stringify({ name: `website_${d.name}`, description: d.description, parameters: d.inputSchema }));
  const total = sent.reduce((sum, s) => sum + s.length, 0);
  // The organisers' own test allows 16,000 characters for the system prompt
  // and the tool definitions of one model call together.
  assert.ok(total < 7000, `tool definitions are ${total} characters`);
});

test('the coin can only be one the desk has prices for', () => {
  assert.deepEqual(registered.get('test_rule').inputSchema.properties.coin.enum, ['TST']);
});

test('every action returns plain data under 64 KB and never undefined', async () => {
  page.testRule(DIP);
  page.keepResult();
  const version = page.getState().kept_version;
  const calls = [
    ['get_rule_options', {}], ['get_desk_state', {}], ['test_rule', HIGH],
    ['check_claim', { claimed: { trades: 3 } }], ['keep_result', {}],
    ['remove_all_kept_results', { expectedVersion: version + 1 }],
  ];
  for (const [name, args] of calls) {
    const out = await call(name, args);
    assert.notEqual(out, undefined, name);
    const text = JSON.stringify(out);
    assert.deepEqual(JSON.parse(text), out, `${name}: plain JSON`);
    assert.ok(text.length < 64 * 1024, `${name}: ${text.length} characters`);
    assert.equal(out.ok, true, `${name}: ${out.reason || ''}`);
  }
});

test('the reads leave the page as it was', async () => {
  page.testRule(DIP);
  page.keepResult();
  const before = snapshot();
  await call('get_rule_options');
  await call('get_desk_state');
  await call('check_claim', { claimed: { rule_return_percent: 12 } });
  assert.equal(snapshot(), before);
});

test('test_rule shows the result on the page and matches the page\'s own test', async () => {
  const fromAction = await call('test_rule', HIGH);
  assert.equal(page.getState().last_result.rule.buy.type, 'new_high');
  assert.equal(page.getState().rules_tested_this_visit, 1);
  page.useDataset(freshDataset());
  const fromPage = page.testRule(HIGH);
  assert.deepEqual(fromAction.figures_to_quote, fromPage.figures_to_quote);
  assert.deepEqual(fromAction.verdict, fromPage.verdict);
});

test('refusals come back as ok false with a reason and change nothing', async () => {
  page.testRule(DIP);
  const before = snapshot();
  const bad = { coin: 'TST', buy: { type: 'above_average', days: 9999 }, sell: { after_days: 10 } };
  const refused = await call('test_rule', bad);
  assert.equal(refused.ok, false);
  assert.ok(refused.reason.length > 10);
  assert.equal(snapshot(), before);
  const claimed = await call('check_claim', { claimed: { trades: page.getState().last_result.summary.trades } });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.matches, true, 'the claim is checked against the rule on the page');
  assert.equal(snapshot(), before);
  const noWayOut = await call('test_rule', { coin: 'TST', buy: DIP.buy, sell: {} });
  assert.equal(noWayOut.ok, false);
  const claim = await call('check_claim', { claimed: {} });
  assert.equal(claim.ok, false);
  assert.equal(snapshot(), before);
  page.useDataset(freshDataset());
  const nothingToCompare = await call('check_claim', { claimed: { trades: 1 } });
  assert.equal(nothingToCompare.ok, false);
  assert.match(nothingToCompare.reason, /Test the rule first/);
});

test('keep_result needs a result and refuses a repeat', async () => {
  assert.equal((await call('keep_result')).ok, false);
  page.testRule(DIP);
  assert.equal((await call('keep_result')).ok, true);
  const before = snapshot();
  assert.equal((await call('keep_result')).ok, false);
  assert.equal(snapshot(), before);
});

test('remove_all_kept_results refuses a stale version, older or newer, and removes with the right one', async () => {
  assert.equal((await call('remove_all_kept_results', { expectedVersion: 0 })).ok, false, 'nothing kept');
  page.testRule(DIP);
  page.keepResult();
  page.testRule(HIGH);
  page.keepResult();
  const version = (await call('get_desk_state')).kept_version;
  const before = snapshot();
  for (const stale of [version - 1, version + 1]) {
    const out = await call('remove_all_kept_results', { expectedVersion: stale });
    assert.equal(out.ok, false);
    assert.equal(snapshot(), before);
  }
  const done = await call('remove_all_kept_results', { expectedVersion: version });
  assert.equal(done.ok, true);
  assert.equal(done.removed, 2);
  assert.deepEqual(page.getState().kept_results, []);
});
