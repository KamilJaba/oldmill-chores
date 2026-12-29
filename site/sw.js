// Runs in the background, for two things: alerts while the app is closed, and opening the app without a connection.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (ev) => ev.waitUntil(self.clients.claim()));

// ── Opening without a connection ────────────────────────────────────────────
// The phone keeps one complete copy of the app and opens that. Every time it opens (and now and then while it's open) it asks the
// site for files.json, a checksum per file. If anything changed it fetches the new files into a second copy, and only switches when
// every file is there and matches, so a copy can never be half old and half new. index.html throws the copies away if the app
// doesn't start. Never keep anything from the database here: only files named in files.json.
const MINE = 'oldmill-app-', META = 'oldmill-meta'; // other sites can share this address, so only ever touch our own
const home = self.registration.scope;
const loadedFrom = new Map(); // which copy each open page came from, so one page never mixes two

async function now() { return (await (await caches.open(META)).match('version'))?.text(); }
async function clear() { for (const k of await caches.keys()) if (k.startsWith(MINE) || k === META) await caches.delete(k); loadedFrom.clear(); }

self.addEventListener('fetch', (ev) => {
  const { request } = ev, url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(home)) return;
  const path = url.href.slice(home.length).replace(/[?#].*$/, ''), opening = request.mode === 'navigate';
  if (opening ? !['', 'index.html'].includes(path) : url.search || ['sw.js', 'files.json'].includes(path)) return; // a ? always means straight from the site
  ev.respondWith(serve(ev, opening ? 'index.html' : path, opening));
  if (opening) ev.waitUntil(new Promise((r) => setTimeout(r, 8000)).then(check)); // even if the page itself never asks
});
async function serve(ev, path, opening) {
  try {
    const version = (!opening && loadedFrom.get(ev.clientId)) || await now();
    if (version) {
      if (opening && ev.resultingClientId) loadedFrom.set(ev.resultingClientId, version);
      const kept = await (await caches.open(MINE + version)).match(path);
      if (kept) return kept;
    }
  } catch { /* storage trouble: use the network */ }
  return fetch(ev.request);
}

let checking = null;
const check = () => checking ??= update().catch(() => { /* offline or half published: keep the copy we have and try again later */ }).finally(() => { checking = null; });
async function update() {
  const res = await fetch(`${home}files.json?t=${Date.now()}`, { cache: 'no-store' });
  if (res.status === 404) return clear(); // the site stopped offering copies, so stop using one
  if (!res.ok) return;
  const { version, files } = await res.json(), was = await now();
  if (!/^[0-9a-f]{16}$/.test(version) || !files?.['index.html'] || version === was) return;
  const old = was ? await caches.open(MINE + was) : null;
  await caches.delete(MINE + version); // left over from a try that didn't finish
  const fresh = await caches.open(MINE + version);
  await Promise.all(Object.entries(files).map(async ([path, sum]) => {
    const kept = await old?.match(path);
    if (kept?.headers.get('x-sum') === sum) return fresh.put(path, kept);
    const got = await fetch(`${home}${path}?v=${sum}`, { cache: 'no-store' });
    if (!got.ok) throw new Error(path);
    const data = await got.arrayBuffer();
    const real = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (real !== sum) throw new Error(path);
    return fresh.put(path, new Response(data, { headers: { 'content-type': got.headers.get('content-type') ?? '', 'x-sum': sum } }));
  }));
  await (await caches.open(META)).put('version', new Response(version)); // the switch, once everything is in place
  for (const k of await caches.keys()) if (k.startsWith(MINE) && ![version, was].includes(k.slice(MINE.length))) await caches.delete(k);
  if (was) for (const page of await self.clients.matchAll({ type: 'window' })) page.postMessage({ updated: version });
}
self.addEventListener('message', (ev) => { if (ev.data?.check) ev.waitUntil(check()); });

// ── Alerts ──────────────────────────────────────────────────────────────────
self.addEventListener('push', (ev) => {
  let d = {};
  try { d = ev.data.json(); } catch { /* show something anyway: phones cut off apps that stay silent */ }
  ev.waitUntil(show(d.title || 'Old Mill Chores', d.message || 'Something’s new at home.', d.buttons, d.open));
});

// Android shows up to two buttons. iPhones ignore them, and the alert just opens the app as usual.
const show = (title, body, buttons = [], open = '') => self.registration.showNotification(title, { body, icon: 'icon-512.png', badge: 'badge.png', data: { buttons, open }, actions: buttons.map((b) => ({ action: b.code, title: b.title })) });

async function openApp(tab) {
  const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!page) return self.clients.openWindow(/^(board|rota|ask-\d+)$/.test(tab) ? `./#${tab}` : './');
  if (tab) page.postMessage({ open: tab });
  return page.focus();
}

async function markDone(code, buttons) {
  const server = new URL(self.location.href).searchParams, rest = buttons.filter((b) => b.code !== code);
  try {
    const res = await fetch(`${server.get('url')}/rest/v1/rpc/alert_done`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: server.get('key') }, body: JSON.stringify({ code }) });
    const said = await res.json();
    if (!res.ok) return show('That didn’t go through', said?.message || 'Open the app to tick it off.', rest);
    return show('✅ Done', said, rest);
  } catch { return show('No connection', 'Tap the button again when you’re back online, or open the app.', buttons); }
}

self.addEventListener('notificationclick', (ev) => {
  ev.notification.close();
  ev.waitUntil(ev.action ? markDone(ev.action, ev.notification.data?.buttons ?? []) : openApp(ev.notification.data?.open));
});
