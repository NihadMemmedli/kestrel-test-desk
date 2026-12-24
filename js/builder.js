// The rule, written as a sentence with blanks the visitor fills in.

import { CONDITIONS, PARAM_LIMITS } from './engine.js';
import { el, fill, day } from './format.js';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// How each condition reads in the sentence: the words in the picker, then the
// rest with its blanks.
const PHRASES = {
  drop: { lead: 'it has fallen', tail: [' ', ['percent'], '% or more over ', ['days'], ' days'] },
  rise: { lead: 'it has risen', tail: [' ', ['percent'], '% or more over ', ['days'], ' days'] },
  above_average: { lead: 'its price is above', tail: [' its ', ['days'], '-day average'] },
  below_average: { lead: 'its price is below', tail: [' its ', ['days'], '-day average'] },
  fast_above_slow: { lead: 'its faster average is above its slower one', tail: [', using ', ['fast'], ' and ', ['slow'], ' days'] },
  fast_below_slow: { lead: 'its faster average is below its slower one', tail: [', using ', ['fast'], ' and ', ['slow'], ' days'] },
  rsi_below: { lead: 'its RSI is below', tail: [' ', ['level'], ', measured over ', ['period'], ' days'] },
  rsi_above: { lead: 'its RSI is above', tail: [' ', ['level'], ', measured over ', ['period'], ' days'] },
  new_high: { lead: 'it closes at its highest price in', tail: [' ', ['days'], ' days'] },
  new_low: { lead: 'it closes at its lowest price in', tail: [' ', ['days'], ' days'] },
  weekday: { lead: 'it is a', tail: [' ', ['day']] },
};

const BLANK_NAMES = {
  percent: 'Percent',
  days: 'Number of days',
  fast: 'Days in the faster average',
  slow: 'Days in the slower average',
  period: 'Days the RSI is measured over',
  level: 'RSI level',
  day: 'Day of the week',
};

const WAYS_OUT = [
  { key: 'after_days', add: 'after some days', fallback: 14 },
  { key: 'take_profit', add: 'at a gain', fallback: 20 },
  { key: 'stop_loss', add: 'at a loss', fallback: 15 },
  { key: 'when', add: 'when something is true', fallback: { type: 'above_average', days: 200 } },
];

export const EXAMPLES = [
  { name: 'Buy the dip', rule: { coin: 'BTC', from: '2018', buy: { type: 'drop', percent: 10, days: 7 }, sell: { after_days: 14, stop_loss: 15 } } },
  { name: 'Stay above the 200-day average', rule: { coin: 'BTC', buy: { type: 'above_average', days: 200 }, sell: { when: { type: 'below_average', days: 200 } } } },
  { name: 'Golden cross', rule: { coin: 'ETH', buy: { type: 'fast_above_slow', fast: 50, slow: 200 }, sell: { when: { type: 'fast_below_slow', fast: 50, slow: 200 } } } },
  { name: 'RSI under 30', rule: { coin: 'ETH', buy: { type: 'rsi_below', period: 14, level: 30 }, sell: { when: { type: 'rsi_above', period: 14, level: 60 } } } },
  { name: 'New 50-day high', rule: { coin: 'SOL', buy: { type: 'new_high', days: 50 }, sell: { after_days: 30, stop_loss: 20 } } },
  { name: 'Buy every Monday', rule: { coin: 'BTC', buy: { type: 'weekday', day: 1 }, sell: { after_days: 4 } } },
];

let measureCanvas = null;
function textWidth(text, node) {
  if (!measureCanvas) measureCanvas = document.createElement('canvas');
  const context = measureCanvas.getContext('2d');
  const style = getComputedStyle(node);
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return context.measureText(text).width;
}

function fit(node) {
  if (node.tagName === 'SELECT') {
    const label = node.options[node.selectedIndex] ? node.options[node.selectedIndex].text : '';
    const style = getComputedStyle(node);
    const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    node.style.width = `${Math.ceil(textWidth(label, node) + padding) + 3}px`;
  } else {
    node.style.width = `${Math.max(1.4, String(node.value).length + 0.6)}ch`;
  }
}

function glue(...children) {
  return el('span', { class: 'glue' }, children);
}

function copyCondition(c) {
  return { ...c };
}

