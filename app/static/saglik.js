// "Hangisi daha iyi?": Open Food Facts besin verisini sade cümlelere çevirir. Saf fonksiyonlar, node ile test edilir.
// Sıralama Nutri-Score notuna göre; aynı notta şeker + doymuş yağ az olan önce. Verisi eksik ürüne not uydurulmaz.
(function (root) {
  "use strict";
  // scripts/saglik_veri.py ile aynı anahtarlar
  const TYPES = [["surme", "Sürülebilir çikolata", "🍫"], ["biskuvi", "Bisküvi", "🍪"], ["cikolata", "Çikolata", "🍬"], ["gofret", "Gofret", "🧇"], ["kek", "Hazır kek", "🧁"],
    ["cips", "Cips", "🥔"], ["gevrek", "Kahvaltılık gevrek", "🥣"], ["yogurt", "Yoğurt", "🥛"], ["sut", "Süt", "🐄"], ["peynir", "Peynir", "🧀"], ["fistik", "Fıstık ezmesi", "🥜"],
    ["gazli", "Gazlı içecek", "🥤"], ["meyvesuyu", "Meyve suyu", "🧃"], ["sogukcay", "Soğuk çay", "🍹"], ["dondurma", "Dondurma", "🍦"], ["ketcap", "Ketçap, mayonez", "🍅"], ["cay", "Çay", "🍵"]];
  const DRINK = new Set(["sut", "gazli", "meyvesuyu", "sogukcay"]);
  // 100 g / 100 ml için az-çok sınırları: İngiltere gıda etiketi trafik ışığı değerleri [az, çok]
  const LIM = { food: { sugar: [5, 22.5], sat: [1.5, 5], salt: [0.3, 1.5] }, drink: { sugar: [2.5, 11.25], sat: [0.75, 2.5], salt: [0.3, 0.75] } };
  const fold = (s) => String(s || "").toLocaleLowerCase("tr-TR").replace(/[ıçğöşüâî]/g, (c) => "icgosuai"["ıçğöşüâî".indexOf(c)]);

  function unpack(a) {
    if (!Array.isArray(a) || a.length < 14 || !/^\d{8,13}$/.test(a[0]) || typeof a[1] !== "string") return null;
    const n = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
    return { code: a[0], name: a[1], brand: String(a[2] || ""), size: String(a[3] || ""), grade: /^[a-e]$/.test(a[4]) ? a[4] : "", nova: a[5], add: a[6], palm: !!a[7],
      kcal: n(a[8]), sugar: n(a[9]), sat: n(a[10]), salt: n(a[11]), type: String(a[12] || ""), show: !!a[13] };
  }
  function level(p, k) {
    const v = p[k]; if (v === null) return null;
    const [lo, hi] = (DRINK.has(p.type) ? LIM.drink : LIM.food)[k];
    return v > hi ? 2 : v > lo ? 1 : 0;
  }
  const join = (l) => (l.length > 1 ? l.slice(0, -1).join(", ") + " ve " + l.at(-1) : l[0] || "");
  /** Tek cümle: önce uyarı, yoksa iyi haber */
  function sentence(p) {
    const W = { sugar: "şekeri", sat: "doymuş yağı", salt: "tuzu" }, by = [[], [], []];
    for (const k of ["sugar", "sat", "salt"]) { const l = level(p, k); if (l !== null) by[l].push(W[k]); }
    const cap = (s) => s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
    if (by[2].length) return cap(join(by[2])) + " çok.";
    if (by[1].length) return cap(join(by[1])) + " orta.";
    return by[0].length ? cap(join(by[0])) + " az." : "";
  }
  const rank = (a, b) => (a.grade || "z").localeCompare(b.grade || "z") || (a.sugar + a.sat) - (b.sugar + b.sat);
  const byType = (all, t) => all.filter((p) => p.show && p.type === t).sort(rank);
  function search(all, q) {
    const w = fold(q).split(/[^a-z0-9]+/).filter((x) => x.length > 1); if (!w.length) return [];
    return all.filter((p) => p.show && (() => { const h = fold(p.brand + " " + p.name); return w.every((x) => h.includes(x)); })()).sort(rank).slice(0, 40);
  }
  // Günlük dilde söylenenler
  const SYN = { surme: ["krem cikolata", "findik kremasi", "findik ezmesi", "surulebilir"], gazli: ["kola", "gazoz", "gazli"], gevrek: ["musli", "yulaf", "misir gevregi", "granola"],
    ketcap: ["mayonez"], kek: ["kek"], fistik: ["fistik"], sogukcay: ["ice tea", "buzlu cay"], cay: ["siyah cay", "yesil cay", "demlik cay"] };
  function typeOf(q) {
    const f = fold(q).trim(); if (f.length < 3) return null;
    return (TYPES.find(([, n]) => fold(n) === f) || TYPES.find(([k]) => SYN[k]?.includes(f)) || TYPES.find(([, n]) => fold(n).startsWith(f)))?.[0] || null;
  }
  /** Aynı türden daha iyi notlu var mı? */
  const better = (all, p) => (p.type && p.grade ? byType(all, p.type).filter((x) => x.grade < p.grade).length : 0);
  root.UcuzSepetSaglik = { TYPES, unpack, level, sentence, byType, search, typeOf, better, isDrink: (t) => DRINK.has(t) };
})(typeof window === "undefined" ? globalThis : window);
