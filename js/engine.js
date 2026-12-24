// Kestrel Test Desk engine.
// Tests a plain trading rule on daily closing prices. Pure functions: no page,
// no network, no clock, no randomness that is not seeded from the rule itself.
// The same rule on the same price file always gives the same numbers.

export const ENGINE_VERSION = 'kestrel-desk/1';

const DAY_MS = 86400000;
const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const RANDOM_RUNS = 400;
const MIN_WINDOW_DAYS = 180;

// Every number a rule may carry, with the range the desk accepts.
export const PARAM_LIMITS = {
  percent: { min: 0.5, max: 95, integer: false, label: 'percent' },
  days: { min: 1, max: 400, integer: true, label: 'days' },
  fast: { min: 2, max: 200, integer: true, label: 'days in the fast average' },
  slow: { min: 3, max: 400, integer: true, label: 'days in the slow average' },
  period: { min: 2, max: 50, integer: true, label: 'days in the RSI' },
  level: { min: 1, max: 99, integer: false, label: 'RSI level' },
  day: { min: 1, max: 7, integer: true, label: 'day of the week (1 is Monday)' },
};

// The conditions a rule can use, for buying and for selling.
export const CONDITIONS = {
  drop: {
    params: ['percent', 'days'],
    defaults: { percent: 10, days: 7 },
    words: (p) => `it has fallen ${p.percent}% or more over ${dayCount(p.days)}`,
    meaning: 'The price is at least this many percent lower than it was this many days ago.',
  },
  rise: {
    params: ['percent', 'days'],
    defaults: { percent: 10, days: 7 },
    words: (p) => `it has risen ${p.percent}% or more over ${dayCount(p.days)}`,
    meaning: 'The price is at least this many percent higher than it was this many days ago.',
  },
  above_average: {
    params: ['days'],
    defaults: { days: 200 },
    words: (p) => `its price is above its ${p.days}-day average`,
    meaning: 'The price is above the average of its last closes over this many days.',
  },
  below_average: {
    params: ['days'],
    defaults: { days: 200 },
    words: (p) => `its price is below its ${p.days}-day average`,
    meaning: 'The price is below the average of its last closes over this many days.',
  },
  fast_above_slow: {
    params: ['fast', 'slow'],
    defaults: { fast: 50, slow: 200 },
    words: (p) => `its ${p.fast}-day average is above its ${p.slow}-day average`,
    meaning: 'The short average is above the long average. Often called a golden cross.',
  },
  fast_below_slow: {
    params: ['fast', 'slow'],
    defaults: { fast: 50, slow: 200 },
    words: (p) => `its ${p.fast}-day average is below its ${p.slow}-day average`,
    meaning: 'The short average is below the long average. Often called a death cross.',
  },
  rsi_below: {
    params: ['period', 'level'],
    defaults: { period: 14, level: 30 },
    words: (p) => `its ${p.period}-day RSI is below ${p.level}`,
    meaning: 'RSI is a 0 to 100 measure of recent gains against recent losses. Low means it fell a lot lately.',
  },
  rsi_above: {
    params: ['period', 'level'],
    defaults: { period: 14, level: 70 },
    words: (p) => `its ${p.period}-day RSI is above ${p.level}`,
    meaning: 'RSI is a 0 to 100 measure of recent gains against recent losses. High means it rose a lot lately.',
  },
  new_high: {
    params: ['days'],
    defaults: { days: 50 },
    words: (p) => `it closes at its highest price in ${dayCount(p.days)}`,
    meaning: 'Today\'s close is higher than every close of this many days before it.',
  },
  new_low: {
    params: ['days'],
    defaults: { days: 50 },
    words: (p) => `it closes at its lowest price in ${dayCount(p.days)}`,
    meaning: 'Today\'s close is lower than every close of this many days before it.',
  },
  weekday: {
    params: ['day'],
    defaults: { day: 1 },
    words: (p) => `it is a ${WEEKDAY_NAMES[p.day - 1]}`,
    meaning: 'The day of the week, by UTC date. 1 is Monday and 7 is Sunday.',
  },
};

function dayCount(n) {
  return n === 1 ? '1 day' : `${n} days`;
}

