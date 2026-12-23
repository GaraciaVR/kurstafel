/* Speichert die App auf dem Gerät. Neue Dateien werden geladen, wenn die Seite erreichbar ist;
   sonst (offline oder Repository privat, also Fehler 404) startet die gespeicherte Version. */
var CACHE = "kurstafel-3";
var FILES = ["./", "index.html", "style.css", "config.js", "app.js", "manifest.json", "icon.png"];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: "reload" }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) { 
  e.waitUntil(caches.keys().then(function (k) {
    return Promise.all(k.map(function (n) { if (n.indexOf("kurstafel-") === 0 && n !== CACHE) return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
 });
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(e.request, { ignoreSearch: true }).then(function (old) {
      var net = fetch(e.request.url, { cache: "no-cache" }).then(function (r) {
        if (r.ok) { c.put(e.request, r.clone()); return r; }
        return old || r;
      });
      if (!old) return net;
      var wait = new Promise(function (ok) { setTimeout(function () { ok(old); }, 3000); });
      return Promise.race([net["catch"](function () { return old; }), wait]);
    });
  }));
});
