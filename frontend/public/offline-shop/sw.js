const name = "wellora-shopping-v1";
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
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !files.includes(url.pathname)
  )
    return;
  event.respondWith(
    fetch(event.request).catch(async () =>
      (await caches.open(name)).match(url.pathname),
    ),
  );
});
