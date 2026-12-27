// Ürün seçim mantığı: "en ucuz" ancak doğru ürünler arasında anlamlıdır. Saf fonksiyonlar (DOM yok), node ile test edilir.
// Her adım yumuşaktır: filtre hiç ürün bırakmazsa atlanır, böylece kullanıcı boş sonuç görmez.
(function (root) {
  "use strict";
  const low = (s) => String(s || "").toLocaleLowerCase("tr-TR");
  const words = (s) => low(s).split(/[^\p{L}\p{N}%]+/u).filter(Boolean);

  // Bilinen kelimeler için beklenen ana kategori (resmî kategori ağacından) ve gerekirse ürün adında geçen karşılıklar.
  const CAT = {
    "Beyaz Et": ["tavuk göğüs", "tavuk but"], "Kırmızı Et": ["kıyma"], "Yumurta": ["yumurta"], "Süt": ["süt"], "Yoğurt": ["yoğurt"],
    "Peynir": ["lor peyniri", "labne", "beyaz peynir", "kaşar peyniri"], "Diğer Süt Ürünleri": ["krema"], "Tereyağı ve Margarin": ["tereyağı"],
    "Zeytin": ["zeytin"], "Bal ve Reçel": ["bal"], "Sıvı Yağlar": ["ayçiçek yağı", "zeytinyağı"], "Salça": ["domates salçası"],
    "Bakliyat": ["pirinç", "bulgur", "kırmızı mercimek", "kuru fasulye", "nohut"], "Deniz Ürünleri": ["ton balığı"], "Konserve": ["mısır konservesi"],
    "Şarküteri": ["sucuk"], "Çikolata": ["çikolata"], "Çay ve Bitki Çayları": ["çay"], "Meyve Suyu": ["meyve suyu"], "Bisküvi ve Kraker": ["bisküvi"],
    "Mantı Makarna ve Erişte": ["makarna", "şehriye"], "Kahvaltılık Gevrek Bar ve Granola": ["yulaf"], "Sürülebilir Ürünler ve Kahvaltılık Soslar": ["fıstık ezmesi"], "Ekmek ve Unlu Mamüller": ["ekmek", "tost ekmeği", "lavaş"],
    "Sebze": ["domates", "salatalık", "patates", "soğan", "havuç", "marul", "sivri biber", "ıspanak", "mantar", "taze fasulye"],
    "Meyve": ["elma", "muz", "limon"],
  };
  const EXPECT = new Map(Object.entries(CAT).flatMap(([c, ks]) => ks.map((k) => [k, c])));
  const ALIAS = {
    "tavuk göğüs": [["tavuk", "piliç", "bonfile"], ["göğ", "bonfile", "fileto"]],
    "tavuk but": [["tavuk", "piliç"], ["but"]],
    "ton balığı": [["ton"]], "mısır konservesi": [["mısır"]],
  };
  // Adında geçiyorsa sade ürün değildir (kullanıcı bu kelimeyi kendisi yazdıysa kural uygulanmaz).
  const PROCESSED = ["soslu", "acı", "marin", "çıtır", "kıtır", "nugget", "şinitzel", "şnitzel", "döner", "dürüm", "burger", "köfte", "füme", "pane",
    "ızgara", "haşlan", "közlen", "aroma", "çeşni", "baharatlı", "kaplama", "kaplı", "dolgulu", "noodle", "bitkisel", "tozu", "kakaolu", "çikolatalı",
    "çilekli", "muzlu", "meyveli", "vanilyalı", "ballı", "bebek", "buzlu"];

  // İyelik ekini at: "peyniri" -> "peynir", "salçası" -> "salça", "ekmeği" -> "ekme"
  function stem(w, i) {
    if (i === 0 || w.length < 4) return w;
    return w.replace(/s[ıiuü]$/, "").replace(/[ğy]?[ıiuü]$/, (m) => (m.length > 1 && w.length < 5 ? m[0] : ""));
  }
  // Kelime kökle başlamalı; "-lı/-li" eki "içinde X olan" demektir (sütlü ≠ süt). Kısa kelimede ("bal") yalnızca ek kabul edilir ("balı"), "balık" değil.
  function hit(word, st) {
    if (!word.startsWith(st)) return false;
    const rest = word.slice(st.length);
    if (/^l[ıiuü]/.test(rest)) return false;
    return st.length > 3 || rest === "" || /^(s?[ıiuü]|[ıiuü]n)$/.test(rest) || st === "göğ" || st === "yağ";
  }
  function matches(title, kw) {
    const ws = words(title);
    const need = ALIAS[kw] || words(kw).map((w, i) => [stem(w, i)]);
    return need.every((alts) => alts.some((a) => ws.some((w) => hit(w, a))));
  }
  function isProcessed(title, kw) {
    const k = words(kw);
    return words(title).some((w) => PROCESSED.some((p) => w.startsWith(p) && w !== "ızgaralık" && !k.some((x) => x.startsWith(p) || p.startsWith(x))));
  }
  function mode(arr) {
    const c = new Map(); for (const x of arr) if (x) c.set(x, (c.get(x) || 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }
  const best = (p) => p.offers[0]; // offers fiyata göre sıralı gelir
  const unitCost = (p) => best(p).unitPriceValue ?? best(p).price;
  const keep = (list, fn) => { const r = list.filter(fn); return r.length ? r : list; };

  /** Aramadan dönen ürünlerden kıyaslanabilir olanları birim fiyata göre sıralı döndürür. */
  function comparableProducts(products, keyword) {
    const kw = words(keyword).join(" ");
    let list = products.filter((p) => matches(p.title, kw));
    if (!list.length) list = products.slice(0, 10); // isim tutmadıysa servisin alaka sırasına güven
    const cat = EXPECT.get(kw);
    list = cat && list.some((p) => p.mainCategory === cat) ? list.filter((p) => p.mainCategory === cat)
      : keep(list, ((m) => (p) => !m || p.mainCategory === m)(mode(list.slice(0, 5).map((p) => p.mainCategory))));
    // Bilinen temel ürünlerde her zaman; serbest aramada (ör. marka) yalnızca çoğunluk sade ise ele.
    const plain = list.filter((p) => !isProcessed(p.title, kw));
    if (plain.length && (cat || plain.length * 2 >= list.length)) list = plain;
    const unit = mode(list.map((p) => best(p).unit).filter((u) => u !== "?"));
    list = keep(list, (p) => !unit || best(p).unit === unit);
    // Toptan ambalaj: tipik boyun 3 katından büyükse ele (birim fiyatı düşük diye 5 lt yağ toplamı şişirmesin).
    const size = (p) => (best(p).unitPriceValue > 0 ? best(p).price / best(p).unitPriceValue : null);
    const sizes = list.map(size).filter(Boolean).sort((a, b) => a - b);
    if (sizes.length >= 3) { const med = sizes[(sizes.length - 1) >> 1]; list = keep(list, (p) => !(size(p) > med * 3.01)); }
// En ucuz 12 seçenek + henüz görülmemiş bir şubeyi kapsayanlar. Gerisi kaydı ağırlaştırır; ama şube atlamak "bu markette yok" yanılgısı doğurur.
    const seen = new Set();
    const comparable = [...list].sort((a, b) => unitCost(a) - unitCost(b)).filter((p, i) => {
      const fresh = p.offers.some((o) => o.depotId && !seen.has(o.depotId));
      if (i >= 12 && !fresh) return false;
      p.offers.forEach((o) => seen.add(o.depotId));
      return true;
    });
    return { unit, comparable };
  }

  root.UcuzSepetPick = { comparableProducts, matches, isProcessed };
})(typeof window === "undefined" ? globalThis : window);
