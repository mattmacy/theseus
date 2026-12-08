// Replaces the old site's offline service worker. The browser fetches this when it checks
// for an update to the worker it already has. On activation it deletes the old page cache,
// unregisters itself and reloads its pages, which then redirect to https://retroludic.games
// (index.html). It answers no fetches.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url).catch(() => {});
  })());
});
