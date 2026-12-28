/* SBI PWA service worker — cache only same-origin app shell resources. */
const RELEASE = new URL(self.location.href).searchParams.get("v") || "local";
const CACHE_NAME = "sbi-pwa-shell-v9-" + RELEASE;
const OFFLINE_URL = new URL("./offline-fleet.html", self.registration.scope).toString();
const CORE_URLS = [
  "./manifest.webmanifest",
  "./offline-fleet.html",
  "./js/theme-init.js?v=1",
  "./css/pickers.css?v=1",
  "./js/pickers.js?v=1",
  "./js/drafts.js?v=1",
  "./css/standalone-theme.css?v=20261227-mobile3",
  "./assets/sbi-pwa-icon.svg",
  "./css/style.css",
  "./js/app.js",
  "./js/shell.js",
  "./js/pwa.js",
  "./maintenance-config.js"
];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    // Keep the previous worker and offline page if this release cannot be downloaded.
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE_URLS.map(path =>
      new Request(new URL(path, self.registration.scope), { cache: "reload" })
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith("sbi-pwa-") && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.cache === "no-store") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;

  // Revalidate the app even when an HTML page still references a previous ?v= URL.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request, { cache: "no-cache" }).catch(async () =>
      (await caches.match(OFFLINE_URL, { cacheName: CACHE_NAME })) || Response.error()
    ));
    return;
  }

  // Only static resources are cached. Authentication and Supabase data pass through.
  if (!/\.(?:css|js|mjs|svg|png|webp|jpg|jpeg|woff2?|webmanifest)$/i.test(url.pathname)) return;
  const code = /\.(?:css|js|mjs|webmanifest)$/i.test(url.pathname);
  event.respondWith((async () => {
    let response;
    try {
      response = await fetch(request, code ? { cache: "no-cache" } : {});
    } catch (_) {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(request)) || (await cache.match(request, { ignoreSearch: true })) || Response.error();
    }
    if (response.ok && response.type === "basic") {
      // A storage quota error must not discard a successful network response.
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {}));
    }
    return response;
  })());
});
