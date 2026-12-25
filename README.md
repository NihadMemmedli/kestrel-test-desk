# Kestrel Test Desk

Test a trading rule before you trade it.

A visitor writes a rule as one plain sentence. The page tests it on years of
daily prices, in the browser, and reports what would have happened and how much
that proves. Ordinary code produces every figure and the verdict.

Live: https://nihadmemmedli.github.io/kestrel-test-desk/

The page also carries an assistant built with the
[agentic-web](https://github.com/cognizant-ai-labs/agentic-web) kit. A visitor
says a rule in their own words and the assistant fills in the blanks and runs
the test. Other sites' agents can call the desk too: see `site/agents.html`.

## Layout

- `site/` is the whole site: static files, no build step, no server code.
  - `js/engine.js` is the test itself: pure functions, no page or network access.
  - `js/page.js` holds the page's operations. The form, the buttons and the
    assistant all call the same methods.
  - `js/builder.js`, `js/report.js`, `js/chart.js` draw the rule sentence, the
    result and the chart.
  - `data/prices-v1.json` is the price history (see below).
- `tests/` holds the tests of the engine and of the page's operations:
  `node --test tests/engine.test.mjs tests/page.test.mjs tests/actions.test.mjs tests/assistant.test.mjs`.
  The last one runs the published agent network on the kit's runtime with a
  scripted model.
- `tools/build_prices.mjs` rebuilds the price file.

## Run it

Serve `site/` with any static file server, for example:

    python3 -m http.server 8080 --bind 127.0.0.1 --directory site

## Prices

`site/data/prices-v1.json` holds one closing price a day in US dollars for
eight coins, from Coin Metrics Community Data (`PriceUSD`), used under
CC BY-NC 4.0 and rounded to six significant digits. That licence allows
non-commercial use with attribution. Rebuild the file with
`node tools/build_prices.mjs`.

## Fonts

Instrument Serif and Geist, both under the SIL Open Font License 1.1. The
licence texts are in `site/fonts/`.

## Not advice

The desk reports what happened in the past. It does not recommend any trade.

## Assistant

- `site/kestrel_test_desk.hocon` is the agent network: `test_desk` talks to the
  visitor, `desk_keeper` alone can remove all kept results, after the visitor
  confirms in a dialog.
- `site/site-actions.js` registers the page's operations as actions.
  `site/bridge/bridge-actions.js` shares three read-only ones with other sites.
- `site/runtime/` is the kit's browser runtime, copied unchanged.
- After editing the `.hocon` or `agent-manifest.json`, rebuild with the kit:
  `node <kit>/skills/agentify-website/scripts/build_network.mjs site/kestrel_test_desk.hocon --manifest site/agent-manifest.json`

## Licence

MIT for this project's own code. The runtime, the price data and the fonts keep
their own licences: see `NOTICE`.
