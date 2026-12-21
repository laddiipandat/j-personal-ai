// J service worker: shows reminder notifications sent by the server.
// It does not cache the app and cannot listen to the microphone.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'J', body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'J';
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, {
        body: payload.body || '',
        icon: '/icon.svg',
        badge: '/icon.svg',
        tag: payload.tag,
        renotify: true,
        requireInteraction: true,
        vibrate: [200, 100, 200, 100, 300],
        data: { url: payload.url || '/' },
      }),
      // If J is open, tell it so it can read the reminder aloud right away.
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clients) => clients.forEach((c) => c.postMessage({ type: 'reminder' }))),
    ]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
