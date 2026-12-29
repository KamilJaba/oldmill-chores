// Runs in the background so alerts arrive while the app is closed. It doesn't cache anything.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (ev) => ev.waitUntil(self.clients.claim()));

self.addEventListener('push', (ev) => {
  let d = {};
  try { d = ev.data.json(); } catch { /* show something anyway: phones cut off apps that stay silent */ }
  ev.waitUntil(self.registration.showNotification(d.title || 'Oldmill Chores', { body: d.message || 'Something’s new at home.', icon: 'icon-512.png', badge: 'badge.png' }));
});

self.addEventListener('notificationclick', (ev) => {
  ev.notification.close();
  ev.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open.length) return open[0].focus();
    return self.clients.openWindow('./');
  })());
});
