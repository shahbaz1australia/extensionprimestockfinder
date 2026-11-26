import { refresh, refreshIfStale, addSymbol, getSettings, ensureDefaults } from './core.js';
import { psfUrl } from './common.js';

chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

chrome.runtime.onInstalled.addListener(async () => {
  await ensureDefaults();
  await schedule();
  refresh();
});
chrome.runtime.onStartup.addListener(async () => {
  if (!(await chrome.alarms.get('refresh'))) await schedule();
  refreshIfStale();
});

chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'refresh') refresh(); });

chrome.storage.onChanged.addListener((ch, area) => {
  if (area === 'local' && ch.settings &&
      ch.settings.oldValue?.refreshMins !== ch.settings.newValue?.refreshMins) schedule();
});

chrome.notifications.onClicked.addListener((id) => {
  const sym = id.split('|')[0];
  if (sym) chrome.tabs.create({ url: psfUrl(sym) });
  chrome.notifications.clear(id);
});

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  (async () => {
    switch (msg?.type) {
      case 'refresh': return refresh(msg.symbols ? { symbols: msg.symbols } : {});
      case 'refreshIfStale': return refreshIfStale();
      case 'add': return addSymbol(msg.symbol);
      case 'has': {
        const { watchlist = [] } = await chrome.storage.local.get('watchlist');
        return { has: watchlist.some((w) => w.symbol === String(msg.symbol).toUpperCase()) };
      }
    }
  })().then((r) => send(r ?? { ok: false, error: 'No response' }), (e) => send({ ok: false, error: String(e?.message || e) }));
  return true;
});

async function schedule() {
  const { refreshMins } = await getSettings();
  await chrome.alarms.clear('refresh');
  await chrome.alarms.create('refresh', { periodInMinutes: refreshMins, delayInMinutes: refreshMins });
}
