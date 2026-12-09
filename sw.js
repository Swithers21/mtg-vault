// MTG Vault works offline once opened, and opens instantly: its own files come from the copy kept here.
// A new version of the app is a new APP name below: the browser sees this file changed, fetches every file of the
// new version together, and switches to it whole (never half old, half new). The card data is kept by version: a new
// day's prices are a new file. Card pictures come from TCGplayer and are kept by the browser itself.
const APP = "mtgv-app-4", DATA = "mtgv-data";
const FILES = ["./", "index.html", "app.css", "manifest.webmanifest", "js/main.js", "js/ui.js", "js/nav.js", "js/store.js", "js/data.js", "js/worker.js", "js/decklist.js",
  "js/screens/cards.js", "js/screens/filters.js", "js/screens/add.js", "js/screens/card.js", "js/screens/sets.js", "js/screens/binder.js", "js/screens/rules.js", "js/screens/hunt.js", "js/screens/shop.js", "js/screens/orders.js", "js/screens/market.js", "js/screens/insights.js", "js/screens/graders.js", "js/grading.js", "js/pricecharting.js", "js/sync.js", "js/photos.js", "js/screens/photo.js", "js/scan.js", "js/screens/scans.js", "js/screens/opening.js", "js/screens/spares.js", "js/screens/listing.js", "js/screens/decks.js", "js/screens/placeholders.js", "js/screens/value.js", "js/screens/show.js", "js/screens/wrapped.js", "js/screens/camera.js", "js/cardread.js",
  "vendor/preact.js", "vendor/hooks.js", "vendor/htm.js", "fonts/barlow-400.woff2", "fonts/barlow-500.woff2", "fonts/barlow-600.woff2",
  "fonts/barlow-condensed-700.woff2", "fonts/barlow-condensed-800.woff2", "fonts/barlow-semi-condensed-500.woff2", "fonts/barlow-semi-condensed-600.woff2",
  "icons/icon-192.png"];

self.addEventListener("install", e => {
  // (every file fresh from the website, not from the browser's own copies; if one can't be fetched, this version
  // isn't installed and the last one carries on)
  e.waitUntil(caches.open(APP).then(c => c.addAll(FILES.map(f => new Request(f, {cache: "reload"})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("mtgv-app-") && k !== APP).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;                       // (TCGplayer's pictures: the browser keeps those)
  const scope = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return;
  const path = url.pathname.slice(scope.length);
  if (path === "data/version.json") return;                         // (always asked fresh: is there a new day's data?)
  if (path === "oauth.html") return;                                // (Google's sign-in coming back: the page itself, never the app)
  if (path.startsWith("data/")) { e.respondWith(dataFile(req, url)); return; }
  if (path.startsWith("vendor/tesseract-")) { e.respondWith(keptFile(req)); return; }
  e.respondWith(appFile(req));
});
// the app's own files: this version's copy (anything not in it, from the website)
async function appFile(req) {
  const c = await caches.open(APP);
  const hit = await c.match(req.mode === "navigate" ? "./" : req, {ignoreSearch: true});
  return hit || fetch(req);
}
// the camera's reader (about 9 MB): not fetched with the app, but kept once it's been used (its folder is named for
// its version, so a new one is new files)
const READER = "mtgv-reader";
async function keptFile(req) {
  const c = await caches.open(READER), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) await c.put(req, r.clone());
  return r;
}
// a version of the card data never changes: kept once; older versions of the same file are let go
async function dataFile(req, url) {
  const c = await caches.open(DATA);
  const hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok && url.searchParams.get("v")) {
    const name = url.pathname;
    for (const k of await c.keys()) if (new URL(k.url).pathname === name) await c.delete(k);
    await c.put(req, r.clone());
  }
  return r;
}
