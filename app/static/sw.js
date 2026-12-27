// UcuzSepet service worker. Hedef: ikinci açılış ağ beklemeden gelsin, markette zayıf internette de çalışsın.
// API (/api/*) her zaman ağdan gelir; fiyatlar önbellekten gösterilmez (son sonuç zaten localStorage'da).
const VER = "us-v31";
const IMG_CACHE = "us-img-1"; // sürümden bağımsız: yeni sürüm çıkınca yemek fotoğrafları yeniden inmesin
const IMG_MAX = 150;
// Göreli yollar: hem yerel sunucuda (/) hem GitHub Pages alt yolunda (/ucuzsepet/) çalışır.
const SHELL = ["./", "static/style.css?v=31", "static/direct.js?v=31", "static/pick.js?v=31", "static/add.js?v=31", "static/saglik.js?v=31", "static/app.js?v=31", "static/manifest.webmanifest", "static/icons/icon-192.png", "static/icons/logo-96.png", "static/fonts/inter-latin.woff2", "static/img/sepet-3d.webp", "static/fonts/inter-latin-ext.woff2"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VER).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VER && k !== IMG_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Sayfa: ağ 1,2 sn içinde gelmezse kayıtlı kopya; ağ cevabı arkadan önbelleği tazeler.
async function page(e) {
  const c = await caches.open(VER);
  const net = fetch(e.request).then((r) => { if (r.ok) c.put("./", r.clone()); return r; });
  e.waitUntil(net.catch(() => {}));
  const hit = await c.match("./");
  if (!hit) return net;
  return Promise.race([net.catch(() => hit), new Promise((res) => setTimeout(() => res(hit), 1200))]);
}
// Uygulama dosyaları: adresleri sürümlü (?v=), değişince adres de değişir; kayıtlıysa doğrudan oradan.
async function asset(req) {
  const c = await caches.open(VER), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) c.put(req, r.clone());
  return r;
}
// Haftalık yenilenen veri dosyası: kayıtlıyı hemen ver, arkadan tazele.
async function data(e) {
  const c = await caches.open(VER), hit = await c.match(e.request);
  const net = fetch(e.request, { cache: "no-cache" }).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; });
  if (!hit) return net;
  e.waitUntil(net.catch(() => {}));
  return hit;
}
async function image(e) {
  const c = await caches.open(IMG_CACHE), hit = await c.match(e.request.url);
  if (hit) return hit;
  // CORS ile al: "opaque" cevaplar tarayıcı kotasında olduğundan kat kat büyük sayılır.
  const r = await fetch(e.request.url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
  if (r.ok) {
    const copy = r.clone();
    e.waitUntil(c.put(e.request.url, copy).then(() => c.keys()).then((ks) => Promise.all(ks.slice(0, Math.max(0, ks.length - IMG_MAX)).map((k) => c.delete(k)))).catch(() => {}));
  }
  return r;
}
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (u.origin === location.origin) {
    if (u.pathname.includes("/api/") || u.pathname.endsWith("/healthz")) return; // fiyat/adres: sadece ağ
    if (e.request.mode === "navigate") e.respondWith(page(e));
    else e.respondWith(u.pathname.includes("/static/data/") ? data(e) : asset(e.request));
  } else if (u.hostname === "images.unsplash.com") e.respondWith(image(e).catch(() => fetch(e.request)));
});
