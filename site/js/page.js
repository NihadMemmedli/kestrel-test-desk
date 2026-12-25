// The page's own operations. The form, the buttons and the assistant all call
// these same methods, so there is one place where a rule is checked, tested,
// kept or removed. An operation that refuses returns {ok: false, reason} and
// changes nothing.

import {
  ENGINE_VERSION, runTest, normalizeRule, ruleOptions, checkClaim, describeRule,
  canonicalJson, resultFigures,
} from './engine.js';
import { loadDataset } from './data.js';
import { day, dollars, signedPercent } from './format.js';

const KEPT_KEY = 'kestrel-test-desk.kept.v1';
const MAX_KEPT = 20;

const state = {
  dataset: null,
  loadError: null,
  rule: null, // the rule now shown in the form, already checked
  result: null, // the last test result, or null
  tried: new Map(), // canonical rule -> verdict code, for this visit
  kept: [],
  keptVersion: 0,
  resultIsExample: false,
};
const listeners = new Set();
let readyPromise = null;

function emit(what) {
  for (const fn of listeners) {
    try { fn(what); } catch (error) { console.error(error); }
  }
}

function readKept() {
  try {
    const raw = globalThis.localStorage ? globalThis.localStorage.getItem(KEPT_KEY) : null;
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((k) => k && typeof k.id === 'string' && k.rule) : [];
  } catch {
    return [];
  }
}

function writeKept() {
  try {
    if (globalThis.localStorage) globalThis.localStorage.setItem(KEPT_KEY, JSON.stringify(state.kept));
  } catch {
    // Private windows can refuse storage. The list then lives until the tab closes.
  }
}

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// A day in both forms: the one the rules take and the one people read.
function dayBoth(text) {
  const weekday = WEEKDAYS[new Date(`${text}T00:00:00Z`).getUTCDay()];
  return { date: text, shown: `${weekday}, ${day(text)}` };
}

function today() {
  return dayBoth(new Date().toISOString().slice(0, 10));
}

function notReady() {
  return { ok: false, reason: state.loadError ? `The price history did not load: ${state.loadError}` : 'The price history is still loading. Try again in a moment.' };
}

// What an agent or another site gets back from a test: every figure and
// check, without the day-by-day curve.
function brief(result) {
  return {
    ok: true,
    rule: result.rule,
    rule_in_words: result.rule_in_words,
    period: result.period,
    notes: result.notes,
    verdict: result.verdict,
    summary: result.summary,
    checks: result.checks.map((c) => ({ id: c.id, status: c.status, text: c.text })),
    years: result.years,
    figures_to_quote: resultFigures(result),
    as_the_page_shows: {
      period: `${day(result.period.from)} to ${day(result.period.to)}`,
      rule_1000_became: dollars(result.summary.rule_1000_became),
      hold_1000_became: dollars(result.summary.hold_1000_became),
      rule_return: signedPercent(result.summary.rule_return_percent),
      hold_return: signedPercent(result.summary.hold_return_percent),
    },
    link: page.linkFor(result.rule),
    tested_on: { engine: ENGINE_VERSION, prices_to: state.dataset.last_day, price_file_sha256: state.dataset.sha256 },
    reminder: 'This is what happened in the past on daily closing prices. It is not a forecast and not advice.',
  };
}

