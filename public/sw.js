// Cache only public application assets. Financial data and authentication never enter this cache.
const CACHE = "dong-shell-v8-account-transfer";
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
  "/personal-ledger.js",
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
  "/manifest.webmanifest",
  "/fonts/Vazirmatn.woff2",
  "/fonts/Vazirmatn-Latin.woff2",
];
self.addEventListener("install", (e) =>
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS))),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("dong-shell-") && k !== CACHE).map((k) => caches.delete(k)),
        ),
      ),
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
  // Only the versioned, explicitly public shell is served from cache.
  // API requests and navigation still reach the network.
  const path = url.pathname;
  if (
    e.request.mode !== "navigate" &&
    ASSETS.includes(path) &&
    path !== "/" &&
    path !== "/index.html"
  ) {
    e.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(e.request);
        if (hit) return hit;
        const response = await fetch(e.request);
        if (response.ok) await cache.put(e.request, response.clone());
        return response;
      }),
    );
    return;
  }
  if (e.request.mode === "navigate")
    e.respondWith(
      fetch(e.request).catch(async () => {
        const cache = await caches.open(CACHE);
        return (await cache.match("/")) || Response.error();
      }),
    );
});