const SAY_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// How a day and a percent are written inside a sentence. The exact figures
// stay in the result's own fields.
function sayDay(day) {
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${SAY_MONTHS[m - 1]} ${y}`;
}

function sayPercent(value) {
  const abs = Math.abs(value);
  return abs < 10 ? String(Math.round(abs * 10) / 10) : Math.round(abs).toLocaleString('en-US');
}

function round(x, digits = 2) {
  const m = 10 ** digits;
  const r = Math.round((x + Number.EPSILON) * m) / m;
  return Object.is(r, -0) ? 0 : r;
}

function isPlainObject(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function parseDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return NaN;
  const ms = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(ms)) return NaN;
  // Reject dates that JavaScript would roll over, such as 2021-02-31.
  return new Date(ms).toISOString().slice(0, 10) === day ? ms : NaN;
}

export function dayToIndex(series, day) {
  return Math.round((parseDay(day) - parseDay(series.start)) / DAY_MS);
}

export function indexToDay(series, index) {
  return new Date(parseDay(series.start) + index * DAY_MS).toISOString().slice(0, 10);
}

export function lastDay(series) {
  return indexToDay(series, series.closes.length - 1);
}

// ---------------------------------------------------------------------------
// Checking a rule before it runs
// ---------------------------------------------------------------------------

function fail(reason) {
  return { ok: false, reason };
}

function readNumber(value, name, limits) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    return fail(`The ${limits.label} must be a number.`);
  }
  if (limits.integer && !Number.isInteger(n)) {
    return fail(`The ${limits.label} must be a whole number.`);
  }
  if (n < limits.min || n > limits.max) {
    return fail(`The ${limits.label} must be between ${limits.min} and ${limits.max}.`);
  }
  return { ok: true, value: n, name };
}

function normalizeCondition(input, role) {
  if (!isPlainObject(input) || typeof input.type !== 'string') {
    return fail(`The rule needs a condition for when to ${role}. Its "type" can be: ${Object.keys(CONDITIONS).join(', ')}.`);
  }
  const spec = CONDITIONS[input.type];
  if (!spec) {
    return fail(`The desk can't test a "${input.type}" condition. It can test: ${Object.keys(CONDITIONS).join(', ')}.`);
  }
  const out = { type: input.type };
  for (const name of spec.params) {
    const raw = input[name] === undefined || input[name] === null || input[name] === '' ? spec.defaults[name] : input[name];
    const checked = readNumber(raw, name, PARAM_LIMITS[name]);
    if (!checked.ok) return checked;
    out[name] = checked.value;
  }
  if ('fast' in out && out.fast >= out.slow) {
    return fail('The fast average must use fewer days than the slow average.');
  }
  return { ok: true, value: out };
}

function normalizeDayBound(value, fallback) {
  if (value === undefined || value === null || value === '') return { ok: true, value: fallback };
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1900 && value <= 2200) {
    return { ok: true, value: `${value}-01-01`, year: true };
  }
  if (typeof value === 'string' && /^\d{4}$/.test(value.trim())) {
    return { ok: true, value: `${value.trim()}-01-01`, year: true };
  }
  if (typeof value === 'string' && !Number.isNaN(parseDay(value.trim()))) {
    return { ok: true, value: value.trim() };
  }
  return fail('Dates must look like 2019-01-01, or be a year such as 2019.');
}

export function findCoin(dataset, wanted) {
  if (typeof wanted !== 'string' || wanted.trim() === '') return null;
  const w = wanted.trim().toLowerCase();
  for (const [code, coin] of Object.entries(dataset.coins)) {
    if (code.toLowerCase() === w || coin.name.toLowerCase() === w) return code;
  }
  return null;
}

