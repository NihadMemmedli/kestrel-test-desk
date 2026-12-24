// Starts the page: loads prices, builds the rule sentence, shows results.

import { page } from './page.js';
import { mountBuilder, EXAMPLES } from './builder.js';
import { renderReport, renderEmpty, renderKept } from './report.js';
import { el, fill } from './format.js';

const form = document.getElementById('rule-form');
const examples = document.getElementById('examples');
const slip = document.getElementById('slip');
const kept = document.getElementById('kept');
const announce = document.getElementById('announce');

async function start() {
  const loaded = await page.ready();
  if (!loaded) {
    fill(form, el('p', { class: 'rule-message', role: 'alert' },
      'The price history did not load, so nothing can be tested right now. Reload the page to try again.'));
    return;
  }

  const builder = mountBuilder(form, page, {
    onTest: (rule) => page.testRule(rule),
  });

  page.subscribe((what) => {
    if (what === 'rule' || what === 'result') {
      const state = page.getState();
      if (state.rule_in_form) builder.setFromRule(state.rule_in_form);
    }
    if (what === 'result') {
      renderReport(slip, page.lastResult(), page, { example: page.lastResultIsExample() });
      if (!page.lastResultIsExample()) announce.textContent = `Tested. ${page.lastResult().verdict.text}`;
    }
    if (what === 'kept') {
      renderKept(kept, page, { onOpen: openRule });
      if (page.lastResult()) renderReport(slip, page.lastResult(), page, { example: page.lastResultIsExample() });
    }
  });

  function openRule(rule) {
    const outcome = page.testRule(rule);
    if (outcome.ok) slip.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    return outcome;
  }

  fill(examples, 
    el('span', { class: 'examples-label' }, 'Or start from a well-known rule: '),
    EXAMPLES.map((example, i) => [
      el('button', { type: 'button', class: 'link-button', onclick: () => page.testRule(example.rule) }, example.name),
      i < EXAMPLES.length - 1 ? ', ' : '.',
    ]),
  );

  renderKept(kept, page, { onOpen: openRule });

  const fromAddress = page.ruleFromAddress();
  if (fromAddress) {
    const outcome = page.testRule(fromAddress);
    if (outcome.ok) return;
    renderEmpty(slip, `The link's rule could not be tested: ${outcome.reason}`);
  }
  // Nothing asked for yet: show a worked example, so the page is never empty.
  page.testRule(EXAMPLES[0].rule, { example: true });
}

window.addEventListener('hashchange', () => {
  const rule = page.ruleFromAddress();
  if (rule && page.isReady()) page.testRule(rule);
});

start();
