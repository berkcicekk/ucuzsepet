// Sepet planı, raf fiyatı düzeltmesi ve "şimdi alınır mı" hesabı. Saf fonksiyonlar (DOM yok), node ile test edilir.
(function (root) {
  "use strict";
  const sizeOf = (o) => (o.unitPriceValue > 0 ? o.price / o.unitPriceValue : null);

  // Bir ürün satırı için her şubede alınabilecek en uygun teklif. Kullanıcının seçtiği ürün o şubede varsa önceliklidir.
  function candidates(r) {
    const ref = r.pick.offers[0], refSize = sizeOf(ref), out = new Map();
    for (const p of [r.pick, ...r.comparable.filter((c) => c !== r.pick)]) for (const o of p.offers) {
      if (!o.depotId) continue;
      const mine = p === r.pick, size = sizeOf(o);
      if (!mine && !(refSize && size && o.unit === ref.unit)) continue; // birimi bilinmeyen farklı ürün kıyaslanamaz
      const ratio = mine ? 1 : size / refSize;
      const c = { p, o, eq: mine ? o.price : o.unitPriceValue * refSize, // seçilen paketin miktarına çevrilmiş fiyat
        rank: (r.remembered && !mine ? 2 : 0) + (ratio < 0.5 || ratio > 2 ? 1 : 0) }; // çok farklı boy ancak başka çare yoksa
      const old = out.get(o.depotId);
      if (!old || c.rank < old.rank || (c.rank === old.rank && c.eq < old.eq - 0.005)) out.set(o.depotId, c);
    }
    return out;
  }

  /**
   * rows: [{pick, comparable, qty, remembered, pin}]  limit: 0 (fark etmez) | 1 | 2
   * Önce en çok ürünü bulan, sonra en ucuz, eşitse en yakın market(ler). Dönüş: her satır için {p, o} ya da null.
   */
  function plan(rows, limit, distance = () => 0) {
    const pinned = (r) => {
      if (!r.pin || !r.pick) return null;
      for (const p of [r.pick, ...r.comparable]) if (p.id === r.pin.id) { const o = p.offers.find((x) => x.depotId === r.pin.depot); if (o) return { p, o }; }
      return null;
    };
    const fixed = rows.map(pinned);
    if (!limit) return rows.map((r, i) => fixed[i] || (r.pick ? { p: r.pick, o: r.pick.offers[0] } : null));
    const cand = rows.map((r, i) => (r.pick && !fixed[i] ? candidates(r) : null));
    const depots = new Map();
    cand.forEach((m) => m?.forEach((c, id) => { if (!depots.has(id)) depots.set(id, distance(c.o)); }));
    const ids = [...depots.keys()];
    const score = (set) => {
      let n = 0, cost = 0; const used = new Set();
      const buys = cand.map((m, i) => {
        if (!m) return fixed[i];
        let best = null;
        for (const id of set) { const c = m.get(id); if (c && (!best || c.rank < best.rank || (c.rank === best.rank && c.eq < best.eq - 0.005))) best = c; }
        if (!best) return null;
        n++; cost += best.eq * rows[i].qty * (1 + 0.15 * best.rank); // istenenden uzaklaşan ürün küçük bir ceza alır
        used.add(best.o.depotId);
        return { p: best.p, o: best.o };
      });
      return { buys, n, cost, used: used.size, far: set.reduce((s, id) => s + depots.get(id), 0) };
    };
    const better = (a, b) => {
      if (!b) return true;
      if (a.n !== b.n) return a.n > b.n;
      if (Math.abs(a.cost - b.cost) > 0.005) return a.cost < b.cost;
      return a.used !== b.used ? a.used < b.used : a.far < b.far;
    };
    let top = null;
    for (const a of ids) { const s = score([a]); if (better(s, top)) top = s; }
    if (limit > 1) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const s = score([ids[i], ids[j]]); if (better(s, top)) top = s; }
    return top ? top.buys : fixed;
  }

  /** Bu teklifin, seçilen paketle aynı miktar için tutarı. Farklı boy paketler ancak böyle kıyaslanır. */
  function sameAmount(r, p, o) {
    const size = sizeOf(r.pick.offers[0]);
    return p === r.pick || !size || !(o.unitPriceValue > 0) ? o.price : o.unitPriceValue * size;
  }

  // ---- raf fiyatı: kullanıcının rafta gördüğü fiyat. Servis fiyatı değişirse ya da 7 gün geçerse düzeltme düşer.
  const WEEK = 7 * 864e5;
  const keyOf = (p, o) => `${p.id}|${o.depotId}`;
  function setPrice(o, price) {
    const base = o.orig ?? { price: o.price, unitPriceValue: o.unitPriceValue, unitPrice: o.unitPrice };
    Object.assign(o, base); delete o.orig;
    if (price == null || Math.abs(price - base.price) < 0.005) return;
    o.orig = base; o.price = price;
    if (base.unitPriceValue > 0) {
      o.unitPriceValue = (base.unitPriceValue * price) / base.price;
      const txt = o.unitPriceValue.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      o.unitPrice = String(base.unitPrice || "").replace(/^[\d.,]+/, txt);
    }
  }
  function applyShelf(products, shelf, now = Date.now()) {
    for (const p of new Set(products)) {
      for (const o of p.offers) {
        const s = shelf[keyOf(p, o)], was = o.orig ? o.orig.price : o.price;
        if (s && (now - s.at > WEEK || Math.abs(s.was - was) > 0.005)) { delete shelf[keyOf(p, o)]; setPrice(o, null); }
        else setPrice(o, s ? s.price : null);
      }
      p.offers.sort((a, b) => a.price - b.price);
    }
  }
  /** "24,95", "1.249,90", "24.95", "₺25" -> sayı; anlaşılmazsa null */
  function parsePrice(txt) {
    let t = String(txt || "").replace(/[₺\s]|tl/gi, "");
    if (!/^\d[\d.,]*$/.test(t)) return null;
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    const n = Number(t);
    return Number.isFinite(n) && n >= 0.5 && n <= 100000 ? Math.round(n * 100) / 100 : null;
  }

  // ---- 90 günlük geçmiş: şimdiki fiyat ortalamaya göre nerede?
  function stats(vals) {
    const v = vals.filter((x) => Number.isFinite(x) && x > 0);
    if (v.length < 14) return null; // iki haftadan az veriyle hüküm verme
    return { min: Math.min(...v), max: Math.max(...v), avg: v.reduce((a, b) => a + b, 0) / v.length };
  }
  const season = (now, s) => (!s || !(now > 0) ? null : now <= s.avg * 0.95 ? "ucuz" : now >= s.avg * 1.05 ? "pahali" : "normal");

  root.UcuzSepetPlan = { plan, sameAmount, applyShelf, keyOf, parsePrice, stats, season };
})(typeof window === "undefined" ? globalThis : window);