export const page = {
  // Loads the price history once. Every other method needs it.
  ready() {
    if (!readyPromise) {
      readyPromise = loadDataset().then((dataset) => {
        state.dataset = dataset;
        state.kept = readKept();
        emit('ready');
        return true;
      }, (error) => {
        state.loadError = error.message;
        emit('ready');
        return false;
      });
    }
    return readyPromise;
  },

  // Supplies the price history directly instead of loading it. For tests.
  useDataset(dataset) {
    state.dataset = dataset;
    state.loadError = null;
    state.rule = null;
    state.result = null;
    state.resultIsExample = false;
    state.tried = new Map();
    state.kept = readKept();
    state.keptVersion = 0;
    readyPromise = Promise.resolve(true);
    emit('ready');
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  isReady() {
    return state.dataset !== null;
  },

  dataset() {
    return state.dataset;
  },

  lastResult() {
    return state.result;
  },

  lastResultIsExample() {
    return state.resultIsExample === true;
  },

  // What the desk can test: coins, conditions, ways out and limits.
  getOptions() {
    if (!state.dataset) return notReady();
    return { ok: true, ...ruleOptions(state.dataset) };
  },

  // What the page shows right now.
  getState() {
    if (!state.dataset) return notReady();
    return {
      ok: true,
      rule_in_form: state.rule,
      rule_in_form_in_words: state.rule ? describeRule(state.rule, state.dataset) : null,
      last_result: state.result ? brief(state.result) : null,
      rules_tested_this_visit: state.tried.size,
      kept_results: state.kept.map((k) => ({ id: k.id, rule_in_words: k.rule_in_words, verdict: k.verdict, period: k.period })),
      kept_version: state.keptVersion,
      today: today(),
      prices_to: dayBoth(state.dataset.last_day),
    };
  },

  // Puts a rule in the form without testing it.
  setRule(input) {
    if (!state.dataset) return notReady();
    const checked = normalizeRule(input, state.dataset);
    if (!checked.ok) return checked;
    state.rule = checked.rule;
    emit('rule');
    return { ok: true, rule: checked.rule, rule_in_words: describeRule(checked.rule, state.dataset), notes: checked.notes };
  },

  // Tests a rule (the one given, or the one in the form), shows the result on
  // the page and returns it. The example the page shows when it opens is not
  // counted as one of the visitor's tries.
  testRule(input, { example = false } = {}) {
    if (!state.dataset) return notReady();
    const rule = input === undefined || input === null ? state.rule : input;
    if (!rule) return { ok: false, reason: 'There is no rule to test yet.' };
    const result = runTest(state.dataset, rule);
    if (!result.ok) return result;
    state.rule = result.rule;
    state.result = result;
    state.resultIsExample = example;
    if (!example) {
      state.tried.set(canonicalJson(result.rule), result.verdict.code);
      try {
        const hash = `#rule=${toBase64Url(JSON.stringify(result.rule))}`;
        if (globalThis.history && globalThis.location && globalThis.location.hash !== hash) {
          globalThis.history.replaceState(null, '', hash);
        }
      } catch {
        // The address bar is a convenience. The test itself is done.
      }
    }
    emit('result');
    return brief(result);
  },

  // Tests a rule without touching the page. Used when another site asks.
  testQuietly(input) {
    if (!state.dataset) return notReady();
    const result = runTest(state.dataset, input);
    if (!result.ok) return result;
    return brief(result);
  },

  // Checks figures someone quotes for a rule against a fresh run.
  checkClaim(rule, claimed) {
    if (!state.dataset) return notReady();
    const checked = checkClaim(state.dataset, rule, claimed);
    if (!checked.ok) return checked;
    return {
      ...checked,
      link: page.linkFor(checked.rule),
      tested_on: { engine: ENGINE_VERSION, prices_to: state.dataset.last_day, price_file_sha256: state.dataset.sha256 },
    };
  },

  // Checks quoted figures against the result now on the page.
  checkClaimOnPage(claimed) {
    if (!state.dataset) return notReady();
    if (!state.result) return { ok: false, reason: 'There is no result on the page to compare with. Test the rule first.' };
    return page.checkClaim(state.result.rule, claimed);
  },

  rulesTested() {
    return state.tried.size;
  },

  kept() {
    return state.kept.slice();
  },

  // Keeps the result on screen in this browser's own storage.
  keepResult() {
    if (!state.dataset) return notReady();
    if (!state.result) return { ok: false, reason: 'There is no result to keep yet. Test a rule first.' };
    const id = canonicalJson(state.result.rule);
    if (state.kept.some((k) => k.id === id)) return { ok: false, reason: 'This result is already kept.' };
    if (state.kept.length >= MAX_KEPT) return { ok: false, reason: `The list holds ${MAX_KEPT} results. Remove one first.` };
    state.kept.unshift({
      id,
      rule: state.result.rule,
      rule_in_words: state.result.rule_in_words,
      verdict: state.result.verdict.text,
      verdict_code: state.result.verdict.code,
      period: state.result.period,
    });
    state.keptVersion += 1;
    writeKept();
    emit('kept');
    return { ok: true, kept: state.kept.length, kept_version: state.keptVersion };
  },

  removeKept(id) {
    const before = state.kept.length;
    state.kept = state.kept.filter((k) => k.id !== id);
    if (state.kept.length === before) return { ok: false, reason: 'That result is not in the list.' };
    state.keptVersion += 1;
    writeKept();
    emit('kept');
    return { ok: true, kept: state.kept.length, kept_version: state.keptVersion };
  },

  // What removing everything would remove. Changes nothing.
  checkRemoveAllKept(expectedVersion) {
    if (state.kept.length === 0) return { ok: false, reason: 'There are no kept results to remove.' };
    if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== state.keptVersion) {
      return { ok: false, reason: 'The list of kept results changed. Read it again before removing it.' };
    }
    return { ok: true, would_remove: state.kept.length, rules: state.kept.map((k) => k.rule_in_words), kept_version: state.keptVersion };
  },

  // Removes every kept result. This can't be undone.
  removeAllKept(expectedVersion) {
    const check = page.checkRemoveAllKept(expectedVersion);
    if (!check.ok) return check;
    const removed = state.kept.length;
    state.kept = [];
    state.keptVersion += 1;
    writeKept();
    emit('kept');
    return { ok: true, removed, kept_version: state.keptVersion };
  },

  linkFor(rule) {
    // The page's own address, also when this runs in the bridge frame.
    const base = globalThis.location ? new URL('../', import.meta.url).href : '';
    return `${base}#rule=${toBase64Url(JSON.stringify(rule))}`;
  },

  // Reads a rule from the page address, if there is one.
  ruleFromAddress() {
    try {
      const match = /[#&]rule=([A-Za-z0-9_-]+)/.exec(globalThis.location.hash || '');
      if (!match) return null;
      const rule = JSON.parse(fromBase64Url(match[1]));
      return rule && typeof rule === 'object' ? rule : null;
    } catch {
      return null;
    }
  },
};

export const App = { page };
