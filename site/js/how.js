// Fills in the list of coins and the last day from the price file itself, so
// the page can't fall out of step with the data.

import { loadDataset } from './data.js';
import { ruleOptions } from './engine.js';
import { el, fill, day } from './format.js';

const coins = document.getElementById('coins');
const note = document.getElementById('prices-note');

loadDataset().then((dataset) => {
  const options = ruleOptions(dataset);
  note.append(` It has one price a day for ${options.coins.length} coins, up to ${day(dataset.last_day)}.`);
  fill(coins, el('table', { class: 'table' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col' }, 'Coin'),
      el('th', { scope: 'col' }, 'Prices from'),
      el('th', { scope: 'col' }, 'A test starts from'))),
    el('tbody', {}, options.coins.map((c) => el('tr', {},
      el('th', { scope: 'row' }, c.name),
      el('td', {}, day(c.prices_from)),
      el('td', {}, day(c.default_from)))))),
  el('p', {}, 'Price file fingerprint (SHA-256): ', el('code', {}, dataset.sha256 || 'not available in this browser'), '.'));
}).catch(() => {
  // The page reads fine without the table.
});
