// Service worker : l'appli s'ouvre même avec un Wi-Fi capricieux.
const VERSION = "noel-quiz-v11";
const SHELL = [
  "./", "./index.html", "./manifest.webmanifest", "./css/style.css",
  "./js/app.js", "./js/home.js", "./js/master.js", "./js/player.js", "./js/tv.js",
  "./js/ui.js", "./js/map.js", "./js/scoring.js", "./js/questions.js",
  "./js/firebase.js", "./js/firebase-config.js", "./js/dico.js", "./js/invent.js", "./js/undercover.js", "./js/geo.js", "./icons/icon-192.png",
];
const CDN = ["cdn.jsdelivr.net", "www.gstatic.com"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Bibliothèques (d3, Firebase, carte, QR code) : cache d'abord
  if (CDN.includes(url.hostname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  // Fichiers de l'appli : réseau d'abord (pour avoir les mises à jour), cache en secours
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })));
  }
  // Le reste (Firebase temps réel…) passe directement
});
