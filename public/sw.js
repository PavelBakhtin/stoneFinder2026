const CACHE_VERSION = "stonefinder-pwa-v2";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter(
                (key) =>
                  key.startsWith("stonefinder-pwa-") && key !== CACHE_VERSION,
              )
              .map((key) => caches.delete(key)),
          ),
        ),
    ]),
  );
});

// Dynamic marketplace pages are intentionally not cached yet.

self.addEventListener("push", (event) => {
  let payload = {};

  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || "StoneFinder";
  const options = {
    body: payload.body || "У StoneFinder є нове сповіщення.",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: {
      url: payload.url || "/",
    },
  };

  if (payload.tag) {
    options.tag = payload.tag;
    options.renotify = true;
  }

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  let targetUrl = self.location.origin + "/";

  try {
    const url = new URL(event.notification.data?.url || "/", targetUrl);

    if (url.origin === self.location.origin) {
      targetUrl = url.href;
    }
  } catch {
    // Fallback to homepage.
  }

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      const candidates = clients
        .filter((client) => new URL(client.url).origin === self.location.origin)
        .sort(
          (a, b) => Number(b.url === targetUrl) - Number(a.url === targetUrl),
        );

      for (const client of candidates) {
        try {
          const focused = await client.focus();

          if (focused.url === targetUrl) return;

          const navigated = await focused.navigate(targetUrl);

          if (navigated) return;
        } catch (error) {
          console.warn("Notification navigation failed", error);
        }
      }

      await self.clients.openWindow(targetUrl);
    })(),
  );
});
