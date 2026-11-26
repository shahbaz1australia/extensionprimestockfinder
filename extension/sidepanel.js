import { search } from './yahoo.js';
import { addSymbol, refresh, refreshIfStale, ensureDefaults } from './core.js';
import { MAX, psfUrl } from './common.js';
import { reviewUrl, countOpenAndCheck, setRateState } from './rate.js';

const $ = (s) => document.querySelector(s);
const state = { watchlist: [], quotes: {}, settings: {}, status: {} };
const ui = { filter: 'all', sort: 'default', open: null };
let pendingRender = false;

/* ---------- tiny DOM helper ---------- */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

/* ---------- formatting ---------- */
const fmtCache = new Map();
function money(v, cur = 'USD', compact = false) {
  if (v == null || !isFinite(v)) return '—';
  const small = Math.abs(v) < 1 && !compact;
  const key = `${cur}|${small}|${compact}`;
  if (!fmtCache.has(key)) {
    try {
      fmtCache.set(key, new Intl.NumberFormat(undefined, {
        style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol',
        minimumFractionDigits: compact ? 0 : small ? 3 : 2,
        maximumFractionDigits: compact ? 0 : small ? 4 : 2,
      }));
    } catch {
      fmtCache.set(key, new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }));
    }
  }
  return fmtCache.get(key).format(v);
}
const pct = (v) => (v == null || !isFinite(v) ? '—' : `${Math.abs(v).toFixed(2)}%`);
const dir = (v) => (v == null || Math.abs(v) < 0.005 ? 'flat' : v > 0 ? 'up' : 'down');
const arrow = (v) => ({ up: '▲', down: '▼', flat: '•' })[dir(v)];
const isAsx = (s) => s.endsWith('.AX');
const ticker = (s) => (isAsx(s) ? s.slice(0, -3) : s);
const time = (ts) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function chipFor(r) {
  if (!r) return h('span', { class: 'chip none', title: 'No analyst coverage' }, '—');
  const cls = r.score <= 2.5 ? 'buy' : r.score <= 3.5 ? 'hold' : 'sell';
  const short = { 'Strong Buy': 'Str Buy', 'Strong Sell': 'Str Sell' }[r.label] || r.label;
  return h('span', { class: `chip ${cls}`, title: `Analyst consensus: ${r.label} (${r.score} on a 1–5 scale, 1 = Strong Buy)` }, short);
}

