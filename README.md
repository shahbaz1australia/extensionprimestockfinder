# PrimeStockFinder Portfolio Tracker (Chrome extension)

A side-panel watchlist for up to 50 US and ASX stocks. All data is fetched locally from Yahoo Finance.

- **Edge Add-ons:** https://microsoftedge.microsoft.com/addons/detail/lnogehicopckifbomlpleihblloekejj
- **Chrome Web Store:** https://chromewebstore.google.com/detail/eapoinodlkageimljlgcjnbekmegjfce (in review)
- **Website:** https://primestockfinder.com

Features: day change ▲▼, analyst consensus (Strong Buy … Sell), 5-day mini chart, hourly auto-refresh, price/move alerts, optional holdings P/L, earnings-soon badge, CSV import/export, "Track" button on primestockfinder.com stock pages, rate-us prompt.

## Layout
```
extension/          the extension itself (this folder is what gets zipped)
  manifest.json     MV3 manifest
  background.js     service worker: hourly alarm, refresh, alerts, add-symbol
  yahoo.js          Yahoo Finance client (quote, chart, quoteSummary, search)
  common.js         shared constants + PrimeStockFinder.com link builder
  core.js           add-stock + refresh + alerts (shared by panel and worker)
  rate.js           rate-us prompt logic
  sidepanel.*       the UI
  content.js        "Track" button on primestockfinder.com/stock/* and /asx/*
store/              Chrome Web Store listing text + privacy policy
tools/              make_icons.py (regenerate icons), package.py (build zip)
dist/               built upload zip
```

## Try it locally
1. Open `chrome://extensions`, turn on **Developer mode**.
2. Click **Load unpacked** and pick the `extension/` folder.
3. Click the extension's toolbar icon. The side panel opens.

## Publish
1. `python tools/package.py` writes `dist/primestockfinder-tracker-<version>.zip`.
2. Host `store/PRIVACY.md` on primestockfinder.com (for example `/extension-privacy.html`).
3. In the Chrome Web Store Developer Dashboard (one-time US$5 fee), upload the zip and paste the text from `store/LISTING.md`.
4. Bump `version` in `manifest.json` for each update.

## Data sources
| What | Endpoint | Frequency |
|---|---|---|
| Price, day change, rating, earnings date | `v7/finance/quote` (batched, needs crumb) | every refresh |
| 5-day hourly chart, and fallback price | `v8/finance/chart` | every refresh |
| Analyst consensus, count, target price | `v10/finance/quoteSummary` | once a day per stock |
| Search autocomplete | `v1/finance/search` | as you type |

If the crumb or quote call fails (for example a 429 rate limit), prices and charts still come from the chart endpoint. Only the ratings go missing until the next refresh.
