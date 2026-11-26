// Shared logic used by BOTH the side panel and the background worker,
// so adding stocks and refreshing prices never depend on the worker being awake.
import { fetchQuotes, fetchSummary, fetchChart, ratingFromScore, pool } from './yahoo.js';
import { MAX } from './common.js';

const DAY = 86400e3;
export const DEFAULT_SETTINGS = { refreshMins: 60, notify: true, moveAlertPct: 5 };
export const DEFAULT_LIST = ['AAPL', 'MSFT', 'NVDA', 'BHP.AX', 'CBA.AX'].map((symbol) => ({ symbol }));

/** Seed the starter list/settings on first run (safe to call any time). */
export async function ensureDefaults() {
  const st = await chrome.storage.local.get(['watchlist', 'settings']);
  const set = {};
  if (!Array.isArray(st.watchlist)) set.watchlist = DEFAULT_LIST;
  if (!st.settings || Object.keys(DEFAULT_SETTINGS).some((k) => !(k in st.settings)))
    set.settings = { ...DEFAULT_SETTINGS, ...(st.settings || {}) };
  const { rate } = await chrome.storage.local.get('rate');
  if (!rate) set.rate = { installedAt: Date.now(), opens: 0, state: 'pending', snoozeUntil: 0 };
  if (Object.keys(set).length) await chrome.storage.local.set(set);
}

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

export async function refreshIfStale() {
  const [{ status }, s] = await Promise.all([chrome.storage.local.get('status'), getSettings()]);
  if (!status?.ts || Date.now() - status.ts > s.refreshMins * 60e3 - 60e3) return refresh();
}

export async function addSymbol(raw) {
  const symbol = String(raw || '').trim().toUpperCase();
  if (!/^[A-Z0-9.\-^=]{1,15}$/.test(symbol)) return { ok: false, error: 'Invalid symbol' };
  let { watchlist = [] } = await chrome.storage.local.get('watchlist');
  if (watchlist.some((w) => w.symbol === symbol)) return { ok: true, exists: true, symbol };
  if (watchlist.length >= MAX) return { ok: false, error: `Limit of ${MAX} stocks reached` };

  let c;
  try { c = await fetchChart(symbol); } catch { return { ok: false, error: `Couldn't find "${symbol}"` }; }
  const sym = c.symbol || symbol;

  ({ watchlist = [] } = await chrome.storage.local.get('watchlist')); // re-read after await
  if (watchlist.some((w) => w.symbol === sym)) return { ok: true, exists: true, symbol: sym };
  if (watchlist.length >= MAX) return { ok: false, error: `Limit of ${MAX} stocks reached` };
  const { quotes = {} } = await chrome.storage.local.get('quotes');
  quotes[sym] = { ...c, symbol: sym, ts: Date.now() };
  await chrome.storage.local.set({ watchlist: [...watchlist, { symbol: sym }], quotes });
  refresh({ symbols: [sym] }); // fill in rating/earnings in the background
  return { ok: true, symbol: sym };
}

let running = null;

export function refresh(opts = {}) {
  if (opts.symbols) return doRefresh(opts.symbols);
  if (!running) running = doRefresh(null).finally(() => { running = null; });
  return running;
}

