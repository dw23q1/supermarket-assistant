// Offline cache for the installed web app (PWA). Network first, so a new
// deploy or a new today.json shows up on the next open; the cache is only
// used when the phone is offline. See docs/specs/launch-readiness.md.
const CACHE = "sa-v1";
const SHELL = [
  "./", "index.html", "about.html", "manifest.webmanifest",
  "tokens.css", "styles.css", "motion.css",
  "js/app.js", "js/logic.js", "js/motion.js",
  "data/today.json", "icons/icon-192.png", "icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Only our own files. PR previews live under the same origin and must
  // always show their newest build, so they are never cached here.
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.includes("/pr-preview/")) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(async () => (await caches.match(req, { ignoreSearch: true }))
        || (req.mode === "navigate" ? caches.match(new URL("index.html", self.registration.scope)) : undefined)
        || Response.error()),
  );
});
