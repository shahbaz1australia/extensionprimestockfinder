// Yahoo Finance client. Runs locally in the browser; no server of our own is involved.
// Uses the public (unofficial) endpoints that finance.yahoo.com itself uses.

const Q1 = 'https://query1.finance.yahoo.com';
const Q2 = 'https://query2.finance.yahoo.com';

let crumbMem = null;

async function getCrumb(force = false) {
  if (!force) {
    if (crumbMem) return crumbMem;
    const s = await chrome.storage.session.get('crumb');
    if (s.crumb) return (crumbMem = s.crumb);
  }
  // fc.yahoo.com sets the session cookie that the crumb is tied to (it usually answers 404; that's fine).
  try { await fetch('https://fc.yahoo.com/', { credentials: 'include' }); } catch { /* ignore */ }
  const r = await fetch(`${Q1}/v1/test/getcrumb`, { credentials: 'include' });
  if (!r.ok) throw new Error(`crumb ${r.status}`);
  const c = (await r.text()).trim();
  if (!c || c.length > 64 || c.includes('<')) throw new Error('bad crumb');
  crumbMem = c;
  await chrome.storage.session.set({ crumb: c });
  return c;
}

/** Map a 1 (strong buy) … 5 (strong sell) consensus score to a label. */
export function ratingFromScore(score) {
  if (score == null || !isFinite(score)) return null;
  const label =
    score <= 1.5 ? 'Strong Buy' :
    score <= 2.5 ? 'Buy' :
    score <= 3.5 ? 'Hold' :
    score <= 4.5 ? 'Sell' : 'Strong Sell';
  return { score: Math.round(score * 10) / 10, label };
}

function parseAvgRating(s) {
  // e.g. "2.1 - Buy"
  if (!s) return null;
  const n = parseFloat(String(s));
  return ratingFromScore(n);
}

function nextEarnings(q) {
  const now = Date.now() / 1000;
  const cands = [q.earningsTimestamp, q.earningsTimestampStart, q.earningsTimestampEnd]
    .filter((t) => typeof t === 'number' && t > now - 86400);
  return cands.length ? Math.min(...cands) * 1000 : null;
}

/** Batched quotes (price, day change, analyst rating, earnings date). Needs a crumb. */
export async function fetchQuotes(symbols) {
  const out = {};
  if (!symbols.length) return out;
  for (let attempt = 0; attempt < 2; attempt++) {
    const crumb = await getCrumb(attempt > 0);
    const url = `${Q1}/v7/finance/quote?symbols=${encodeURIComponent(symbols.join(','))}&crumb=${encodeURIComponent(crumb)}`;
    const r = await fetch(url, { credentials: 'include' });
    if ((r.status === 401 || r.status === 403) && attempt === 0) continue; // stale crumb: retry once
    if (!r.ok) throw new Error(`quote ${r.status}`);
    const j = await r.json();
    for (const q of j?.quoteResponse?.result || []) {
      out[q.symbol] = {
        name: q.longName || q.shortName || q.symbol,
        price: q.regularMarketPrice,
        change: q.regularMarketChange,
        changePct: q.regularMarketChangePercent,
        currency: q.currency,
        marketState: q.marketState,
        quoteType: q.quoteType,
        rating: parseAvgRating(q.averageAnalystRating),
        earnings: nextEarnings(q),
      };
    }
    return out;
  }
  return out;
}

/** Analyst consensus + target price (changes slowly; callers cache it for a day). */
export async function fetchSummary(symbol) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const crumb = await getCrumb(attempt > 0);
    const url = `${Q2}/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=financialData&crumb=${encodeURIComponent(crumb)}`;
    const r = await fetch(url, { credentials: 'include' });
    if ((r.status === 401 || r.status === 403) && attempt === 0) continue;
    if (r.status === 404) return { mean: null, count: null, target: null };
    if (!r.ok) throw new Error(`summary ${r.status}`);
    const fd = (await r.json())?.quoteSummary?.result?.[0]?.financialData || {};
    return {
      mean: fd.recommendationMean?.raw ?? null,
      count: fd.numberOfAnalystOpinions?.raw ?? null,
      target: fd.targetMeanPrice?.raw ?? null,
    };
  }
  return { mean: null, count: null, target: null };
}

/** 5-day hourly chart. No crumb needed. Also gives price/change, so it is the fallback source. */
export async function fetchChart(symbol) {
  const url = `${Q2}/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=60m&includePrePost=false`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`chart ${symbol} ${r.status}`);
  const j = await r.json();
  const res = j?.chart?.result?.[0];
  if (!res) throw new Error(j?.chart?.error?.description || `No data for ${symbol}`);
  const m = res.meta || {};
  const ts = res.timestamp || [];
  const closes = res.indicators?.quote?.[0]?.close || [];
  const off = m.gmtoffset || 0;

  const pts = [];
  for (let i = 0; i < ts.length; i++) if (closes[i] != null) pts.push([ts[i], closes[i]]);

  // Last close of each trading day (exchange-local), for a fallback daily change.
  const days = new Map();
  for (const [t, c] of pts) days.set(Math.floor((t + off) / 86400), c);
  const keys = [...days.keys()];
  const vals = [...days.values()];
  const price = m.regularMarketPrice ?? pts.at(-1)?.[1];
  const todayKey = m.regularMarketTime ? Math.floor((m.regularMarketTime + off) / 86400) : keys.at(-1);
  let prevClose = todayKey === keys.at(-1) ? vals.at(-2) : vals.at(-1);
  if (prevClose == null) prevClose = m.chartPreviousClose;
  const change = price != null && prevClose ? price - prevClose : null;

  return {
    symbol: (m.symbol || symbol).toUpperCase(),
    name: m.longName || m.shortName || m.symbol || symbol,
    currency: m.currency,
    price,
    change,
    changePct: change != null ? (change / prevClose) * 100 : null,
    spark: pts.map((p) => Math.round(p[1] * 10000) / 10000),
  };
}

/** Symbol search for autocomplete, limited to US listings and ASX (.AX). */
export async function search(q) {
  const url = `${Q2}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0&listsCount=0&enableFuzzyQuery=false`;
  const r = await fetch(url);
  if (!r.ok) return [];
  const j = await r.json();
  return (j.quotes || [])
    .filter((x) => x.symbol && (x.quoteType === 'EQUITY' || x.quoteType === 'ETF'))
    .filter((x) => !x.symbol.includes('.') || x.symbol.endsWith('.AX'))
    .slice(0, 7)
    .map((x) => ({
      symbol: x.symbol,
      name: x.longname || x.shortname || x.symbol,
      exch: x.symbol.endsWith('.AX') ? 'ASX' : (x.exchDisp || 'US'),
    }));
}

/** Run fn over items with limited concurrency; returns results in order. */
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}
