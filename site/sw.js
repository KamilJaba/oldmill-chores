// Runs in the background so alerts arrive while the app is closed. It doesn't cache anything.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (ev) => ev.waitUntil(self.clients.claim()));

self.addEventListener('push', (ev) => {
  let d = {};
  try { d = ev.data.json(); } catch { /* show something anyway: phones cut off apps that stay silent */ }
  ev.waitUntil(show(d.title || 'Old Mill Chores', d.message || 'Something’s new at home.', d.buttons));
});

// Android shows up to two buttons. iPhones ignore them, and the alert just opens the app as usual.
const show = (title, body, buttons = []) => self.registration.showNotification(title, { body, icon: 'icon-512.png', badge: 'badge.png', data: { buttons }, actions: buttons.map((b) => ({ action: b.code, title: b.title })) });

async function openApp() {
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  return open.length ? open[0].focus() : self.clients.openWindow('./');
}

async function markDone(code, buttons) {
  const server = new URL(self.location.href).searchParams, rest = buttons.filter((b) => b.code !== code);
  try {
    const res = await fetch(`${server.get('url')}/rest/v1/rpc/alert_done`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: server.get('key') }, body: JSON.stringify({ code }) });
    const said = await res.json();
    if (!res.ok) return show('That didn’t go through', said?.message || 'Open the app to tick it off.', rest);
    return show('✅ Done', said, rest);
  } catch { return show('No connection', 'Tap Done again when you’re back online, or open the app.', buttons); }
}

self.addEventListener('notificationclick', (ev) => {
  ev.notification.close();
  ev.waitUntil(ev.action ? markDone(ev.action, ev.notification.data?.buttons ?? []) : openApp());
});
