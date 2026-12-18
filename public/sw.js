// Cache only public application assets. Financial data and authentication never enter this cache.
const CACHE = "dong-shell-v13-fast-bootstrap";
const ASSETS = [
  "/",
  "/index.html",
  "/style.css",
  "/themes.css",
  "/v3.css",
  "/jalali.js",
  "/calendar.js",
  "/statements.js",
  "/theme.js",
  "/people.js",
  "/app.js",
  "/backup-format.js",
  "/overview.js",
  "/items.js",
  "/security.js",
  "/settle-all.js",
  "/ledger.js",
  "/helpers.js",
  "/import.js",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/favicon-32.png",
  "/fonts/Vazirmatn.woff2",
  "/fonts/Vazirmatn-Latin.woff2",
];
self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      Promise.all(
        ASSETS.map(async (url) => {
          const response = await fetch(
            new Request(url, { cache: "reload" }),
          );
          if (response.ok) await c.put(url, response);
        }),
      ),
    ),
  );
});
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("dong-shell-") && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/")
  )
    return;
  const path = url.pathname;
  // Opening the app is served from the cached shell first and refreshed in
  // the background, so repeat launches are instant even on a slow connection.
  if (e.request.mode === "navigate") {
    const cached = caches.open(CACHE).then((c) => c.match("/"));
    const network = fetch(e.request).then(async (response) => {
      if (response.ok) {
        const cache = await caches.open(CACHE);
        await cache.put("/", response.clone());
        await cache.put("/index.html", response.clone());
      }
      return response;
    });
    e.waitUntil(network.catch(() => {}));
    e.respondWith(cached.then((hit) => hit || network));
    return;
  }
  // Only the versioned, explicitly public shell is served from cache.
  // API requests and navigation still reach the network.
  if (ASSETS.includes(path) && path !== "/" && path !== "/index.html") {
    e.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(e.request);
        if (hit) return hit;
        const response = await fetch(e.request);
        if (response.ok) await cache.put(e.request, response.clone());
        return response;
      }),
    );
  }
});