// Turns loose input into one exact rule, or says in plain words why it can't.
export function normalizeRule(input, dataset) {
  if (!isPlainObject(input)) return fail('A rule is needed: a coin, when to buy and when to sell.');
  const code = findCoin(dataset, input.coin);
  if (!code) {
    const names = Object.entries(dataset.coins).map(([c, v]) => `${v.name} (${c})`).join(', ');
    return fail(`The desk has no prices for "${input.coin ?? ''}". It has: ${names}.`);
  }
  const series = dataset.coins[code];
  const buy = normalizeCondition(input.buy, 'buy');
  if (!buy.ok) return buy;

  const sellIn = isPlainObject(input.sell) ? input.sell : {};
  const sell = {};
  if (sellIn.after_days !== undefined && sellIn.after_days !== null && sellIn.after_days !== '') {
    const c = readNumber(sellIn.after_days, 'after_days', { min: 1, max: 1000, integer: true, label: 'number of days to hold' });
    if (!c.ok) return c;
    sell.after_days = c.value;
  }
  if (sellIn.take_profit !== undefined && sellIn.take_profit !== null && sellIn.take_profit !== '') {
    const c = readNumber(sellIn.take_profit, 'take_profit', { min: 0.5, max: 1000, integer: false, label: 'gain to sell at, in percent,' });
    if (!c.ok) return c;
    sell.take_profit = c.value;
  }
  if (sellIn.stop_loss !== undefined && sellIn.stop_loss !== null && sellIn.stop_loss !== '') {
    const c = readNumber(sellIn.stop_loss, 'stop_loss', { min: 0.5, max: 95, integer: false, label: 'loss to sell at, in percent,' });
    if (!c.ok) return c;
    sell.stop_loss = c.value;
  }
  if (sellIn.when !== undefined && sellIn.when !== null) {
    const c = normalizeCondition(sellIn.when, 'sell');
    if (!c.ok) return c;
    sell.when = c.value;
  }
  if (Object.keys(sell).length === 0) {
    return fail('The rule needs a way out: sell after a number of days, at a gain, at a loss, or when a condition is true.');
  }

  let fee = 0.1;
  if (input.fee_percent !== undefined && input.fee_percent !== null && input.fee_percent !== '') {
    const c = readNumber(input.fee_percent, 'fee_percent', { min: 0, max: 2, integer: false, label: 'fee per trade, in percent,' });
    if (!c.ok) return c;
    fee = c.value;
  }

  const seriesLast = lastDay(series);
  const from = normalizeDayBound(input.from, series.default_from ?? series.start);
  if (!from.ok) return from;
  const to = normalizeDayBound(input.to, seriesLast);
  if (!to.ok) return to;
  const notes = [];
  let fromDay = from.value;
  let toDay = to.value;
  if (to.year) toDay = `${Number(toDay.slice(0, 4))}-12-31`;
  if (parseDay(fromDay) < parseDay(series.start)) {
    notes.push(`Prices for ${series.name} start on ${series.start}, so the test starts there.`);
    fromDay = series.start;
  }
  if (parseDay(toDay) > parseDay(seriesLast)) {
    if (!to.year || Number(toDay.slice(0, 4)) > Number(seriesLast.slice(0, 4))) {
      notes.push(`Prices end on ${seriesLast}, so the test ends there.`);
    }
    toDay = seriesLast;
  }
  const windowDays = Math.round((parseDay(toDay) - parseDay(fromDay)) / DAY_MS);
  if (windowDays < MIN_WINDOW_DAYS) {
    return fail(`The test needs at least ${MIN_WINDOW_DAYS} days of prices. ${series.name} prices run from ${series.start} to ${seriesLast}.`);
  }

  return {
    ok: true,
    notes,
    rule: { coin: code, from: fromDay, to: toDay, buy: buy.value, sell, fee_percent: fee },
  };
}

// ---------------------------------------------------------------------------
// Saying a rule in plain words
// ---------------------------------------------------------------------------

export function describeCondition(condition) {
  return CONDITIONS[condition.type].words(condition);
}

