// Listeye kolay ekleme: konuşmayı/serbest metni ürünlere ayırma, liste bağlantısı ve barkod çözme.
// Üstteki fonksiyonlar saftır (DOM yok), node ile test edilir.
(function (root) {
  "use strict";
  const low = (s) => String(s || "").toLocaleLowerCase("tr-TR").normalize("NFC");
  const NUM = { bir: 1, iki: 2, "üç": 3, "dört": 4, "beş": 5, "altı": 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, "yarım": 1 };
  const UNIT = new Set(["kilo", "kg", "litre", "lt", "tane", "adet", "paket", "kutu", "şişe", "koli", "demet", "kavanoz", "poşet"]);
  const SMALL = new Set(["gram", "gr", "g", "mililitre", "ml"]); // "500 gram" adet değildir
  const FILLER = new Set(["bana", "lütfen", "ekle", "al", "alalım", "lazım", "istiyorum", "listeye", "bide", "de", "da", "ile", "biraz"]);

  /** "iki süt yarım kilo domates ve yumurta" -> [{name:"süt",qty:2},{name:"domates",qty:1},{name:"yumurta",qty:1}] */
  function parseItems(text, vocab) {
    const known = new Set([...(vocab || [])].map(low)), out = [];
    const put = (name, qty) => {
      name = name.trim(); if (name.length < 2) return;
      const ex = out.find((x) => x.name === name);
      if (ex) ex.qty = Math.min(20, ex.qty + qty); else out.push({ name: name.slice(0, 60), qty: Math.min(20, Math.max(1, qty)) });
    };
    for (const part of low(text).split(/[,;\n.]+|\s(?:ve|artı|bir de|sonra)\s/)) {
      const w = part.split(/\s+/).filter(Boolean); let qty = 1, unknown = [], fresh = false;
      const flush = () => { if (unknown.length) { put(unknown.join(" "), qty); qty = 1; unknown = []; } };
      for (let i = 0; i < w.length;) {
        let n = 0; // listedeki en uzun bilinen ürün adı
        for (let k = Math.min(4, w.length - i); k > 0; k--) if (known.has(w.slice(i, i + k).join(" "))) { n = k; break; }
        if (n) { flush(); put(w.slice(i, i + n).join(" "), qty); qty = 1; fresh = false; i += n; continue; }
        const num = NUM[w[i]] ?? (/^\d{1,4}$/.test(w[i]) ? +w[i] : null);
        if (num !== null) {
          flush();
          if (SMALL.has(w[i + 1])) { i += 2; continue; }
          qty = num || 1; fresh = true; i++; continue;
        }
        if (fresh && (UNIT.has(w[i]) || SMALL.has(w[i]))) { i++; continue; }
        fresh = false;
        if (!(FILLER.has(w[i]) && (!unknown.length || i === w.length - 1 || w[i] === "ekle"))) unknown.push(w[i]);
        i++;
      }
      flush();
    }
    return out.slice(0, 60);
  }

  // ---- liste bağlantısı: içerik adresin # kısmında durur, hiçbir sunucuya gönderilmez
  function encodeList(items) {
    const bytes = new TextEncoder().encode(JSON.stringify(items.slice(0, 60).map((i) => [i.name, i.qty])));
    let s = ""; for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decodeList(code) {
    try {
      if (!/^[A-Za-z0-9_-]{4,12000}$/.test(code)) return [];
      const bin = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
      const arr = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
      // Başkasından gelen veri: biçimi tek tek doğrula, kontrol karakterlerini at
      return (Array.isArray(arr) ? arr : []).slice(0, 60)
        .filter((x) => Array.isArray(x) && typeof x[0] === "string" && Number.isInteger(x[1]))
        .map(([n, q]) => ({ name: low(n).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60), qty: Math.min(99, Math.max(1, q)) }))
        .filter((x) => x.name.length >= 2);
    } catch { return []; }
  }

  /** EAN-8 / UPC-A / EAN-13 kontrol basamağı: yanlış okumayı eler */
  function validBarcode(s) {
    if (!/^(\d{8}|\d{12}|\d{13})$/.test(s)) return false;
    const d = [...s].map(Number), check = d.pop();
    return (10 - (d.reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0) % 10)) % 10 === check;
  }

  // ---- barkod çözücü: tarayıcıda varsa yerleşik, yoksa (iPhone, Firefox) yalnızca gerektiğinde inen ZXing
  let zx = null;
  function loadZxing(src) {
    return (zx ||= new Promise((res, rej) => {
      const s = document.createElement("script"); s.src = src;
      s.onload = () => res(root.ZXing); s.onerror = () => { zx = null; rej(new Error("Okuyucu yüklenemedi.")); };
      document.head.append(s);
    }));
  }
  async function makeDecoder(src) {
    try {
      const f = root.BarcodeDetector ? await root.BarcodeDetector.getSupportedFormats() : [];
      if (f.includes("ean_13")) {
        const det = new root.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a"].filter((x) => f.includes(x)) });
        return async (canvas) => (await det.detect(canvas)).map((b) => b.rawValue).find(validBarcode) || null;
      }
    } catch { /* yerleşik okuyucu çalışmıyorsa ZXing'e geç */ }
    const Z = await loadZxing(src), reader = new Z.MultiFormatReader();
    reader.setHints(new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A]], [Z.DecodeHintType.TRY_HARDER, true]]));
    return async (canvas) => {
      try {
        const t = reader.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)))).getText();
        return validBarcode(t) ? t : null;
      } catch { return null; } // bu karede barkod yok
    };
  }
  root.UcuzSepetAdd = { parseItems, encodeList, decodeList, validBarcode, makeDecoder };
})(typeof window === "undefined" ? globalThis : window);
