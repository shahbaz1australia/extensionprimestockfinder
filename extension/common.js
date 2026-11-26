export const MAX = 50;
export const SITE = 'https://primestockfinder.com';

/** Link to the stock's page on PrimeStockFinder.com (US: /stock/AAPL, ASX: /asx/BHP). */
export const psfUrl = (sym) =>
  (sym.endsWith('.AX')
    ? `${SITE}/asx/${encodeURIComponent(sym.slice(0, -3))}`
    : `${SITE}/stock/${encodeURIComponent(sym)}`) + '?utm_source=chrome-extension';