async function doRefresh(only) {
  const { watchlist = [] } = await chrome.storage.local.get('watchlist');
  const syms = only || watchlist.map((w) => w.symbol);
  const full = !only;
  if (!syms.length) {
    if (full) await chrome.storage.local.set({ status: { state: 'ok', ts: Date.now() } });
    return { ok: true };
  }
  if (full) await chrome.storage.local.set({ status: { state: 'loading', startedAt: Date.now(), ts: (await chrome.storage.local.get('status')).status?.ts } });

  const now = Date.now();
  let quoteErr = null;
  const [q, charts] = await Promise.all([
    fetchQuotes(syms).catch((e) => { quoteErr = e; return {}; }),
    pool(syms, 6, (s) => fetchChart(s).catch(() => null)),
  ]);

  // Analyst consensus/target: refresh at most once a day per symbol.
  const { ratings = {} } = await chrome.storage.local.get('ratings');
  const stale = syms.filter((s) => !ratings[s] || now - ratings[s].ts > DAY);
  await pool(stale, 4, async (s) => {
    try { ratings[s] = { ...(await fetchSummary(s)), ts: now }; }
    catch { ratings[s] = { ...(ratings[s] || {}), ts: now - DAY + 3600e3 }; } // retry in ~1h
  });

  const store = await chrome.storage.local.get(['quotes', 'watchlist']);
  const quotes = store.quotes || {};
  let okCount = 0;
  syms.forEach((s, i) => {
    const c = charts[i], x = q[s], r = ratings[s] || {}, prev = quotes[s] || {};
    if (!c && !x) { quotes[s] = { ...prev, symbol: s, error: true }; return; }
    okCount++;
    quotes[s] = {
      symbol: s,
      name: x?.name || c?.name || prev.name || s,
      price: x?.price ?? c?.price,
      change: x?.change ?? c?.change,
      changePct: x?.changePct ?? c?.changePct,
      currency: x?.currency || c?.currency || prev.currency,
      marketState: x?.marketState ?? prev.marketState,
      earnings: x?.earnings ?? null,
      rating: ratingFromScore(r.mean) || x?.rating || null,
      analysts: r.count ?? null,
      target: r.target ?? null,
      spark: c?.spark?.length ? c.spark : prev.spark || [],
      ts: now,
    };
  });

  const update = { quotes, ratings };
  if (full) {
    const keep = new Set((store.watchlist || []).map((w) => w.symbol));
    for (const k of Object.keys(quotes)) if (!keep.has(k)) delete quotes[k];
    for (const k of Object.keys(ratings)) if (!keep.has(k)) delete ratings[k];
    update.status = okCount
      ? { state: 'ok', ts: now, partial: okCount < syms.length || !!quoteErr }
      : { state: 'error', ts: (await chrome.storage.local.get('status')).status?.ts, error: "Couldn't reach Yahoo Finance" };
  }
  await chrome.storage.local.set(update);
  await checkAlerts(store.watchlist || [], quotes, syms);
  return { ok: okCount > 0 };
}

async function checkAlerts(watchlist, quotes, syms) {
  const s = await getSettings();
  if (!s.notify) return;
  const today = new Date().toDateString();
  const { alerted = {} } = await chrome.storage.local.get('alerted');
  for (const k of Object.keys(alerted)) if (alerted[k] !== today) delete alerted[k];

  const fire = (sym, kind, title, message) => {
    const key = `${sym}|${kind}`;
    if (alerted[key] === today) return;
    alerted[key] = today;
    chrome.notifications.create(`${key}|${Date.now()}`, {
      type: 'basic', iconUrl: 'icons/icon128.png', title, message,
      contextMessage: 'PrimeStockFinder Tracker · click for details',
    });
  };

  for (const w of watchlist) {
    if (!syms.includes(w.symbol)) continue;
    const qt = quotes[w.symbol];
    if (!qt || qt.error || qt.price == null) continue;
    const pct = qt.changePct;
    if (s.moveAlertPct > 0 && pct != null && Math.abs(pct) >= s.moveAlertPct) {
      fire(w.symbol, pct > 0 ? 'up' : 'down',
        `${w.symbol} ${pct > 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(2)}% today`,
        `${qt.name} is at ${qt.price.toFixed(2)} ${qt.currency || ''}`.trim());
    }
    if (w.above && qt.price >= w.above) fire(w.symbol, 'above', `${w.symbol} hit ${qt.price.toFixed(2)}`, `Above your alert of ${w.above}`);
    if (w.below && qt.price <= w.below) fire(w.symbol, 'below', `${w.symbol} fell to ${qt.price.toFixed(2)}`, `Below your alert of ${w.below}`);
  }
  await chrome.storage.local.set({ alerted });
}
