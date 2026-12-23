// Only public, immutable release files enter this cache. Never cache API data.
const CACHE = "dong-shell-v14-89a0e2c228ff59c7";
const CORE = ["/","/assets/app-57a62703272879ee.js","/assets/app-dec73675baa45693.css"];
const OPTIONAL = [
  "/icon.svg", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png",
  "/apple-touch-icon.png", "/favicon-32.png",
  "/fonts/Vazirmatn.woff2", "/fonts/Vazirmatn-Latin.woff2",
];
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      // Activation is atomic: a failed/missing file must leave the old release running.
      for (const url of CORE) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
          const response = await fetch(url, { cache: url === "/" ? "no-store" : "force-cache", signal: controller.signal });
          if (!response.ok) throw Error("Incomplete app release");
          if (url === "/") {
            const html = await response.clone().text();
            if (!CORE.filter(x => x.startsWith("/assets/")).every(x => html.includes(x)))
              throw Error("Release changed during installation");
          }
          await cache.put(url, response);
        } finally { clearTimeout(timer); }
      }
      await self.skipWaiting();
    } catch (error) {
      await caches.delete(CACHE);
      throw error;
    }
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("dong-shell-") && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin ||
      url.pathname.startsWith("/api/")) return;
  const navigation = event.request.mode === "navigate";
  if (!navigation && !CORE.includes(url.pathname) && !OPTIONAL.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = navigation ? "/" : url.pathname;
    // Retry requests deliberately bypass a possibly broken network/cache response.
    const hit = url.searchParams.has("retry") ? null : await cache.match(key);
    if (hit) return hit;
    const response = await fetch(event.request);
    if (response.ok && !navigation) await cache.put(key, response.clone());
    return response;
  })());
});