function listWithOr(parts) {
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}`;
}

export function describeSell(sell) {
  const parts = [];
  if (sell.after_days !== undefined) parts.push(`after ${dayCount(sell.after_days)}`);
  if (sell.take_profit !== undefined) parts.push(`at a gain of ${sell.take_profit}%`);
  if (sell.stop_loss !== undefined) parts.push(`at a loss of ${sell.stop_loss}%`);
  if (sell.when !== undefined) parts.push(`when ${describeCondition(sell.when)}`);
  return `${listWithOr(parts)}${parts.length > 1 ? ', whichever comes first' : ''}`;
}

export function describeRule(rule, dataset) {
  const name = dataset.coins[rule.coin].name;
  return `Buy ${name} when ${describeCondition(rule.buy)}. Sell ${describeSell(rule.sell)}.`;
}

// What the desk can test, as data. The page builds its form from this, and an
// agent reads it before it writes a rule.
export function ruleOptions(dataset) {
  return {
    coins: Object.entries(dataset.coins).map(([code, coin]) => ({
      code,
      name: coin.name,
      prices_from: coin.start,
      prices_to: lastDay(coin),
      default_from: coin.default_from ?? coin.start,
    })),
    conditions: Object.entries(CONDITIONS).map(([type, spec]) => ({
      type,
      meaning: spec.meaning,
      example: spec.words(spec.defaults),
      numbers: spec.params.map((name) => ({
        name,
        min: PARAM_LIMITS[name].min,
        max: PARAM_LIMITS[name].max,
        whole_number: PARAM_LIMITS[name].integer,
        default: spec.defaults[name],
      })),
    })),
    sell: {
      after_days: 'Sell after this many days. 1 to 1000.',
      take_profit: 'Sell when the trade is up this many percent. 0.5 to 1000.',
      stop_loss: 'Sell when the trade is down this many percent. 0.5 to 95.',
      when: 'Sell when a condition is true. Same condition types as for buying.',
      rule: 'At least one way out is needed. With several, the first one to happen sells.',
    },
    fee_percent: 'Cost of each buy and each sell, in percent. 0 to 2. The default is 0.1.',
    limits: [
      'One coin at a time, priced in US dollars, one price a day (the close at midnight UTC).',
      'It only buys and sells the coin itself. No borrowing, no short selling, no futures.',
      'It puts all the money in on a buy and takes all of it out on a sell.',
      'A buy or sell happens at the daily close on which the condition is seen.',
      'It can\'t test news, chart drawings, order books, or anything inside a day.',
    ],
    example_rule: {
      coin: 'BTC',
      from: '2018',
      buy: { type: 'drop', percent: 10, days: 7 },
      sell: { after_days: 14, stop_loss: 15 },
      fee_percent: 0.1,
    },
  };
}

// ---------------------------------------------------------------------------
// Indicators
// ---------------------------------------------------------------------------

function makeContext(series) {
  const closes = series.closes;
  const n = closes.length;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + closes[i];
  const rsiCache = new Map();
  const startMs = parseDay(series.start);
  // Monday is 1 and Sunday is 7.
  const firstWeekday = ((new Date(startMs).getUTCDay() + 6) % 7) + 1;
  return {
    closes,
    n,
    average(t, days) {
      if (t - days + 1 < 0) return NaN;
      return (prefix[t + 1] - prefix[t - days + 1]) / days;
    },
    rsi(period) {
      if (rsiCache.has(period)) return rsiCache.get(period);
      const out = new Float64Array(n).fill(NaN);
      if (n > period) {
        let gain = 0;
        let loss = 0;
        for (let i = 1; i <= period; i++) {
          const d = closes[i] - closes[i - 1];
          if (d >= 0) gain += d; else loss -= d;
        }
        gain /= period;
        loss /= period;
        out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
        for (let i = period + 1; i < n; i++) {
          const d = closes[i] - closes[i - 1];
          gain = (gain * (period - 1) + (d > 0 ? d : 0)) / period;
          loss = (loss * (period - 1) + (d < 0 ? -d : 0)) / period;
          out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
        }
      }
      rsiCache.set(period, out);
      return out;
    },
    weekday(t) {
      return ((firstWeekday - 1 + t) % 7) + 1;
    },
  };
}

// Returns a function (day index) -> true or false. A day without enough
// earlier prices to judge the condition is false.
function makeCondition(ctx, c) {
  const { closes } = ctx;
  switch (c.type) {
    case 'drop': {
      const limit = 1 - c.percent / 100;
      return (t) => t - c.days >= 0 && closes[t] / closes[t - c.days] <= limit;
    }
    case 'rise': {
      const limit = 1 + c.percent / 100;
      return (t) => t - c.days >= 0 && closes[t] / closes[t - c.days] >= limit;
    }
    case 'above_average':
      return (t) => closes[t] > ctx.average(t, c.days);
    case 'below_average':
      return (t) => closes[t] < ctx.average(t, c.days);
    case 'fast_above_slow':
      return (t) => ctx.average(t, c.fast) > ctx.average(t, c.slow);
    case 'fast_below_slow':
      return (t) => ctx.average(t, c.fast) < ctx.average(t, c.slow);
    case 'rsi_below': {
      const rsi = ctx.rsi(c.period);
      return (t) => rsi[t] < c.level;
    }
    case 'rsi_above': {
      const rsi = ctx.rsi(c.period);
      return (t) => rsi[t] > c.level;
    }
    case 'new_high':
      return (t) => {
        if (t - c.days < 0) return false;
        for (let i = t - c.days; i < t; i++) if (closes[i] >= closes[t]) return false;
        return true;
      };
    case 'new_low':
      return (t) => {
        if (t - c.days < 0) return false;
        for (let i = t - c.days; i < t; i++) if (closes[i] <= closes[t]) return false;
        return true;
      };
    case 'weekday':
      return (t) => ctx.weekday(t) === c.day;
    default:
      throw new Error(`Unknown condition type: ${c.type}`);
  }
}

// ---------------------------------------------------------------------------
// The test itself
// ---------------------------------------------------------------------------

// Walks the days once. Money starts at 1. A buy puts all of it in at that
// day's close and a sell takes all of it out at that day's close; each costs
// the fee. Prices before the first day are used only to judge conditions.
function simulate(ctx, rule, s, e, feePercent) {
  const { closes } = ctx;
  const fee = feePercent / 100;
  const buy = makeCondition(ctx, rule.buy);
  const sellWhen = rule.sell.when ? makeCondition(ctx, rule.sell.when) : null;
  const gainLimit = rule.sell.take_profit !== undefined ? 1 + rule.sell.take_profit / 100 : null;
  const lossLimit = rule.sell.stop_loss !== undefined ? 1 - rule.sell.stop_loss / 100 : null;
  const maxDays = rule.sell.after_days !== undefined ? rule.sell.after_days : null;

  const value = new Float64Array(e - s + 1);
  const trades = [];
  let cash = 1;
  let holding = false;
  let buyIndex = -1;
  let buyPrice = 0;
  let cashIn = 0;

  for (let t = s; t <= e; t++) {
    let soldToday = false;
    if (holding && t > buyIndex) {
      const ratio = closes[t] / buyPrice;
      let reason = null;
      if (lossLimit !== null && ratio <= lossLimit) reason = 'stop_loss';
      else if (gainLimit !== null && ratio >= gainLimit) reason = 'take_profit';
      else if (sellWhen && sellWhen(t)) reason = 'sell_condition';
      else if (maxDays !== null && t - buyIndex >= maxDays) reason = 'after_days';
      if (reason) {
        cash = cashIn * ratio * (1 - fee);
        trades.push({ buyIndex, sellIndex: t, buyPrice, sellPrice: closes[t], growth: ratio * (1 - fee) * (1 - fee), reason });
        holding = false;
        soldToday = true;
      }
    }
    if (!holding && !soldToday && t < e && buy(t)) {
      cashIn = cash * (1 - fee);
      buyPrice = closes[t];
      buyIndex = t;
      holding = true;
    }
    value[t - s] = holding ? (cashIn * closes[t]) / buyPrice : cash;
  }
  if (holding) {
    // Still holding on the last day: valued at the last price, not sold.
    trades.push({ buyIndex, sellIndex: e, buyPrice, sellPrice: closes[e], growth: (closes[e] / buyPrice) * (1 - fee), reason: 'still_open' });
  }
  return { value, trades, end: value[value.length - 1] };
}

function holdValue(ctx, s, e, feePercent) {
  const { closes } = ctx;
  const fee = feePercent / 100;
  const value = new Float64Array(e - s + 1);
  for (let t = s; t <= e; t++) value[t - s] = ((1 - fee) * closes[t]) / closes[s];
  return value;
}

function worstFall(value) {
  let peak = value[0];
  let worst = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] > peak) peak = value[i];
    const fall = value[i] / peak - 1;
    if (fall < worst) worst = fall;
  }
  return worst;
}

// Small seeded random number generator, so the luck check repeats exactly.
function seededRandom(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

// The same holding times, started on random days. Returns the share of those
// random runs that ended at least as high as the rule did.
function luckCheck(ctx, s, e, trades, feePercent, ruleEnd, seedText) {
  const { closes } = ctx;
  const fee = feePercent / 100;
  const closed = trades.filter((t) => t.reason !== 'still_open');
  const lengths = closed.map((t) => t.sellIndex - t.buyIndex);
  const held = lengths.reduce((a, b) => a + b, 0);
  const idle = e - s - held;
  if (closed.length < 3 || idle < closed.length) return null;
  const random = seededRandom(seedText);
  const closedEnd = closed.reduce((a, t) => a * t.growth, 1);
  let atLeastAsGood = 0;
  const order = lengths.slice();
  const cuts = new Array(order.length);
  for (let run = 0; run < RANDOM_RUNS; run++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (let i = 0; i < cuts.length; i++) cuts[i] = Math.floor(random() * (idle + 1));
    cuts.sort((a, b) => a - b);
    let pos = s;
    let money = 1;
    let previousCut = 0;
    for (let i = 0; i < order.length; i++) {
      pos += cuts[i] - previousCut;
      previousCut = cuts[i];
      const out = pos + order[i];
      money *= (closes[out] / closes[pos]) * (1 - fee) * (1 - fee);
      pos = out;
    }
    if (money >= closedEnd) atLeastAsGood++;
  }
  return { runs: RANDOM_RUNS, share: atLeastAsGood / RANDOM_RUNS, ruleEnd };
}

// Nearby versions of the rule: each number moved a quarter up and a quarter down.
function nearbyRules(rule) {
  const out = [];
  const tryChange = (apply, base, limits) => {
    for (const factor of [0.75, 1.25]) {
      let v = base * factor;
      v = limits.integer ? Math.round(v) : round(v, 1);
      if (limits.integer && v === base) v = base + (factor > 1 ? 1 : -1);
      if (v < limits.min || v > limits.max || v === base) continue;
      const copy = JSON.parse(JSON.stringify(rule));
      apply(copy, v);
      const conditions = [copy.buy, copy.sell.when].filter(Boolean);
      if (conditions.some((c) => 'fast' in c && c.fast >= c.slow)) continue;
      out.push(copy);
    }
  };
  for (const name of CONDITIONS[rule.buy.type].params) {
    if (name === 'day') continue;
    tryChange((r, v) => { r.buy[name] = v; }, rule.buy[name], PARAM_LIMITS[name]);
  }
  if (rule.sell.after_days !== undefined) {
    tryChange((r, v) => { r.sell.after_days = v; }, rule.sell.after_days, { min: 1, max: 1000, integer: true });
  }
  if (rule.sell.take_profit !== undefined) {
    tryChange((r, v) => { r.sell.take_profit = v; }, rule.sell.take_profit, { min: 0.5, max: 1000, integer: false });
  }
  if (rule.sell.stop_loss !== undefined) {
    tryChange((r, v) => { r.sell.stop_loss = v; }, rule.sell.stop_loss, { min: 0.5, max: 95, integer: false });
  }
  if (rule.sell.when !== undefined) {
    for (const name of CONDITIONS[rule.sell.when.type].params) {
      if (name === 'day') continue;
      tryChange((r, v) => { r.sell.when[name] = v; }, rule.sell.when[name], PARAM_LIMITS[name]);
    }
  }
  return out;
}

const REASON_WORDS = {
  stop_loss: 'loss limit',
  take_profit: 'gain target',
  sell_condition: 'sell condition',
  after_days: 'days were up',
  still_open: 'still holding at the end',
};

function percent(growth) {
  return round((growth - 1) * 100, 2);
}

function money(growth) {
  return round(growth * 1000, 0);
}

// Runs one rule and every check on it.
// dataset: { coins: { BTC: { name, start, closes, default_from } } }
export function runTest(dataset, ruleInput) {
  const checked = normalizeRule(ruleInput, dataset);
  if (!checked.ok) return checked;
  const rule = checked.rule;
  const series = dataset.coins[rule.coin];
  const ctx = makeContext(series);
  const s = dayToIndex(series, rule.from);
  const e = dayToIndex(series, rule.to);

  const main = simulate(ctx, rule, s, e, rule.fee_percent);
  const hold = holdValue(ctx, s, e, rule.fee_percent);
  const holdEnd = hold[hold.length - 1];
  const trades = main.trades;
  const closed = trades.filter((t) => t.reason !== 'still_open');
  const wins = trades.filter((t) => t.growth > 1).length;
  const daysHeld = trades.reduce((a, t) => a + (t.sellIndex - t.buyIndex), 0);
  const growths = trades.map((t) => t.growth);

  const summary = {
    trades: trades.length,
    winning_trades: wins,
    rule_return_percent: percent(main.end),
    hold_return_percent: percent(holdEnd),
    rule_1000_became: money(main.end),
    hold_1000_became: money(holdEnd),
    rule_worst_fall_percent: round(worstFall(main.value) * 100, 2),
    hold_worst_fall_percent: round(worstFall(hold) * 100, 2),
    share_of_days_invested_percent: round((daysHeld / (e - s)) * 100, 1),
    average_trade_percent: trades.length ? round((growths.reduce((a, g) => a + (g - 1), 0) / trades.length) * 100, 2) : 0,
    best_trade_percent: trades.length ? percent(Math.max(...growths)) : 0,
    worst_trade_percent: trades.length ? percent(Math.min(...growths)) : 0,
    average_days_held: trades.length ? round(daysHeld / trades.length, 1) : 0,
    still_holding_at_end: trades.some((t) => t.reason === 'still_open'),
  };

  // Year by year.
  const years = [];
  {
    let previousRule = 1;
    let previousHold = 1;
    const firstYear = Number(rule.from.slice(0, 4));
    const lastYear = Number(rule.to.slice(0, 4));
    for (let y = firstYear; y <= lastYear; y++) {
      const endIndex = Math.min(e, dayToIndex(series, `${y}-12-31`));
      const ruleNow = main.value[endIndex - s];
      const holdNow = hold[endIndex - s];
      years.push({ year: y, rule_percent: percent(ruleNow / previousRule), hold_percent: percent(holdNow / previousHold) });
      previousRule = ruleNow;
      previousHold = holdNow;
    }
  }

  const beatsHold = main.end > holdEnd;
  const madeMoney = main.end > 1;
  const checks = [];

  // 1. Enough trades.
  checks.push({
    id: 'enough_trades',
    status: trades.length >= 30 ? 'ok' : trades.length >= 10 ? 'weak' : 'fail',
    text: trades.length >= 30
      ? `${trades.length} trades. That is enough to start judging a rule.`
      : trades.length >= 10
        ? `Only ${trades.length} trades. A few lucky or unlucky ones can decide the result.`
        : trades.length === 0
          ? 'The rule never bought in this period, so there is nothing to judge.'
          : `Only ${trades.length} ${trades.length === 1 ? 'trade' : 'trades'}. That is too few to tell a good rule from luck.`,
  });

  // 2. Against simply holding.
  checks.push({
    id: 'against_holding',
    status: beatsHold ? 'ok' : 'fail',
    text: beatsHold
      ? `$1,000 became $${money(main.end).toLocaleString('en-US')} with the rule and $${money(holdEnd).toLocaleString('en-US')} by buying once and holding.`
      : `$1,000 became $${money(main.end).toLocaleString('en-US')} with the rule. Buying once and holding made it $${money(holdEnd).toLocaleString('en-US')}.`,
  });

  // 2b. The worst fall on the way, as a plain fact.
  if (trades.length > 0) {
    const ruleFall = Math.abs(round(worstFall(main.value) * 100, 0));
    const holdFall = Math.abs(round(worstFall(hold) * 100, 0));
    checks.push({
      id: 'worst_fall',
      status: 'note',
      text: `At its worst the rule was down ${ruleFall}% from its highest point. Holding was down ${holdFall}% at its worst.`,
    });
  }

  // 3. Both halves of the period.
  {
    const mid = Math.floor((e - s) / 2);
    const ruleFirst = main.value[mid];
    const ruleSecond = main.end / main.value[mid];
    const holdFirst = hold[mid];
    const holdSecond = holdEnd / hold[mid];
    const halvesAhead = (ruleFirst > holdFirst ? 1 : 0) + (ruleSecond > holdSecond ? 1 : 0);
    const halvesUp = (ruleFirst > 1 ? 1 : 0) + (ruleSecond > 1 ? 1 : 0);
    const midDay = indexToDay(series, s + mid);
    checks.push({
      id: 'both_halves',
      status: halvesAhead === 2 ? 'ok' : halvesAhead === 1 ? 'weak' : 'fail',
      text: halvesAhead === 2
        ? `It beat holding in both halves of the period (split at ${sayDay(midDay)}).`
        : halvesAhead === 1
          ? `It beat holding in only one half of the period (split at ${sayDay(midDay)}). The result leans on one stretch of time.`
          : `It did not beat holding in either half of the period (split at ${sayDay(midDay)}).`,
      first_half: { rule_percent: percent(ruleFirst), hold_percent: percent(holdFirst) },
      second_half: { rule_percent: percent(ruleSecond), hold_percent: percent(holdSecond) },
      halves_with_a_gain: halvesUp,
    });
  }

  // 4. Without the best trade.
  if (trades.length >= 2) {
    const best = Math.max(...growths);
    const without = main.end / best;
    let status = 'note';
    let text;
    if (!madeMoney) {
      text = `Without its single best trade the rule ends down ${sayPercent(percent(without))}%.`;
    } else if (without <= 1) {
      status = 'fail';
      text = `Without its single best trade (a gain of ${sayPercent(percent(best))}%) the rule ends down ${sayPercent(percent(without))}%. One trade carries the result.`;
    } else if (beatsHold && without <= holdEnd) {
      status = 'weak';
      text = `Without its single best trade (a gain of ${sayPercent(percent(best))}%) the rule ends up ${sayPercent(percent(without))}%, which is less than holding made. One trade carries much of the result.`;
    } else {
      status = 'ok';
      text = `Without its single best trade the rule still ends up ${sayPercent(percent(without))}%.`;
    }
    checks.push({ id: 'without_best_trade', status, text, return_without_best_percent: percent(without) });
  }

  // 5. Higher costs.
  {
    const higherFee = rule.fee_percent > 0 ? round(rule.fee_percent * 2, 2) : 0.1;
    const costly = simulate(ctx, rule, s, e, higherFee);
    const costlyHold = holdValue(ctx, s, e, higherFee);
    const stillAhead = costly.end > costlyHold[costlyHold.length - 1];
    const stillUp = costly.end > 1;
    let status = 'note';
    if (beatsHold) status = stillAhead ? 'ok' : 'weak';
    else if (madeMoney) status = stillUp ? 'ok' : 'weak';
    checks.push({
      id: 'higher_costs',
      status,
      text: `With a fee of ${higherFee}% a trade instead of ${rule.fee_percent}%, the rule ends ${percent(costly.end) >= 0 ? 'up' : 'down'} ${sayPercent(percent(costly.end))}%`
        + (beatsHold ? (stillAhead ? ' and still beats holding.' : ' and no longer beats holding.') : '.'),
      return_at_higher_fee_percent: percent(costly.end),
    });
  }

  // 6. Nearby versions.
  {
    const nearby = nearbyRules(rule);
    if (nearby.length > 0) {
      let agree = 0;
      for (const other of nearby) {
        const r = simulate(ctx, other, s, e, rule.fee_percent);
        if (beatsHold ? r.end > holdEnd : madeMoney ? r.end > 1 : r.end <= 1) agree++;
      }
      const share = agree / nearby.length;
      const what = beatsHold ? 'also beat holding' : madeMoney ? 'also made money' : 'also lost money';
      checks.push({
        id: 'nearby_rules',
        status: beatsHold || madeMoney ? (share >= 0.75 ? 'ok' : share >= 0.5 ? 'weak' : 'fail') : 'note',
        text: `${agree} of ${nearby.length} nearby versions of the rule (each number a quarter higher or lower) ${what}.`
          + ((beatsHold || madeMoney) && share < 0.5 ? ' The result depends on these exact numbers.' : ''),
        nearby_versions: nearby.length,
        nearby_that_agree: agree,
      });
    }
  }

  // 7. Against random timing.
  {
    const luck = luckCheck(ctx, s, e, trades, rule.fee_percent, main.end, canonicalJson(rule));
    if (luck) {
      const sharePercent = round(luck.share * 100, 0);
      checks.push({
        id: 'against_random_days',
        status: luck.share <= 0.1 ? 'ok' : luck.share <= 0.33 ? 'weak' : 'fail',
        text: `Buying on random days and holding for the same lengths of time did at least as well in ${sharePercent} of every 100 tries.`
          + (luck.share > 0.33 ? ' The timing of the rule added little.' : ''),
        random_tries: luck.runs,
        random_tries_at_least_as_good_percent: sharePercent,
      });
    }
  }

  // The verdict comes from the checks, never from a model.
  const weak = checks.filter((c) => (c.status === 'weak' || c.status === 'fail') && c.id !== 'against_holding').map((c) => c.id);
  let verdict;
  if (trades.length === 0) {
    verdict = { code: 'never_bought', text: 'The rule never bought in this period.' };
  } else if (trades.length < 10) {
    verdict = { code: 'too_few_trades', text: 'Too few trades to judge this rule.' };
  } else if (!madeMoney) {
    verdict = { code: 'lost_money', text: 'This rule lost money in this period.' };
  } else if (!beatsHold) {
    verdict = { code: 'less_than_holding', text: 'This rule made money, but less than simply buying and holding.' };
  } else if (weak.length > 0) {
    verdict = { code: 'beat_holding_weak_evidence', text: 'This rule beat holding in this period, but the evidence is weak.' };
  } else {
    verdict = { code: 'held_up', text: 'This rule beat holding and held up on every check here. It is a test of the past, not a forecast.' };
  }
  verdict.weak_checks = weak;

  return {
    ok: true,
    engine: ENGINE_VERSION,
    rule,
    rule_in_words: describeRule(rule, dataset),
    notes: checked.notes,
    period: { from: rule.from, to: rule.to, days: e - s },
    verdict,
    summary,
    checks,
    years,
    trades: trades.map((t) => ({
      buy_day: indexToDay(series, t.buyIndex),
      buy_price: t.buyPrice,
      sell_day: indexToDay(series, t.sellIndex),
      sell_price: t.sellPrice,
      result_percent: percent(t.growth),
      days_held: t.sellIndex - t.buyIndex,
      ended_by: REASON_WORDS[t.reason],
    })),
    curve: { first_day: rule.from, rule: main.value, hold },
  };
}

// The part of a result that a receipt covers and that another site may quote.
export function resultFigures(result) {
  return {
    trades: result.summary.trades,
    winning_trades: result.summary.winning_trades,
    rule_return_percent: result.summary.rule_return_percent,
    hold_return_percent: result.summary.hold_return_percent,
    rule_worst_fall_percent: result.summary.rule_worst_fall_percent,
    hold_worst_fall_percent: result.summary.hold_worst_fall_percent,
    verdict: result.verdict.code,
  };
}

// Checks figures someone quotes for a rule against a fresh run of that rule.
// A percent figure matches within 0.05 of a point; counts must be exact.
export function checkClaim(dataset, ruleInput, claimed) {
  const result = runTest(dataset, ruleInput);
  if (!result.ok) return result;
  if (!isPlainObject(claimed) || Object.keys(claimed).length === 0) {
    return fail('Give the figures to check, such as {"rule_return_percent": 120.5, "trades": 41}.');
  }
  const actual = resultFigures(result);
  const compared = [];
  for (const [name, value] of Object.entries(claimed)) {
    if (!(name in actual)) {
      return fail(`The desk can't check "${name}". It can check: ${Object.keys(actual).join(', ')}.`);
    }
    let same;
    if (typeof actual[name] === 'number') {
      const claimedNumber = typeof value === 'string' ? Number(value) : value;
      if (typeof claimedNumber !== 'number' || !Number.isFinite(claimedNumber)) {
        return fail(`The claimed "${name}" must be a number.`);
      }
      same = name.endsWith('_percent') ? Math.abs(claimedNumber - actual[name]) <= 0.05 : claimedNumber === actual[name];
    } else {
      same = value === actual[name];
    }
    compared.push({ figure: name, claimed: value, desk: actual[name], matches: same });
  }
  return {
    ok: true,
    matches: compared.every((c) => c.matches),
    compared,
    rule: result.rule,
    rule_in_words: result.rule_in_words,
    verdict: result.verdict,
  };
}