export function mountBuilder(form, page, { onTest }) {
  const options = page.getOptions();
  const coins = options.coins;
  // The form's own working copy of the rule.
  let draft = null;
  let message = null;

  function coin(code) {
    return coins.find((c) => c.code === code) || coins[0];
  }

  function fromChoices(code) {
    const c = coin(code);
    const first = Number(c.prices_from.slice(0, 4));
    const last = Number(c.prices_to.slice(0, 4));
    const out = [];
    if (c.prices_from.slice(5) !== '01-01') out.push({ value: c.prices_from, label: day(c.prices_from) });
    for (let y = first + (c.prices_from.slice(5) === '01-01' ? 0 : 1); y <= last - 1; y++) {
      out.push({ value: `${y}-01-01`, label: `the start of ${y}` });
    }
    return out;
  }

  function setFromRule(rule) {
    draft = {
      coin: rule.coin,
      from: rule.from,
      fee_percent: rule.fee_percent,
      buy: copyCondition(rule.buy),
      sell: {
        after_days: rule.sell.after_days,
        take_profit: rule.sell.take_profit,
        stop_loss: rule.sell.stop_loss,
        when: rule.sell.when ? copyCondition(rule.sell.when) : undefined,
      },
    };
    message = null;
    render();
  }

  function readRule() {
    const sell = {};
    for (const way of WAYS_OUT) {
      if (draft.sell[way.key] !== undefined) sell[way.key] = draft.sell[way.key];
    }
    return { coin: draft.coin, from: draft.from, buy: draft.buy, sell, fee_percent: draft.fee_percent };
  }

  function blank(name, value, onChange, labelPrefix) {
    if (name === 'day') {
      const select = el('select', { class: 'blank', 'aria-label': `${labelPrefix}: ${BLANK_NAMES.day}` },
        WEEKDAYS.map((w, i) => el('option', { value: i + 1, selected: Number(value) === i + 1 }, w)));
      select.addEventListener('change', () => { onChange(Number(select.value)); fit(select); });
      return select;
    }
    const input = el('input', {
      class: 'blank', type: 'text', inputmode: 'decimal', autocomplete: 'off', value,
      'aria-label': `${labelPrefix}: ${BLANK_NAMES[name] || name}`,
    });
    input.addEventListener('input', () => { onChange(input.value.trim()); fit(input); });
    return input;
  }

  function conditionParts(condition, labelPrefix, onType) {
    const picker = el('select', { class: 'blank', 'aria-label': `${labelPrefix}: condition` },
      Object.keys(PHRASES).map((type) => el('option', { value: type, selected: type === condition.type }, PHRASES[type].lead)));
    picker.addEventListener('change', () => onType(picker.value));
    const parts = [picker];
    const tail = PHRASES[condition.type].tail;
    for (let i = 0; i < tail.length; i++) {
      const piece = tail[i];
      if (typeof piece === 'string') { parts.push(piece); continue; }
      const node = blank(piece[0], condition[piece[0]], (v) => { condition[piece[0]] = v; }, labelPrefix);
      const next = tail[i + 1];
      if (typeof next === 'string' && next.length && next[0] !== ' ') {
        // Keep "200" and "-day", or "10" and "%", on one line.
        const cut = next.indexOf(' ');
        const head = cut === -1 ? next : next.slice(0, cut);
        parts.push(glue(node, head), cut === -1 ? '' : next.slice(cut));
        i++;
      } else {
        parts.push(node);
      }
    }
    return parts;
  }

  function newCondition(type, previous) {
    const fresh = { type };
    for (const name of CONDITIONS[type].params) {
      fresh[name] = previous && previous[name] !== undefined && PARAM_LIMITS[name] ? previous[name] : CONDITIONS[type].defaults[name];
    }
    return fresh;
  }

  function render(focusKey) {
    const c = coin(draft.coin);
    const coinPicker = el('select', { class: 'blank', 'aria-label': 'Coin' },
      coins.map((x) => el('option', { value: x.code, selected: x.code === draft.coin }, x.name)));
    coinPicker.addEventListener('change', () => {
      draft.coin = coinPicker.value;
      draft.from = coin(draft.coin).default_from;
      render('coin');
    });
    coinPicker.dataset.key = 'coin';

    const buyParts = conditionParts(draft.buy, 'Buy when', (type) => {
      draft.buy = newCondition(type, draft.buy);
      render('buy');
    });
    buyParts[0].dataset.key = 'buy';

    const active = WAYS_OUT.filter((w) => draft.sell[w.key] !== undefined);
    const sellPieces = [];
    active.forEach((way, i) => {
      let body;
      if (way.key === 'after_days') {
        body = ['after ', blank('days', draft.sell.after_days, (v) => { draft.sell.after_days = v; }, 'Sell after'), ' days'];
      } else if (way.key === 'take_profit') {
        body = ['at a gain of ', glue(blank('percent', draft.sell.take_profit, (v) => { draft.sell.take_profit = v; }, 'Sell at a gain of'), '%')];
      } else if (way.key === 'stop_loss') {
        body = ['at a loss of ', glue(blank('percent', draft.sell.stop_loss, (v) => { draft.sell.stop_loss = v; }, 'Sell at a loss of'), '%')];
      } else {
        const parts = conditionParts(draft.sell.when, 'Sell when', (type) => {
          draft.sell.when = newCondition(type, draft.sell.when);
          render('sell-when');
        });
        parts[0].dataset.key = 'sell-when';
        body = ['when ', ...parts];
      }
      const remove = active.length > 1
        ? el('button', {
          type: 'button', class: 'way-remove', 'aria-label': `Remove this way out: ${way.add}`, title: 'Remove',
          onclick: () => { draft.sell[way.key] = undefined; render('add'); },
        }, '\u00d7')
        : null;
      sellPieces.push(el('span', { class: 'way' }, body, remove));
      if (i < active.length - 1) sellPieces.push(i === active.length - 2 ? ' or ' : ', ');
    });
    if (active.length > 1) sellPieces.push(', whichever comes first');

    const inactive = WAYS_OUT.filter((w) => draft.sell[w.key] === undefined);
    const addRow = inactive.length
      ? el('p', { class: 'rule-add' }, 'Add another way out: ',
        inactive.map((way, i) => [
          el('button', {
            type: 'button', class: 'link-button', 'data-key': i === 0 ? 'add' : null,
            onclick: () => {
              draft.sell[way.key] = typeof way.fallback === 'object' ? { ...way.fallback } : way.fallback;
              render(`way-${way.key}`);
            },
          }, way.add),
          i < inactive.length - 1 ? ', ' : '',
        ]))
      : null;

    const fromPicker = el('select', { class: 'blank blank--small', 'aria-label': 'Test from' },
      fromChoices(draft.coin).map((f) => el('option', { value: f.value, selected: f.value === draft.from }, f.label)));
    if (fromPicker.selectedIndex < 0) fromPicker.selectedIndex = 0;
    fromPicker.addEventListener('change', () => { draft.from = fromPicker.value; fit(fromPicker); });
    draft.from = fromPicker.value;

    const feeInput = el('input', {
      class: 'blank blank--small', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: draft.fee_percent, 'aria-label': 'Fee on each trade, in percent',
    });
    feeInput.addEventListener('input', () => { draft.fee_percent = feeInput.value.trim(); fit(feeInput); });

    fill(form, 
      el('p', { class: 'rule-sentence' },
        'Buy ', coinPicker, ' when ', buyParts, '. ',
        el('span', { class: 'rule-sell' }, 'Sell ', sellPieces, '.')),
      addRow,
      el('p', { class: 'rule-settings' },
        'Test from ', fromPicker, ` to ${day(c.prices_to)}, with a fee of `, feeInput, '% on each trade.'),
      el('div', { class: 'rule-actions' },
        el('button', { type: 'submit', class: 'button' }, 'Test this rule'),
        el('p', { class: 'rule-message', role: 'alert' }, message || '')),
    );
    for (const node of form.querySelectorAll('.blank')) fit(node);
    if (focusKey) {
      const target = form.querySelector(`[data-key="${focusKey}"]`)
        || (focusKey.startsWith('way-') ? form.querySelector('.rule-sell .way:last-of-type .blank') : null);
      if (target) target.focus();
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const hadFocus = form.contains(document.activeElement);
    const outcome = onTest(readRule());
    message = outcome && outcome.ok === false ? outcome.reason : null;
    const line = form.querySelector('.rule-message');
    if (line) line.textContent = message || '';
    // A test redraws the sentence. Put keyboard focus back where it was.
    if (hadFocus && !form.contains(document.activeElement)) {
      const button = form.querySelector('button[type="submit"]');
      if (button) button.focus({ preventScroll: true });
    }
  });

  // Fonts change the width of the words, so fit the blanks again once they load.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { for (const node of form.querySelectorAll('.blank')) fit(node); });
  }

  return { setFromRule, readRule };
}