function sparkline(data, up) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('viewBox', '0 0 64 26');
  svg.setAttribute('aria-hidden', 'true');
  if (!data || data.length < 2) return svg;
  const min = Math.min(...data), max = Math.max(...data), span = max - min || 1;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * 62 + 1).toFixed(1)},${(24 - ((v - min) / span) * 22).toFixed(1)}`);
  const color = up ? 'var(--up)' : 'var(--down)';
  const area = document.createElementNS(NS, 'polygon');
  area.setAttribute('points', `1,26 ${pts.join(' ')} 63,26`);
  area.setAttribute('fill', color);
  area.setAttribute('opacity', '0.12');
  const line = document.createElementNS(NS, 'polyline');
  line.setAttribute('points', pts.join(' '));
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', color);
  line.setAttribute('stroke-width', '1.5');
  line.setAttribute('stroke-linejoin', 'round');
  svg.append(area, line);
  return svg;
}

/* ---------- render ---------- */
function visibleItems() {
  let items = state.watchlist.map((w, i) => ({ w, q: state.quotes[w.symbol] || {}, i }));
  if (ui.filter === 'us') items = items.filter((x) => !isAsx(x.w.symbol));
  if (ui.filter === 'asx') items = items.filter((x) => isAsx(x.w.symbol));
  const by = {
    change: (a, b) => (b.q.changePct ?? -1e9) - (a.q.changePct ?? -1e9),
    rating: (a, b) => (a.q.rating?.score ?? 9) - (b.q.rating?.score ?? 9),
    name: (a, b) => a.w.symbol.localeCompare(b.w.symbol),
  }[ui.sort];
  if (by) items.sort(by);
  return items;
}

function render() {
  // Don't rebuild the list while the user is typing in a holdings/alert field.
  if (document.activeElement?.matches?.('#list input')) { pendingRender = true; return; }
  pendingRender = false;
  const items = visibleItems();
  $('#count').textContent = `${state.watchlist.length}/${MAX}`;
  document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.filter === ui.filter));
  $('#sortSel').value = ui.sort;
  renderSummary(items);
  renderStatus();

  const list = $('#list');
  list.replaceChildren();
  if (!state.watchlist.length) {
    list.append(h('div', { class: 'empty' }, 'Your list is empty. Add a US ticker (AAPL) or an ASX code (BHP.AX) above.'));
    return;
  }
  if (!items.length) {
    list.append(h('div', { class: 'empty' }, `No ${ui.filter.toUpperCase()} stocks in your list.`));
    return;
  }
  for (const { w, q } of items) {
    list.append(renderRow(w, q));
    if (ui.open === w.symbol) list.append(renderDetail(w, q));
  }
}

function renderRow(w, q) {
  const d = dir(q.changePct);
  const soon = q.earnings && q.earnings - Date.now() < 7 * 86400e3 && q.earnings > Date.now() - 86400e3;
  const days = soon ? Math.max(0, Math.round((q.earnings - Date.now()) / 86400e3)) : 0;
  return h('div', {
    class: `row${ui.open === w.symbol ? ' open' : ''}${q.error ? ' err' : ''}`,
    tabindex: '0',
    onclick: () => toggle(w.symbol),
    onkeydown: (e) => { if (e.key === 'Enter') toggle(w.symbol); },
  },
    h('div', { class: 'left' },
      h('div', { class: 'sym' },
        ticker(w.symbol),
        isAsx(w.symbol) && h('span', { class: 'mk' }, 'ASX'),
        soon && h('span', { class: 'earn', title: `Earnings ${new Date(q.earnings).toLocaleDateString()}` }, days ? `E ${days}d` : 'E today'),
      ),
      h('div', { class: 'nm', title: q.name || '' }, q.name || (q.error ? 'Unavailable' : 'Loading…')),
    ),
    sparkline(q.spark, (q.spark?.at(-1) ?? 0) >= (q.spark?.[0] ?? 0)),
    h('div', { class: 'right' },
      h('div', { class: 'px' }, money(q.price, q.currency)),
      h('div', { class: `chg ${d}` }, `${arrow(q.changePct)} ${pct(q.changePct)}`),
    ),
    chipFor(q.rating),
  );
}

function renderDetail(w, q) {
  const cur = q.currency || (isAsx(w.symbol) ? 'AUD' : 'USD');
  const upside = q.target && q.price ? ((q.target - q.price) / q.price) * 100 : null;
  const hasHold = w.qty > 0;
  const value = hasHold ? w.qty * q.price : null;
  const pl = hasHold && w.cost ? (q.price - w.cost) * w.qty : null;
  const plPct = hasHold && w.cost ? ((q.price - w.cost) / w.cost) * 100 : null;

  const num = (field, label, placeholder) => h('label', {},
    label,
    h('input', {
      type: 'number', min: '0', step: 'any', inputmode: 'decimal', placeholder,
      value: w[field] ?? '',
      onchange: (e) => updateItem(w.symbol, field, e.target.value),
      onclick: (e) => e.stopPropagation(),
    }),
  );

  return h('div', { class: 'detail' },
    h('div', { class: 'line' },
      q.rating
        ? `Analysts: ${q.rating.label} (${q.rating.score}/5)${q.analysts ? ` · ${q.analysts} analysts` : ''}`
        : 'Analysts: no coverage',
      q.target ? ` · Target ${money(q.target, cur)}` : '',
      upside != null ? h('span', { class: `pl ${dir(upside)}` }, ` (${upside >= 0 ? '+' : '−'}${pct(upside)})`) : '',
    ),
    h('div', { class: 'line muted' },
      `Day change ${q.change != null ? (q.change >= 0 ? '+' : '−') + money(Math.abs(q.change), cur) : '—'}`,
      q.marketState ? ` · Market ${q.marketState === 'REGULAR' ? 'open' : 'closed'}` : '',
      q.earnings ? ` · Earnings ${new Date(q.earnings).toLocaleDateString()}` : '',
    ),
    h('div', { class: 'grid' },
      num('qty', 'Shares held', 'optional'),
      num('cost', `Avg cost (${cur})`, 'optional'),
      num('above', 'Alert if above', 'price'),
      num('below', 'Alert if below', 'price'),
    ),
    hasHold && h('div', { class: 'line' },
      `Value ${money(value, cur)}`,
      pl != null ? h('span', { class: `pl ${dir(pl)}` }, ` · P/L ${pl >= 0 ? '+' : '−'}${money(Math.abs(pl), cur)} (${pct(plPct)})`) : '',
    ),
    h('div', { class: 'btns' },
      h('a', { class: 'psf', href: psfUrl(w.symbol), target: '_blank', rel: 'noopener', onclick: (e) => e.stopPropagation() },
        `View ${ticker(w.symbol)} on PrimeStockFinder ↗`),
      h('button', { class: 'btn danger', onclick: (e) => { e.stopPropagation(); remove(w.symbol); } }, 'Remove'),
    ),
  );
}

function renderSummary(items) {
  const el = $('#summary');
  el.replaceChildren();
  if (!items.length) return;
  const up = items.filter((x) => dir(x.q.changePct) === 'up').length;
  const down = items.filter((x) => dir(x.q.changePct) === 'down').length;
  el.append(h('span', { class: 'up' }, `▲ ${up} up`), h('span', { class: 'down' }, `▼ ${down} down`));

  // Portfolio value per currency (only for rows with shares entered).
  const tot = {};
  for (const { w, q } of items) {
    if (!(w.qty > 0) || q.price == null) continue;
    const c = q.currency || 'USD';
    tot[c] ??= { value: 0, day: 0 };
    tot[c].value += w.qty * q.price;
    tot[c].day += w.qty * (q.change || 0);
  }
  for (const [c, t] of Object.entries(tot)) {
    const prev = t.value - t.day;
    const p = prev ? (t.day / prev) * 100 : 0;
    el.append(h('span', { class: 'pv' },
      `${c} ${money(t.value, c, true)} `,
      h('span', { class: dir(p) === 'up' ? 'up' : dir(p) === 'down' ? 'down' : '' }, `${arrow(p)} ${pct(p)}`),
    ));
  }
}

function renderStatus() {
  const s = state.status || {};
  const el = $('#status');
  // A refresh interrupted mid-way (panel closed) shouldn't leave the spinner on forever.
  const loading = s.state === 'loading' && Date.now() - (s.startedAt || 0) < 120e3;
  $('#refreshBtn').classList.toggle('spin', loading);
  const mins = state.settings.refreshMins || 60;
  if (loading) el.textContent = 'Updating…';
  else if (s.state === 'error') { el.replaceChildren(h('span', { class: 'err' }, `${s.error || 'Update failed'}.`), s.ts ? ` Showing data from ${time(s.ts)}.` : ''); }
  else if (s.ts) el.textContent = `Updated ${time(s.ts)} · auto-refresh every ${mins >= 60 ? `${mins / 60} hr` : `${mins} min`}${s.partial ? ' · some data unavailable' : ''}`;
  else el.textContent = '';
}

/* ---------- actions ---------- */
function toggle(sym) { ui.open = ui.open === sym ? null : sym; saveUi(); render(); }
function saveUi() { chrome.storage.local.set({ ui: { filter: ui.filter, sort: ui.sort } }); }

async function updateItem(sym, field, raw) {
  const v = raw === '' ? undefined : Number(raw);
  const { watchlist = [] } = await chrome.storage.local.get('watchlist');
  const w = watchlist.find((x) => x.symbol === sym);
  if (!w) return;
  if (v == null || !isFinite(v) || v <= 0) delete w[field]; else w[field] = v;
  await chrome.storage.local.set({ watchlist });
}

async function remove(sym) {
  const { watchlist = [] } = await chrome.storage.local.get('watchlist');
  ui.open = null;
  await chrome.storage.local.set({ watchlist: watchlist.filter((w) => w.symbol !== sym) });
}

function msg(text, err = false) {
  const el = $('#addMsg');
  el.textContent = text;
  el.classList.toggle('err', err);
  clearTimeout(msg.t);
  if (text) msg.t = setTimeout(() => (el.textContent = ''), 4000);
}

async function add(symbol) {
  symbol = symbol.trim().toUpperCase();
  if (!symbol) return;
  if (state.watchlist.length >= MAX) return msg(`You can track up to ${MAX} stocks.`, true);
  msg(`Adding ${symbol}…`);
  let r;
  try {
    r = await addSymbol(symbol);
  } catch (e) {
    console.error('[PSF] add failed', e);
    return msg(`Could not add ${symbol}: ${e?.message || e}`, true);
  }
  if (!r || !r.ok) return msg(r?.error || `Could not add ${symbol}.`, true);
  const added = r.symbol || symbol;
  msg(r.exists ? `${added} is already in your list.` : `Added ${added}.`);
  $('#addInput').value = '';
  hideSuggest();
}

/* ---------- autocomplete ---------- */
let sugg = [], active = -1, searchSeq = 0;
function hideSuggest() { $('#suggest').hidden = true; sugg = []; active = -1; }
function showSuggest() {
  const ul = $('#suggest');
  ul.replaceChildren(...sugg.map((s, i) => h('li', {
    class: i === active ? 'active' : '',
    onmousedown: (e) => { e.preventDefault(); add(s.symbol); },
  }, h('span', { class: 's-sym' }, s.symbol), h('span', { class: 's-name' }, s.name), h('span', { class: 's-ex' }, s.exch))));
  ul.hidden = !sugg.length;
}
let debounce;
$('#addInput').addEventListener('input', (e) => {
  clearTimeout(debounce);
  const q = e.target.value.trim();
  if (q.length < 1) return hideSuggest();
  debounce = setTimeout(async () => {
    const seq = ++searchSeq;
    const res = await search(q).catch(() => []);
    if (seq !== searchSeq) return;
    sugg = res; active = res.length ? 0 : -1;
    showSuggest();
  }, 250);
});
$('#addInput').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' && sugg.length) { active = (active + 1) % sugg.length; showSuggest(); e.preventDefault(); }
  else if (e.key === 'ArrowUp' && sugg.length) { active = (active - 1 + sugg.length) % sugg.length; showSuggest(); e.preventDefault(); }
  else if (e.key === 'Escape') hideSuggest();
  else if (e.key === 'Enter') {
    const typed = e.target.value.trim().toUpperCase();
    const exact = sugg.find((s) => s.symbol === typed);
    add(exact ? exact.symbol : active >= 0 && sugg[active] ? sugg[active].symbol : typed);
  }
});
$('#addInput').addEventListener('blur', () => setTimeout(hideSuggest, 150));

/* ---------- toolbar ---------- */
document.querySelectorAll('.seg button').forEach((b) =>
  b.addEventListener('click', () => { ui.filter = b.dataset.filter; saveUi(); render(); }));
$('#sortSel').addEventListener('change', (e) => { ui.sort = e.target.value; saveUi(); render(); });
$('#refreshBtn').addEventListener('click', () => refresh().catch((e) => console.error('[PSF] refresh', e)));
$('#settingsBtn').addEventListener('click', () => { $('#settings').hidden = !$('#settings').hidden; });
$('#list').addEventListener('focusout', () => setTimeout(() => { if (pendingRender) render(); }, 0));

/* ---------- settings ---------- */
async function setSetting(k, v) {
  const { settings = {} } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: { ...settings, [k]: v } });
}
$('#setRefresh').addEventListener('change', (e) => setSetting('refreshMins', Number(e.target.value)));
$('#setNotify').addEventListener('change', (e) => setSetting('notify', e.target.checked));
$('#setMove').addEventListener('change', (e) => setSetting('moveAlertPct', Math.max(0, Number(e.target.value) || 0)));

$('#exportBtn').addEventListener('click', () => {
  const rows = [['symbol', 'qty', 'cost', 'alert_above', 'alert_below'],
    ...state.watchlist.map((w) => [w.symbol, w.qty ?? '', w.cost ?? '', w.above ?? '', w.below ?? ''])];
  const blob = new Blob([rows.map((r) => r.join(',')).join('\n') + '\n'], { type: 'text/csv' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `primestockfinder-watchlist-${new Date().toISOString().slice(0, 10)}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('#importFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const lines = (await file.text()).split(/\r?\n/).map((l) => l.split(',').map((c) => c.trim().replace(/^"|"$/g, '')));
  const { watchlist = [] } = await chrome.storage.local.get('watchlist');
  const pos = (v) => { const n = Number(v); return v !== '' && isFinite(n) && n > 0 ? n : undefined; };
  let added = 0, skipped = 0;
  for (const [sym, qty, cost, above, below] of lines) {
    const s = (sym || '').toUpperCase();
    if (!s || s === 'SYMBOL' || !/^[A-Z0-9.\-^=]{1,15}$/.test(s)) continue;
    let w = watchlist.find((x) => x.symbol === s);
    if (!w) {
      if (watchlist.length >= MAX) { skipped++; continue; }
      w = { symbol: s };
      watchlist.push(w);
      added++;
    }
    for (const [k, v] of Object.entries({ qty, cost, above, below })) if (pos(v ?? '') != null) w[k] = pos(v);
  }
  await chrome.storage.local.set({ watchlist });
  msg(`Imported ${added} new${skipped ? `, ${skipped} skipped (limit ${MAX})` : ''}.`, !!skipped);
  refresh().catch(() => {});
});

