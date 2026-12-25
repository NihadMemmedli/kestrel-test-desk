// The reads this site shares with other agent sites, through its action
// bridge. They run in a hidden frame on this site's origin, which has no
// page, with the same engine and price file as the page. Every one only
// reads: it returns what any visitor could get by testing the rule on the
// public page, so any site may call them.

import { App } from '../js/page.js';
import { CONDITIONS, PARAM_LIMITS } from '../js/engine.js';

const page = App.page;
const EVERY_SITE = ['*'];

function numberSchemas() {
  const out = {};
  for (const [name, limit] of Object.entries(PARAM_LIMITS)) {
    out[name] = { type: limit.integer ? 'integer' : 'number', minimum: limit.min, maximum: limit.max, description: limit.label };
  }
  return out;
}

function conditionSchema(what) {
  return {
    type: 'object',
    description: `${what} The type and only the numbers that type uses.`,
    properties: {
      type: { type: 'string', enum: Object.keys(CONDITIONS), description: 'The condition type.' },
      ...numberSchemas(),
    },
    required: ['type'],
    additionalProperties: false,
  };
}

function ruleSchema() {
  const coins = page.isReady() ? Object.keys(page.dataset().coins) : null;
  return {
    type: 'object',
    properties: {
      coin: { type: 'string', ...(coins ? { enum: coins } : { maxLength: 12 }), description: 'The coin code, from website_get_rule_options.' },
      from: { type: 'string', maxLength: 10, description: 'First day, as YYYY or YYYY-MM-DD. Leave out for the coin\'s usual start.' },
      to: { type: 'string', maxLength: 10, description: 'Last day, same form. Leave out for the last price.' },
      buy: conditionSchema('Buy when true.'),
      sell: {
        type: 'object',
        description: 'Ways to sell. At least one. The first to happen sells.',
        properties: {
          after_days: { type: 'integer', minimum: 1, maximum: 1000, description: 'Sell after this many days.' },
          take_profit: { type: 'number', minimum: 0.5, maximum: 1000, description: 'Sell at this percent gain.' },
          stop_loss: { type: 'number', minimum: 0.5, maximum: 95, description: 'Sell at this percent loss.' },
          when: conditionSchema('Sell when true.'),
        },
        additionalProperties: false,
      },
      fee_percent: { type: 'number', minimum: 0, maximum: 2, description: 'Percent cost of each buy and sell. Leave out for 0.1.' },
    },
    required: ['coin', 'buy', 'sell'],
    additionalProperties: false,
  };
}

const NO_ARGUMENTS = { type: 'object', properties: {}, additionalProperties: false };

const CLAIM_FIGURES = {
  trades: 'Number of trades.',
  winning_trades: 'Trades that ended with a gain.',
  rule_return_percent: 'Percent the rule made over the period.',
  hold_return_percent: 'Percent that buying once and holding made.',
  rule_worst_fall_percent: 'The rule\'s largest fall from a high, in percent, negative.',
  hold_worst_fall_percent: 'The same for holding.',
};

export async function registerActions(actions) {
  await page.ready();

  actions.register({
    name: 'get_rule_options',
    effect: 'read',
    availability: 'bridge',
    callerOrigins: EVERY_SITE,
    description: 'Returns what this desk can test: the coins with the dates their prices cover, every condition type with its numbers and limits, the ways to sell, the fee, and what the desk can\'t test. Changes nothing. Call it before writing a rule, in each turn that needs it. If the idea needs something that is not listed, say so plainly instead of testing a different rule.',
    inputSchema: NO_ARGUMENTS,
    execute: () => page.getOptions(),
  });

  // Same name and input as the page's own action. Here there is no page to
  // show the result on, so it only returns it.
  actions.register({
    name: 'test_rule',
    effect: 'read',
    availability: 'bridge',
    callerOrigins: EVERY_SITE,
    description: 'Tests one rule on the desk\'s daily prices and returns the verdict, the checks, the figures and a link that opens the same test on the desk\'s own page. Changes nothing. Call it after website_get_rule_options in an earlier reply of the same turn. A result with ok false tested nothing and says what to fix. Quote only figures from the result. It describes the past: never call a rule safe or profitable.',
    inputSchema: ruleSchema(),
    execute: (args) => page.testRule(args),
  });

  actions.register({
    name: 'check_claim',
    effect: 'read',
    availability: 'bridge',
    callerOrigins: EVERY_SITE,
    description: 'Compares figures someone quotes for a rule with the desk\'s own result for the rule last tested with website_test_rule, figure by figure. Changes nothing. First test the rule with website_test_rule in an earlier reply of the same turn, then call this with only the figures that were claimed.',
    inputSchema: {
      type: 'object',
      properties: {
        claimed: {
          type: 'object',
          description: 'The quoted figures. At least one.',
          properties: Object.fromEntries(Object.entries(CLAIM_FIGURES).map(([name, description]) => [name, { type: 'number', description }])),
          additionalProperties: false,
        },
      },
      required: ['claimed'],
      additionalProperties: false,
    },
    execute: (args) => page.checkClaimOnPage(args.claimed),
  });
}
