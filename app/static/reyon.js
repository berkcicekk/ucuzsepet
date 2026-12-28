// Ürün adını market reyonuna yerleştirir. Saf fonksiyonlar (DOM yok), node ile test edilir.
// Sıra önemlidir: "domates salçası" sebzeye, "sütlü çikolata" süte düşmesin diye özel kurallar önce gelir.
(function (root) {
  "use strict";
  const fold = (s) => String(s || "").toLocaleLowerCase("tr-TR").replace(/[çğıöşüâî]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i" })[c]);
  const AISLES = [["sebze", "Sebze ve meyve", "🥦"], ["et", "Et, tavuk ve balık", "🍗"], ["sut", "Süt ürünleri ve yumurta", "🥛"], ["kahvalti", "Kahvaltılık", "🍯"],
    ["bakliyat", "Bakliyat ve makarna", "🫘"], ["ekmek", "Ekmek", "🍞"], ["temel", "Temel gıda", "🫙"], ["atistir", "Atıştırmalık", "🍪"],
    ["icecek", "İçecek", "🧃"], ["temizlik", "Temizlik ve bakım", "🧴"], ["diger", "Diğer", "🛒"]];
  // Her parça bir kelimenin başında aranır; sondaki "$" kelimenin orada bitmesini ister ("bal$" balığı almaz).
  const RULES = [
    ["temel", "tavuk.suyu et.suyu nar.eksi"], ["sut", "badem.sutu findik.sutu hindistan.cevizi.sutu yulaf.sutu"],
    ["diger", "mama bebek kedi kopek evcil"],
    ["temizlik", "deterjan camasir bulasik temizl sabun sampuan tuvalet havlu pecete mendil dis.macun dis.firca kolonya yumusatici kagit bakim deodorant tiras ped$ sunger cop.po bez$ bezi$"],
    ["icecek", "suyu$ maden soda$ sodasi$ kola$ gazoz limonata ayran su$ cay$ cayi$ kahve$ kahvesi$ icecek salgam enerji.ic kefir ice.tea"],
    ["temel", "salca konserve tursu sirke eksi bulyon corba ketcap mayonez sos$ sosu$ baharat karabiber pul.biber toz.biber kimyon nane$ tuz$ tuzu$ seker$ un$ unu$ maya$ mayasi$ kabartma vanilya nisasta zeytinyag aycicek misir.oz sivi.yag"],
    ["kahvalti", "fistik.ezme findik.ezme surulebilir krem.cikolata recel bal$ bali$ pekmez tahin helva zeytin$ zeytini$ yulaf granola musli gevrek misir.gevre kahvaltilik"],
    ["atistir", "cikolata biskuvi kraker cips gofret kek$ keki$ dondurma sekerleme sakiz kuruyemis findik fistik badem ceviz leblebi cekirdek tatli$ tatlisi$ lokum kuru.uzum kuru.kayisi atistirmalik"],
    ["ekmek", "ekmek ekmeg lavas simit yufka bazlama pide$ galeta tortilla unlu"],
    ["bakliyat", "kuru.fasulye nohut mercime pirinc bulgur makarna sehriye eriste manti$ barbunya kuru.borulce bakliyat bugday irmik kinoa spagetti"],
    ["sut", "sut$ sutu$ sutler peynir yogur labne lor$ kasar krema$ kremasi$ kaymak tereya margarin yumurta"],
    ["et", "et$ eti$ kiyma tavuk pilic hindi bonfile kofte sucuk sosis salam pastirma balig balik somon hamsi levrek cipura ton$ deniz.urun sarkuteri kusbasi pirzola antrikot ciger kavurma"],
    ["sebze", "sebze meyve yesillik domates salatalik patates sogan havuc marul biber ispanak mantar fasulye bezelye kabak patlican brokoli karnabahar lahana maydanoz dereotu roka turp pirasa kereviz pancar bamya sarimsak misir$ enginar borulce avokado elma armut muz limon portakal mandalina greyfurt uzum cilek kiraz visne karpuz kavun seftali kayisi erik nar$ kivi ananas incir ayva zencefil"],
  ].map(([k, w]) => [k, new RegExp("(?:^|[^a-z0-9])(?:" + w.split(" ").map((x) => x.replace(/\./g, "[^a-z0-9]*").replace(/\$$/, "(?![a-z0-9])")).join("|") + ")")]);
  const match = (t) => { const f = fold(t); return RULES.find(([, re]) => re.test(f))?.[0] || null; };
  /** Önce ad; ad tanınmıyorsa (ör. marka) servisin verdiği ana kategori. */
  const aisleOf = (name, mainCategory) => match(name) || (mainCategory && match(mainCategory)) || "diger";
  /** Listeyi reyon sırasıyla gruplar; reyon içinde ekleme sırası korunur. */
  function group(items, nameOf, catOf) {
    const by = new Map(AISLES.map(([k]) => [k, []]));
    for (const it of items) by.get(aisleOf(nameOf(it), catOf?.(it))).push(it);
    return AISLES.filter(([k]) => by.get(k).length).map(([k, title, emo]) => ({ key: k, title, emo, items: by.get(k) }));
  }
  root.UcuzSepetReyon = { aisleOf, group, AISLES };
})(typeof window === "undefined" ? globalThis : window);
