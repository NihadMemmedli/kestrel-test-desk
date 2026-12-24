// Small helpers for building page elements and writing numbers and dates.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// Replaces what a node holds. Unlike the browser's own replaceChildren it
// accepts nested lists and skips empty entries.
export function fill(node, ...children) {
  const kept = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false);
  node.replaceChildren(...kept.map((c) => (c instanceof Node ? c : document.createTextNode(String(c)))));
}

// 2026-12-23 -> 23 Dec 2026
export function day(text) {
  const [y, m, d] = text.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function dollars(amount) {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

export function price(amount) {
  if (amount >= 1000) return `$${Math.round(amount).toLocaleString('en-US')}`;
  if (amount >= 1) return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${Number(amount.toPrecision(3))}`;
}

// 12.34 -> +12.3%, -5 -> −5%
export function signedPercent(value) {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : 1;
  const body = abs.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: digits });
  if (value > 0) return `+${body}%`;
  if (value < 0) return `\u2212${body}%`;
  return '0%';
}

export function count(n) {
  return n.toLocaleString('en-US');
}
