// What the assistant may do on this page. Every action calls the same page
// operation as the page's own form and buttons (js/page.js), so one set of
// rules decides what is accepted. Refusals come back as {ok: false, reason}.

import { App } from './js/page.js';
import { CONDITIONS, PARAM_LIMITS } from './js/engine.js';

const page = App.page;

// The numbers a condition can carry, with the engine's own limits.
function numberSchemas() {
  const out = {};
  for (const [name, limit] of Object.entries(PARAM_LIMITS)) {
    out[name] = {
      type: limit.integer ? 'integer' : 'number',
      minimum: limit.min,
      maximum: limit.max,
      description: limit.label,
    };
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

// The rule, as every rule action takes it. Coin codes come from the price
// file when it has loaded, so the model can't invent a coin.
function ruleProperties() {
  const coins = page.isReady() ? Object.keys(page.dataset().coins) : null;
  return {
    coin: {
      type: 'string',
      ...(coins ? { enum: coins } : { maxLength: 12 }),
      description: 'The coin code, from website_get_rule_options.',
    },
    from: {
      type: 'string',
      maxLength: 10,
      description: 'First day, as YYYY or YYYY-MM-DD. Leave out for the coin\'s usual start.',
    },
    to: {
      type: 'string',
      maxLength: 10,
      description: 'Last day, same form. Leave out for the last price.',
    },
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
    fee_percent: {
      type: 'number',
      minimum: 0,
      maximum: 2,
      description: 'Percent cost of each buy and sell. Leave out for 0.1.',
    },
  };
}

function ruleSchema() {
  return {
    type: 'object',
    properties: ruleProperties(),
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
  // The price history gives the coin list for the schemas. Without it the
  // actions still register, and each call reports that prices did not load.
  await page.ready();

  actions.register({
    name: 'get_rule_options',
    effect: 'read',
    description: 'Returns what this desk can test: the coins with the dates their prices cover, every condition type with its numbers and limits, the ways to sell, the fee, and what the desk can\'t test. Changes nothing. Call it before writing a rule from the visitor\'s words, in each turn that needs it. If the idea needs something that is not listed, say so plainly instead of testing a different rule.',
    inputSchema: NO_ARGUMENTS,
    execute: () => page.getOptions(),
  });

  actions.register({
    name: 'get_desk_state',
    effect: 'read',
    description: 'Returns what the page shows now: the rule in the form, the latest result with its verdict, checks and figures, how many different rules the visitor tested in this visit, the kept results with kept_version, today\'s date and the last day of prices. Changes nothing. Call it when the visitor asks about what is on the page, and again in each turn that needs it.',
    inputSchema: NO_ARGUMENTS,
    execute: () => page.getState(),
  });

  actions.register({
    name: 'test_rule',
    effect: 'write',
    description: 'Tests one rule on the desk\'s daily prices, shows the result on the page in place of the last one, and returns the verdict, the checks and the figures. Call it only when the visitor asks to test a rule, after website_get_rule_options in an earlier reply of the same turn. A result with ok false tested nothing and says what to fix. Quote only figures from the result. It describes the past: never call a rule safe or profitable, and never tell the visitor to trade it.',
    inputSchema: ruleSchema(),
    execute: (args) => page.testRule(args),
  });

  actions.register({
    name: 'check_claim',
    effect: 'read',
    description: 'Compares figures someone quotes for a rule with the result now on the page, figure by figure, and returns the desk\'s own figures and verdict. Changes nothing. When the visitor brings a claimed result, such as "this rule made 300%", first test that rule with website_test_rule in an earlier reply of the same turn, then call this with only the figures that were claimed.',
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

  actions.register({
    name: 'keep_result',
    effect: 'write',
    description: 'Keeps the result now on the page in this browser\'s list of kept results, where the visitor can open or remove it. Call it only when the visitor asks to keep or save the result. Returns the new count and kept_version.',
    inputSchema: NO_ARGUMENTS,
    execute: () => page.keepResult(),
  });

  actions.register({
    name: 'remove_all_kept_results',
    effect: 'irreversible',
    description: 'Removes every kept result from this browser. It can\'t be undone, and the visitor confirms it in a dialog first. Call it only when the visitor asks to remove all kept results. In the same turn, call website_get_desk_state in an earlier reply and pass its kept_version as expectedVersion.',
    inputSchema: {
      type: 'object',
      properties: {
        expectedVersion: {
          type: 'integer',
          minimum: 0,
          description: 'kept_version from website_get_desk_state, read in this turn.',
        },
      },
      required: ['expectedVersion'],
      additionalProperties: false,
    },
    execute: (args) => page.removeAllKept(args.expectedVersion),
  });
}
