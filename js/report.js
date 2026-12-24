// The result slip: the verdict, the chart, the checks and the details.

import { el, fill, day, dollars, price, signedPercent, count } from './format.js';
import { drawChart } from './chart.js';

const STATUS_WORDS = { ok: 'Holds', weak: 'Weak', fail: 'Fails', note: 'Fact' };

let observed = null;

function verdictTone(code) {
  if (code === 'held_up') return 'good';
  if (code === 'beat_holding_weak_evidence') return 'mixed';
  if (code === 'lost_money' || code === 'less_than_holding') return 'bad';
  return 'unknown';
}

function yearTable(result) {
  return el('table', { class: 'table' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col' }, 'Year'),
      el('th', { scope: 'col', class: 'num' }, 'With the rule'),
      el('th', { scope: 'col', class: 'num' }, 'Holding'))),
    el('tbody', {}, result.years.map((y) => el('tr', {},
      el('th', { scope: 'row' }, String(y.year)),
      el('td', { class: `num ${y.rule_percent > y.hold_percent ? 'ahead' : ''}` }, signedPercent(y.rule_percent)),
      el('td', { class: `num ${y.hold_percent > y.rule_percent ? 'ahead' : ''}` }, signedPercent(y.hold_percent))))));
}

function tradeTable(result) {
  return el('div', { class: 'table-scroll' }, el('table', { class: 'table' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col' }, 'Bought'),
      el('th', { scope: 'col', class: 'num' }, 'At'),
      el('th', { scope: 'col' }, 'Sold'),
      el('th', { scope: 'col', class: 'num' }, 'At'),
      el('th', { scope: 'col', class: 'num' }, 'Result'),
      el('th', { scope: 'col', class: 'num' }, 'Days'),
      el('th', { scope: 'col' }, 'Ended by'))),
    el('tbody', {}, result.trades.map((t) => el('tr', {},
      el('td', {}, day(t.buy_day)),
      el('td', { class: 'num' }, price(t.buy_price)),
      el('td', {}, day(t.sell_day)),
      el('td', { class: 'num' }, price(t.sell_price)),
      el('td', { class: `num ${t.result_percent >= 0 ? 'up' : 'down'}` }, signedPercent(t.result_percent)),
      el('td', { class: 'num' }, String(t.days_held)),
      el('td', {}, t.ended_by))))));
}

export function renderEmpty(container, text) {
  fill(container, el('p', { class: 'slip-empty' }, text));
  container.hidden = false;
}

