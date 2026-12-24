// Draws what $1,000 became, day by day: the rule against buying once and
// holding. The upright scale is logarithmic, so the same percent change is the
// same height anywhere on the chart.

import { svg, dollars } from './format.js';

const DAY_MS = 86400000;

function niceTicks(low, high) {
  // Powers of ten when the range is wide, otherwise 1-2-5 steps.
  const ticks = [];
  const decades = Math.log10(high / low);
  const steps = decades >= 2.2 ? [1] : decades >= 0.9 ? [1, 3] : [1, 2, 5];
  for (let p = Math.floor(Math.log10(low)) - 1; p <= Math.ceil(Math.log10(high)); p++) {
    for (const m of steps) {
      const v = m * 10 ** p;
      if (v >= low && v <= high) ticks.push(v);
    }
  }
  if (ticks.length > 6) return ticks.filter((_, i) => i % 2 === 0);
  return ticks;
}

function tickLabel(v) {
  if (v >= 1e6) return `$${Number((v / 1e6).toPrecision(2))}m`;
  if (v >= 1e3) return `$${Number((v / 1e3).toPrecision(2))}k`;
  return `$${Number(v.toPrecision(2))}`;
}

// Keeps the lowest and highest point of every bucket, so spikes survive.
function sample(values, buckets) {
  const n = values.length;
  if (n <= buckets * 2) return Array.from(values, (v, i) => [i, v]);
  const out = [];
  const size = n / buckets;
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor(b * size);
    const to = Math.min(n, Math.floor((b + 1) * size));
    let lo = from;
    let hi = from;
    for (let i = from; i < to; i++) {
      if (values[i] < values[lo]) lo = i;
      if (values[i] > values[hi]) hi = i;
    }
    if (lo === hi) out.push([lo, values[lo]]);
    else if (lo < hi) out.push([lo, values[lo]], [hi, values[hi]]);
    else out.push([hi, values[hi]], [lo, values[lo]]);
  }
  out.push([n - 1, values[n - 1]]);
  return out;
}

export function drawChart(container, result) {
  const width = Math.max(300, Math.floor(container.clientWidth));
  const height = width < 520 ? 220 : 280;
  const left = 46;
  const right = 10;
  const top = 10;
  const bandHeight = 6;
  const bottom = 34;
  const plotW = width - left - right;
  const plotH = height - top - bottom;

  const rule = result.curve.rule;
  const hold = result.curve.hold;
  const n = rule.length;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < n; i++) {
    low = Math.min(low, rule[i], hold[i]);
    high = Math.max(high, rule[i], hold[i]);
  }
  low = low * 1000 * 0.92;
  high = high * 1000 * 1.08;
  const logLow = Math.log10(low);
  const logSpan = Math.log10(high) - logLow;
  const x = (i) => left + (i / (n - 1)) * plotW;
  const y = (v) => top + plotH - ((Math.log10(v * 1000) - logLow) / logSpan) * plotH;
  const path = (values) => sample(values, Math.floor(plotW / 2))
    .map(([i, v], k) => `${k === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');

  const root = svg('svg', {
    viewBox: `0 0 ${width} ${height}`, width, height, role: 'img',
    'aria-label': `Chart of what 1,000 dollars became. With the rule: ${dollars(rule[n - 1] * 1000)}. Buying once and holding: ${dollars(hold[n - 1] * 1000)}.`,
  });

  // Upright scale.
  for (const tick of niceTicks(low, high)) {
    const ty = top + plotH - ((Math.log10(tick) - logLow) / logSpan) * plotH;
    root.append(
      svg('line', { x1: left, x2: width - right, y1: ty, y2: ty, class: tick === 1000 ? 'chart-start' : 'chart-grid' }),
      svg('text', { x: left - 8, y: ty + 4, 'text-anchor': 'end', class: 'chart-label' }, tickLabel(tick)),
    );
  }

  // Years along the bottom.
  const firstMs = Date.parse(`${result.curve.first_day}T00:00:00Z`);
  const firstYear = new Date(firstMs).getUTCFullYear();
  const lastYear = new Date(firstMs + (n - 1) * DAY_MS).getUTCFullYear();
  const yearStep = Math.max(1, Math.ceil((lastYear - firstYear + 1) / Math.max(2, Math.floor(plotW / 56))));
  for (let year = firstYear; year <= lastYear; year++) {
    const index = Math.round((Date.UTC(year, 0, 1) - firstMs) / DAY_MS);
    if (index < 0 || index > n - 1) continue;
    const tx = x(index);
    root.append(svg('line', { x1: tx, x2: tx, y1: top + plotH, y2: top + plotH + 4, class: 'chart-tick' }));
    if ((year - firstYear) % yearStep === 0 && tx < width - right - 16) {
      root.append(svg('text', { x: tx, y: height - 6, 'text-anchor': 'middle', class: 'chart-label' }, String(year)));
    }
  }

  // The days the rule held the coin, as a strip under the lines.
  const stripY = top + plotH + 8;
  root.append(svg('rect', { x: left, y: stripY, width: plotW, height: bandHeight, class: 'chart-strip-empty' }));
  for (const trade of result.trades) {
    const a = Math.round((Date.parse(`${trade.buy_day}T00:00:00Z`) - firstMs) / DAY_MS);
    const b = Math.round((Date.parse(`${trade.sell_day}T00:00:00Z`) - firstMs) / DAY_MS);
    root.append(svg('rect', { x: x(a).toFixed(1), y: stripY, width: Math.max(1, x(b) - x(a)).toFixed(1), height: bandHeight, class: 'chart-strip' }));
  }

  root.append(
    svg('path', { d: path(hold), class: 'chart-hold' }),
    svg('path', { d: path(rule), class: 'chart-rule' }),
  );
  container.replaceChildren(root);
}
