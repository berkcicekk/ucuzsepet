// UcuzSepet "doğrudan" API katmanı: sunucu olmadan (GitHub Pages) çalışırken kullanılır.
// app/main.py'deki /api/* uç noktalarının birebir tarayıcı karşılığıdır; app.js aynı cevap biçimini alır.
// Güvenlik: yalnızca sabit, beyaz listedeki upstream yollarına istek atılır (kullanıcı girdisi path olamaz),
// tüm girdiler sunucudaki Pydantic kurallarıyla aynı şekilde doğrulanır, cevaplar normalize edilip kırpılır.
(() => {
  "use strict";
  const UP = "https://api.marketfiyati.org.tr";
  const GEO = "https://harita.marketfiyati.org.tr";
  const TIMEOUT_MS = 15000;
  const CACHE_TTL_MS = 10 * 60 * 1000; // fiyatlar günde birkaç kez indexleniyor
  const MAX_CONC = 4; // upstream'e aynı anda en fazla 4 istek (servise yük bindirmemek için)
  const DEPOT_RE = /^[a-z0-9]{2,20}-[A-Za-z0-9]{1,12}$/;
  const PRODUCT_ID_RE = /^[A-Za-z0-9]{1,16}$/;
  const POST_PATHS = new Set(["/api/v2/nearest", "/api/v2/search", "/api/v2/searchByIdentity", "/api/v3/price-history", "/api/v3/searchByCategories"]);
  const GET_PATHS = new Set(["/api/v3/info/categories"]);
  const GEO_PATHS = new Set(["/Service/api/v1/AutoSuggestion/Search", "/Service/api/v1/ReverseGeocode"]);

  class ApiError extends Error {}
  const fail = (msg) => { throw new ApiError(msg); };

  // ---- küçük LRU+TTL önbellek (sekme ömrü boyunca)
  const cache = new Map();
  const cget = (k) => {
    const it = cache.get(k);
    if (!it) return undefined;
    if (Date.now() - it.t > CACHE_TTL_MS) { cache.delete(k); return undefined; }
    cache.delete(k); cache.set(k, it); // en sona taşı (LRU)
    return it.v;
  };
  const cset = (k, v) => { cache.set(k, { t: Date.now(), v }); while (cache.size > 300) cache.delete(cache.keys().next().value); };

  // ---- eşzamanlılık sınırı
  let active = 0; const waiters = [];
  async function limited(fn) {
    if (active >= MAX_CONC) await new Promise((r) => waiters.push(r));
    active++;
    try { return await fn(); } finally { active--; const w = waiters.shift(); if (w) w(); }
  }

  async function fetchJson(url, init, what) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      // credentials:"omit" -> çerez gönderilmez; redirect:"error" -> başka hosta yönlendirmeye izin yok
      const r = await fetch(url, { ...init, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: ctl.signal });
      if (!r.ok) fail(`${what} servisine ulaşılamadı (${r.status}).`);
      try { return await r.json(); } catch { fail("Beklenmeyen servis cevabı."); }
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (e?.name === "AbortError") fail(`${what} servisi zaman aşımına uğradı.`);
      fail(`${what} servisine ulaşılamadı. İnternet bağlantını kontrol et.`);
    } finally { clearTimeout(timer); }
  }

  async function upPost(path, body) {
    if (!POST_PATHS.has(path)) fail("İzin verilmeyen istek.");
    const key = path + JSON.stringify(body);
    const hit = cget(key); if (hit !== undefined) return hit;
    const data = await limited(() => fetchJson(UP + path, {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body),
    }, "Market fiyatı"));
    cset(key, data); return data;
  }
  async function upGet(path) {
    if (!GET_PATHS.has(path)) fail("İzin verilmeyen istek.");
    const hit = cget(path); if (hit !== undefined) return hit;
    const data = await limited(() => fetchJson(UP + path, { headers: { Accept: "application/json" } }, "Market fiyatı"));
    cset(path, data); return data;
  }
  async function geoGet(path, params) {
    if (!GEO_PATHS.has(path)) fail("İzin verilmeyen istek.");
    const qs = new URLSearchParams(params).toString(); // encode edilir; girdi sadece query'de
    const key = "geo" + path + qs;
    const hit = cget(key); if (hit !== undefined) return hit;
    const data = await limited(() => fetchJson(`${GEO}${path}?${qs}`, { headers: { Accept: "application/json" } }, "Adres"));
    cset(key, data); return data;
  }

  // ---- doğrulama (app/main.py Location/SearchIn/CategoryIn/HistoryIn ile aynı)
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
  function loc(b) {
    const latitude = num(b?.latitude), longitude = num(b?.longitude);
    const distance = b?.distance === undefined ? 3 : num(b.distance);
    if (!(latitude >= 35.5 && latitude <= 42.5 && longitude >= 25.5 && longitude <= 45.0)) fail("Konum Türkiye dışında.");
    if (!(Number.isInteger(distance) && distance >= 1 && distance <= 10)) fail("Geçersiz mesafe.");
    return { latitude, longitude, distance };
  }
  function depots(v, max) {
    if (!Array.isArray(v) || v.length < 1 || v.length > max) fail("Geçersiz market listesi.");
    if (v.some((d) => typeof d !== "string" || !DEPOT_RE.test(d))) fail("Geçersiz market kimliği.");
    return [...new Set(v)];
  }
  const inTurkey = (lat, lng) => { const a = Number(lat), b = Number(lng); return a >= 35.5 && a <= 42.5 && b >= 25.5 && b <= 45.0; };
  const unitOf = (up) => (typeof up === "string" && up.includes("/") ? up.slice(up.lastIndexOf("/") + 1).trim().toLowerCase() : "?");
  const str = (v, n) => (v == null ? null : String(v).slice(0, n));

  function normalizeProduct(p, allowed) {
    const offers = [];
    for (const o of Array.isArray(p.productDepotInfoList) ? p.productDepotInfoList : []) {
      if (!o || (allowed && !allowed.has(o.depotId))) continue; // sadece seçili şubeler
      const price = Number(o.price);
      if (o.price == null || !Number.isFinite(price)) continue; // bozuk kaydı atla
      let was = o.discountlessPrice ? Number(o.discountlessPrice) : null;
      if (!Number.isFinite(was) || was <= price) was = null;
      offers.push({
        depotId: str(o.depotId, 40), depotName: str(o.depotName, 80), market: str(o.marketAdi, 30),
        price, unitPrice: str(o.unitPrice, 30), unitPriceValue: Number.isFinite(Number(o.unitPriceValue)) ? Number(o.unitPriceValue) : null,
        unit: unitOf(o.unitPrice), discount: !!o.discount, was, promotionText: str(o.promotionText, 120),
        lat: o.latitude ?? null, lng: o.longitude ?? null, indexTime: str(o.indexTime, 30),
      });
    }
    offers.sort((a, b) => a.price - b.price);
    return {
      id: str(p.id, 16), title: str(p.title, 160), brand: str(p.brand, 60),
      size: str(p.refinedVolumeOrWeight || p.refinedQuantityUnit, 30),
      imageUrl: typeof p.imageUrl === "string" && p.imageUrl.startsWith("https://cdn.marketfiyati.org.tr/") ? p.imageUrl : null,
      mainCategory: str(p.main_category, 60), offers,
    };
  }
  const products = (data, allowed) =>
    (Array.isArray(data?.content) ? data.content : []).filter((p) => p && typeof p === "object")
      .map((p) => normalizeProduct(p, allowed)).filter((p) => p.offers.length);

  let treeP = null;
  async function categoryTree() {
    if (!treeP) treeP = upGet("/api/v3/info/categories").then((data) => {
      const out = [];
      for (const c of Array.isArray(data?.content) ? data.content : []) {
        if (!c || typeof c.name !== "string") continue;
        const kids = (Array.isArray(c.children) ? c.children : []).filter((k) => k && typeof k.name === "string").map((k) => k.name.slice(0, 60)).slice(0, 60);
        out.push({ name: c.name.slice(0, 60), children: kids });
      }
      return out;
    }).catch((e) => { treeP = null; throw e; });
    return treeP;
  }

  // ---- uç noktalar
  const routes = {
    async "/api/nearest"(b) {
      const data = await upPost("/api/v2/nearest", loc(b));
      if (!Array.isArray(data)) fail("Beklenmeyen servis cevabı.");
      return data.filter((d) => d && DEPOT_RE.test(String(d.id ?? "")))
        .map((d) => ({ id: d.id, name: str(d.sellerName, 80), market: str(d.marketName, 30), distance: Math.round(Number(d.distance) || 0) }));
    },
    async "/api/search"(b) {
      const L = loc(b);
      const keyword = typeof b?.keyword === "string" ? b.keyword : "";
      if (keyword.length < 2 || keyword.length > 60) fail("Geçersiz arama.");
      const ds = depots(b.depots, 120);
      const data = await upPost("/api/v2/search", { keywords: keyword, pages: 0, size: 24, ...L, depots: ds });
      if (!data || typeof data !== "object" || Array.isArray(data)) fail("Beklenmeyen servis cevabı.");
      return { keyword, found: Number(data.numberOfFound) || 0, products: products(data, new Set(ds)) };
    },
    async "/api/categories"() { return categoryTree(); },
    async "/api/category"(b) {
      const L = loc(b);
      const ds = depots(b.depots, 120);
      const page = b.page === undefined ? 0 : b.page;
      if (!(Number.isInteger(page) && page >= 0 && page <= 4)) fail("Geçersiz sayfa.");
      const tree = await categoryTree(); // kategori adı ağaçta olmalı (beyaz liste)
      let cat;
      if (b.menu && tree.some((c) => c.name === b.menu) && !b.main) cat = { menu_category: [b.menu] };
      else if (b.main && tree.some((c) => c.children.includes(b.main))) cat = { main_category: [b.main] };
      else fail("Bilinmeyen kategori.");
      const data = await upPost("/api/v3/searchByCategories", { pages: page, size: 24, ...cat, ...L, depots: ds });
      if (!data || typeof data !== "object" || Array.isArray(data)) fail("Beklenmeyen servis cevabı.");
      return { found: Number(data.numberOfFound) || 0, page, products: products(data, new Set(ds)) };
    },
    async "/api/barcode"(b) {
      const L = loc(b);
      if (typeof b.barcode !== "string" || !/^(\d{8}|\d{12}|\d{13})$/.test(b.barcode)) fail("Geçersiz barkod.");
      const ds = depots(b.depots, 120);
      const data = await upPost("/api/v2/searchByIdentity", { identity: b.barcode, identityType: "barcode", pages: 0, size: 1, ...L, depots: ds });
      if (!data || typeof data !== "object" || Array.isArray(data)) fail("Beklenmeyen servis cevabı.");
      return { product: products(data, new Set(ds))[0] || null };
    },
    async "/api/history"(b) {
      const L = loc(b);
      if (typeof b.id !== "string" || !PRODUCT_ID_RE.test(b.id)) fail("Geçersiz ürün.");
      const ds = depots(b.depots, 10);
      const data = await upPost("/api/v3/price-history", { uniqueId: b.id, depots: ds, ...L });
      if (!Array.isArray(data)) fail("Beklenmeyen servis cevabı.");
      const out = [];
      for (const ch of data) {
        if (!ch || !Array.isArray(ch.series)) continue;
        const pts = ch.series.map((pt) => [String(pt?.name ?? "").slice(0, 10), Number(pt?.value)]).filter((x) => x[0] && Number.isFinite(x[1]));
        if (pts.length) out.push({ market: String(ch.name ?? "?").slice(0, 20), series: pts });
      }
      return out;
    },
    async "/api/geo/search"(_, qs) {
      const q = (qs.get("q") || "").split(/\s+/).filter(Boolean).join(" ");
      if (q.length < 2 || q.length > 60 || /[\x00-\x1f]/.test(q)) fail("Geçersiz arama.");
      const data = await geoGet("/Service/api/v1/AutoSuggestion/Search", { words: q });
      const out = [], seen = new Set();
      for (const row of Array.isArray(data) ? data : []) {
        if (!Array.isArray(row) || row.length < 9 || !inTurkey(row[8], row[7])) continue;
        const label = String(row[0]).split(/\s+/).filter(Boolean).join(" ").slice(0, 120);
        if (seen.has(label)) continue; seen.add(label);
        const short = [String(row[4] ?? ""), `${row[5] ?? ""}/${row[6] ?? ""}`].filter((x) => x.replace(/[/ ]/g, "")).join(", ").slice(0, 80);
        out.push({ label, short, lat: Math.round(Number(row[8]) * 1e6) / 1e6, lng: Math.round(Number(row[7]) * 1e6) / 1e6 });
        if (out.length >= 8) break;
      }
      return out;
    },
    async "/api/geo/reverse"(_, qs) {
      const lat = Number(qs.get("lat")), lng = Number(qs.get("lng"));
      if (!inTurkey(lat, lng)) fail("Konum Türkiye dışında.");
      const d = await geoGet("/Service/api/v1/ReverseGeocode", { Lat: lat.toFixed(6), Lon: lng.toFixed(6) });
      if (!d || typeof d !== "object") fail("Beklenmeyen servis cevabı.");
      const parts = [String(d.Mahalle_Adi || ""), `${d.Ilce_Adi || ""}/${d.Il_Adi || ""}`];
      return { short: parts.filter((x) => x.replace(/[/ ]/g, "")).join(", ").slice(0, 80) };
    },
  };

  // app.js'in api(path, body) çağrısıyla aynı imza
  window.UcuzSepetDirect = async function directApi(path, body) {
    const u = new URL(path, "https://x.invalid");
    const fn = Object.prototype.hasOwnProperty.call(routes, u.pathname) ? routes[u.pathname] : null;
    if (!fn) throw new Error("Bilinmeyen istek.");
    try { return await fn(body || {}, u.searchParams); }
    catch (e) { throw new Error(e instanceof ApiError ? e.message : "Beklenmeyen hata."); }
  };
})();
