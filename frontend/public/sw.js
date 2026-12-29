/* SmartClinic service worker: shows browser push notifications and focuses the right page on click. */
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'SmartClinic', body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'SmartClinic';
  const options = {
    body: payload.body || payload.message || '',
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    tag: payload.tag || undefined,
    renotify: Boolean(payload.tag),
    timestamp: Date.now(),
    data: { url: payload.url || '/app', ...(payload.data || {}) },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/app', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        try {
          await client.navigate(target);
        } catch { /* navigation may be blocked for some clients */ }
        return client.focus();
      }
    }
    return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
  })());
});