$('#clearBtn').addEventListener('click', async () => {
  const b = $('#clearBtn');
  if (b.dataset.confirm !== '1') {
    b.dataset.confirm = '1';
    b.textContent = 'Click again to confirm';
    setTimeout(() => { b.dataset.confirm = ''; b.textContent = 'Clear list'; }, 3000);
    return;
  }
  b.dataset.confirm = '';
  b.textContent = 'Clear list';
  await chrome.storage.local.set({ watchlist: [], quotes: {} });
});

function renderSettings() {
  const s = state.settings;
  $('#setRefresh').value = String(s.refreshMins ?? 60);
  $('#setNotify').checked = s.notify !== false;
  $('#setMove').value = s.moveAlertPct ?? 5;
}

/* ---------- rate us ---------- */
async function setupRating() {
  $('#rateLink').href = reviewUrl();
  $('#rateLink').addEventListener('click', () => setRateState('rated'));
  if (!(await countOpenAndCheck().catch(() => false))) return;
  const bar = $('#rateBar');
  bar.hidden = false;
  const done = (action) => { setRateState(action); bar.hidden = true; };
  $('#rateYes').href = reviewUrl();
  $('#rateYes').addEventListener('click', () => done('rated'));
  $('#rateLater').addEventListener('click', () => done('later'));
  $('#rateNever').addEventListener('click', () => done('never'));
}

/* ---------- boot ---------- */
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  let touched = false;
  for (const k of ['watchlist', 'quotes', 'settings', 'status']) {
    if (ch[k]) { state[k] = ch[k].newValue ?? (k === 'watchlist' ? [] : {}); touched = true; }
  }
  if (ch.settings) renderSettings();
  if (touched) render();
});

(async () => {
  await ensureDefaults();
  const s = await chrome.storage.local.get(['watchlist', 'quotes', 'settings', 'status', 'ui']);
  state.watchlist = s.watchlist || [];
  state.quotes = s.quotes || {};
  state.settings = s.settings || {};
  state.status = s.status || {};
  if (s.ui) Object.assign(ui, s.ui);
  renderSettings();
  render();
  setupRating();
  refreshIfStale().catch((e) => console.error('[PSF] refresh', e));
})();
