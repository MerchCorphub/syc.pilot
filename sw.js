// Minimal service worker so the app can be saved to a home screen.
// Network first, so shoppers always get the latest version; falls back to the last copy when offline.
const CACHE = 'syc-pilot-v41';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(e.request))
  );
});

// Home Mode reminders (web push). The server sends { title, body, url, off, tag }.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: 'My Banana', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'My Banana', {
    body: d.body || 'Time to check your bananas.', icon: 'icons/mybanana-192.png', badge: 'icons/mybanana-192.png', tag: d.tag || 'home',
    data: { url: d.url || './', off: d.off || null }, actions: d.off ? [{ action: 'off', title: 'Turn off reminders' }] : [],
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const d = e.notification.data || {};
  const url = e.action === 'off' && d.off ? d.off : d.url || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('navigate' in c) { return c.navigate(url).then((w) => (w || c).focus()); } }
    return self.clients.openWindow(url);
  }));
});
