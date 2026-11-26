// Gentle "Rate us" prompt: shown once the user has had the extension for 5+ days
// and opened the panel 5+ times. "Later" snoozes for 14 days; rating or "No thanks" hides it for good.
const DAY = 86400e3;
const MIN_DAYS = 5, MIN_OPENS = 5, SNOOZE_DAYS = 14;

/** Review page in whichever store this copy was installed from (the store ID is chrome.runtime.id). */
export function reviewUrl() {
  const id = chrome.runtime.id;
  return /\bEdg\//.test(navigator.userAgent)
    ? `https://microsoftedge.microsoft.com/addons/detail/${id}`
    : `https://chromewebstore.google.com/detail/${id}/reviews`;
}

async function getRate() {
  const { rate } = await chrome.storage.local.get('rate');
  return { installedAt: Date.now(), opens: 0, state: 'pending', snoozeUntil: 0, ...(rate || {}) };
}
const saveRate = (rate) => chrome.storage.local.set({ rate });

/** Call once per panel open. Returns true if the prompt should show. */
export async function countOpenAndCheck() {
  const r = await getRate();
  r.opens += 1;
  await saveRate(r);
  return r.state === 'pending'
    && r.opens >= MIN_OPENS
    && Date.now() - r.installedAt >= MIN_DAYS * DAY
    && Date.now() >= r.snoozeUntil;
}

export async function setRateState(action) {
  const r = await getRate();
  if (action === 'later') r.snoozeUntil = Date.now() + SNOOZE_DAYS * DAY;
  else r.state = action; // 'rated' | 'never'
  await saveRate(r);
}
