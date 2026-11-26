// Adds a small "Track" button on PrimeStockFinder.com stock pages (/stock/AAPL, /asx/BHP).
(() => {
  const m = location.pathname.match(/^\/(stock|asx)\/([A-Za-z0-9.\-]+)\/?$/);
  if (!m) return;
  const symbol = m[1] === 'asx' ? `${m[2].replace(/\.AX$/i, '')}.AX`.toUpperCase() : m[2].toUpperCase();

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483000;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      button{font:600 13px system-ui,sans-serif;border:0;border-radius:999px;padding:10px 16px;cursor:pointer;
        background:#1d4ed8;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.2)}
      button.done{background:#16a34a;cursor:default}
      button.err{background:#dc2626}
    </style>
    <button type="button"></button>`;
  const btn = root.querySelector('button');
  const label = symbol.replace(/\.AX$/, '');

  const set = (text, cls = '') => { btn.textContent = text; btn.className = cls; };
  set(`+ Track ${label}`);
  document.body.append(host);

  chrome.runtime.sendMessage({ type: 'has', symbol }, (r) => {
    if (r?.has) set(`✓ Tracking ${label}`, 'done');
  });

  btn.addEventListener('click', async () => {
    if (btn.className === 'done') return;
    set('Adding…');
    const r = await chrome.runtime.sendMessage({ type: 'add', symbol });
    if (r?.ok) set(`✓ Tracking ${label}`, 'done');
    else { set(r?.error || 'Could not add', 'err'); setTimeout(() => set(`+ Track ${label}`), 3000); }
  });
})();
