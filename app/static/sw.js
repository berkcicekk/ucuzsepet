// UcuzSepet service worker: uygulama kabuğunu önbelleğe alır, böylece markette zayıf internette de açılır.
// API (/api/*) her zaman ağdan gelir; fiyatlar önbellekten gösterilmez (son sonuç zaten localStorage'da).
const VER = "us-v27";
// Göreli yollar: hem yerel sunucuda (/) hem GitHub Pages alt yolunda (/ucuzsepet/) çalışır.
const SHELL = ["./", "static/style.css?v=27", "static/direct.js?v=27", "static/pick.js?v=27", "static/app.js?v=27", "static/manifest.webmanifest", "static/icons/icon-192.png", "static/fonts/inter-latin.woff2", "static/img/sepet-3d.webp", "static/fonts/inter-latin-ext.woff2"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VER).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VER).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (u.origin === location.origin && u.pathname.includes("/api/")) return; // fiyat/adres: sadece ağ
  if (u.origin === location.origin) {
    // Kabuk: önce ağ (güncel kalsın), ağ yoksa önbellek.
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(VER).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request).then((m) => m || caches.match("./"))));
    return;
  }
  if (u.hostname === "images.unsplash.com") {
    // Yemek görselleri: önbellekte varsa oradan (az veri), yoksa ağdan alıp sakla.
    e.respondWith(caches.open(VER + "-img").then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok || r.type === "opaque") c.put(e.request, r.clone());
      return r;
    }).catch(() => fetch(e.request)));
  }
});