export function renderReport(container, result, page, { example = false } = {}) {
  const state = page.getState();
  const dataset = page.dataset();
  const figures = state.last_result ? state.last_result.figures_to_quote : null;
  const link = page.linkFor(result.rule);
  const alreadyKept = page.kept().some((k) => JSON.stringify(k.rule) === JSON.stringify(result.rule));
  const tries = page.rulesTested();

  const chartBox = el('div', { class: 'chart' });
  const keepButton = el('button', { type: 'button', class: 'button button--quiet', disabled: alreadyKept }, alreadyKept ? 'Kept' : 'Keep this result');
  keepButton.addEventListener('click', () => {
    const outcome = page.keepResult();
    if (outcome.ok) { keepButton.textContent = 'Kept'; keepButton.disabled = true; } else { keepNote.textContent = outcome.reason; }
  });
  const keepNote = el('span', { class: 'action-note', role: 'status' });
  const copyButton = el('button', { type: 'button', class: 'button button--quiet' }, 'Copy a link to this test');
  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(link);
      copyButton.textContent = 'Link copied';
    } catch {
      keepNote.textContent = 'Copy the link from "Check this result yourself" below.';
    }
  });

  const checks = result.checks.filter((c) => c.id !== 'against_holding');

  fill(container, 
    el('header', { class: 'slip-head' },
      example ? el('p', { class: 'slip-example' }, 'An example to start from. Change any blank above and test your own rule.') : null,
      el('p', { class: 'slip-rule' }, result.rule_in_words),
      el('p', { class: 'slip-period' },
        `Tested on ${count(result.period.days)} days of prices, ${day(result.period.from)} to ${day(result.period.to)}, with a fee of ${result.rule.fee_percent}% on each trade.`,
        result.notes.length ? ` ${result.notes.join(' ')}` : '')),
    el('h2', { class: `verdict verdict--${verdictTone(result.verdict.code)}` }, result.verdict.text),
    el('dl', { class: 'became' },
      el('div', { class: 'became-item became-item--rule' },
        el('dt', {}, '$1,000 with the rule'),
        el('dd', {}, dollars(result.summary.rule_1000_became))),
      el('div', { class: 'became-item became-item--hold' },
        el('dt', {}, '$1,000 bought once and held'),
        el('dd', {}, dollars(result.summary.hold_1000_became)))),
    el('figure', { class: 'chart-figure' },
      chartBox,
      el('figcaption', {}, 'Each step up the side is ten times more money, so equal percent moves look equal. The strip under the chart marks the days the rule held the coin.')),
    el('h3', { class: 'slip-sub' }, 'How much does this prove?'),
    el('ul', { class: 'checks' }, checks.map((c) => el('li', { class: `check check--${c.status}` },
      el('span', { class: 'check-mark', 'aria-hidden': 'true' }),
      el('span', { class: 'check-word' }, `${STATUS_WORDS[c.status]}. `),
      c.text))),
    tries > 1
      ? el('p', { class: 'tries' }, `You have tested ${tries} rules in this visit. The best of several tries always looks better than it really is, so trust a rule less the more you had to search for it.`)
      : null,
    el('details', { class: 'more' }, el('summary', {}, 'Year by year'), yearTable(result)),
    result.trades.length
      ? el('details', { class: 'more' }, el('summary', {}, `All ${count(result.trades.length)} ${result.trades.length === 1 ? 'trade' : 'trades'}`), tradeTable(result))
      : null,
    el('details', { class: 'more' },
      el('summary', {}, 'Check this result yourself'),
      el('p', {}, 'The same rule on the same price file always gives the same figures. Anyone, or any site\'s agent, can run it again from this link:'),
      el('input', { class: 'link-field', type: 'text', readonly: true, value: link, 'aria-label': 'Link to this test', onfocus: (e) => e.target.select() }),
      el('p', {}, `Engine ${state.last_result ? state.last_result.tested_on.engine : ''}. Prices to ${day(dataset.last_day)}. Price file fingerprint (SHA-256): `,
        el('code', { class: 'fingerprint' }, dataset.sha256 || 'not available in this browser'), '.'),
      figures ? el('pre', { class: 'figures', 'aria-label': 'Figures to quote' }, JSON.stringify(figures, null, 2)) : null),
    el('div', { class: 'slip-actions' }, keepButton, copyButton, keepNote),
    el('p', { class: 'slip-foot' }, 'This is what happened in the past. It is not a forecast and not advice.'),
  );
  container.hidden = false;

  drawChart(chartBox, result);
  if (observed) observed.disconnect();
  if (typeof ResizeObserver === 'function') {
    let lastWidth = chartBox.clientWidth;
    observed = new ResizeObserver(() => {
      if (Math.abs(chartBox.clientWidth - lastWidth) > 4) {
        lastWidth = chartBox.clientWidth;
        drawChart(chartBox, result);
      }
    });
    observed.observe(chartBox);
  }
}

export function renderKept(container, page, { onOpen }) {
  const kept = page.kept();
  if (kept.length === 0) {
    container.hidden = true;
    fill(container);
    return;
  }
  const note = el('p', { class: 'action-note', role: 'status' });
  fill(container, 
    el('h2', { class: 'kept-title' }, 'Kept results'),
    el('p', { class: 'kept-where' }, 'These are stored in this browser only.'),
    el('ul', { class: 'kept-list' }, kept.map((k) => el('li', {},
      el('button', { type: 'button', class: 'kept-open', onclick: () => onOpen(k.rule) },
        el('span', { class: 'kept-rule' }, k.rule_in_words),
        el('span', { class: 'kept-verdict' }, ` ${k.verdict}`)),
      el('button', {
        type: 'button', class: 'way-remove', 'aria-label': `Remove kept result: ${k.rule_in_words}`, title: 'Remove', onclick: () => page.removeKept(k.id),
      }, '\u00d7')))),
    el('button', {
      type: 'button', class: 'link-button',
      onclick: () => {
        const check = page.checkRemoveAllKept();
        if (!check.ok) { note.textContent = check.reason; return; }
        const sure = globalThis.confirm(`Remove all ${check.would_remove} kept results from this browser? This can't be undone.`);
        if (sure) page.removeAllKept(check.kept_version);
      },
    }, 'Remove all kept results'),
    note,
  );
  container.hidden = false;
}
