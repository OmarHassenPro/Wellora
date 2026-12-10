const name = "wellora-shopping-v2";
const files = [
  "/offline-shop/index.html",
  "/offline-shop/checklist.js",
  "/offline-shop/checklist.css",
];
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(name)
      .then((cache) => cache.addAll(files))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches.delete("wellora-shopping-v1").then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !files.includes(url.pathname)
  )
    return;
  const cache = caches.open(name);
  const refreshed = fetch(event.request).then(async (response) => {
    if (response.ok) await (await cache).put(url.pathname, response.clone());
    return response;
  });
  event.waitUntil(refreshed.catch(() => {}));
  event.respondWith(
    cache
      .then((stored) => stored.match(url.pathname))
      .then((saved) => saved || refreshed),
  );
});
