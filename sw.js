// Keeps the pages working with no signal. Pages come from the network first, so an update is never stuck behind an old copy.
var V = 'yard-b9c6dfebc2', PHOTOS = 'yard-photos', PAGES = ["./", "index.html", "about.html", "contact.html", "sun-scan.html", "learn.html", "privacy.html", "growing.html", "help.html", "plant.html", "plant-offline.html", "quiz.html", "spot.html", "yard-map.html", "plant-photos.js", "yard-view.js?v=4cca896efc", "app.webmanifest", "icon-180.png", "icon-192.png", "welcome.jpg", "tour.jpg", "home-map.jpg", "home-plants.jpg", "home-scan.jpg", "home-learn.jpg"];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(V).then(function (c) { return c.addAll(PAGES.map(function (u) { return new Request(u, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (K) { return Promise.all(K.filter(function (k) { return /^yard-/.test(k) && k !== V && k !== PHOTOS; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
function late(ms) { return new Promise(function (ok, no) { setTimeout(function () { no(new Error('slow')); }, ms); }); }
function kept(req) { return caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || (/\/plant-(?!offline)[a-z0-9-]+\.html$/.test(new URL(req.url).pathname) ? caches.match('plant-offline.html') : undefined); }); } // a plant page you haven't opened yet has a spare that can draw any of them
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || e.request.headers.has('range') || /^\/(api|_vercel)\//.test(u.pathname)) return; // address, photo and soil lookups are never touched
  if (/\/plants\//.test(u.pathname)) { // a plant's photos are kept once you've seen them
    e.respondWith(kept(e.request).then(function (hit) { return hit || fetch(e.request).then(function (r) { if (r.ok) { var copy = r.clone(); caches.open(PHOTOS).then(function (c) { return c.put(u.pathname, copy); }).catch(function () { /* no room: it still shows today */ }); } return r; }); })); return;
  }
  if (u.searchParams.has('v')) { // the 3D code's address changes whenever it does
    e.respondWith(caches.open(V).then(function (c) { return c.match(e.request); }).then(function (hit) { return hit || fetch(e.request).then(function (r) { if (r.ok) { var copy = r.clone(); caches.open(V).then(function (c) { c.put(e.request, copy); }); } return r; }).catch(function () { return kept(e.request).then(function (h) { return h || Response.error(); }); }); })); return;
  }
  var net = fetch(e.request).then(function (r) { if (r.ok && !u.search) { var copy = r.clone(); caches.open(V).then(function (c) { c.put(u.pathname, copy); }); } return r; });
  e.respondWith(kept(e.request).then(function (hit) { return hit ? Promise.race([net, late(4000)]).catch(function () { return hit; }) : net; })); // with one bar, four seconds and then the copy we have
  e.waitUntil(net.catch(function () { /* offline */ }));
});
// The page sends the photos for the plants in someone's plan, so those are there at the nursery too.
self.addEventListener('message', function (e) {
  if (!e.data || !Array.isArray(e.data.photos)) return;
  e.waitUntil(caches.open(PHOTOS).then(function (c) { return e.data.photos.slice(0, 120).reduce(function (p, u) { return p.then(function () { return c.match(u).then(function (h) { return h || c.add(u); }); }).catch(function () { /* one missing photo is fine */ }); }, Promise.resolve()); }));
});
