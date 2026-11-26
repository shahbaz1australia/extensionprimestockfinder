# Chrome Web Store listing: copy and paste

## Name
PrimeStockFinder Portfolio Tracker

## Summary (max 132 chars)
Track up to 50 US & ASX stocks in a side panel: daily moves, analyst Buy/Sell ratings and 5-day charts. By PrimeStockFinder.com

## Category
Tools (or Productivity)

## Language
English

## Description
Keep an eye on your watchlist without leaving the page you're on.

PrimeStockFinder Portfolio Tracker opens in Chrome's side panel and shows up to 50 US and ASX (Australian) stocks at a glance:

▲▼ Up or down today: price and % change, colour-coded
⭐ Analyst consensus: Strong Buy / Buy / Hold / Sell
📈 5-day mini chart for every stock
🔔 Desktop alerts for big daily moves or your own price targets
📅 Earnings-soon badge when a company reports within 7 days
💼 Optional holdings: enter shares and average cost to see value and profit/loss in USD and AUD
🔄 Refreshes automatically every hour (adjustable), or on demand

Also included:
• Search-as-you-type to add US tickers (AAPL, NVDA) or ASX codes (BHP.AX, CBA.AX)
• Filter by US or ASX; sort by top movers, rating or name
• Import and export your list as CSV
• Light and dark mode
• "Track" button on PrimeStockFinder.com stock pages adds a stock in one click
• Every stock links to its full research page on PrimeStockFinder.com

Private by design: your list and holdings stay on your computer. No account and no tracking. Market data is fetched directly from Yahoo Finance.

Discover AI-curated stock ideas at https://primestockfinder.com

Disclaimer: Data may be delayed. Analyst ratings are third-party consensus. For information and educational purposes only; this is not investment advice.

## Website
https://primestockfinder.com

## Privacy policy URL
Publish store/PRIVACY.md on the site, e.g. https://primestockfinder.com/extension-privacy.html

---

## Privacy practices tab

**Single purpose:**
Shows a personal watchlist of up to 50 US and ASX stocks in Chrome's side panel, with each stock's daily price change, analyst rating and 5-day chart.

**Permission justifications:**
- `sidePanel`: The extension's whole interface is a side panel.
- `storage`: Saves the user's watchlist, optional holdings, alert levels, settings and cached prices locally.
- `alarms`: Refreshes prices on a schedule (every hour by default) while the browser is open.
- `notifications`: Optional desktop alerts when a tracked stock moves more than a set % or crosses a user-set price.
- Host permissions `query1.finance.yahoo.com`, `query2.finance.yahoo.com`, `fc.yahoo.com`: Fetch stock prices, charts, analyst ratings and symbol search results from Yahoo Finance. `fc.yahoo.com` provides the session cookie Yahoo requires for its quote endpoint.
- Content script on `primestockfinder.com/stock/*` and `/asx/*`: Adds a "Track" button to the publisher's own stock pages. It reads only the page URL.

**Remote code:** No, I am not using remote code. (All JS is bundled; only JSON data is fetched.)

**Data usage:** Do not tick any categories. The extension does not collect or transmit user data to the developer. Tick all three certifications.

---

## Assets you need to upload
- Icon 128×128: `extension/icons/icon128.png`
- At least 1 screenshot, 1280×800 or 640×400 (screenshot the side panel next to a website)
- Optional small promo tile 440×280
