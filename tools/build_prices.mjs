// Builds site/data/prices-v1.json: one closing price a day for each coin.
// Source: Coin Metrics Community Data, PriceUSD, licensed CC BY-NC 4.0.
// Run on purpose, not on every build:  node tools/build_prices.mjs
// Needs Node.js 22 or newer. Writes the file only after every coin checks out.

import { writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../site/data/prices-v1.json');
const API = 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics';
const DAY_MS = 86400000;

// default_from is the first day the page tests from unless the visitor picks another.
const COINS = [
  { code: 'BTC', asset: 'btc', name: 'Bitcoin', default_from: '2014-01-01' },
  { code: 'ETH', asset: 'eth', name: 'Ether', default_from: '2016-01-01' },
  { code: 'SOL', asset: 'sol', name: 'Solana', default_from: '2021-01-01' },
  { code: 'XRP', asset: 'xrp', name: 'XRP', default_from: '2015-01-01' },
  { code: 'BNB', asset: 'bnb', name: 'BNB', default_from: '2018-01-01' },
  { code: 'DOGE', asset: 'doge', name: 'Dogecoin', default_from: '2015-01-01' },
  { code: 'ADA', asset: 'ada', name: 'Cardano', default_from: '2018-01-01' },
  { code: 'LTC', asset: 'ltc', name: 'Litecoin', default_from: '2014-01-01' },
];

function sixDigits(x) {
  return Number(x.toPrecision(6));
}

async function fetchCoin(coin) {
  const rows = [];
  let url = `${API}?assets=${coin.asset}&metrics=PriceUSD&frequency=1d&page_size=10000`;
  while (url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${coin.code}: the source answered ${response.status}`);
    const body = await response.json();
    rows.push(...body.data);
    url = body.next_page_url || null;
  }
  if (rows.length < 400) throw new Error(`${coin.code}: only ${rows.length} days came back`);
  const start = rows[0].time.slice(0, 10);
  const startMs = Date.parse(`${start}T00:00:00Z`);
  const closes = [];
  for (let i = 0; i < rows.length; i++) {
    const day = rows[i].time.slice(0, 10);
    const expected = new Date(startMs + i * DAY_MS).toISOString().slice(0, 10);
    if (day !== expected) throw new Error(`${coin.code}: expected ${expected} but got ${day}. The days must have no gaps.`);
    const price = Number(rows[i].PriceUSD);
    if (!Number.isFinite(price) || price <= 0) throw new Error(`${coin.code}: bad price on ${day}`);
    closes.push(sixDigits(price));
  }
  return { name: coin.name, start, default_from: coin.default_from, closes };
}

const coins = {};
let last = null;
for (const coin of COINS) {
  const series = await fetchCoin(coin);
  const end = new Date(Date.parse(`${series.start}T00:00:00Z`) + (series.closes.length - 1) * DAY_MS).toISOString().slice(0, 10);
  if (last === null) last = end;
  if (end !== last) throw new Error(`${coin.code} ends on ${end} but the others end on ${last}`);
  coins[coin.code] = series;
  console.log(`${coin.code}: ${series.closes.length} days, ${series.start} to ${end}`);
  await new Promise((r) => setTimeout(r, 700));
}

const file = {
  version: 1,
  what: 'One closing price a day in US dollars, taken at midnight UTC at the end of each day.',
  source: 'Coin Metrics Community Data (PriceUSD), https://coinmetrics.io/community-network-data/',
  licence: 'CC BY-NC 4.0, https://creativecommons.org/licenses/by-nc/4.0/',
  changes: 'Prices are rounded to six significant digits.',
  last_day: last,
  coins,
};
const text = `${JSON.stringify(file)}\n`;
await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, text);
console.log(`Wrote ${OUT}: ${text.length} bytes, sha256 ${createHash('sha256').update(text).digest('hex')}`);
