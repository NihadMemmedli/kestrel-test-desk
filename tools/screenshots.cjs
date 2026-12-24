// Takes pictures of the site for review and for the contest entry.
//   PLAYWRIGHT=/path/to/node_modules/playwright node tools/screenshots.cjs http://127.0.0.1:18431 out/
const { chromium, devices } = require(process.env.PLAYWRIGHT || 'playwright');
const path = require('node:path');
const fs = require('node:fs');

const base = process.argv[2] || 'http://127.0.0.1:18431';
const outDir = process.argv[3] || 'out';

// The 200-day average rule: beats holding, with weak evidence.
const RULE = { coin: 'BTC', buy: { type: 'above_average', days: 200 }, sell: { when: { type: 'below_average', days: 200 } } };
const hash = `#rule=${Buffer.from(JSON.stringify(RULE)).toString('base64url')}`;

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  const problems = [];
  async function shot(name, contextOptions, url, { fullPage = true } = {}) {
    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name}: ${m.text()}`); });
    await page.goto(base + url);
    await page.waitForSelector(url.startsWith('/how') ? '#coins table' : '.verdict');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 0) problems.push(`${name}: sideways overflow ${overflow}px`);
    await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage });
    await context.close();
  }
  await shot('desk-desktop', { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }, `/index.html${hash}`);
  await shot('desk-desktop-top', { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }, `/index.html${hash}`, { fullPage: false });
  await shot('desk-example', { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }, '/index.html', { fullPage: false });
  await shot('desk-phone', devices['iPhone 15'], `/index.html${hash}`);
  await shot('how-desktop', { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }, '/how.html');
  await browser.close();
  console.log(problems.length ? problems.join('\n') : 'no page errors, no sideways overflow');
  process.exit(problems.length ? 1 : 0);
})();
