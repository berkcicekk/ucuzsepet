"use strict";
// Güvenlik: API'den veya kullanıcıdan gelen hiçbir metin innerHTML ile basılmaz; hepsi textContent (XSS yok).

const $ = (id) => document.getElementById(id);
const LS_KEY = "ucuzsepet.v2";
const CONCURRENCY = 6;   // aynı anda en fazla 6 arama (upstream sınırıyla aynı)
const MAX_ITEMS = 40;
const RADII = [1, 2, 3, 5, 8, 10];
const MARKET_LABEL = { bim: "BİM", a101: "A101", sok: "ŞOK", migros: "Migros", carrefour: "CarrefourSA", hakmar: "Hakmar", tarim_kredi: "Tarım Kredi" };

// Hazır paketler. Miktar = KİŞİ BAŞI paket sayısı; sepete eklerken kişi sayısıyla çarpılıp yuvarlanır (en az 1).
// freq: "w" haftalık büyük alışveriş, "d" günlük kısa alışveriş. goals: profildeki önceliğe göre öneri sırası.
const PRESETS = [
  { id: "ogrenci", freq: "w", goals: ["eko", "protein"], emo: "🎒", name: "Öğrenci haftalık", items: [["lor peyniri", 1], ["labne", 1], ["yumurta", 1], ["yulaf", 1], ["tavuk göğüs", 1], ["makarna", 2], ["çikolata", 2]] },
  { id: "protein", freq: "w", goals: ["protein"], emo: "💪", name: "Protein ağırlıklı", items: [["tavuk göğüs", 2], ["yumurta", 1], ["lor peyniri", 2], ["yoğurt", 2], ["süt", 3], ["yulaf", 1], ["ton balığı", 3], ["kırmızı mercimek", 1], ["pirinç", 1], ["fıstık ezmesi", 1], ["muz", 1]] },
  { id: "ekonomik", freq: "w", goals: ["eko"], emo: "🪙", name: "Ekonomik temel", items: [["makarna", 3], ["pirinç", 1], ["bulgur", 1], ["kırmızı mercimek", 1], ["domates salçası", 0.5], ["ayçiçek yağı", 0.5], ["yumurta", 1], ["patates", 1], ["soğan", 0.5]] },
  { id: "dengeli", freq: "w", goals: ["dengeli"], emo: "🥗", name: "Dengeli haftalık", items: [["tavuk göğüs", 1], ["kıyma", 0.5], ["yumurta", 1], ["süt", 2], ["yoğurt", 1], ["beyaz peynir", 0.5], ["pirinç", 0.5], ["makarna", 1], ["kırmızı mercimek", 0.5], ["domates", 1], ["salatalık", 1], ["patates", 1], ["elma", 1], ["ekmek", 4]] },
  { id: "kahvalti", freq: "w", goals: ["kahvalti"], emo: "🍳", name: "Kahvaltılık", items: [["beyaz peynir", 1], ["zeytin", 1], ["yumurta", 1], ["domates", 1], ["salatalık", 1], ["ekmek", 3], ["çay", 0.3], ["bal", 0.5]] },
  { id: "g-temel", freq: "d", goals: ["eko", "dengeli"], emo: "🥖", name: "Günlük temel", items: [["ekmek", 1], ["süt", 0.5], ["yoğurt", 0.3]] },
  { id: "g-aksam", freq: "d", goals: ["dengeli", "eko"], emo: "🍲", name: "Akşam yemeği", items: [["tavuk göğüs", 0.5], ["makarna", 0.3], ["domates", 0.3], ["soğan", 0.2], ["yoğurt", 0.3]] },
  { id: "g-kahvalti", freq: "d", goals: ["kahvalti"], emo: "🍳", name: "Kahvaltı", items: [["ekmek", 1], ["yumurta", 0.3], ["beyaz peynir", 0.3], ["zeytin", 0.3], ["domates", 0.3]] },
  { id: "g-spor", freq: "d", goals: ["protein"], emo: "💪", name: "Spor sonrası", items: [["süt", 0.5], ["muz", 0.5], ["yoğurt", 0.5], ["lor peyniri", 0.3], ["ton balığı", 0.5]] },
  { id: "g-atistirma", freq: "d", goals: [], emo: "🍫", name: "Atıştırmalık", items: [["çikolata", 0.5], ["bisküvi", 0.5], ["meyve suyu", 0.5]] },
];
// Tarifler (kendi yazdığımız basit tarifler). ings: [arama kelimesi, porsiyon başı PAKET oranı, porsiyon başı miktar metni].
// Paket oranı tahmini: ör. 1 kg pirinç paketinden 80 g = 0.08. Listeye eklerken porsiyonla çarpılıp en az 1 pakete yuvarlanır;
// maliyet hesabında ise oran doğrudan kullanılır (sadece kullanılan kısmın maliyeti).
const RECIPES = [
  { id: "menemen", meal: "k", diff: "Kolay", emo: "🍳", name: "Menemen", mins: 15, goals: ["kahvalti", "eko"],
    ings: [["yumurta", 0.15, "2 adet"], ["domates", 0.15, "1 adet"], ["sivri biber", 0.15, "1 adet"], ["tereyağı", 0.04, "1 tatlı kaşığı"]],
    steps: ["Biberi doğra, tereyağında 2-3 dk sotele.", "Rendelenmiş domatesi ekle, suyunu çekene kadar pişir.", "Yumurtaları kır, hafifçe karıştırıp kısık ateşte pişir.", "Tuz ve pul biberle servis et."] },
  { id: "mercimek", diff: "Kolay", emo: "🥣", name: "Mercimek çorbası", mins: 30, goals: ["eko", "dengeli"],
    ings: [["kırmızı mercimek", 0.05, "50 g"], ["soğan", 0.05, "½ adet"], ["havuç", 0.05, "½ adet"], ["tereyağı", 0.03, "1 tatlı kaşığı"]],
    steps: ["Soğan ve havucu doğrayıp tereyağında kavur.", "Yıkanmış mercimeği ve 2 su bardağı suyu ekle.", "Mercimek dağılana kadar 20-25 dk pişir.", "Blenderdan geçir, tuz ve kimyonla tatlandır."] },
  { id: "tavuklu-pilav", diff: "Orta", emo: "🍗", name: "Tavuklu pilav", mins: 40, goals: ["protein", "dengeli"],
    ings: [["tavuk göğüs", 0.2, "150 g"], ["pirinç", 0.08, "80 g"], ["tereyağı", 0.03, "1 tatlı kaşığı"]],
    steps: ["Tavuğu haşla, didikle; suyunu ayır.", "Pirinci yıka, tereyağında 2 dk kavur.", "Pirincin 1,5 katı tavuk suyu ekle, kısık ateşte suyunu çekene kadar pişir.", "Tavuğu üstüne ekle, 10 dk demlendir."] },
  { id: "salcali-makarna", diff: "Kolay", emo: "🍝", name: "Salçalı makarna", mins: 20, goals: ["eko"],
    ings: [["makarna", 0.25, "125 g"], ["domates salçası", 0.05, "1 yemek kaşığı"], ["ayçiçek yağı", 0.02, "1 yemek kaşığı"]],
    steps: ["Makarnayı tuzlu suda haşla, süz.", "Tavada yağı ısıt, salçayı 1 dk kavur.", "Biraz makarna suyu ekleyip sos yap, makarnayı karıştır."] },
  { id: "kremali-tavuk", diff: "Kolay", emo: "💪", name: "Kremalı tavuklu makarna", mins: 25, goals: ["protein"],
    ings: [["makarna", 0.25, "125 g"], ["tavuk göğüs", 0.2, "150 g"], ["krema", 0.25, "50 ml"]],
    steps: ["Makarnayı haşla.", "Kuşbaşı tavuğu az yağda pişir.", "Kremayı ekle, 2 dk kaynat; tuz ve karabiberle tatlandır.", "Makarnayı sosla karıştır."] },
  { id: "yulaf-lapasi", meal: "k", diff: "Kolay", emo: "🥛", name: "Muzlu yulaf lapası", mins: 10, goals: ["protein", "kahvalti"],
    ings: [["yulaf", 0.1, "50 g"], ["süt", 0.25, "250 ml"], ["muz", 0.15, "1 adet"]],
    steps: ["Yulaf ve sütü tencerede karıştır.", "Kısık ateşte koyulaşana kadar 4-5 dk pişir.", "Dilimlenmiş muzla servis et."] },
  { id: "ton-salata", diff: "Kolay", emo: "🥗", name: "Ton balıklı salata", mins: 10, goals: ["protein", "dengeli"],
    ings: [["ton balığı", 0.5, "1 kutu"], ["marul", 0.3, "birkaç yaprak"], ["mısır konservesi", 0.3, "3 yemek kaşığı"], ["limon", 0.15, "½ adet"]],
    steps: ["Marulu yıka, doğra.", "Süzülmüş ton balığı ve mısırı ekle.", "Limon, tuz ve zeytinyağı ile karıştır."] },
  { id: "bulgur-pilavi", diff: "Kolay", emo: "🍚", name: "Bulgur pilavı", mins: 25, goals: ["eko"],
    ings: [["bulgur", 0.08, "80 g"], ["domates salçası", 0.05, "1 yemek kaşığı"], ["soğan", 0.05, "½ adet"], ["ayçiçek yağı", 0.02, "1 yemek kaşığı"]],
    steps: ["Soğanı yağda kavur, salçayı ekle.", "Bulguru ekleyip 1 dk çevir.", "Bulgurun 2 katı sıcak su ekle, suyunu çekene kadar pişir, demlendir."] },
  { id: "kuru-fasulye", diff: "Orta", emo: "🫘", name: "Kuru fasulye", mins: 90, goals: ["eko", "protein"],
    ings: [["kuru fasulye", 0.1, "100 g"], ["soğan", 0.05, "½ adet"], ["domates salçası", 0.05, "1 yemek kaşığı"]],
    steps: ["Fasulyeyi akşamdan ıslat, ertesi gün haşlayıp süz.", "Soğanı kavur, salçayı ekle.", "Fasulye ve sıcak suyu ekle, yumuşayana kadar kısık ateşte pişir."] },
  { id: "firin-patates", diff: "Kolay", emo: "🥔", name: "Fırın patates", mins: 40, goals: ["eko"],
    ings: [["patates", 0.2, "2 adet"], ["ayçiçek yağı", 0.02, "1 yemek kaşığı"]],
    steps: ["Patatesleri elma dilim doğra.", "Yağ, tuz, kırmızı biberle karıştır.", "200°C fırında 30-35 dk, arada çevirerek pişir."] },
  { id: "peynirli-omlet", meal: "k", diff: "Kolay", emo: "🧀", name: "Peynirli omlet", mins: 10, goals: ["kahvalti", "protein"],
    ings: [["yumurta", 0.15, "2 adet"], ["beyaz peynir", 0.1, "50 g"], ["tereyağı", 0.03, "1 tatlı kaşığı"]],
    steps: ["Yumurtaları çırp, ufalanmış peyniri ekle.", "Tereyağını tavada erit, karışımı dök.", "Altı pişince katla, 1 dk daha pişir."] },
  { id: "tavuk-sote", diff: "Orta", emo: "🍲", name: "Tavuk sote", mins: 25, goals: ["protein", "dengeli"],
    ings: [["tavuk göğüs", 0.2, "150 g"], ["sivri biber", 0.2, "1-2 adet"], ["domates", 0.15, "1 adet"], ["soğan", 0.05, "½ adet"]],
    steps: ["Kuşbaşı tavuğu yüksek ateşte suyunu salıp çekene kadar pişir.", "Soğan ve biberi ekle, 3-4 dk sotele.", "Domatesi ekle, 5 dk daha pişir; tuz ve kekikle tatlandır."] },
  // ---- #6: yeni tarifler (kendi yazdığımız, porsiyon başı paket oranları tahmini) ----
  { id: "sucuklu-yumurta", meal: "k", diff: "Kolay", emo: "🍳", name: "Sucuklu yumurta", mins: 10, goals: ["kahvalti", "protein"],
    ings: [["sucuk", 0.15, "4-5 dilim"], ["yumurta", 0.15, "2 adet"], ["tereyağı", 0.02, "1 çay kaşığı"]],
    steps: ["Sucuğu dilimle, tavada kendi yağında 1-2 dk çevir.", "Yumurtaları üstüne kır.", "Akı pişince ocaktan al, sıcak servis et."] },
  { id: "peynirli-tost", meal: "k", diff: "Kolay", emo: "🥪", name: "Kaşarlı tost", mins: 10, goals: ["kahvalti", "eko"],
    ings: [["tost ekmeği", 0.1, "2 dilim"], ["kaşar peyniri", 0.12, "2-3 dilim"], ["tereyağı", 0.02, "1 çay kaşığı"]],
    steps: ["Ekmeklerin arasına kaşarı yerleştir.", "Dışını hafifçe tereyağla.", "Tost makinesinde ya da tavada iki yüzü kızarana kadar pişir."] },
  { id: "yogurt-kase", meal: "k", diff: "Kolay", emo: "🥣", name: "Meyveli yoğurt kasesi", mins: 5, goals: ["kahvalti", "protein"],
    ings: [["yoğurt", 0.25, "1 kase"], ["muz", 0.15, "1 adet"], ["yulaf", 0.06, "3 yemek kaşığı"], ["bal", 0.05, "1 tatlı kaşığı"]],
    steps: ["Yoğurdu kaseye al.", "Dilimlenmiş muz ve yulafı ekle.", "Üstüne bal gezdir."] },
  { id: "patatesli-yumurta", meal: "k", diff: "Kolay", emo: "🥔", name: "Patatesli yumurta", mins: 20, goals: ["kahvalti", "eko"],
    ings: [["patates", 0.15, "1-2 adet"], ["yumurta", 0.15, "2 adet"], ["ayçiçek yağı", 0.02, "1 yemek kaşığı"]],
    steps: ["Patatesi küp doğra, yağda kapağı kapalı yumuşayana kadar pişir.", "Yumurtaları kırıp karıştır.", "Tuz ve karabiberle tatlandır."] },
  { id: "fistik-tost", meal: "k", diff: "Kolay", emo: "🍌", name: "Fıstık ezmeli muzlu tost", mins: 5, goals: ["kahvalti", "protein"],
    ings: [["ekmek", 0.1, "2 dilim"], ["fıstık ezmesi", 0.06, "2 yemek kaşığı"], ["muz", 0.15, "1 adet"]],
    steps: ["Ekmeği kızart.", "Fıstık ezmesini sür.", "Üstüne muz dilimleri diz."] },
  { id: "ezogelin", diff: "Kolay", emo: "🥣", name: "Ezogelin çorbası", mins: 35, goals: ["eko", "dengeli"],
    ings: [["kırmızı mercimek", 0.04, "40 g"], ["bulgur", 0.02, "1 yemek kaşığı"], ["pirinç", 0.02, "1 yemek kaşığı"], ["soğan", 0.05, "½ adet"], ["domates salçası", 0.04, "1 tatlı kaşığı"]],
    steps: ["Soğanı yağda kavur, salçayı ekle.", "Yıkanmış mercimek, bulgur ve pirinci ekle.", "3 su bardağı sıcak su ekleyip 25 dk pişir.", "Nane ve pul biberle servis et."] },
  { id: "nohut", diff: "Orta", emo: "🫘", name: "Nohut yemeği", mins: 60, goals: ["eko", "protein"],
    ings: [["nohut", 0.1, "100 g"], ["soğan", 0.05, "½ adet"], ["domates salçası", 0.05, "1 yemek kaşığı"]],
    steps: ["Nohudu akşamdan ıslat, haşla.", "Soğanı kavur, salçayı ekle.", "Nohut ve sıcak su ekle, 20-25 dk pişir."] },
  { id: "firin-tavuk", diff: "Kolay", emo: "🍗", name: "Fırında patatesli tavuk", mins: 50, goals: ["protein", "dengeli"],
    ings: [["tavuk but", 0.3, "2 parça"], ["patates", 0.2, "2 adet"], ["ayçiçek yağı", 0.02, "1 yemek kaşığı"]],
    steps: ["Patatesi iri doğra, tavukla tepsiye diz.", "Yağ, tuz, kekik ve pul biberle karıştır.", "200°C fırında 40-45 dk pişir."] },
  { id: "kiymali-makarna", diff: "Kolay", emo: "🍝", name: "Kıymalı makarna", mins: 25, goals: ["protein"],
    ings: [["makarna", 0.25, "125 g"], ["kıyma", 0.2, "100 g"], ["domates salçası", 0.04, "1 tatlı kaşığı"], ["soğan", 0.05, "½ adet"]],
    steps: ["Makarnayı haşla.", "Soğanı ve kıymayı suyunu çekene kadar kavur.", "Salçayı ve biraz makarna suyunu ekle, makarnayla karıştır."] },
  { id: "ispanakli-yumurta", diff: "Kolay", emo: "🥬", name: "Ispanaklı yumurta", mins: 15, goals: ["dengeli", "eko"],
    ings: [["ıspanak", 0.25, "1 kase"], ["yumurta", 0.15, "2 adet"], ["soğan", 0.05, "½ adet"]],
    steps: ["Soğanı kavur, doğranmış ıspanağı ekle.", "Ispanak sönünce yumurtaları kır.", "Kapağı kapalı 3-4 dk pişir."] },
  { id: "mantarli-tavuk", diff: "Orta", emo: "🍄", name: "Kremalı mantarlı tavuk", mins: 25, goals: ["protein"],
    ings: [["tavuk göğüs", 0.2, "150 g"], ["mantar", 0.3, "1 avuç"], ["krema", 0.25, "50 ml"]],
    steps: ["Tavuğu şerit doğra, yüksek ateşte pişir.", "Mantarı ekle, suyunu çekene kadar sotele.", "Kremayı ekle, 2-3 dk kaynat."] },
  { id: "mercimek-kofte", diff: "Orta", emo: "🥙", name: "Mercimek köftesi", mins: 40, goals: ["eko", "dengeli"],
    ings: [["kırmızı mercimek", 0.05, "50 g"], ["bulgur", 0.04, "40 g"], ["soğan", 0.05, "½ adet"], ["domates salçası", 0.04, "1 tatlı kaşığı"], ["marul", 0.2, "birkaç yaprak"]],
    steps: ["Mercimeği suyunu çekene kadar haşla, sıcakken bulguru ekleyip demlendir.", "Soğanı salçayla kavurup karışıma ekle.", "Yoğur, şekil ver; marul yapraklarıyla servis et."] },
  { id: "taze-fasulye", diff: "Orta", emo: "🫛", name: "Zeytinyağlı taze fasulye", mins: 45, goals: ["dengeli"],
    ings: [["taze fasulye", 0.25, "1 avuç"], ["domates", 0.15, "1 adet"], ["soğan", 0.05, "½ adet"], ["zeytinyağı", 0.03, "2 yemek kaşığı"]],
    steps: ["Fasulyenin uçlarını kesip doğra.", "Soğanı zeytinyağında kavur, fasulye ve rendelenmiş domatesi ekle.", "Az su ekleyip kısık ateşte 30-35 dk pişir, ılık servis et."] },
  { id: "ton-makarna", diff: "Kolay", emo: "🐟", name: "Ton balıklı makarna", mins: 15, goals: ["protein", "eko"],
    ings: [["makarna", 0.25, "125 g"], ["ton balığı", 0.5, "1 kutu"], ["mısır konservesi", 0.2, "2 yemek kaşığı"]],
    steps: ["Makarnayı haşla, süz.", "Süzülmüş ton ve mısırı ekle.", "Zeytinyağı, limon ve karabiberle karıştır."] },
  { id: "tavuk-wrap", diff: "Kolay", emo: "🌯", name: "Tavuk dürüm", mins: 20, goals: ["protein", "dengeli"],
    ings: [["lavaş", 0.2, "1 adet"], ["tavuk göğüs", 0.2, "150 g"], ["marul", 0.2, "birkaç yaprak"], ["yoğurt", 0.1, "2 yemek kaşığı"]],
    steps: ["Tavuğu şerit doğrayıp baharatla pişir.", "Lavaşa yoğurt sür, marul ve tavuğu diz.", "Sıkıca sar, tavada iki yüzünü 1 dk ısıt."] },
  { id: "kofte", diff: "Orta", emo: "🍖", name: "Izgara köfte", mins: 25, goals: ["protein"],
    ings: [["kıyma", 0.25, "125 g"], ["soğan", 0.05, "½ adet"], ["ekmek", 0.05, "1 dilim içi"]],
    steps: ["Rendelenmiş soğan, ıslatılmış ekmek içi ve baharatı kıymayla yoğur.", "Şekil verip 15 dk dinlendir.", "Izgara ya da tavada her yüzünü 4-5 dk pişir."] },
  { id: "tavuk-corba", diff: "Kolay", emo: "🍲", name: "Tavuk suyu çorba", mins: 35, goals: ["dengeli", "eko"],
    ings: [["tavuk göğüs", 0.12, "100 g"], ["şehriye", 0.05, "2 yemek kaşığı"], ["havuç", 0.05, "½ adet"]],
    steps: ["Tavuğu haşla, didikle; suyunu sakla.", "Suya rendelenmiş havuç ve şehriyeyi ekle, 10 dk pişir.", "Tavuğu ekle, limonla servis et."] },
];
// Görseller: Unsplash (ücretsiz lisans), images.unsplash.com'dan doğrudan yüklenir. [foto id, fotoğrafçı kullanıcı adı]
const IMG = {
  menemen: ["1793691240569-530fdba5e74a", "murtts"], mercimek: ["1476718406336-bb5a9690ee2a", "calajay"],
  "tavuklu-pilav": ["1603496987674-79600a000f55", "drxyz"], "salcali-makarna": ["1516100882582-96c3a05fe590", "mggbox"],
  "kremali-tavuk": ["1555949258-eb67b1ef0ceb", "pixzolo"], "yulaf-lapasi": ["1638813133319-897c2e3eb13b", "christianw"],
  "ton-salata": ["1622756144420-6877b1b7476e", "groovelanddesigns"], "bulgur-pilavi": ["1630409351217-bc4fa6422075", "chefmariii"],
  "kuru-fasulye": ["1698917467449-08bcd1d9014b", "daama73"], "firin-patates": ["1633959639799-6d3f66e05710", "markuswinkler"],
  "peynirli-omlet": ["1510693206972-df098062cb71", "eaterscollective"], "tavuk-sote": ["1680084564511-450d22500ce3", "amajourney"],
  "sucuklu-yumurta": ["1745817095847-625ab76756a1", "brettwharton"], "peynirli-tost": ["1528736235302-52922df5c122", "pixzolo"],
  "yogurt-kase": ["1649118173382-dad295004282", "luciasuescun"], "patatesli-yumurta": ["1787761460248-672823a370dc", "mark_ez_estudio"],
  "fistik-tost": ["1676976197406-15da02148ff1", "drunkenchimp"], ezogelin: ["1620791144170-8a443bf37a33", "grissphoto"],
  nohut: ["1654199903998-e49181b41a95", "martinb26"], "firin-tavuk": ["1742455259385-654d727825f1", "chae_won_cw"],
  "kiymali-makarna": ["1621996346565-e3dbc646d9a9", "bleiplays33"], "ispanakli-yumurta": ["1797284281874-5e7a0214c4b8", "monazme"],
  "mantarli-tavuk": ["1788462612914-44793f2980f2", "gabrielonodegba"], "mercimek-kofte": ["1600802084641-ed4c8d984fb9", "janlandau"],
  "taze-fasulye": ["1603431777007-61db54157a3b", "mitchel3uo"], "ton-makarna": ["1606325625602-2efd3bc49abd", "vitalso"],
  "tavuk-wrap": ["1778168199427-4e839943d20f", "yosia39"], kofte: ["1779939855594-5fae616d0481", "bunly1998"],
  "tavuk-corba": ["1612966948332-81d747414a8f", "rabbit_in_blue"],
  // malzemeler (arama kelimesiyle eşleşir)
  "tavuk göğüs": ["1682991136736-a2b44623eeba", "cristiang2023"], yumurta: ["1498654077810-12c21d4d6dc3", "foodiesfeed"],
  domates: ["1582284540020-8acbe03f4924", "enginakyurt"], "sivri biber": ["1613750406907-619c9c484fe3", "javier_balseiro"],
  "soğan": ["1757813027601-49030d3162ae", "pecko"], "havuç": ["1598170845058-32b9d6a5da37", "_k8_"],
  "tereyağı": ["1719148162837-63d2f256231f", "plustrenn"], "pirinç": ["1586201375761-83865001e31c", "bamin"],
  makarna: ["1551462147-ff29053bfc14", "heathergill"], yulaf: ["1790676725483-6226cb102a84", "fnblovers"],
  "süt": ["1517448931760-9bf4414148c5", "kimleary"], muz: ["1571771894821-ce9b6c11b08e", "giorgiotrovato"],
  "ton balığı": ["1622756144420-6877b1b7476e", "groovelanddesigns"], marul: ["1640958904159-51ae08bd3412", "lovelyscape"],
  "mısır": ["1531171000775-75f0213ca8a0", "charlesdeluvio"], limon: ["1590502593747-42a996133562", "phumthiti"],
  "kırmızı mercimek": ["1770617476260-1addeea7c826", "msaimakin"], "fasulye": ["1613728913084-090a0d106c3a", "lukasz_rawa"],
  patates: ["1518977676601-b53f82aba655", "lmablankers"], "beyaz peynir": ["1661349008073-136bed6e6788", "christina_92"],
  krema: ["1671575192248-5d8e42f18a9c", "giorgiotrovato"], "salça": ["1472476443507-c7a5948772fc", "klein3"],
  "yağ": ["1474979266404-7eaacbcd87c5", "robertina"], bulgur: ["1574323347407-f5e1ad6d020b", "ashishjha"],
  "çikolata": ["1623660053975-cf75a8be0908", "tetiana_bykovets"], "yoğurt": ["1633104060731-32143505bacc", "itsmaemedia"],
  labne: ["1786695100341-e27df495e65e", "basinati"], lor: ["1777301401075-739121f0315f", "gennady107"],
  ekmek: ["1598373182133-52452f7691ef", "color0911"], zeytin: ["1775252498481-e90755fb91f9", "rezedish"],
  "kıyma": ["1612078894671-f11ba41d713e", "saltsup"], elma: ["1560806887-1e4cd0b6cbd6", "cenali"],
  "salatalık": ["1449300079323-02e209d9d3a6", "harshalhirve"], "fıstık ezmesi": ["1691480208637-6ed63aac6694", "personal_graphic"],
  "çay": ["1558160074-4d7d8bdf4256", "kimdonkey"], bal: ["1587049352851-8d4e89133924", "artrachen"],
  "bisküvi": ["1558961363-fa8fdf82db35", "picoftasty"],
  sucuk: ["1788025436737-dafc7550023f", "noa69"], "kaşar": ["1655662844300-e59c3d2e7587", "samuelepieretti"],
  "ıspanak": ["1574316071802-0d684efa7bf5", "shutterspherecollective"], mantar: ["1543904856-8257e34283d9", "rifje"],
  "taze fasulye": ["1567375698348-5d9d5ae99de0", "cys_escapes"], "lavaş": ["1693193433392-da83457dff20", "mklibrary"],
  "tavuk but": ["1708782342351-74f02e9a16c4", "rimshaj123"], "tost ekmeği": ["1533782654613-826a072dd6f3", "rodolfomarques"], "meyve suyu": ["1600271886742-f049cd451bba", "abhishek_hajare"],
};
const PKG_IMG = { ogrenci: "yulaf-lapasi", protein: "tavuk göğüs", ekonomik: "kırmızı mercimek", dengeli: "ton-salata", kahvalti: "peynirli-omlet",
  "g-temel": "ekmek", "g-aksam": "tavuk-sote", "g-kahvalti": "menemen", "g-spor": "yoğurt", "g-atistirma": "çikolata" };
const imgUrl = (key, w = 400, h) => IMG[key] ? `https://images.unsplash.com/photo-${IMG[key][0]}?w=${w}${h ? "&h=" + h : ""}&fit=crop&auto=format&q=60` : null;
// Liste satırı / malzeme adı için en uzun eşleşen anahtar ("kırmızı mercimek" → "mercimek", "domates salçası" → "salça").
function ingKey(name) {
  const n = norm(name);
  if (IMG[n]) return n;
  const keys = Object.keys(IMG).filter((k) => !RECIPES.some((r) => r.id === k));
  // 1) isim anahtarı içeriyorsa ("domates salçası" → "salça"), 2) anahtar ismi içeriyorsa ("tavuk" → "tavuk göğüs").
  return keys.filter((k) => n.includes(k)).sort((a, b) => b.length - a.length)[0]
    || (n.length >= 4 ? keys.filter((k) => k.includes(n)).sort((a, b) => a.length - b.length)[0] : null) || null;
}
// Görsel yüklenemezse (internet yok vb.) emoji/baş harf yedeğine düş.
function photo(key, { w = 400, h, cls = "", fallback = "🍽️", alt = "" } = {}) {
  const url = imgUrl(key, w, h);
  const fb = el("span", { class: "ph-fb " + cls }, fallback);
  if (!url) return fb;
  const im = el("img", { src: url, alt, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer", class: cls });
  im.addEventListener("error", () => im.replaceWith(fb), { once: true });
  return im;
}
const credit = (key) => IMG[key] ? `Fotoğraf: @${IMG[key][1]} / Unsplash` : "";

const CHAINS = ["bim", "a101", "sok", "migros", "carrefour", "tarim_kredi", "hakmar"];

const FREQS = { w: ["Haftalık", "Haftada bir, dolu sepet", "🛒"], d: ["Günlük", "Bugünlük, birkaç ürün", "🧺"] };
const GOALS = { eko: ["Ucuz olsun", "🪙"], protein: ["Protein / spor", "💪"], dengeli: ["Dengeli", "🥗"], kahvalti: ["Kahvaltı", "🍳"] };
const PEOPLE = [1, 2, 3, 4, 5, 6];

// ---------------------------------------------------------------- state
const EXTRA_MS = 24 * 3600e3; // bir reklam bütün ekstraları bu kadar süre açar
const state = loadState();
let lastResults = null;
let depotCache = null; // {key, depots}
let depotReq = null;   // süren market isteği {key, p}
let lastLoc = null;
let lastAt = 0;
const LS_RES = "ucuzsepet.res.v1";
// Son sonuçları ayrı anahtarda sakla: uygulama kapanıp açılınca markette tekrar arama gerekmesin.
function saveResults() {
  try { localStorage.setItem(LS_RES, JSON.stringify({ at: lastAt, loc: lastLoc, res: lastResults })); }
  catch { /* kota dolarsa sadece bu oturumda kalır */ }
}
function loadResults() {
  try {
    const d = JSON.parse(localStorage.getItem(LS_RES) || "null");
    if (!d || !Array.isArray(d.res) || Date.now() - d.at > 7 * 864e5) return; // 1 haftadan eskiyse gösterme
    // pick nesnesi comparable içindeki aynı ürüne bağlansın (seçim değiştirme düzgün çalışsın)
    for (const r of d.res) if (r.pick) r.pick = r.comparable.find((c) => c.id === r.pick.id) || r.pick;
    lastResults = d.res; lastLoc = d.loc; lastAt = d.at;
  } catch { /* bozuk kayıt yok sayılır */ }
}

function loadState() {
  const def = { items: [], custom: [], plan: [], chains: [], lat: "", lng: "", locName: "", distance: 3, profile: null, picks: {}, history: [], tab: "kesfet", spend: [], pantry: [], menu: null, guide: null, coach: true, usual: {}, extraUntil: 0, extraUsed: [], stores: 0, shelf: {} };
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY) || "{}");
    return {
      items: Array.isArray(s.items) ? s.items.filter(validItem).slice(0, MAX_ITEMS) : [],
      custom: Array.isArray(s.custom) ? s.custom.filter((p) => p && typeof p.name === "string" && Array.isArray(p.items)).slice(0, 20) : [],
      lat: s.lat ?? "", lng: s.lng ?? "",
      distance: RADII.includes(+s.distance) ? +s.distance : 3,
      profile: validProfile(s.profile) ? s.profile : null,
      // Planlanan tarifler: hangi tarif kaç porsiyon ve listeye hangi miktarları ekledi (geri almak için).
      plan: Array.isArray(s.plan) ? s.plan.filter((x) => x && RECIPES.some((r) => r.id === x.id) && Number.isInteger(x.servings) && x.added && typeof x.added === "object").slice(0, 20) : [],
      chains: Array.isArray(s.chains) ? s.chains.filter((c) => CHAINS.includes(c)) : [], // boş = tüm zincirler
      locName: typeof s.locName === "string" ? s.locName.slice(0, 80) : "",
      // Kullanıcının bir kelime için seçtiği ürün (ör. "süt" → belirli 1 L süt). Sonraki aramalarda öncelik verilir.
      picks: s.picks && typeof s.picks === "object" ? Object.fromEntries(Object.entries(s.picks).filter(([k, v]) => typeof v === "string" && v.length <= 16).slice(-200)) : {},
      history: Array.isArray(s.history) ? s.history.filter((x) => typeof x === "string" && x.length <= 60).slice(-60) : [], // öneri listesi için
      tab: ["kesfet", "liste", "sepet"].includes(s.tab) ? s.tab : "kesfet",
      guide: typeof s.guide === "boolean" ? s.guide : null, // null: ilk hesaba kadar göster
      coach: s.coach !== false,
      extraUntil: Number.isFinite(s.extraUntil) ? Math.min(s.extraUntil, Date.now() + EXTRA_MS) : 0,
      extraUsed: Array.isArray(s.extraUsed) ? s.extraUsed.filter((x) => typeof x === "string").slice(0, 10) : [],
      stores: [0, 1, 2].includes(s.stores) ? s.stores : 0, // kaç markete gidilir (0: fark etmez)
      // Rafta görülen fiyatlar: "ürün|şube" -> {price, was, at}
      shelf: s.shelf && typeof s.shelf === "object" && !Array.isArray(s.shelf) ? Object.fromEntries(Object.entries(s.shelf)
        .filter(([k, x]) => k.length <= 80 && x && x.price > 0 && x.was > 0 && Number.isFinite(x.at)).slice(-200)) : {},
      noInstall: s.noInstall === true, // "Telefonuna yükle" kartını kapattı
      usual: s.usual && typeof s.usual === "object" && !Array.isArray(s.usual) ? Object.fromEntries(Object.entries(s.usual)
        .filter(([k, u]) => k.length <= 60 && u && Number.isInteger(u.n) && Number.isInteger(u.q) && Number.isFinite(u.at)).slice(0, 150)) : {},
      spend: Array.isArray(s.spend) ? s.spend.filter((x) => x && Number.isFinite(x.at) && Number.isFinite(x.total)).slice(-200) : [],
      pantry: Array.isArray(s.pantry) ? s.pantry.filter((x) => typeof x === "string" && x.length <= 60).slice(0, 80) : [],
      menu: s.menu && Array.isArray(s.menu.rows) && s.menu.rows.every((r) => RECIPES.some((x) => x.id === r.id)) ? s.menu : null,
    };
  } catch { return def; } // bozuk localStorage uygulamayı kırmasın
}
function validProfile(p) {
  return !!p && PEOPLE.includes(p.people) && p.freq in FREQS && p.goal in GOALS
    && (p.budget == null || (Number.isFinite(p.budget) && p.budget > 0 && p.budget <= 1e6));
}
function validItem(i) { return i && typeof i.name === "string" && i.name.length >= 2 && i.name.length <= 60 && Number.isInteger(i.qty); }
function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch { /* private mode */ } }

// ---------------------------------------------------------------- helpers
function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const c of children) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}
const tl = (n) => n.toLocaleString("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2 });
const cap = (s) => s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
const norm = (s) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
const badge = (m) => el("span", { class: "badge" }, el("i", { class: "dot m-" + String(m).replace(/[^a-z0-9_]/g, "") }), MARKET_LABEL[m] || m);

let toastT;
function toast(msg, ms = 2500, action) {
  const t = $("toast");
  t.replaceChildren(...[el("span", {}, msg), action ? el("button", { type: "button", class: "toast-act",
    onclick: () => { t.classList.remove("show"); action.fn(); } }, action.label) : null].filter(Boolean)); // null "null" yazdırmasın
  t.classList.toggle("has-act", !!action);
  t.classList.add("show");
  clearTimeout(toastT); if (ms) toastT = setTimeout(() => t.classList.remove("show"), action ? Math.max(ms, 5000) : ms);
}
function svg(path) {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", path); s.append(p); return s;
}
const trashIcon = () => svg("M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5");
// Silme/temizleme işlemleri anlık geri alınabilsin: önceki durumu sakla, toast'tan geri yükle.
function undoable(msg, mutate) {
  const snap = JSON.stringify({ items: state.items, plan: state.plan });
  mutate(); save(); renderList();
  toast(msg, 5000, { label: "Geri al", fn: () => { Object.assign(state, JSON.parse(snap)); save(); renderList(); } });
}

// GitHub Pages sürümünde (sunucu yok) index.html'de <meta name="us-mode" content="direct"> bulunur;
// o zaman istekler direct.js üzerinden doğrudan marketfiyati API'sine gider.
const DIRECT = document.querySelector('meta[name="us-mode"]')?.content === "direct" && typeof window.UcuzSepetDirect === "function";
async function api(path, body) {
  if (DIRECT) return window.UcuzSepetDirect(path, body);
  let r;
  try {
    r = body === undefined ? await fetch(path) : await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch { throw new Error("Sunucuya ulaşılamadı. baslat.bat penceresi açık mı?"); }
  let data = null; try { data = await r.json(); } catch { /* boş cevap */ }
  if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : `İstek başarısız (${r.status})`);
  return data;
}
async function pool(tasks, n) {
  const out = new Array(tasks.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (i < tasks.length) { const k = i++; out[k] = await tasks[k](); }
  }));
  return out;
}

// ---------------------------------------------------------------- liste
function addItem(name, qty = 1) {
  name = norm(name);
  if (name.length < 2) return false;
  const ex = state.items.find((i) => i.name === name);
  if (ex) { ex.qty = Math.min(99, ex.qty + qty); return true; }
  if (state.items.length >= MAX_ITEMS) { toast(`En fazla ${MAX_ITEMS} ürün.`); return false; }
  state.items.push({ name: name.slice(0, 60), qty: Math.max(1, Math.min(99, qty)) });
  if (!state.history.includes(name)) state.history = [...state.history, name].slice(-60);
  return true;
}

// ---------------------------------------------------------------- reyonlar ve en ucuz / en pahalı
const reyonlar = (items, nameOf, catOf) => window.UcuzSepetReyon.group(items, nameOf, catOf);
const aisleHead = (g) => el("h3", { class: "aisle-h" }, el("span", { "aria-hidden": "true" }, g.emo), g.title, el("small", {}, String(g.items.length)));
// Her zincirin bu ürün için en ucuz teklifi, ucuzdan pahalıya. Paket boyları farklıysa seçilen paketin miktarına çevrilir (approx).
function ranked(r, qty = r.item.qty) {
  const pick = cheapest(r.pick), byUnit = pick.unitPriceValue > 0, best = {};
  // Birim fiyat yoksa farklı ürünler kıyaslanamaz: yalnızca aynı ürünün fiyatlarına bakılır.
  for (const p of byUnit ? [r.pick, ...r.comparable] : [r.pick]) for (const o of p.offers) {
    if (byUnit && p !== r.pick && !(o.unit === pick.unit && o.unitPriceValue > 0)) continue;
    const cost = p === r.pick ? o.price * qty : (eqCost(r, o) / r.item.qty) * qty;
    if (!best[o.market] || cost < best[o.market].cost - 0.005) best[o.market] = { o, p, cost, approx: p !== r.pick && Math.abs(cost - o.price * qty) > 0.01 };
  }
  best[pick.market] = { o: pick, p: r.pick, cost: pick.price * qty, approx: false }; // seçtiğimiz ürün tabloda hep görünsün
  return Object.values(best).sort((a, b) => a.cost - b.cost);
}
function lowHigh(rk) {
  const cell = (cls, label, x) => el("div", { class: "lh " + cls }, el("small", {}, label), el("b", {}, (x.approx ? "≈ " : "") + tl(x.cost)), el("span", {}, MARKET_LABEL[x.o.market] || x.o.market));
  const lo = rk[0], hi = rk.at(-1);
  if (rk.length < 2) return [cell("lo", "Tek markette", lo)];
  if (hi.cost - lo.cost < 0.01) return [cell("lo", "Her yerde aynı", lo)];
  return [cell("lo", "En ucuz", lo), cell("hi", "En pahalı", hi)];
}

function renderList() {
  const fresh = lastAt && Date.now() - lastAt < 864e5; // dünkünden eski fiyat listede gösterilmez
  const res = new Map((lastResults || []).filter((r) => r.pick).map((r) => [r.item.name, r]));
  const row = (it) => {
    const set = (q) => {
      if (q < 1) return undoable(`${it.name} silindi`, () => state.items.splice(state.items.indexOf(it), 1));
      it.qty = Math.min(99, q); save(); renderList();
    };
    const rk = fresh && res.has(it.name) ? ranked(res.get(it.name), it.qty) : null;
    return el("li", { class: it.done ? "done" : "" },
      el("div", { class: "li-ph" }, photo(ingKey(it.name), { w: 96, h: 96, fallback: it.name[0].toLocaleUpperCase("tr-TR") })),
      // Mağazada: isme dokununca "aldım" olarak işaretlenir (Mealime/Bring! tarzı).
      el("button", { type: "button", class: "nm", "aria-pressed": String(!!it.done), title: "Aldım olarak işaretle",
        onclick: () => { it.done = !it.done; save(); renderList(); } }, it.done ? "✓ " + it.name : it.name),
      el("div", { class: "step" },
        it.qty > 1 ? el("button", { type: "button", "aria-label": `${it.name} azalt`, onclick: () => set(it.qty - 1) }, "−")
          : el("button", { type: "button", class: "del-1", "aria-label": `${it.name} sil`, onclick: () => set(0) }, trashIcon()),
        el("span", {}, it.qty),
        el("button", { type: "button", "aria-label": "Arttır", onclick: () => set(it.qty + 1) }, "+")),
      rk ? el("div", { class: "li-pr" }, ...lowHigh(rk)) : null);
  };
  $("list").replaceChildren(...reyonlar(state.items, (i) => i.name, (i) => res.get(i.name)?.pick.mainCategory).map((g) =>
    el("section", { class: "aisle" }, aisleHead(g), el("ul", { class: "list" }, ...g.items.map(row)))));
  $("empty").classList.toggle("hidden", state.items.length > 0);
  renderPlan();
  const n = state.items.length, done = state.items.filter((i) => i.done).length;
  // Telefonda dar menüde sayı gizlenir (Liste rozeti zaten gösterir), geniş ekranda görünür.
  $("btnFind").replaceChildren("En ucuzu bul", ...(n ? [el("span", { class: "n" }, ` · ${n} ürün`)] : []));
  document.body.classList.toggle("no-items", !n);
  $("listCount").textContent = n ? String(n) : "";
  $("listCount").classList.toggle("hidden", !n);
  $("doneInfo").textContent = done ? `${done}/${n} alındı` : "";
  $("btnUncheck").classList.toggle("hidden", !done);
  $("btnToPantry").classList.toggle("hidden", !done);
  const us = n ? [] : usualItems(); // en az 3 düzenli ürün oluşunca boş listede önerilir
  $("btnUsual").hidden = us.length < 3; $("btnUsual").textContent = `Her zaman aldıklarımı getir (${us.length})`;
  renderSuggestions(); renderGuide(); renderQuick();
}
// Ekleme kutusu için öneriler: bilinen malzemeler + paket/tarif kalemleri + daha önce eklenenler.
function renderSuggestions() {
  const names = new Set([...state.history,
    ...PRESETS.flatMap((p) => p.items.map(([n]) => n)), ...RECIPES.flatMap((r) => r.ings.map(([n]) => n)),
    ...Object.keys(IMG).filter((k) => !RECIPES.some((r) => r.id === k))]);
  const inList = new Set(state.items.map((i) => i.name));
  $("sugg").replaceChildren(...[...names].filter((n) => !inList.has(n)).sort((a, b) => a.localeCompare(b, "tr")).map((n) => el("option", { value: n })));
}

// Ana sayfadaki hızlı ekleme: aynı ayrıştırma, sayfada kalır
$("homeAdd").addEventListener("submit", (e) => {
  e.preventDefault();
  const raw = $("homeItem").value, many = /[,;]/.test(raw);
  if (many) { $("homeItem").value = ""; return addMany(window.UcuzSepetAdd.parseItems(raw, vocab()), "Ürün adı yaz."); }
  if (!addItem(raw)) return;
  save(); renderList(); $("homeItem").value = "";
  toast(`${cap(norm(raw))} listende`, 2500, { label: "Listeyi aç", fn: () => setTab("liste") });
});
const STARTERS = ["süt", "yumurta", "ekmek", "domates", "soğan", "makarna", "yoğurt", "tavuk göğüs"];
function renderQuick() {
  const us = usualItems(), mine = us.length >= 3, list = mine ? us.slice(0, 10) : STARTERS.map((name) => ({ name, q: 1 }));
  $("quickH").textContent = mine ? "Her zaman aldıkların" : "Sık alınanlar";
  $("quickChips").replaceChildren(...list.map(({ name, q }) => {
    const on = state.items.some((i) => i.name === name);
    return el("button", { type: "button", class: "chip" + (on ? " on" : ""), "aria-pressed": String(on), onclick: () => {
      if (on) state.items = state.items.filter((i) => i.name !== name); else if (!addItem(name, q)) return;
      save(); renderList();
    } }, (on ? "✓ " : "+ ") + cap(name));
  }));
}
function setMore(open) { $("more").hidden = !open; $("btnMore").setAttribute("aria-expanded", String(open)); $("btnMoreT").textContent = open ? "Daha az göster" : "Daha fazla"; }
$("btnMore").addEventListener("click", () => setMore($("more").hidden));
$("addForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const raw = $("newItem").value;
  if (/[,;]/.test(raw)) { $("newItem").value = ""; return addMany(window.UcuzSepetAdd.parseItems(raw, vocab()), "Ürün adı yaz."); } // "süt, yumurta, 2 ekmek"
  if (addItem(raw)) { save(); renderList(); $("newItem").value = ""; }
});
$("btnClear").addEventListener("click", () => {
  if (!state.items.length && !state.plan.length) return;
  // Eski listenin hesabı da kalkar; harcama geçmişi durur. "Geri al" ikisini de getirir.
  const old = { items: state.items, plan: state.plan, res: lastResults, loc: lastLoc, at: lastAt };
  const put = (o) => {
    state.items = o.items; state.plan = o.plan; lastResults = o.res; lastLoc = o.loc; lastAt = o.at;
    save(); saveResults(); renderList(); if (lastResults) renderResults();
    setTab(state.tab);
  };
  put({ items: [], plan: [], res: null, loc: null, at: 0 });
  toast("Liste sıfırlandı", 6000, { label: "Geri al", fn: () => put(old) });
});
$("btnUncheck").addEventListener("click", () => { state.items.forEach((i) => { delete i.done; }); save(); renderList(); if (lastResults) renderSummary(); });

// ---------------------------------------------------------------- paketler
const scaleQty = (rate) => Math.min(99, Math.max(1, Math.round(rate * (state.profile?.people || 1))));

function renderPkgs() {
  const box = $("pkgs"); box.replaceChildren();
  const pr = state.profile;
  $("btnProfile").textContent = pr ? `${pr.people === 6 ? "6+" : pr.people} kişi · ${FREQS[pr.freq][0].toLocaleLowerCase("tr-TR")}` : "Profil oluştur";
  const open = (p, custom) => openSwipe(p.name, p.items.map(([name, q]) => ({ name, q: custom ? q : scaleQty(q) })));
  const card = (p, { custom = false, rec = false } = {}) => el("div", { class: "pkg", role: "listitem", tabindex: "0",
      onclick: () => open(p, custom), onkeydown: (e) => { if (e.key === "Enter") open(p, custom); } },
    el("div", { class: "emo" + (rec ? " rec" : "") }, PKG_IMG[p.id] ? photo(PKG_IMG[p.id], { w: 200, h: 200, fallback: p.emo }) : (p.emo || "🧺")),
    el("div", { class: "name" }, p.name),
    el("div", { class: "cnt" }, rec ? "★ önerilen" : `${p.items.length} ürün`),
    custom ? el("button", { type: "button", class: "del", "aria-label": "Paketi sil",
      onclick: (e) => { e.stopPropagation(); state.custom = state.custom.filter((x) => x.id !== p.id); save(); renderPkgs(); toast("Paket silindi"); } }, "✕") : null);
  for (const p of state.custom) box.append(card(p, { custom: true }));
  // Profildeki alışveriş tipine uyan paketler; önceliğe uyanlar başa ve "önerilen" işaretli.
  const freq = pr?.freq || "w", goal = pr?.goal;
  const list = PRESETS.filter((p) => p.freq === freq)
    .map((p) => ({ p, rec: !!goal && p.goals.includes(goal) }))
    .sort((x, y) => y.rec - x.rec);
  for (const { p, rec } of list) box.append(card(p, { rec }));
}
// ---------------------------------------------------------------- kaydırarak seçim (Tinder tarzı)
// Kartlar tek tek gelir: sağa kaydır = listeye ekle, sola = geç. Butonlar ve klavye okları da çalışır.
// Her karar geçmişe yazılır; "geri al" son kararı (ve eklendiyse listedeki miktarı) geri alır.
const SWIPE_DIST = 110;   // px: bu kadar sürüklenince karar sayılır
const SWIPE_VEL = 0.55;   // px/ms: hızlı fiske de karar sayılır
let deck = null;          // { title, cards: [{name, q}], i, hist: [{name, q, added}] }

function openSwipe(title, items) {
  const seen = new Set();
  // Aynı ürün iki kez gelmesin; isim normalize edilir.
  const cards = items.map((c) => ({ name: norm(c.name), q: Math.max(1, Math.min(99, Math.round(c.q) || 1)) }))
    .filter((c) => c.name.length >= 2 && !seen.has(c.name) && seen.add(c.name));
  if (!cards.length) return toast("Gösterilecek ürün kalmadı.");
  deck = { title, cards, i: 0, hist: [] };
  $("swTitle").textContent = title;
  renderSwipe();
  $("swipeDlg").showModal();
}
// Profile göre karışık havuz: tüm hazır paketlerdeki ürünler, hedefe uyanlar önce; evdekiler ve listedekiler hariç.
function swipePool() {
  const pr = state.profile, freq = pr?.freq || "w", goal = pr?.goal;
  const pkgs = PRESETS.filter((p) => p.freq === freq).sort((a, b) => (b.goals.includes(goal)) - (a.goals.includes(goal)));
  const inList = new Set(state.items.map((i) => i.name));
  const out = [];
  for (const p of pkgs) for (const [name, q] of p.items)
    if (!inList.has(norm(name)) && !inPantry(name)) out.push({ name, q: scaleQty(q) });
  return out.slice(0, 20); // uzun desteler yorar; en uygun 20 ürün (tekrarlar openSwipe'ta elenir)
}

function swipeCard(c, depth) {
  const inList = state.items.some((i) => i.name === c.name), home = inPantry(c.name);
  const card = el("div", { class: "sw-card", style: `--d:${depth}`, "aria-hidden": depth ? "true" : "false" },
    el("div", { class: "sw-ph" }, photo(ingKey(c.name), { w: 640, h: 760, fallback: c.name[0].toLocaleUpperCase("tr-TR") })),
    el("span", { class: "sw-stamp yes" }, "EKLE"),
    el("span", { class: "sw-stamp no" }, "GEÇ"),
    el("div", { class: "sw-info" },
      el("div", { class: "sw-tags" },
        home ? el("span", { class: "sw-tag" }, "Evde var") : null,
        inList ? el("span", { class: "sw-tag" }, "Listende") : null),
      el("h4", {}, c.name.charAt(0).toLocaleUpperCase("tr-TR") + c.name.slice(1)),
      el("p", {}, `Önerilen: ${c.q} adet`)));
  return card;
}

function renderSwipe() {
  const d = deck, left = d.cards.length - d.i, done = left <= 0;
  $("swProg").textContent = done ? `${d.cards.length} ürün` : `${d.i + 1} / ${d.cards.length}`;
  $("swBar").style.width = `${Math.round((d.i / d.cards.length) * 100)}%`;
  $("swUndo").disabled = !d.hist.length;
  $("swAll").hidden = done;
  for (const id of ["swActions", "swHint"]) $(id).classList.toggle("hidden", done);
  $("swDone").classList.toggle("hidden", !done);
  const stack = $("swStack"); stack.classList.toggle("hidden", done);
  if (done) {
    const n = d.hist.filter((h) => h.added).length, skip = d.hist.length - n;
    $("swDoneT").textContent = n ? `${n} ürün listene eklendi` : "Hiç ürün eklenmedi";
    $("swDoneS").textContent = skip ? `${skip} ürün geçildi.` : "Hepsini seçtin.";
    $("swGo").hidden = !n;
    return;
  }
  // En fazla 3 kart: üstteki etkileşimli, arkadakiler küçülerek görünür (derinlik hissi).
  const cards = d.cards.slice(d.i, d.i + 3).map((c, k) => swipeCard(c, k));
  stack.replaceChildren(...cards.reverse());
  bindDrag(stack.lastElementChild);
}

function decide(right, viaButton = false) {
  const d = deck; if (!d || d.i >= d.cards.length || d.busy) return;
  const c = d.cards[d.i], top = $("swStack").lastElementChild;
  let added = false;
  if (right) { added = addItem(c.name, c.q); if (added) { save(); renderList(); } }
  d.hist.push({ name: c.name, q: c.q, added });
  d.busy = true;
  if (top) {
    top.classList.add(right ? "go-yes" : "go-no");
    if (viaButton) top.style.transform = ""; // butonla: CSS sınıfı uçurur
    else top.style.transform = `translate(${right ? 160 : -160}%, ${top._dy || 0}px) rotate(${right ? 24 : -24}deg)`;
  }
  // transitionend yerine zamanlayıcı: "hareketi azalt" açıkken geçiş hiç olmayabilir.
  setTimeout(() => { d.busy = false; d.i++; renderSwipe(); }, 260);
}
function undoSwipe() {
  const d = deck; if (!d || !d.hist.length || d.busy) return;
  const h = d.hist.pop();
  if (h.added) {
    const it = state.items.find((x) => x.name === h.name);
    if (it) { if (it.qty > h.q) it.qty -= h.q; else state.items.splice(state.items.indexOf(it), 1); save(); renderList(); }
  }
  d.i = Math.max(0, d.i - 1); renderSwipe();
}
function swipeAll() {
  const d = deck; if (!d) return;
  let n = 0;
  while (d.i < d.cards.length) {
    const c = d.cards[d.i++];
    // Hepsini eklerken evdekiler atlanır (paketlerin önceki davranışı)
    const added = !inPantry(c.name) && addItem(c.name, c.q);
    if (added) n++;
    d.hist.push({ name: c.name, q: c.q, added });
  }
  save(); renderList(); renderSwipe();
}

// İşaretçi ile sürükleme: fare, dokunma ve kalem aynı kodla.
function bindDrag(card) {
  if (!card) return;
  let x0 = 0, y0 = 0, t0 = 0, dx = 0, dy = 0, active = false;
  const stampY = card.querySelector(".sw-stamp.yes"), stampN = card.querySelector(".sw-stamp.no");
  card.addEventListener("pointerdown", (e) => {
    if (deck?.busy || e.button > 0) return;
    active = true; x0 = e.clientX; y0 = e.clientY; t0 = performance.now(); dx = dy = 0;
    card.setPointerCapture(e.pointerId); card.classList.add("dragging");
  });
  card.addEventListener("pointermove", (e) => {
    if (!active) return;
    dx = e.clientX - x0; dy = e.clientY - y0; card._dy = dy * 0.4;
    card.style.transform = `translate(${dx}px, ${dy * 0.4}px) rotate(${dx / 18}deg)`;
    const k = Math.min(1, Math.abs(dx) / SWIPE_DIST);
    stampY.style.opacity = dx > 0 ? k : 0; stampN.style.opacity = dx < 0 ? k : 0;
  });
  const end = () => {
    if (!active) return; active = false; card.classList.remove("dragging");
    const v = Math.abs(dx) / Math.max(1, performance.now() - t0);
    if (Math.abs(dx) > SWIPE_DIST || (v > SWIPE_VEL && Math.abs(dx) > 30)) decide(dx > 0);
    else { card.style.transform = ""; stampY.style.opacity = stampN.style.opacity = 0; } // geri yaylan
  };
  card.addEventListener("pointerup", end);
  card.addEventListener("pointercancel", end);
}

$("swYes").addEventListener("click", () => decide(true, true));
$("swNo").addEventListener("click", () => decide(false, true));
$("swUndo").addEventListener("click", undoSwipe);
$("swAll").addEventListener("click", swipeAll);
$("swClose").addEventListener("click", () => $("swipeDlg").close());
$("swStay").addEventListener("click", () => $("swipeDlg").close());
$("swGo").addEventListener("click", () => { $("swipeDlg").close(); setTab("liste"); });
$("swipeDlg").addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight") { e.preventDefault(); decide(true, true); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); decide(false, true); }
  else if (e.key === "Backspace" || (e.key === "z" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); undoSwipe(); }
});
$("swipeDlg").addEventListener("close", () => {
  const d = deck; deck = null;
  const n = d ? d.hist.filter((h) => h.added).length : 0;
  if (n && $("swDone").classList.contains("hidden")) toast(`${n} ürün eklendi`, 3000, { label: "Listeyi gör", fn: () => setTab("liste") });
});
$("btnSwipe").addEventListener("click", () => openSwipe("Senin için ürünler", swipePool()));

// Kiler: evde olan malzeme. Eşleşme: aynı isim ya da aynı görsel anahtarı ("yağ" ↔ "ayçiçek yağı").
function inPantry(name) {
  const n = norm(name), k = ingKey(n);
  return state.pantry.some((p) => p === n || (k && ingKey(p) === k));
}
const skippedNote = (sk) => (sk.length ? ` · ${sk.length} malzeme evde var` : "");
$("btnSavePkg").addEventListener("click", () => {
  if (!state.items.length) return toast("Önce listeye ürün ekle.");
  $("pkgName").value = ""; $("pkgDlg").showModal();
});
$("pkgDlg").addEventListener("close", () => {
  if ($("pkgDlg").returnValue !== "save") return;
  const name = $("pkgName").value.trim().slice(0, 30);
  if (!name) return;
  if (state.custom.length >= 20) return toast("En fazla 20 paket.");
  state.custom.unshift({ id: "c" + Date.now(), emo: "⭐", name, items: state.items.map((i) => [i.name, i.qty]) });
  save(); renderPkgs(); toast("Paket kaydedildi");
});

// ---------------------------------------------------------------- tarifler
let openRecipe = null, recipeServings = 1;
const RECIPE_FILTERS = [["all", "Tümü", () => true], ["k", "Kahvaltı", (r) => r.meal === "k"], ["a", "Akşam", (r) => r.meal !== "k"],
  ["protein", "Protein", (r) => r.goals.includes("protein")], ["eko", "Ekonomik", (r) => r.goals.includes("eko")], ["hizli", "20 dk altı", (r) => r.mins <= 20]];
let recipeFilter = "all";
function renderRecipes() {
  const goal = state.profile?.goal;
  $("recipeChips").replaceChildren(...RECIPE_FILTERS.map(([k, label]) => el("button", { type: "button", class: k === recipeFilter ? "on" : "",
    "aria-pressed": String(k === recipeFilter), onclick: () => { recipeFilter = k; recipesAll = false; renderRecipes(); $("recipes").scrollTo({ left: 0 }); } }, label)));
  const test = RECIPE_FILTERS.find(([k]) => k === recipeFilter)[2];
  const list = RECIPES.filter(test).map((r) => ({ r, rec: !!goal && r.goals.includes(goal) })).sort((a, b) => b.rec - a.rec);
  $("recipeCount").textContent = `${list.length} tarif`;
  $("recipes").replaceChildren(...list.map(({ r, rec }) => el("article", { class: "rcard", role: "listitem", tabindex: "0",
      "aria-label": r.name, onclick: () => showRecipe(r), onkeydown: (e) => { if (e.key === "Enter") showRecipe(r); } },
    el("div", { class: "rc-img" }, photo(r.id, { w: 400, h: 500, fallback: r.emo, alt: r.name }), rec ? el("span", { class: "tag" }, "★ Sana uygun") : null),
    el("div", { class: "rc-body" },
      el("h3", {}, r.name),
      el("div", { class: "rc-meta" }, el("span", {}, `${r.mins} dk`), el("span", {}, r.diff), el("span", {}, `${r.ings.length} malzeme`))))));
  // Geniş ekranda ızgara ilk 8 tarifi gösterir (CSS); fazlası varsa "Tümünü gör". Mobilde yatay şerit olduğu için buton gizli.
  $("recipes").classList.toggle("all", recipesAll);
  const more = $("recipeMore");
  more.hidden = list.length <= 8;
  more.textContent = recipesAll ? "Daha az göster" : `Tümünü gör (${list.length})`;
}
let recipesAll = false;
function showRecipe(r) {
  openRecipe = r; recipeServings = state.profile?.people || 1;
  renderRecipeDlg(); $("recipeDlg").showModal();
}
function renderRecipeDlg() {
  const r = openRecipe;
  $("rcHero").replaceChildren(photo(r.id, { w: 900, h: 600, fallback: r.emo, alt: r.name }));
  $("rcTitle").textContent = r.name;
  $("rcCredit").textContent = credit(r.id);
  $("rcStats").replaceChildren(...[["Süre", `${r.mins} dk`], ["Zorluk", r.diff], ["Malzeme", String(r.ings.length)]]
    .map(([k, v]) => el("div", {}, el("span", {}, k), el("b", {}, v))));
  $("rcServ").textContent = recipeServings;
  $("rcIngs").replaceChildren(...r.ings.map(([name, , txt]) => el("li", {},
    el("div", { class: "ing-ph" + (inPantry(name) ? " home" : "") }, photo(ingKey(name), { w: 160, h: 160, fallback: name[0].toLocaleUpperCase("tr-TR") }),
      inPantry(name) ? el("span", { class: "home-tag" }, "evde") : null),
    el("span", { class: "ing-n" }, name), el("span", { class: "ing-q" }, `${txt} × ${recipeServings}`))));
  $("rcSteps").replaceChildren(...r.steps.map((t) => el("li", {}, t)));
  $("rcAdd").textContent = `Ekle · ${recipeServings} porsiyon`;
}
$("rcMinus").addEventListener("click", () => { recipeServings = Math.max(1, recipeServings - 1); renderRecipeDlg(); });
$("rcPlus").addEventListener("click", () => { recipeServings = Math.min(12, recipeServings + 1); renderRecipeDlg(); });
// Tarifin malzemelerini listeye ekler; ortak malzemeler addItem ile birleşir (2 tarifte domates varsa tek satır).
function addRecipeToList(r, servings) {
  const added = {}, skipped = [];
  for (const [name, rate] of r.ings) {
    if (inPantry(name)) { skipped.push(name); continue; } // evde var, alma
    const q = Math.min(99, Math.max(1, Math.round(rate * servings)));
    if (addItem(name, q)) added[norm(name)] = (added[norm(name)] || 0) + q;
  }
  state.plan.push({ id: r.id, servings, added });
  return skipped;
}
$("recipeDlg").addEventListener("close", () => {
  if ($("recipeDlg").returnValue !== "add" || !openRecipe) return;
  const sk = addRecipeToList(openRecipe, recipeServings);
  save(); renderList(); toast(`${openRecipe.name} listeye eklendi${skippedNote(sk)}`, 4000, { label: "Listeyi gör", fn: () => setTab("liste") });
});
function removePlan(idx) {
  // Tarifi çıkarınca, o tarifin eklediği miktarlar listeden geri düşülür.
  const pl = state.plan[idx]; if (!pl) return;
  for (const [name, q] of Object.entries(pl.added)) {
    const it = state.items.find((i) => i.name === name);
    if (it) { it.qty -= q; if (it.qty < 1) state.items.splice(state.items.indexOf(it), 1); }
  }
  state.plan.splice(idx, 1); save(); renderList();
}
function renderPlan() {
  const box = $("plan");
  box.replaceChildren(...state.plan.map((pl, i) => {
    const r = RECIPES.find((x) => x.id === pl.id);
    return el("span", { class: "chip" }, el("span", { class: "chip-ph" }, photo(r.id, { w: 80, h: 80, fallback: r.emo })), `${r.name} · ${pl.servings}p`,
      el("button", { type: "button", "aria-label": `${r.name} tarifini çıkar`, onclick: () => removePlan(i) }, "✕"));
  }));
  box.classList.toggle("hidden", !state.plan.length);
}

// ---------------------------------------------------------------- konum
function renderLocPill(extra) {
  const has = state.lat !== "" && state.lng !== "";
  const place = state.locName ? state.locName.split(",")[0] : "";
  $("btnLoc").textContent = has ? `📍 ${place ? place + " · " : ""}${state.distance} km${extra ? " · " + extra : ""}` : "📍 Konum seç";
  $("locNow").textContent = has ? (state.locName || `${(+state.lat).toFixed(4)}, ${(+state.lng).toFixed(4)}`) : "Henüz konum seçilmedi";
}
// Ağır bölümler ekrana yaklaşınca yüklenir: açılış hafif kalsın, "En ucuzu bul" bunların arkasında beklemesin.
const lazy = new Map(); // element id -> bekleyen iş
const lazyObs = new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) { const fn = lazy.get(e.target.id); lazyObs.unobserve(e.target); lazy.delete(e.target.id); fn?.(); }
}, { rootMargin: "500px 0px" });
function whenNear(id, fn) { lazy.set(id, fn); lazyObs.unobserve($(id)); lazyObs.observe($(id)); }
function setLocation(lat, lng, name) {
  state.lat = +(+lat).toFixed(6); state.lng = +(+lng).toFixed(6); state.locName = name || "";
  depotCache = null; save(); renderLocPill();
  if (!name) reverseName(); // isim yoksa koordinattan mahalle/ilçe adını bul
  whenNear("deals", loadDeals);
}
async function reverseName() {
  try {
    const d = await api(`/api/geo/reverse?lat=${encodeURIComponent(state.lat)}&lng=${encodeURIComponent(state.lng)}`);
    if (d?.short) { state.locName = d.short; save(); renderLocPill(); }
  } catch { /* isim olmadan da çalışır */ }
}
let geoT, geoSeq = 0;
$("addrQ").addEventListener("input", () => {
  clearTimeout(geoT);
  const q = $("addrQ").value.trim();
  if (q.length < 3) { $("addrRes").replaceChildren(); return; }
  geoT = setTimeout(async () => { // yazarken her tuşta istek atma (debounce)
    const my = ++geoSeq;
    $("addrRes").replaceChildren(el("li", { class: "muted" }, "Aranıyor…"));
    try {
      const rows = await api(`/api/geo/search?q=${encodeURIComponent(q)}`);
      if (my !== geoSeq) return; // eski cevap yenisini ezmesin
      $("addrRes").replaceChildren(...(rows.length ? rows.map((r) => el("li", {},
        el("button", { type: "button", onclick: () => { setLocation(r.lat, r.lng, r.short); $("addrQ").value = ""; $("addrRes").replaceChildren(); toast("Konum: " + r.short); } },
          el("b", {}, r.short), el("small", {}, r.label)))) : [el("li", { class: "muted" }, "Sonuç yok. Mahalle + ilçe yazmayı dene.")]));
    } catch (e) { if (my === geoSeq) $("addrRes").replaceChildren(el("li", { class: "warn" }, e.message)); }
  }, 350);
});
function renderRadius() {
  $("radius").replaceChildren(...RADII.map((r) => el("button", { type: "button", class: r === state.distance ? "on" : "",
    onclick: () => { state.distance = r; depotCache = null; save(); renderRadius(); renderLocPill(); } }, `${r} km`)));
}
function renderChains() {
  const all = !state.chains.length;
  $("chains").replaceChildren(
    el("button", { type: "button", class: all ? "on" : "", onclick: () => { state.chains = []; save(); renderChains(); } }, "Hepsi"),
    ...CHAINS.map((c) => el("button", { type: "button", class: !all && state.chains.includes(c) ? "on" : "",
      onclick: () => {
        const set = new Set(state.chains); set.has(c) ? set.delete(c) : set.add(c);
        state.chains = [...set]; save(); renderChains();
      } }, el("i", { class: "dot m-" + c }), MARKET_LABEL[c])));
}
$("btnLoc").addEventListener("click", () => { $("lat").value = state.lat; $("lng").value = state.lng; renderRadius(); renderChains(); renderLocPill(); $("locDlg").showModal(); });
$("btnManual").addEventListener("click", () => {
  const lat = parseFloat($("lat").value), lng = parseFloat($("lng").value);
  if (!(lat >= 35.5 && lat <= 42.5 && lng >= 25.5 && lng <= 45)) return toast("Koordinat Türkiye sınırları içinde olmalı.");
  setLocation(lat, lng); toast("Konum kaydedildi");
});
let pendingFind = false; // "En ucuzu bul"a basıldı ama konum yoktu: konum seçilince arama kendiliğinden sürer
$("locDlg").addEventListener("close", () => {
  renderLocPill(); renderGuide();
  const go = pendingFind && state.lat !== ""; pendingFind = false;
  $("geoNote").textContent = "";
  if (go) findCheapest();
});

function getGeo() {
  return new Promise((res, rej) => {
    // Tarayıcılar konumu sadece HTTPS (veya localhost) üzerinde verir.
    if (!window.isSecureContext) return rej(new Error("Telefonda otomatik konum HTTPS ister. Aşağıdan adresini arayabilirsin."));
    if (!navigator.geolocation) return rej(new Error("Tarayıcı konum desteklemiyor."));
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }),
      (e) => rej(new Error(e.code === 1 ? "Konum izni verilmedi." : "Konum alınamadı.")),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  });
}
$("btnGeo").addEventListener("click", async () => {
  $("geoNote").textContent = "Konum alınıyor…";
  try {
    const g = await getGeo(); setLocation(g.lat, g.lng); $("geoNote").textContent = "Konum alındı ✓";
  } catch (e) { $("geoNote").textContent = e.message; }
});

// ---------------------------------------------------------------- seçim mantığı
const cheapest = (p) => p.offers[0]; // backend offers'ı fiyata göre sıralı döndürür
const P = window.UcuzSepetPlan;
// Ürünü gerçekte nereden alacağımız: {p, o}. Market sayısı sınırlıysa en ucuz yerden farklı olabilir; hiç yoksa null.
let buys = new Map();
const buyOf = (r) => buys.get(r) || null;
function planFor(limit, pins = false) {
  const here = lastLoc && { lat: lastLoc.latitude, lng: lastLoc.longitude };
  return P.plan((lastResults || []).map((r) => ({ pick: r.pick, comparable: r.comparable || [], qty: r.item.qty, remembered: r.remembered, pin: pins ? r.pin : null })), limit,
    (o) => (here && Number.isFinite(o.lat) && Number.isFinite(o.lng) ? distM(here, o) : 1e6));
}
const unpin = () => lastResults?.forEach((r) => { delete r.pin; });
function replan() { const b = planFor(state.stores, true); buys = new Map((lastResults || []).map((r, i) => [r, b[i]])); }
function patchShelf() { P.applyShelf((lastResults || []).flatMap((r) => (r.pick ? [r.pick, ...r.comparable] : [])), state.shelf); }
// Hangi ürünlerin kıyaslanacağı pick.js'te (isim, kategori, işlenmiş ürün, birim, ambalaj boyu).
function analyze(products, kw) {
  const { unit, comparable } = window.UcuzSepetPick.comparableProducts(products, kw || "");
  // Kullanıcı bu kelime için daha önce bir ürün seçtiyse ve hâlâ satılıyorsa onu kullan.
  const remembered = kw && state.picks[kw] ? products.find((p) => p.id === state.picks[kw]) : null;
  if (remembered && !comparable.includes(remembered)) comparable.unshift(remembered);
  return { unit, comparable, pick: remembered || comparable[0] || null, remembered: !!remembered };
}

// ---------------------------------------------------------------- arama
$("btnFind").addEventListener("click", findCheapest);

// Konum + yakın şubeler. Konum yoksa GPS dener, olmazsa konum panelini açar ve null döner.
async function getDepots({ quiet = false } = {}) {
  if (state.lat === "" || state.lng === "") {
    if (quiet) return null;
    try { const g = await getGeo(); setLocation(g.lat, g.lng); }
    catch {
      pendingFind = state.items.length > 0;
      $("btnLoc").click();
      $("geoNote").textContent = "Yakınındaki marketlere bakabilmemiz için mahalleni yaz ve listeden seç.";
      return null;
    }
  }
  const loc = { latitude: +state.lat, longitude: +state.lng, distance: state.distance };
  const key = JSON.stringify(loc);
  if (!depotCache || depotCache.key !== key) {
    // Ön yükleme ile düğmeye basma çakışırsa aynı istek paylaşılır; hata saklanmaz.
    if (depotReq?.key !== key) depotReq = { key, p: api("/api/nearest", loc) };
    const req = depotReq;
    try { depotCache = { key, depots: await req.p }; } finally { if (depotReq === req) depotReq = null; }
  }
  // Marketlerim filtresi: sadece seçili zincirlerin şubeleri (ShopIt tarzı).
  const depots = state.chains.length ? depotCache.depots.filter((d) => state.chains.includes(d.market)) : depotCache.depots;
  if (!depots.length) {
    if (!quiet) toast(state.chains.length ? "Seçili marketlerin yakında şubesi yok." : "Bu mesafede market yok, mesafeyi artır.", 4000);
    return null;
  }
  return { loc, depots };
}

async function findCheapest() {
  if (!state.items.length) return toast("Önce listeye ürün ekle.");
  const btn = $("btnFind"); btn.disabled = true;
  try {
    btn.textContent = "Marketler bulunuyor…";
    const got = await getDepots();
    if (!got) return;
    const { loc, depots } = got;
    renderLocPill(`${depots.length} market`);

    let done = 0; const items = state.items.map((i) => ({ ...i }));
    const results = await pool(items.map((it) => async () => {
      try {
        const r = await api("/api/search", { ...loc, keyword: it.name, depots: depots.map((d) => d.id) });
        return { item: it, ...analyze(r.products, it.name) };
      } catch (e) {
        return { item: it, error: e.message, comparable: [], pick: null }; // tek hata tüm listeyi düşürmesin
      } finally { btn.textContent = `Aranıyor… ${++done}/${items.length}`; }
    }), CONCURRENCY);

    lastResults = results; lastLoc = { ...loc }; lastAt = Date.now();
    patchShelf();
    learn(results);
    saveResults();
    renderResults();
    setTab("sepet");
  } catch (e) {
    toast("Hata: " + e.message, 4000);
  } finally { btn.disabled = false; renderList(); }
}

// ---------------------------------------------------------------- sonuçlar
function renderResults() { replan(); renderSummary(); renderItems(); }
function changeNote(ok) {
  const d = ok.map(priceDiff), down = d.filter((x) => x < 0).length, up = d.filter((x) => x > 0).length;
  if (!down && !up) return null;
  return el("p", { class: "chg-note" }, `Geçen sefere göre ${[down ? `${down} ürün ucuzladı` : "", up ? `${up} ürün zamlandı` : ""].filter(Boolean).join(", ")}.`);
}

const eqCost = (r, o) => {
  const c = cheapest(r.pick);
  return (o.unitPriceValue > 0 && c.unitPriceValue > 0 && o.unit === c.unit ? o.unitPriceValue * (c.price / c.unitPriceValue) : o.price) * r.item.qty;
};
// "Kaç markete gidersin?": üç seçenek ve her birinin en ucuz sepete göre ne kadar fazla tuttuğu.
// Kasa toplamları yan yana konmaz: küçük paket ya da eksik ürün toplamı düşürür, sanki ucuzmuş gibi gösterir.
function storeChoice() {
  const rows = [1, 2, 0].map((k) => {
    const b = planFor(k, k === state.stores); let extra = 0, other = false;
    b.forEach((x, i) => {
      if (!x) return;
      const r = lastResults[i], base = cheapest(r.pick), eq = P.sameAmount(r, x.p, x.o);
      extra += (eq - base.price) * r.item.qty; if (x.p !== r.pick && Math.abs(eq - x.o.price) > 0.01) other = true;
    });
    const got = b.filter(Boolean);
    return { k, extra, other, n: got.length, stores: new Set(got.map((x) => x.o.depotId)).size };
  });
  if (new Set(planFor(0).filter(Boolean).map((x) => x.o.depotId)).size < 2) return null; // zaten tek market yetiyor
  const name = { 1: "Tek market", 2: "En fazla 2", 0: "Fark etmez" }, free = rows[2], sel = rows.find((x) => x.k === state.stores);
  return el("div", { class: "stc" }, el("h3", { id: "stcH" }, "Kaç markete gidersin?"),
    el("div", { class: "stc-b", role: "group", "aria-labelledby": "stcH" }, ...rows.map((x) => el("button", { type: "button", class: x.k === state.stores ? "on" : "", "aria-pressed": String(x.k === state.stores),
      onclick: () => { state.stores = x.k; unpin(); save(); saveResults(); renderResults(); $("summary").querySelector(".stc .on")?.focus({ preventScroll: true }); } },
      el("span", {}, name[x.k]), el("b", {}, x.extra < 0.5 ? "en ucuz" : `+₺${Math.round(x.extra).toLocaleString("tr-TR")}`), x.n < free.n ? el("small", {}, `${free.n - x.n} ürün yok`) : null))),
    sel.other ? el("p", { class: "it-sub" }, "Bazı ürünlerin paketi farklı boyda. Farkı aynı miktara göre hesapladık.") : null);
}
// Mağaza rotası: kullanıcının konumundan en yakın şubeden başlayıp sırayla (en yakın komşu) gider.
function distM(a, b) {
  const R = 6371e3, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function routeCard(storeList) {
  const pts = storeList.filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng));
  if (!pts.length || !lastLoc) return null;
  let cur = { lat: lastLoc.latitude, lng: lastLoc.longitude };
  const order = [], left = [...pts];
  while (left.length) {
    left.sort((a, b) => distM(cur, a) - distM(cur, b));
    const nx = left.shift(); order.push({ ...nx, d: distM(cur, nx) }); cur = nx;
  }
  const fmt = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
  const origin = `${lastLoc.latitude},${lastLoc.longitude}`, last = order.at(-1);
  const url = "https://www.google.com/maps/dir/?api=1&travelmode=walking"
    + `&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(last.lat + "," + last.lng)}`
    + (order.length > 1 ? `&waypoints=${encodeURIComponent(order.slice(0, -1).map((o) => o.lat + "," + o.lng).join("|"))}` : "");
  return el("div", { class: "route" },
    el("div", { class: "store-h" }, el("b", {}, "Rota"), el("a", { href: url, target: "_blank", rel: "noopener noreferrer", class: "link" }, "Haritada aç ↗")),
    el("ol", {}, ...order.map((o) => el("li", {}, badge(o.market), el("span", {}, o.name || ""), el("small", {}, fmt(o.d))))));
}
// ---------------------------------------------------------------- harcama geçmişi (#9)
// Her hesaplama bir kayıt; aynı hesaplamanın güncellenmesi (ürün değiştirme) aynı kaydı günceller.
function recordSpend(total, saved, n, stores) {
  if (!lastAt || !n) return;
  const e = { at: lastAt, total: Math.round(total * 100) / 100, saved: Math.round(saved * 100) / 100, n, stores };
  const i = state.spend.findIndex((x) => x.at === lastAt);
  // 1 saat içinde yapılan yeniden hesaplama önceki kaydın yerine geçer (aynı alışveriş sayılır)
  const j = i >= 0 ? i : state.spend.findIndex((x) => lastAt - x.at < 3600e3 && lastAt >= x.at);
  if (j >= 0) state.spend[j] = e; else state.spend = [...state.spend, e].slice(-200);
  save(); renderSpend();
}
function renderSpend() {
  const box = $("spend");
  const list = state.spend;
  $("spendWrap").classList.toggle("hidden", !list.length);
  if (!list.length) return;
  const now = new Date(), months = [];
  for (let k = 5; k >= 0; k--) { const d = new Date(now.getFullYear(), now.getMonth() - k, 1); months.push({ y: d.getFullYear(), m: d.getMonth(), total: 0, saved: 0, n: 0 }); }
  for (const e of list) {
    const d = new Date(e.at), mo = months.find((x) => x.y === d.getFullYear() && x.m === d.getMonth());
    if (mo) { mo.total += e.total; mo.saved += e.saved || 0; mo.n++; }
  }
  const cur = months.at(-1), max = Math.max(1, ...months.map((x) => x.total));
  const allSaved = list.reduce((a, e) => a + (e.saved || 0), 0);
  const mname = (mo) => new Date(mo.y, mo.m, 1).toLocaleDateString("tr-TR", { month: "short" });
  box.replaceChildren(
    el("div", { class: "sp-top" },
      el("div", {}, el("small", {}, "Bu ay"), el("b", {}, tl(cur.total)), el("small", {}, `${cur.n} sepet`)),
      el("div", {}, el("small", {}, "Bu ay tasarruf"), el("b", { class: "good" }, tl(cur.saved)), el("small", {}, `toplam ${tl(allSaved)}`))),
    el("div", { class: "sp-bars", role: "img", "aria-label": "Son 6 ayın hesaplanan sepet toplamları" },
      ...months.map((mo) => el("div", { class: "sp-col" + (mo === cur ? " cur" : "") },
        el("span", { class: "sp-v" }, mo.total ? Math.round(mo.total).toLocaleString("tr-TR") : ""),
        el("i", { style: `height:${Math.max(2, (mo.total / max) * 100).toFixed(1)}%` }),
        el("span", { class: "sp-m" }, mname(mo))))),
    el("details", { class: "sp-list" }, el("summary", {}, `Son sepetler (${list.length})`),
      el("ul", {}, ...list.slice(-10).reverse().map((e) => el("li", {},
        el("span", {}, new Date(e.at).toLocaleDateString("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })),
        el("span", {}, `${e.n} ürün · ${e.stores} şube`), el("b", {}, tl(e.total)))))),
    el("p", { class: "muted small" }, "Uygulamada hesaplanan sepetler; gerçek ödemen farklı olabilir. Veriler sadece bu cihazda."),
    el("button", { type: "button", class: "link danger", onclick: () => {
      const old = state.spend; state.spend = []; save(); renderSpend();
      toast("Geçmiş silindi", 5000, { label: "Geri al", fn: () => { state.spend = old; save(); renderSpend(); } });
    } }, "Geçmişi sil"));
}
function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? "az önce" : m < 60 ? `${m} dk önce` : m < 1440 ? `${Math.round(m / 60)} saat önce` : `${Math.round(m / 1440)} gün önce`;
}
function staleNote() {
  const names = new Set(state.items.map((i) => i.name)), resNames = new Set(lastResults.map((r) => r.item.name));
  const changed = names.size !== resNames.size || [...names].some((n) => !resNames.has(n));
  return changed ? " · liste değişti, yeniden hesapla" : "";
}
function renderSummary() {
  if (!lastResults) return;
  const ok = lastResults.filter((r) => r.pick);
  const missing = lastResults.length - ok.length;
  const stores = {}; let total = 0; let oldest = null;
  const got = ok.filter(buyOf), skipped = ok.filter((r) => !buyOf(r));
  for (const r of got) {
    const { o } = buyOf(r), cost = o.price * r.item.qty; total += cost;
    const s = (stores[o.depotId] ||= { id: o.depotId, market: o.market, name: o.depotName, lat: o.lat, lng: o.lng, cost: 0, lines: [] });
    s.cost += cost; s.lines.push([r.item.name, r.item.qty, cost]);
    if (o.indexTime && (!oldest || o.indexTime < oldest)) oldest = o.indexTime;
  }
  const storeList = Object.values(stores).sort((a, b) => b.lines.length - a.lines.length || b.cost - a.cost);

  const budget = state.profile?.budget;
  const diff = budget ? budget - total : null;

  // Tarif maliyeti: sadece tarifte kullanılan kısım (paket oranı × porsiyon × seçili ürünün paket fiyatı). Tahmini.
  const priceOf = {}; for (const r of ok) priceOf[r.item.name] = (buyOf(r)?.o || cheapest(r.pick)).price;
  const recipeRows = state.plan.map((pl) => {
    const r = RECIPES.find((x) => x.id === pl.id);
    let cost = 0, miss = 0;
    for (const [name, rate] of r.ings) { const pr = priceOf[norm(name)]; if (pr == null) miss++; else cost += pr * rate * pl.servings; }
    return { r, pl, cost, miss };
  });

  // Tasarruf: seçilen ürünlerin, aynı ürünün en pahalı şubesindeki fiyatına göre farkı (tahmini).
  const saved = got.reduce((sum, r) => { const { p, o } = buyOf(r); return sum + (Math.max(...p.offers.map((x) => x.price)) - o.price) * r.item.qty; }, 0);
  recordSpend(total, saved, got.length, storeList.length);
  const route = routeCard(storeList);

  $("summary").replaceChildren(...[
    el("div", { class: "hero" },
      el("div", { class: "lbl" }, !state.stores ? "En ucuz toplam" : storeList.length === 1 ? "Tek markette toplam" : "2 markette toplam"),
      el("div", { class: "big" }, tl(total)),
      el("div", { class: "meta" }, `${got.length} ürün, ${storeList.length} market`),
      lastAt ? el("div", { class: "meta" }, `Hesaplandı: ${ago(lastAt)}${staleNote()}`) : null,
      saved > 0.5 ? el("div", { class: "saved" }, `Aynı ürünlerin en pahalısına göre ${tl(saved)} kârdasın`) : null,
      budget ? el("div", { class: "budget" + (diff < 0 ? " over" : "") },
        el("div", { class: "bar" }, el("i", { style: `width:${Math.min(100, (total / budget) * 100).toFixed(1)}%` })),
        el("span", {}, diff >= 0 ? `Bütçe ${tl(budget)} · ${tl(diff)} kaldı` : `Bütçeyi ${tl(-diff)} aşıyor`)) : null,
      el("button", { type: "button", class: "go-btn", onclick: openGo }, "Alışverişe başla")),
    storeChoice(),
    skipped.length ? el("div", { class: "skip" }, el("b", {}, `${skipped.length} ürün bu ${storeList.length > 1 ? "marketlerde" : "markette"} yok, toplama dahil değil`),
      ...skipped.map((r) => { const o = cheapest(r.pick); return el("span", {}, `${cap(r.item.name)}: ${MARKET_LABEL[o.market] || o.market}, ${tl(o.price * r.item.qty)}`); })) : null,
    changeNote(ok),
  ].filter(Boolean));
  $("summary2").replaceChildren(...[
    el("button", { type: "button", class: "how-btn", onclick: openHow },
      svg("M5 20V11M12 20V4M19 20v-6"), "Bu fiyatı nasıl bulduk?", el("i", { "aria-hidden": "true" }, "›")),
    route,
    el("button", { type: "button", class: "btn-wide share", onclick: () => shareResult(storeList, total) }, "Listeyi paylaş"),
    missing ? el("p", { class: "warn" }, `${missing} ürün bulunamadı, toplama dahil değil.`) : null,
    ...storeList.map((s) => el("div", { class: "store" },
      el("div", { class: "store-h" }, el("div", { class: "sn" }, badge(s.market), el("span", {}, s.name || "")), el("b", {}, tl(s.cost))),
      // Markette: satıra dokununca "aldım" olarak işaretlenir (Liste sekmesiyle senkron).
      el("ul", { class: "checklist" }, ...s.lines.map(([n, q, c]) => {
        const it = state.items.find((i) => i.name === n);
        return el("li", { class: it?.done ? "done" : "" },
          el("button", { type: "button", "aria-pressed": String(!!it?.done), onclick: () => { if (it) { it.done = !it.done; save(); renderList(); renderSummary(); } } },
            el("span", { class: "ck" }, it?.done ? "✓" : ""), el("span", {}, `${q > 1 ? q + " × " : ""}${n}`)),
          el("span", {}, tl(c)));
      })))),
    recipeRows.length ? el("div", { class: "store" },
      el("div", { class: "store-h" }, el("div", { class: "sn" }, el("span", { class: "badge" }, "Tarifler"), el("span", {}, "Kullanılan malzeme maliyeti")), null),
      el("ul", {}, ...recipeRows.map(({ r, pl, cost, miss }) => el("li", {},
        el("span", {}, `${r.emo} ${r.name} · ${pl.servings}p`),
        el("span", {}, miss === r.ings.length ? "?" : `${tl(cost)} · porsiyon ${tl(cost / pl.servings)}${miss ? " +" : ""}`)))),
      el("p", { class: "it-sub" }, "Tahmini: paketin sadece tarifte kullanılan kısmı hesaplanır. \"+\" bazı malzemeler bulunamadı demek.")) : null,
  ].filter(Boolean)); // replaceChildren null'ı "null" metni olarak basar
}

async function shareResult(storeList, total) {
  const lines = ["UcuzSepet listem"];
  for (const s of storeList) {
    lines.push("", `${MARKET_LABEL[s.market] || s.market} – ${s.name || ""} (${tl(s.cost)})`);
    for (const [n, q] of s.lines) lines.push(`• ${q > 1 ? q + " × " : ""}${n}`);
  }
  lines.push("", `Toplam: ${tl(total)}`);
  const text = lines.join("\n");
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast("Liste panoya kopyalandı"); }
  } catch (e) { if (e?.name !== "AbortError") toast("Paylaşılamadı"); }
}

// ---------------------------------------------------------------- fiyat geçmişi
const SVGNS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs) { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; }
function sparkline(series) {
  const W = 280, H = 56, vals = series.map((x) => x[1]);
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const pts = series.map(([, v], i) => `${(i / Math.max(1, series.length - 1)) * W},${H - 4 - ((v - min) / span) * (H - 8)}`).join(" ");
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "spark", role: "img", "aria-label": "90 günlük fiyat grafiği" });
  svg.append(svgEl("polyline", { points: pts, fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linejoin": "round" }));
  return svg;
}
// "Şimdi alınır mı?": şimdiki fiyat 90 günün ortalamasına göre nerede.
const SEASON = { ucuz: ["good", "Ucuz dönem"], normal: ["mid", "Normal fiyat"], pahali: ["bad", "Pahalı dönem"] };
function verdict(now, vals) {
  const st = P.stats(vals), k = P.season(now, st); if (!k) return ["mid", "Yorum yapacak kadar geçmiş yok."];
  return [SEASON[k][0], `${SEASON[k][1]}: 90 günün ortalaması ${tl(st.avg)}`];
}
const LS_HIST = "ucuzsepet.hist.v1", HIST_TTL = 20 * 3600e3;
let histMem = null, histBusy = 0; const histWait = [], histOf = new WeakMap();
function histCache() {
  if (!histMem) {
    try { histMem = Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(LS_HIST) || "{}")).filter(([, x]) => x && Date.now() - x.at < HIST_TTL).slice(-150)); } catch { histMem = {}; }
  }
  return histMem;
}
function paintSeason(chip, now, st) { const k = P.season(now, st); if (!k) return; chip.textContent = SEASON[k][1]; chip.className = "sea " + SEASON[k][0]; chip.hidden = false; }
// Yalnızca ekrana gelen satırlar için, en fazla ikişer ikişer sorulur; cevap 20 saat saklanır. Hata olursa etiket çıkmaz.
const histObs = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { histObs.unobserve(e.target); histWait.push(histOf.get(e.target)); histNext(); } }), { rootMargin: "100px" });
function askSeason(chip, p, o) {
  if (!p.id || !o.depotId || !lastLoc) return;
  const hit = histCache()[`${p.id}|${o.market}`];
  if (hit) return paintSeason(chip, o.price, hit.st);
  requestAnimationFrame(() => { const row = chip.closest("details"); if (!row) return; histOf.set(row, { chip, p, o, loc: lastLoc }); histObs.observe(row); });
}
async function histNext() {
  if (histBusy >= 2 || !histWait.length) return;
  const q = histWait.shift(), key = `${q.p.id}|${q.o.market}`;
  if (!q.chip.isConnected) return histNext(); // liste yeniden çizilmiş
  histBusy++;
  try {
    if (!histCache()[key]) {
      const d = await api("/api/history", { ...q.loc, id: q.p.id, depots: [q.o.depotId] });
      histCache()[key] = { at: Date.now(), st: P.stats((d.find((x) => x.market === q.o.market)?.series || []).map((x) => x[1])) };
      try { localStorage.setItem(LS_HIST, JSON.stringify(histMem)); } catch { /* kota */ }
    }
    paintSeason(q.chip, q.o.price, histCache()[key].st);
  } catch { /* etiket isteğe bağlı bilgi */ } finally { histBusy--; histNext(); }
}
async function loadHistory(box, p, o) {
  box.replaceChildren(el("p", { class: "it-sub" }, "Yükleniyor…"));
  try {
    const d = await api("/api/history", { ...lastLoc, id: p.id, depots: [o.depotId] });
    const s = d.find((x) => x.market === o.market); // başka marketin geçmişi bu fiyatla kıyaslanmaz
    if (!s || s.series.length < 2) return box.replaceChildren(el("p", { class: "it-sub" }, "Geçmiş verisi yok."));
    const vals = s.series.map((x) => x[1]), [cls, txt] = verdict(o.price, vals);
    box.replaceChildren(sparkline(s.series),
      el("div", { class: "hist-row" }, el("span", {}, s.series[0][0]), el("span", {}, `${tl(Math.min(...vals))} – ${tl(Math.max(...vals))}`), el("span", {}, s.series.at(-1)[0])),
      el("p", { class: "deal " + cls }, txt));
  } catch (e) { box.replaceChildren(el("p", { class: "warn" }, e.message)); }
}

function renderItems() {
  const row = (r) => {
    let extra = [];
    const head = (...right) => el("summary", {},
      el("div", {}, el("div", { class: "it-title" }, `${r.item.qty > 1 ? r.item.qty + " × " : ""}${r.item.name}`),
        el("div", { class: "it-sub" }, r.pick ? (buyOf(r)?.p || r.pick).title : ""), ...extra), ...right);
    if (r.error) return el("details", { class: "box" }, head(el("span", { class: "warn" }, "hata")), el("div", { class: "inner warn" }, r.error));
    if (!r.pick) return el("details", { class: "box" }, head(el("span", { class: "warn" }, "yok")), el("div", { class: "inner it-sub" }, "Yakında bulunamadı. Farklı bir isimle dene."));

    const buy = buyOf(r), p = buy?.p || r.pick, o = buy?.o || cheapest(p), rk = ranked(r), top = rk.at(-1).cost, diff = priceDiff(r);
    // En ucuz yerden almıyorsak (market sayısı sınırlı ya da raf fiyatı farklı) nereden alınacağı satırda yazsın.
    const other = !buy ? "Seçtiğin markette yok" : o.market !== rk[0].o.market || Math.abs(o.price * r.item.qty - rk[0].cost) > 0.01 ? `Sepetinde: ${MARKET_LABEL[o.market] || o.market}, ${tl(o.price * r.item.qty)}` : null;
    const img = p.imageUrl?.startsWith("https://cdn.marketfiyati.org.tr/") ? el("img", { src: p.imageUrl, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" }) : null;
    const picker = el("select", { class: "picker", "aria-label": "Başka ürün seç" },
      ...r.comparable.map((c, i) => { const co = cheapest(c); return el("option", { value: i }, `${c.title} — ${tl(co.price)}${co.unitPrice ? " (" + co.unitPrice + ")" : ""} · ${MARKET_LABEL[co.market] || co.market}`); }));
    picker.value = String(r.comparable.indexOf(p));
    // Kullanıcı başka ürün seçince (ör. marine yerine sade) sonuçlar yeniden hesaplanır.
    picker.addEventListener("change", () => { r.pick = r.comparable[+picker.value]; unpin(); rememberPick(r); saveResults(); renderResults(); });

    const chip = el("span", { class: "sea", hidden: true }); askSeason(chip, p, o);
    extra = [chip, other ? el("div", { class: "it-buy" }, other) : null];
    return el("details", { class: "box" },
      head(el("div", { class: "it-lh" }, ...lowHigh(rk))),
      el("div", { class: "inner" },
        el("div", { class: "prod" }, img,
          el("div", {},
            el("div", {}, badge(o.market), " ", o.depotName || ""),
            el("div", { class: "it-sub" }, `${tl(o.price)}${o.unitPrice ? " · " + o.unitPrice : ""}${o.discount ? " · indirimli" : ""}`),
            el("div", { class: "it-sub" }, o.orig ? `Rafta gördüğün fiyat. Uygulamada ${tl(o.orig.price)} yazıyordu.` : `Güncelleme: ${o.indexTime || "?"}`))),
        el("button", { type: "button", class: "link", onclick: () => openShelf(r) }, o.orig ? "Raf fiyatını değiştir" : "Rafta fiyat farklı mıydı?"),
        diff ? el("p", { class: "chg " + (diff < 0 ? "dn" : "up") }, `Geçen sefere göre ${tl(Math.abs(diff))} ${diff < 0 ? "ucuzladı" : "zamlandı"}`) : null,
        rk.length > 1 ? el("ol", { class: "rank", "aria-label": "Ucuzdan pahalıya marketler" }, ...rk.map((x, i) => el("li", { class: i ? "" : "win", style: `--w:${((x.cost / top) * 100).toFixed(1)}%` },
          el("div", {}, badge(x.o.market), el("b", {}, (x.approx ? "≈ " : "") + tl(x.cost))),
          x.p !== r.pick ? el("small", {}, x.p.title) : null, el("i", { "aria-hidden": "true" })))) : null,
        rk.some((x) => x.approx) ? el("p", { class: "it-sub" }, "≈ Paketi farklı, aynı miktara çevrildi.") : null,
        cheaperPack(r, o),
        histBox(p, o),
        picker,
        el("div", { class: "it-sub" }, `Birim: ${r.unit || "?"} · ${r.comparable.length} seçenek`)));
  };
  $("results").replaceChildren(...reyonlar(lastResults, (r) => r.item.name, (r) => r.pick?.mainCategory).map((g) =>
    el("section", { class: "aisle" }, aisleHead(g), el("div", { class: "aisle-b" }, ...g.items.map(row)))));
}

function rememberPick(r) {
  if (!r.pick?.id) return;
  state.picks[r.item.name] = r.pick.id; r.remembered = true; save();
  toast(`"${r.item.name}" için bu ürün hatırlanacak`);
}
// Grocery Go fikri: birim fiyatı en iyi ürün seçili; ama kasada daha az ödeten (küçük paket/muadil) varsa göster.
function cheaperPack(r, o) {
  const alt = state.stores ? null : r.comparable.filter((c) => c !== r.pick && cheapest(c).price < o.price).sort((a, b) => cheapest(a).price - cheapest(b).price)[0];
  if (!alt) return null;
  const ao = cheapest(alt);
  return el("div", { class: "alt" },
    el("span", {}, `Kasada daha az: ${alt.title} — ${tl(ao.price)}`, el("br"), el("small", {}, `birim fiyatı daha yüksek${ao.unitPrice ? " (" + ao.unitPrice + ")" : ""}`)),
    el("button", { type: "button", class: "link", onclick: () => { r.pick = alt; unpin(); rememberPick(r); saveResults(); renderResults(); } }, "Seç"));
}
function histBox(p, o) {
  if (!p.id || !lastLoc) return null;
  const box = el("div", { class: "hist" });
  box.append(el("button", { type: "button", class: "link", onclick: () => extra("history", "Fiyat geçmişi", () => loadHistory(box, p, o)) }, "Fiyat geçmişi · 90 gün"));
  return box;
}

// ---------------------------------------------------------------- profil (giriş ekranı, adım adım)
const draft = {};
let onbStep = 0;
const ONB_STEPS = 4;
function choiceBtn(key, val, title, sub, emo) {
  return el("button", { type: "button", class: "choice-btn" + (draft[key] === val ? " on" : ""), "aria-pressed": String(draft[key] === val),
    onclick: () => { draft[key] = val; renderOnb(); } },
    emo ? el("span", { class: "c-emo" }, emo) : null, el("span", { class: "c-t" }, title), sub ? el("span", { class: "c-s" }, sub) : null);
}
function renderOnb() {
  $("onbPeople").replaceChildren(...PEOPLE.map((n) => el("button", { type: "button", class: draft.people === n ? "on" : "", "aria-pressed": String(draft.people === n),
    onclick: () => { draft.people = n; renderOnb(); } }, n === 6 ? "6+" : String(n))));
  $("onbFreq").replaceChildren(...Object.entries(FREQS).map(([k, [t, sub, e]]) => choiceBtn("freq", k, t, sub, e)));
  $("onbGoal").replaceChildren(...Object.entries(GOALS).map(([k, [t, e]]) => choiceBtn("goal", k, t, null, e)));
  $("onbBudgetLbl").textContent = draft.freq === "d" ? "Günlük bütçe (isteğe bağlı)" : "Haftalık bütçe (isteğe bağlı)";
  document.querySelectorAll("#onbDlg .onb-step").forEach((sec) => sec.classList.toggle("on", +sec.dataset.step === onbStep));
  $("onbDots").replaceChildren(...Array.from({ length: ONB_STEPS }, (_, i) => el("i", { class: i === onbStep ? "on" : "" })));
  const ok = [true, PEOPLE.includes(draft.people), draft.freq in FREQS, draft.goal in GOALS][onbStep];
  $("onbDlg").dataset.step = String(onbStep);
  $("onbNext").disabled = !ok;
  $("onbNext").textContent = onbStep === 0 ? "Başla" : onbStep === ONB_STEPS - 1 ? "Bitir" : "Devam";
  $("onbBack").classList.toggle("hidden", onbStep === 0);
  $("onbSkip").classList.toggle("hidden", !state.profile);
}
function openOnb() {
  Object.assign(draft, state.profile || { people: 1, freq: null, goal: null, budget: null });
  $("onbBudget").value = draft.budget ?? "";
  onbStep = state.profile ? 1 : 0; // profili düzenlerken karşılama ekranı atlanır
  renderOnb(); $("onbDlg").showModal();
}
$("onbNext").addEventListener("click", () => {
  if (onbStep < ONB_STEPS - 1) { onbStep++; renderOnb(); return; }
  if (validProfile({ ...draft, budget: null })) $("onbDlg").close("ok");
});
$("onbBack").addEventListener("click", () => { onbStep = Math.max(state.profile ? 1 : 0, onbStep - 1); renderOnb(); });
// İlk girişte profil zorunlu: Esc ile kapatılamaz.
$("onbDlg").addEventListener("cancel", (e) => { if (!state.profile) e.preventDefault(); });
$("onbDlg").addEventListener("close", () => {
  if ($("onbDlg").returnValue !== "ok" || !validProfile({ ...draft, budget: null })) return;
  const first = !state.profile;
  const b = parseFloat(String($("onbBudget").value).replace(",", "."));
  state.profile = { people: draft.people, freq: draft.freq, goal: draft.goal, budget: Number.isFinite(b) && b > 0 && b <= 1e6 ? Math.round(b) : null };
  // Varsayım: günlük alışveriş yakında yapılır (2 km), haftalık için daha geniş alan (5 km). Sadece ilk kurulumda.
  if (first) { state.distance = state.profile.freq === "d" ? 2 : 5; depotCache = null; }
  save(); renderPkgs(); renderRecipes(); renderLocPill();
  document.dispatchEvent(new Event("us:view"));
  renderGuide();
  if (!first) toast("Profil güncellendi"); // ilk girişte rehber zaten ne yapılacağını söylüyor
});
$("btnProfile").addEventListener("click", openOnb);

// ---------------------------------------------------------------- ürün kartı (kategori + fırsatlar ortak)
const FOOD_MENUS = ["Meyve ve Sebze", "Et, Tavuk ve Balık", "Süt Ürünleri ve Kahvaltılık", "Temel Gıda"];
const MENU_EMO = { "Meyve ve Sebze": "🥦", "Et, Tavuk ve Balık": "🍗", "Süt Ürünleri ve Kahvaltılık": "🧀", "Temel Gıda": "🍝",
  "İçecek": "🥤", "Atıştırmalık ve Tatlı": "🍫", "Temizlik": "🧽", "Kişisel Bakım": "🧴", "Bebek": "🍼", "Diğer Ürünler": "📦" };
const prodImg = (p) => p.imageUrl?.startsWith("https://cdn.marketfiyati.org.tr/")
  ? el("img", { src: p.imageUrl, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" }) : el("span", { class: "ph-fb" }, "🛒");
// Ürünü listeye ekle: isim olarak başlığı kullan ve bu ürünü "hatırla" ki aramada tam bu ürün gelsin.
function addProduct(p) {
  const name = norm(p.title || "").slice(0, 60);
  if (name.length < 2) return;
  if (addItem(name, 1)) { if (p.id) state.picks[name] = p.id; save(); renderList(); toast(`Eklendi: ${p.title}`, 3000, { label: "Listeyi gör", fn: () => setTab("liste") }); }
}
function productRow(p, { deal } = {}) {
  const o = deal || p.offers[0];
  const pct = o.was ? Math.round((1 - o.price / o.was) * 100) : 0;
  return el("li", { class: "prow" },
    el("div", { class: "prow-img" }, prodImg(p)),
    el("div", { class: "prow-mid" },
      el("div", { class: "prow-t" }, p.title || ""),
      el("div", { class: "prow-s" }, badge(o.market), el("span", {}, o.unitPrice || p.size || ""))),
    el("div", { class: "prow-r" },
      pct ? el("span", { class: "pct" }, `-%${pct}`) : null,
      el("b", {}, tl(o.price)), o.was ? el("s", {}, tl(o.was)) : null),
    el("button", { type: "button", class: "add-btn", "aria-label": `${p.title} listeye ekle`, onclick: () => addProduct(p) }, "+"));
}

// ---------------------------------------------------------------- kategoriler
let catTree = null, catSel = { menu: null, main: null, page: 0, items: [], found: 0 };
async function renderCategories() {
  try { catTree = catTree || await api("/api/categories"); }
  catch { $("cats").replaceChildren(el("p", { class: "muted small" }, "Kategoriler yüklenemedi.")); return; }
  $("cats").replaceChildren(...catTree.map((c) => el("button", { type: "button", class: "cat", onclick: () => openCategory(c.name) },
    el("span", { class: "cat-emo" }, MENU_EMO[c.name] || "🛍️"), el("span", {}, c.name))));
}
function openCategory(menu) {
  catSel = { menu, main: null, page: 0, items: [], found: 0 };
  $("catTitle").textContent = menu;
  const c = catTree.find((x) => x.name === menu);
  $("catSubs").replaceChildren(
    el("button", { type: "button", class: "on", onclick: (e) => pickSub(null, e.currentTarget) }, "Tümü"),
    ...(c?.children || []).map((k) => el("button", { type: "button", onclick: (e) => pickSub(k, e.currentTarget) }, k)));
  $("catDlg").showModal(); loadCategory();
}
function pickSub(main, btn) {
  $("catSubs").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === btn));
  catSel = { ...catSel, main, page: 0, items: [], found: 0 }; loadCategory();
}
async function loadCategory(more = false) {
  const box = $("catList");
  if (!more) box.replaceChildren(el("li", { class: "muted" }, "Yükleniyor…"));
  try {
    const got = await getDepots();
    if (!got) { box.replaceChildren(el("li", { class: "muted" }, "Önce konum seç.")); return; }
    const body = { ...got.loc, depots: got.depots.map((d) => d.id), page: catSel.page, ...(catSel.main ? { main: catSel.main } : { menu: catSel.menu }) };
    const d = await api("/api/category", body);
    catSel.items.push(...d.products); catSel.found = d.found;
    box.replaceChildren(...(catSel.items.length ? catSel.items.map((p) => productRow(p)) : [el("li", { class: "muted" }, "Yakında bu kategoride ürün yok.")]));
    $("catMore").classList.toggle("hidden", !(catSel.items.length < catSel.found && catSel.page < 4));
  } catch (e) { box.replaceChildren(el("li", { class: "warn" }, e.message)); }
}
$("catMore").addEventListener("click", () => { catSel.page++; loadCategory(true); });

// ---------------------------------------------------------------- fırsatlar (yakındaki indirimler)
const DEAL_MENUS = [...FOOD_MENUS, "İçecek", "Atıştırmalık ve Tatlı"];
const SHORT = { "Meyve ve Sebze": "Meyve-sebze", "Et, Tavuk ve Balık": "Et-tavuk", "Süt Ürünleri ve Kahvaltılık": "Süt-kahvaltı",
  "Temel Gıda": "Temel gıda", "İçecek": "İçecek", "Atıştırmalık ve Tatlı": "Atıştırmalık" };
let dealMenu = null, dealSeq = 0;
function renderDealChips() {
  $("dealChips").replaceChildren(...[null, ...DEAL_MENUS].map((m) => el("button", { type: "button", class: m === dealMenu ? "on" : "",
    onclick: () => { dealMenu = m; renderDealChips(); loadDeals(); } }, m ? SHORT[m] : "Tümü")));
}
// Listedeki bir kalemle eşleşiyor mu? (hatırlanan ürün id'si ya da başlıkta kalemin tüm kelimeleri)
function matchesList(p) {
  const t = norm(p.title || "");
  return state.items.some((i) => state.picks[i.name] === p.id || i.name.split(" ").every((w) => w.length > 1 && t.includes(w)));
}
// Fırsatlar 1 saat saklanır: fiyat verisi günde bir yenileniyor, her açılışta 8 sorgu gereksiz.
const LS_DEALS = "ucuzsepet.deals.v1", DEALS_TTL = 3600e3;
const dealsKey = () => JSON.stringify([state.lat, state.lng, state.distance, state.chains, dealMenu || ""]);
function cachedDeals() {
  try {
    const d = JSON.parse(localStorage.getItem(LS_DEALS) || "null");
    return d && d.key === dealsKey() && Date.now() - d.at < DEALS_TTL && Array.isArray(d.deals) ? d.deals : null;
  } catch { return null; }
}
async function loadDeals() {
  const box = $("deals"), my = ++dealSeq;
  renderDealChips();
  const hit = state.lat !== "" && cachedDeals();
  if (hit) return showDeals(hit.map((d) => ({ ...d, mine: matchesList(d.p) })));
  const got = await getDepots({ quiet: true }).catch(() => null);
  if (!got) { box.replaceChildren(el("p", { class: "muted small deals-empty" }, "Konum seçince yakınındaki indirimler burada görünür.")); return; }
  box.replaceChildren(el("p", { class: "muted small deals-empty" }, "İndirimler aranıyor…"));
  const ids = got.depots.map((d) => d.id), seen = new Set(), deals = [];
  // Tümü: gıda kategorilerinin ilk 2 sayfası; tek kategori: ilk 3 sayfa. Upstream'i yormamak için eşzamanlılık 2, sonuçlar backend'de önbellekli.
  const jobs = (dealMenu ? [0, 1, 2].map((pg) => [dealMenu, pg]) : FOOD_MENUS.flatMap((m) => [[m, 0], [m, 1]]));
  await pool(jobs.map(([menu, page]) => async () => {
    try {
      const d = await api("/api/category", { ...got.loc, depots: ids, menu, page });
      for (const p of d.products) {
        const o = p.offers.filter((x) => x.was).sort((a, b) => (1 - a.price / a.was) - (1 - b.price / b.was)).pop();
        if (o && !seen.has(p.id)) { seen.add(p.id); deals.push({ p, o, pct: 1 - o.price / o.was, mine: matchesList(p) }); }
      }
    } catch { /* bir sayfa düşerse diğerleri gösterilir */ }
  }), 2);
  if (my !== dealSeq) return; // kullanıcı bu arada başka kategori seçti
  if (deals.length) {
    const slim = [...deals].sort((a, b) => b.mine - a.mine || b.pct - a.pct).slice(0, 40)
      .map(({ p, o, pct }) => ({ p: { id: p.id, title: p.title, imageUrl: p.imageUrl }, o, pct }));
    try { localStorage.setItem(LS_DEALS, JSON.stringify({ at: Date.now(), key: dealsKey(), deals: slim })); } catch { /* kota */ }
  }
  showDeals(deals);
}
function showDeals(deals) {
  const box = $("deals");
  deals.sort((a, b) => b.mine - a.mine || b.pct - a.pct); // listendekiler önce, sonra indirim oranı
  const mineN = deals.filter((d) => d.mine).length;
  $("dealNote").textContent = deals.length ? `${deals.length} indirim${mineN ? ` · ${mineN} tanesi listende` : ""}` : "";
  box.replaceChildren(...(deals.length ? deals.slice(0, 30).map(({ p, o, mine }) => {
    const pct = Math.round((1 - o.price / o.was) * 100);
    return el("article", { class: "deal-card" + (mine ? " mine" : "") },
      el("div", { class: "dc-img" }, prodImg(p), el("span", { class: "pct" }, `-%${pct}`), mine ? el("span", { class: "mine-tag" }, "Listende") : null),
      el("div", { class: "dc-t" }, p.title || ""),
      el("div", { class: "dc-p" }, el("b", {}, tl(o.price)), el("s", {}, tl(o.was))),
      el("div", { class: "dc-f" }, badge(o.market),
        el("button", { type: "button", class: "add-btn", "aria-label": `${p.title} listeye ekle`, onclick: () => addProduct(p) }, "+")));
  }) : [el("p", { class: "muted small deals-empty" }, "Şu an bu kategoride yakınında indirim bulunamadı.")]));
}

// ---------------------------------------------------------------- haftalık menü planlayıcı (Mealime/ShopIt fikri)
const DAY = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
let menuDraft = null;
function planMenu(days, withBreakfast, prev) {
  const goal = state.profile?.goal, used = new Set(), chosen = [];
  const pick = (meal) => {
    const pool = RECIPES.filter((r) => (meal === "k" ? r.meal === "k" : r.meal !== "k"));
    let cands = pool.filter((r) => !used.has(r.id));
    if (!cands.length) { pool.forEach((r) => used.delete(r.id)); cands = pool; } // hepsi kullanıldıysa tekrara izin ver
    const have = new Set(chosen.flatMap((r) => r.ings.map(([n]) => n)));
    // Puan: profile uygunluk + seçilenlerle ortak malzeme (israfı azaltır) + küçük rastgelelik
    const score = (r) => (r.goals.includes(goal) ? 3 : 0) + r.ings.filter(([n]) => have.has(n)).length + Math.random() * 1.5;
    const r = cands.sort((a, b) => score(b) - score(a))[0];
    used.add(r.id); chosen.push(r); return r.id;
  };
  const rows = [];
  for (let d = 0; d < days; d++) {
    if (withBreakfast) rows.push({ day: d, meal: "k", id: prev?.find((x) => x.day === d && x.meal === "k" && x.lock)?.id || pick("k") });
    rows.push({ day: d, meal: "a", id: pick("a") });
  }
  return rows;
}
function openMenu() {
  menuDraft = state.menu ? JSON.parse(JSON.stringify(state.menu)) : { days: state.profile?.freq === "d" ? 3 : 7, breakfast: false, rows: [] };
  if (!menuDraft.rows.length) menuDraft.rows = planMenu(menuDraft.days, menuDraft.breakfast);
  renderMenu(); $("menuDlg").showModal();
}
function renderMenu() {
  const md = menuDraft, ppl = state.profile?.people || 1;
  $("menuDays").replaceChildren(...[3, 5, 7].map((n) => el("button", { type: "button", class: md.days === n ? "on" : "",
    onclick: () => { md.days = n; md.rows = planMenu(n, md.breakfast); renderMenu(); } }, `${n} gün`)));
  $("menuMeals").replaceChildren(...[[false, "Akşam"], [true, "Kahvaltı + akşam"]].map(([v, t]) => el("button", { type: "button", class: md.breakfast === v ? "on" : "",
    onclick: () => { md.breakfast = v; md.rows = planMenu(md.days, v); renderMenu(); } }, t)));
  $("menuRows").replaceChildren(...md.rows.map((row, i) => {
    const r = RECIPES.find((x) => x.id === row.id);
    const swap = () => {
      // Aynı öğün türünde, planda olmayan bir sonraki tarife geç
      const pool = RECIPES.filter((x) => (row.meal === "k" ? x.meal === "k" : x.meal !== "k"));
      const inPlan = new Set(md.rows.map((x) => x.id));
      const start = pool.findIndex((x) => x.id === row.id);
      for (let k = 1; k <= pool.length; k++) { const c = pool[(start + k) % pool.length]; if (!inPlan.has(c.id) || k === pool.length) { row.id = c.id; break; } }
      renderMenu();
    };
    return el("li", { class: "mrow" },
      el("span", { class: "mday" }, row.meal === "k" || !md.breakfast ? DAY[row.day] : ""), // gün etiketi günün ilk satırında
      el("div", { class: "mph" }, photo(r.id, { w: 120, h: 120, fallback: r.emo })),
      el("div", { class: "mtx" }, el("b", {}, r.name), el("small", {}, `${row.meal === "k" ? "Kahvaltı" : "Akşam"} · ${r.mins} dk`)),
      el("button", { type: "button", class: "swap", "aria-label": `${r.name} yerine başka tarif`, onclick: swap }, "↻"));
  }));
  const uniq = new Set(md.rows.flatMap((row) => RECIPES.find((x) => x.id === row.id).ings.map(([n]) => n)));
  const buy = [...uniq].filter((n) => !inPantry(n)).length;
  $("menuInfo").textContent = `${md.rows.length} öğün · ${ppl} kişi · ${buy} malzeme alınacak${uniq.size > buy ? ` (${uniq.size - buy} evde)` : ""}`;
}
$("btnMenu").addEventListener("click", () => extra("menu", "Haftalık menü", openMenu));
$("menuShuffle").addEventListener("click", () => { menuDraft.rows = planMenu(menuDraft.days, menuDraft.breakfast); renderMenu(); });
$("menuDlg").addEventListener("close", () => {
  if ($("menuDlg").returnValue !== "add" || !menuDraft) return;
  state.menu = menuDraft;
  const ppl = state.profile?.people || 1;
  // Aynı tarif birden çok gün varsa porsiyonları birleştir (tek seferde eklenir)
  const counts = {};
  for (const row of menuDraft.rows) counts[row.id] = (counts[row.id] || 0) + ppl;
  const sk = new Set();
  for (const [id, servings] of Object.entries(counts)) addRecipeToList(RECIPES.find((r) => r.id === id), servings).forEach((x) => sk.add(x));
  save(); renderList(); renderMenuCard();
  toast(`Menü listeye eklendi (${menuDraft.rows.length} öğün)${skippedNote([...sk])}`, 4000, { label: "Listeyi gör", fn: () => setTab("liste") });
});
function renderMenuCard() {
  const m = state.menu;
  $("menuCardSub").textContent = m ? `${m.rows.length} öğünlük planın hazır · düzenle` : "Günleri seç, tarifleri biz dağıtalım";
}

// ---------------------------------------------------------------- kiler (#8)
const STAPLES = ["ayçiçek yağı", "zeytinyağı", "domates salçası", "pirinç", "makarna", "bulgur", "kırmızı mercimek", "soğan", "tereyağı", "yumurta", "süt", "çay", "bal"];
function renderPantry() {
  $("pantryBig").textContent = String(state.pantry.length);
  $("pantryCount").textContent = state.pantry.length ? `Evdekiler (${state.pantry.length})` : "Evdekiler";
  if (!$("pantryDlg").open) return;
  $("pantryList").replaceChildren(...(state.pantry.length ? state.pantry.map((n) => el("span", { class: "chip" },
    el("span", { class: "chip-ph" }, photo(ingKey(n), { w: 80, h: 80, fallback: n[0].toLocaleUpperCase("tr-TR") })), n,
    el("button", { type: "button", "aria-label": `${n} kilerden çıkar`, onclick: () => { state.pantry = state.pantry.filter((x) => x !== n); save(); renderPantry(); } }, "✕")))
    : [el("p", { class: "muted small" }, "Henüz bir şey yok. Evde olanları ekle; tarif ve menü eklerken listeye girmezler.")]));
  $("pantryStaples").replaceChildren(...STAPLES.filter((n) => !state.pantry.includes(n)).map((n) =>
    el("button", { type: "button", onclick: () => addPantry(n) }, "+ " + n)));
}
function addPantry(name) {
  const n = norm(name);
  if (n.length < 2 || state.pantry.includes(n)) return;
  state.pantry = [...state.pantry, n].slice(0, 80); save(); renderPantry();
}
for (const id of ["btnPantry", "btnPantry2"]) $(id).addEventListener("click", () => { $("pantryDlg").showModal(); renderPantry(); });
$("pantryForm").addEventListener("submit", (e) => { e.preventDefault(); addPantry($("pantryIn").value); $("pantryIn").value = ""; });
// Listedeki işaretli ("aldım") ürünleri kilere taşı: alışveriş bitince evde olanlar güncellenir.
$("btnToPantry").addEventListener("click", () => {
  const done = state.items.filter((i) => i.done);
  if (!done.length) return toast("Önce aldıklarını işaretle.");
  done.forEach((i) => addPantry(i.name));
  undoable(`${done.length} ürün kilere taşındı`, () => { state.items = state.items.filter((i) => !i.done); });
});

// ---------------------------------------------------------------- sekmeler
function setTab(t) {
  state.tab = t; save();
  document.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("hidden", x.dataset.tab !== t));
  document.querySelectorAll(".tabbar button").forEach((b) => { const on = b.dataset.go === t; b.classList.toggle("on", on); b.setAttribute("aria-current", on ? "page" : "false"); });
  $("btnFind").classList.toggle("hidden", t === "sepet" && !!lastResults);
  $("sepetEmpty").classList.toggle("hidden", !!lastResults);
  $("resultsWrap").classList.toggle("hidden", !lastResults);
  document.body.dataset.view = t; // Keşfet'te üst bar marka renginde
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.dataset.base ||= m.content; m.content = t === "kesfet" ? "#00693f" : m.dataset.base;
  });
  renderGuide();
  if (t === "liste" && state.items.length) getDepots({ quiet: true }).catch(() => {}); // "En ucuzu bul" beklemesin
  if (t === "kesfet") renderHello();
  document.dispatchEvent(new Event("us:view"));
  window.scrollTo({ top: 0 });
}
// Karşılama: hesaplanmış sepet varsa gerçek tutarı, yoksa davet metni.
function renderHello() {
  const h = new Date().getHours(), last = state.spend[state.spend.length - 1];
  const greet = h < 5 ? "İyi geceler" : h < 12 ? "Günaydın" : h < 18 ? "İyi günler" : "İyi akşamlar";
  $("hello").replaceChildren(el("img", { class: "h-3d", src: "static/img/sepet-3d.webp", alt: "", width: 400, height: 400 }), ...(last
    ? [el("p", {}, `${greet}, son sepetin`),
       el("button", { type: "button", class: "h-num", "aria-label": `Son sepet ${tl(last.total)}, aç`, onclick: () => setTab("sepet") }, tl(last.total)),
       el("p", {}, ago(last.at))]
    : [el("p", {}, greet), el("h1", {}, "Bugün ucuza ne pişirsek?")]));
}
document.querySelectorAll(".tabbar button").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.go)));
$("btnHome").addEventListener("click", () => { document.querySelectorAll("dialog[open]").forEach((d) => d.close()); setTab("kesfet"); });
$("btnGoKesfet").addEventListener("click", () => (state.items.length ? setTab("liste") : openSwipe("Senin için ürünler", swipePool())));
$("btnHelp").addEventListener("click", () => { state.guide = true; state.coach = true; setTab("kesfet"); renderGuide(); });
$("coachX").addEventListener("click", () => { state.coach = false; save(); renderGuide(); });

// ---------------------------------------------------------------- başlangıç rehberi
// İlk hesaba kadar Keşfet'in başında durur; hangi adımda olduğunu kullanıcının gerçek durumundan okur.
function renderGuide() {
  const box = $("guide"), did = [state.items.length > 0, state.lat !== "", !!lastResults];
  const show = !!state.profile && (state.guide === true || (state.guide !== false && !state.spend.length));
  box.hidden = !show;
  $("coach").hidden = !(state.coach && state.profile && state.items.length && !lastResults && !state.spend.length && state.tab === "liste");
  if (!show) return;
  const now = did.indexOf(false);
  const steps = [
    ["Listeni yap", did[0] ? `${state.items.length} ürün seçtin` : "Kaydırarak kolayca seç", () => (did[0] ? setTab("liste") : openSwipe("Senin için ürünler", swipePool()))],
    ["Konumunu seç", did[1] ? (state.locName || "Seçildi") : "Yakınındaki marketlere bakalım", () => $("btnLoc").click()],
    ["En ucuzu bul", did[2] ? "Sepetin hazır, dokun ve gör" : "Fiyatları biz karşılaştırırız", () => (did[2] ? setTab("sepet") : findCheapest())],
  ];
  box.replaceChildren(
    el("div", { class: "g-h" }, el("h2", {}, "3 adımda ucuz sepet"),
      el("button", { type: "button", class: "link", onclick: () => { state.guide = false; save(); renderGuide(); } }, "Gizle")),
    el("ol", {}, ...steps.map(([t, sub, fn], i) => el("li", {},
      el("button", { type: "button", class: "g-step" + (did[i] ? " ok" : i === now ? " now" : ""), onclick: fn, "aria-current": i === now ? "step" : null },
        el("b", {}, did[i] ? "✓" : String(i + 1)), el("span", {}, el("strong", {}, t), el("small", {}, sub)), el("i", { "aria-hidden": "true" }, "›"))))));
}

// ---------------------------------------------------------------- "Bu fiyatı nasıl bulduk?"
// Paket boyları farklı olduğundan kıyas birim fiyatla (kg/lt/adet) yapılır; tablo da aynı ölçütü gösterir.
const UNIT_NAME = { kg: "1 kilosu", lt: "1 litresi", l: "1 litresi", adet: "1 adedi" };
function openHow() {
  const ok = (lastResults || []).filter((r) => r.pick && buyOf(r)); if (!ok.length) return;
  const total = ok.reduce((s, r) => s + buyOf(r).o.price * r.item.qty, 0);
  const chains = {}, depots = new Set(); let newest = null;
  const rows = ok.map((r) => {
    const pick = buyOf(r).o, cells = {}, byUnit = pick.unitPriceValue > 0 && pick.unit in UNIT_NAME;
    for (const p of new Set([buyOf(r).p, r.pick, ...r.comparable])) for (const o of p.offers) {
      depots.add(o.depotId); if (o.indexTime && (!newest || o.indexTime > newest)) newest = o.indexTime;
      if (byUnit && !(o.unit === pick.unit && o.unitPriceValue > 0)) continue;
      if (!cells[o.market] || eqCost(r, o) < eqCost(r, cells[o.market])) cells[o.market] = o;
    }
    cells[pick.market] = pick; // tabloda her zaman gerçekten seçilen ürün görünsün
    for (const [m, o] of Object.entries(cells)) { const c = (chains[m] ||= { m, n: 0, cost: 0 }); c.n++; c.cost += eqCost(r, o); }
    return { r, pick, cells, byUnit };
  });
  const cols = Object.values(chains).sort((a, b) => b.n - a.n || a.cost - b.cost);
  const wins = {}; for (const x of rows) wins[x.pick.market] = (wins[x.pick.market] || 0) + 1;
  const tcols = [...cols].sort((a, b) => (wins[b.m] || 0) - (wins[a.m] || 0) || b.n - a.n); // seçtiğimiz fiyatlar kaydırmadan görünsün
  const full = cols.filter((c) => c.n === ok.length), part = cols.length - full.length;
  const max = Math.max(total, ...full.map((c) => c.cost));
  const bar = (name, cost, us) => el("li", { class: us ? "us" : "", style: `--w:${((cost / max) * 100).toFixed(1)}%` },
    el("div", {}, el("span", {}, name), el("b", {}, (us ? "" : "≈ ") + tl(cost))), el("i", { "aria-hidden": "true" }));
  const short = (n) => n.toLocaleString("tr-TR", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
  $("howBody").replaceChildren(...[
    el("p", { class: "hw-lead" }, `${depots.size} markette ${ok.length} ürününün fiyatına baktık. Paket boyları farklı olduğu için kilo ya da litre fiyatlarını karşılaştırdık${state.stores ? `, sonra ${state.stores === 1 ? "tek markette" : "en fazla 2 markette"} en ucuza gelen sepeti kurduk` : " ve en ucuzunu seçtik"}.`),
    el("h4", {}, "Hepsini tek yerden alsaydın"),
    full.length ? el("ul", { class: "bars" }, bar("Senin sepetin", total, true), ...full.map((c) => bar(`Hepsi ${MARKET_LABEL[c.m] || c.m}`, c.cost)))
      : el("p", { class: "hw-lead" }, `Listendeki her şey tek bir markette yok. En çok ürün ${MARKET_LABEL[cols[0].m] || cols[0].m} zincirinde: ${ok.length} üründen ${cols[0].n} tanesi.`),
    part && full.length ? el("p", { class: "it-sub" }, `Diğer ${part} zincirde ürünlerin hepsi bulunmadığı için toplamları gösterilmiyor.`) : null,
    el("h4", {}, "Ürün ürün fiyatlar"),
    el("div", { class: "pt-wrap", tabindex: "0", role: "region", "aria-label": "Fiyat karşılaştırma tablosu" }, el("table", { class: "pt" },
      el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Ürün"), ...tcols.map((c) => el("th", { scope: "col" }, badge(c.m))))),
      el("tbody", {}, ...rows.map(({ r, pick, cells, byUnit }) => el("tr", {},
        el("th", { scope: "row" }, r.item.name.charAt(0).toLocaleUpperCase("tr-TR") + r.item.name.slice(1), el("small", {}, byUnit ? UNIT_NAME[pick.unit] : "paketi")),
        ...tcols.map((c) => { const o = cells[c.m]; if (!o) return el("td", { class: "none" }, "yok");
          const v = "₺" + short(byUnit ? o.unitPriceValue : o.price);
          return el("td", { class: o === pick ? "win" : "" }, o === pick ? el("b", {}, v) : v); })))))),
    el("p", { class: "pt-key" }, "Senin için seçtiğimiz fiyat"),
    el("p", { class: "it-sub" }, `Fiyatlar marketfiyati.org.tr'den alınıyor${newest ? `, son güncelleme ${newest}` : ""}. Kasada küçük farklar olabilir.`),
  ].filter(Boolean));
  $("howDlg").showModal();
}
$("btnRecalc").addEventListener("click", findCheapest);

// ---------------------------------------------------------------- "Hangisi daha iyi?" (içerik karşılaştırma)
// Veri: Open Food Facts (ODbL), haftada bir yenilenen hazır dosya. Yalnızca bu pencere veya barkod açılınca iner.
let healthP = null;
function healthData() {
  return (healthP ||= fetch("static/data/saglik.json").then((r) => { if (!r.ok) throw new Error(); return r.json(); })
    .then((d) => { const list = d.p.map(window.UcuzSepetSaglik.unpack).filter(Boolean); return { list, by: new Map(list.map((p) => [p.code.padStart(13, "0"), p])) }; })
    .catch(() => { healthP = null; throw new Error("İçerik bilgisi şu an açılamadı."); }));
}
const gradeEl = (g) => el("span", { class: "grade " + (g ? "g-" + g : "g-0"), role: "img", "aria-label": g ? `İçerik notu ${g.toUpperCase()}` : "Notu yok" }, g ? g.toUpperCase() : "?");
const gr = (n) => n.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
function whyList(p) {
  const S = window.UcuzSepetSaglik, W = ["az", "orta", "çok"], per = S.isDrink(p.type) ? "100 ml" : "100 gram";
  const row = (name, k, extra) => (p[k] === null ? null : el("li", { class: "l" + S.level(p, k) }, el("span", {}, name, extra ? el("small", {}, extra) : null), el("b", {}, `${gr(p[k])} g · ${W[S.level(p, k)]}`)));
  const cubes = Math.round((p.sugar || 0) / 4);
  return el("details", { class: "why" }, el("summary", {}, "Neden?"),
    el("p", {}, `${per} içinde:`),
    el("ul", {}, row("Şeker", "sugar", cubes ? `yaklaşık ${cubes} küp` : ""), row("Doymuş yağ", "sat"), row("Tuz", "salt"),
      p.palm ? el("li", {}, el("span", {}, "Palm yağı"), el("b", {}, "var")) : null,
      p.add > 0 ? el("li", {}, el("span", {}, "Katkı maddesi"), el("b", {}, `${p.add} çeşit`)) : null),
    ["sut", "yogurt"].includes(p.type) ? el("p", {}, "Şekerin bir kısmı sütün kendisinden gelir.") : null);
}
function showHealth(type, q) {
  const S = window.UcuzSepetSaglik, body = $("hBody");
  if (!$("healthDlg").open) $("healthDlg").showModal();
  $("hTitle").textContent = type ? S.TYPES.find(([k]) => k === type)[1] : "Hangisi daha iyi?";
  const back = el("button", { type: "button", class: "link", onclick: () => showHealth() }, "‹ Başka ürün");
  if (!type && !q) { // başlangıç: yaz ya da türe dokun
    const inp = el("input", { type: "search", maxlength: "40", placeholder: "Ürün ya da marka yaz", "aria-label": "Ürün ya da marka", autocomplete: "off", enterkeyhint: "search" });
    const go = () => { const v = inp.value.trim(); if (v.length > 1) { const t = S.typeOf(v); t ? showHealth(t) : showHealth(null, v); } };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
    body.replaceChildren(el("div", { class: "scan-row" }, inp, el("button", { type: "button", class: "btn-wide primary", onclick: go }, "Bul")),
      el("div", { class: "h-types" }, ...S.TYPES.map(([k, n, e]) => el("button", { type: "button", onclick: () => showHealth(k) }, el("i", { "aria-hidden": "true" }, e), n))));
    return;
  }
  if (type === "cay") {
    body.replaceChildren(back, el("p", { class: "hw-lead" }, "Kuru çayın besin notu olmaz, çünkü neredeyse hiç kalorisi yoktur. İyi çay seçmek için pakete bak:"),
      el("ul", { class: "tips" }, el("li", {}, "İçindekiler bölümünde yalnızca “çay” yazsın."), el("li", {}, "“Aroma verici” yazıyorsa çay sonradan kokulandırılmıştır."), el("li", {}, "Son tüketim tarihi ve üretici adı açıkça yazsın.")),
      el("p", { class: "hw-lead" }, "Bakanlık, boya katılmış ya da sahte çıkan ürünleri marka marka yayımlıyor."),
      el("a", { class: "btn-wide primary", href: "https://guvenilirgida.tarimorman.gov.tr/", target: "_blank", rel: "noopener noreferrer" }, "Resmî listeye bak"));
    return;
  }
  body.replaceChildren(back, el("p", { class: "hw-lead" }, "Bakılıyor…"));
  const my = (showHealth.seq = (showHealth.seq || 0) + 1);
  healthData().then(({ list }) => {
    if (my !== showHealth.seq) return;
    const items = type ? S.byType(list, type) : S.search(list, q);
    if (!items.length) { body.replaceChildren(back, el("p", { class: "hw-lead" }, `“${q}” için içerik bilgisi bulamadık. Paketin barkodunu okutmayı dene.`),
      el("button", { type: "button", class: "btn-wide primary", onclick: () => { $("healthDlg").close(); $("btnScan").click(); } }, "Barkod okut")); return; }
    const good = items.some((p) => p.grade <= "b"), ul = el("ul", { class: "h-list" });
    let shown = 0;
    const more = el("button", { type: "button", class: "btn-wide", onclick: () => add() }, "Daha fazla göster");
    const add = () => { const part = items.slice(shown, shown + 6); shown += part.length; part.forEach((p) => ul.append(healthRow(p))); more.hidden = shown >= items.length; };
    add();
    body.replaceChildren(back, el("p", { class: "hw-lead" }, good ? "En iyisi en üstte. A çok iyi, E zayıf demek." : "Listemizde bu türden iyi not alan yok. En üstteki, içlerinde en az kötü olanı."), ul, more,
      el("p", { class: "it-sub" }, "Notlar Nutri-Score sistemine göre. Bilgileri ", el("a", { href: "https://world.openfoodfacts.org", target: "_blank", rel: "noopener noreferrer" }, "Open Food Facts"), " gönüllüleri giriyor (ODbL), eksik ya da eski olabilir; paketi de kontrol et. Tıbbi tavsiye değildir."));
  }).catch((e) => { if (my === showHealth.seq) body.replaceChildren(back, el("p", { class: "hw-lead" }, e.message)); });
}
function healthRow(p) {
  const title = p.name.toLocaleLowerCase("tr-TR").includes(p.brand.toLocaleLowerCase("tr-TR")) ? p.name : `${p.brand} ${p.name}`;
  const price = el("span", { class: "h-price" }, state.lat === "" ? "" : "Fiyatına bakılıyor…");
  let product = null;
  // Fiyat isimle değil barkodla aranır: benzer isimli başka ürünün fiyatını göstermemek için.
  if (state.lat !== "") getDepots({ quiet: true }).then((got) => got && api("/api/barcode", { ...got.loc, barcode: p.code, depots: got.depots.map((d) => d.id) }))
    .then((d) => { product = d?.product || null; const o = product?.offers[0]; price.textContent = o ? `${MARKET_LABEL[o.market] || o.market} ${tl(o.price)}` : ""; price.classList.toggle("has", !!o); })
    .catch(() => { price.textContent = ""; });
  return el("li", {}, gradeEl(p.grade),
    el("div", { class: "h-mid" }, el("b", {}, title), el("span", {}, window.UcuzSepetSaglik.sentence(p)), price, whyList(p)),
    el("button", { type: "button", class: "add-btn", "aria-label": `${title} listeye ekle`, onclick: () => { if (product) addProduct(product); else if (addItem(title)) { save(); renderList(); toast(`Eklendi: ${title}`); } } }, "+"));
}
$("btnHealth").addEventListener("click", () => showHealth());
$("hX").addEventListener("click", () => $("healthDlg").close());
$("hForm").addEventListener("submit", (e) => e.preventDefault());

// ---------------------------------------------------------------- alışveriş ekranı: rafta büyük yazı, kapanmayan ekran
let wake = null;
async function keepAwake() { try { wake = await navigator.wakeLock?.request("screen"); } catch { wake = null; } } // desteklenmiyorsa ekran normal davranır
function renderGo() {
  const ok = (lastResults || []).filter((r) => r.pick), groups = new Map();
  for (const it of state.items) { // hesaplanmamış ürünler de görünsün
    const r = ok.find((x) => x.item.name === it.name), o = r && buyOf(r)?.o, k = o ? o.depotId : "";
    if (!groups.has(k)) groups.set(k, { o, list: [] });
    groups.get(k).list.push(it);
  }
  const n = state.items.length, done = state.items.filter((i) => i.done).length;
  $("goCount").textContent = done === n && n ? "Hepsi tamam" : `${n} üründen ${done} tanesi alındı`;
  $("goBar").style.width = `${n ? (done / n) * 100 : 0}%`;
  $("goList").replaceChildren(...[...groups.values()].sort((a, b) => !a.o - !b.o).map((g) => el("section", {},
    el("h4", {}, g.o ? badge(g.o.market) : state.stores ? "Bu marketlerde olmayanlar" : "Fiyatı bulunamayanlar", g.o ? " " + (g.o.depotName || "") : ""),
    ...reyonlar(g.list, (i) => i.name).flatMap((x) => x.items).map((it) => {
      const r = ok.find((x) => x.item.name === it.name), o = r && buyOf(r)?.o;
      return el("div", { class: "go-row" },
        el("button", { type: "button", class: "go-it" + (it.done ? " done" : ""), "aria-pressed": String(!!it.done), onclick: () => { it.done = !it.done; save(); renderList(); renderGo(); } },
          el("span", { class: "ck", "aria-hidden": "true" }, it.done ? "✓" : ""), el("span", {}, it.name, r && o ? el("small", {}, buyOf(r).p.title) : null), it.qty > 1 ? el("b", {}, `${it.qty} adet`) : null),
        o ? el("button", { type: "button", class: "go-pr", "aria-label": `${it.name} ${tl(o.price)}, rafta farklıysa düzelt`, onclick: () => openShelf(r) }, el("b", {}, tl(o.price)), el("small", {}, o.orig ? "düzeltildi" : "farklı mı?")) : null);
    }))));
}
// Geliştirici denetimi (?kontrol=1): rafta bakılan fiyatların dökümü. ✓ işaretli = aynı, düzeltilen = farklı.
const CHECK = new URLSearchParams(location.search).has("kontrol");
$("goCheck").hidden = !CHECK;
$("goCheck").addEventListener("click", async () => {
  const rows = (lastResults || []).filter((r) => r.pick && buyOf(r)).map((r) => ({ r, ...buyOf(r), ok: !!state.items.find((i) => i.name === r.item.name)?.done }));
  const bad = rows.filter((x) => x.o.orig), same = rows.filter((x) => !x.o.orig && x.ok), none = (lastResults || []).filter((r) => !r.pick || !buyOf(r));
  const line = (x) => `${x.r.item.name} | ${MARKET_LABEL[x.o.market] || x.o.market} ${x.o.depotName || ""} | ${x.p.title} | uygulama ${tl(x.o.orig ? x.o.orig.price : x.o.price)}${x.o.orig ? ` | raf ${tl(x.o.price)}` : ""} | veri ${x.o.indexTime || "?"}`;
  const text = [`Fiyat kontrolü ${new Date().toLocaleString("tr-TR")}`, `Aynı ${same.length}, farklı ${bad.length}, bakılmadı ${rows.length - same.length - bad.length}, bulunamadı ${none.length}`,
    "", "FARKLI", ...bad.map(line), "", "AYNI", ...same.map(line), "", "BULUNAMADI", none.map((r) => r.item.name).join(", ")].join("\n");
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast("Sonuç kopyalandı"); } }
  catch (e) { if (e?.name !== "AbortError") toast("Paylaşılamadı"); }
});
function openGo() { if (!state.items.length) return toast("Listen boş."); renderGo(); $("goDlg").showModal(); keepAwake(); }
$("goX").addEventListener("click", () => $("goDlg").close());
$("goDlg").addEventListener("close", () => { wake?.release().catch(() => {}); wake = null; if (lastResults) renderSummary(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && $("goDlg").open) keepAwake(); });
$("goEnd").addEventListener("click", () => {
  const done = state.items.filter((i) => i.done).length;
  $("goDlg").close();
  if (!done) return;
  undoable(done === state.items.length ? "Alışveriş bitti, liste boşaltıldı" : `${done} ürün alındı, kalanlar listede`, () => { state.items = state.items.filter((i) => !i.done); if (!state.items.length) state.plan = []; });
  setTab("liste");
});

// ---------------------------------------------------------------- "Rafta farklıydı"
let shelfRow = null, shelfSure = null;
function openShelf(r) {
  const b = buyOf(r) || { p: r.pick, o: cheapest(r.pick) };
  shelfRow = { r, ...b }; shelfSure = null;
  $("shTitle").textContent = cap(r.item.name);
  $("shInfo").textContent = `${b.p.title}, ${MARKET_LABEL[b.o.market] || b.o.market}. Uygulamada ${tl(b.o.orig ? b.o.orig.price : b.o.price)} yazıyor.`;
  $("shIn").value = ""; $("shMsg").textContent = ""; $("shUndo").hidden = !b.o.orig;
  $("shelfDlg").showModal();
}
function saveShelf(price) {
  const { r, p, o } = shelfRow, key = P.keyOf(p, o), was = o.orig ? o.orig.price : o.price;
  delete state.shelf[key];
  if (price != null && Math.abs(price - was) >= 0.005) { state.shelf[key] = { price, was, at: Date.now() }; }
  // Kullanıcı rafın önünde: sepet başka markete kaymasın diye plan, yeniden hesaplanana kadar olduğu gibi kalır.
  lastResults.forEach((x) => { const b = buyOf(x); if (b) x.pin = { id: b.p.id, depot: b.o.depotId }; });
  patchShelf(); save(); saveResults(); renderResults(); renderList(); if ($("goDlg").open) renderGo();
  $("shelfDlg").close();
  const best = ranked(r)[0], mine = o.price * r.item.qty;
  toast(price == null ? "Düzeltme kaldırıldı." : best.o.market !== o.market && best.cost < mine - 0.5 ? `Düzelttik. ${MARKET_LABEL[best.o.market] || best.o.market} markette ${tl(best.cost)} görünüyor.` : "Düzelttik, toplam yenilendi.", 4500);
}
$("shX").addEventListener("click", () => $("shelfDlg").close());
$("shUndo").addEventListener("click", () => saveShelf(null));
$("shForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const n = P.parsePrice($("shIn").value), o = shelfRow.o, was = o.orig ? o.orig.price : o.price;
  if (n == null) { $("shMsg").textContent = "Fiyatı rakamla yaz, örneğin 24,95."; return; }
  if ((n > was * 3 || n < was / 3) && shelfSure !== n) { shelfSure = n; $("shMsg").textContent = `${tl(n)} uygulamadakinden çok farklı. Doğruysa bir daha Kaydet'e dokun.`; return; } // yanlış basılan virgül
  saveShelf(n);
});

// ---------------------------------------------------------------- her zamankiler + ucuzladı mı
// Ayar istemez: her hesaplamada neyin kaç kez arandığı ve aynı ürünün önceki fiyatı cihazda tutulur.
const HALF_DAY = 432e5;
function learn(results) {
  const now = Date.now();
  for (const r of results) {
    const u = (state.usual[r.item.name] ||= { n: 0, q: 1, at: 0 });
    if (now - u.at > HALF_DAY) u.n++; // aynı günkü tekrar hesaplar bir alışveriş sayılır
    u.q = r.item.qty; u.at = now;
    if (!r.pick?.id) continue;
    const price = cheapest(r.pick).price;
    if (u.id === r.pick.id) { if (now - u.pat > HALF_DAY) { u.prev = u.price; u.price = price; u.pat = now; } else u.price = price; }
    else { u.id = r.pick.id; u.price = price; u.pat = now; u.prev = null; }
  }
  state.usual = Object.fromEntries(Object.entries(state.usual).sort((a, b) => b[1].at - a[1].at).slice(0, 150));
  save();
}
function priceDiff(r) {
  const u = r.pick && state.usual[r.item.name];
  if (!u || u.id !== r.pick.id || !(u.prev > 0)) return 0;
  const d = cheapest(r.pick).price - u.prev; return Math.abs(d) >= 0.5 ? d : 0;
}
const usualItems = () => Object.entries(state.usual).filter(([, u]) => u.n >= 2).sort((a, b) => b[1].n - a[1].n || b[1].at - a[1].at).slice(0, 15).map(([name, u]) => ({ name, q: u.q }));
$("btnUsual").addEventListener("click", () => openSwipe("Her zamankiler", usualItems()));

// ---------------------------------------------------------------- kolay ekleme: ses, barkod, gelen liste
const vocab = () => [...state.history, ...PRESETS.flatMap((p) => p.items.map(([n]) => n)), ...RECIPES.flatMap((r) => r.ings.map(([n]) => n)), "su", "ayran", "tuz", "şeker", "un", "peynir", "deterjan", "tuvalet kağıdı", "kağıt havlu", "şampuan", "diş macunu", "maydanoz", "sarımsak", "kahve", "kola", "maden suyu", "ketçap", "mayonez", "biber", "portakal", "mandalina", "üzüm", "çilek", "karpuz", "balık", "tavuk", "sosis", "salam"];
function addMany(list, empty) {
  if (!list.length) { toast(empty, 4000); return; }
  undoable(`Eklendi: ${list.map((x) => (x.qty > 1 ? x.qty + " " : "") + x.name).join(", ")}`, () => list.forEach((x) => addItem(x.name, x.qty)));
}
{ // Ses: tanımayı tarayıcı yapar (Chrome ve Safari). Desteklemeyen tarayıcıda düğme hiç görünmez.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, btn = $("btnVoice");
  let rec = null;
  const idle = () => { rec = null; btn.classList.remove("on"); $("voiceTxt").textContent = "Sesle söyle"; };
  btn.hidden = !SR;
  btn.addEventListener("click", () => {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = "tr-TR"; rec.interimResults = true; rec.maxAlternatives = 1;
    let text = "", err = "";
    btn.classList.add("on"); $("voiceTxt").textContent = "Dinliyorum…";
    rec.onresult = (e) => { text = Array.from(e.results, (r) => r[0].transcript).join(" "); $("voiceTxt").textContent = text.slice(-28); };
    rec.onerror = (e) => { err = e.error; };
    rec.onend = () => {
      idle();
      if (text) return addMany(window.UcuzSepetAdd.parseItems(text, vocab()), "Ürün adı anlaşılmadı, tekrar dener misin?");
      toast(err === "not-allowed" || err === "service-not-allowed" ? "Mikrofon izni gerekiyor. Tarayıcı ayarlarından izin verebilirsin."
        : err === "network" ? "Ses tanıma için internet gerekiyor." : "Seni duyamadım. Örneğin \"iki süt, bir ekmek\" de.", 5000);
    };
    try { rec.start(); } catch { idle(); toast("Ses şu an açılamadı."); }
  });
}
{ // Barkod: ürünü bul, yakındaki marketlerdeki fiyatını göster, istersen listeye ekle.
  const dlg = $("scanDlg"), vid = $("scanVid"), msg = $("scanMsg"), res = $("scanRes");
  let stream = null, run = 0;
  const stop = () => { run++; stream?.getTracks().forEach((t) => t.stop()); stream = null; vid.srcObject = null; $("scanCam").hidden = true; };
  async function camera() {
    stop(); const my = run;
    res.replaceChildren(); $("scanManual").hidden = false; msg.textContent = "Kamera açılıyor…";
    if (!navigator.mediaDevices?.getUserMedia) { msg.textContent = "Kamera burada açılamıyor. Barkodun altındaki numarayı yazabilirsin."; return; }
    try {
      const [st, read] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } }),
        window.UcuzSepetAdd.makeDecoder("static/vendor/zxing.min.js")]);
      if (my !== run || !dlg.open) { st.getTracks().forEach((t) => t.stop()); return; } // bu arada kapatıldı
      stream = st; vid.srcObject = st; $("scanCam").hidden = false; await vid.play();
      msg.textContent = "Barkodu çerçeveye getir.";
      const cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
      while (my === run) {
        const w = vid.videoWidth, h = vid.videoHeight;
        if (w) { // yalnızca ortadaki şerit çözülür: daha hızlı ve daha az yanlış okuma
          const sw = Math.round(w * 0.9), sh = Math.round(h * 0.5); cv.width = Math.min(960, sw); cv.height = Math.round(sh * cv.width / sw);
          cx.drawImage(vid, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, cv.width, cv.height);
          const code = await read(cv);
          if (my !== run) return;
          if (code) { navigator.vibrate?.(60); stop(); lookup(code); return; }
        }
        await new Promise((r) => setTimeout(r, 160));
      }
    } catch (e) {
      if (my !== run) return;
      stop(); msg.textContent = e?.name === "NotAllowedError" ? "Kamera izni verilmedi. Barkodun altındaki numarayı yazabilirsin." : "Kamera açılamadı. Barkodun altındaki numarayı yazabilirsin.";
    }
  }
  async function lookup(code) {
    const my = ++run; $("scanManual").hidden = true; res.replaceChildren(); msg.textContent = "Fiyatlara bakılıyor…";
    const again = el("button", { type: "button", class: "btn-wide", onclick: camera }, "Başka ürün okut");
    const health = el("div"); // içerik notu fiyattan bağımsız gelir; bilgi yoksa hiç görünmez
    healthData().then(({ list, by }) => {
      const h = by.get(code.padStart(13, "0")); if (my !== run || !h?.grade) return;
      const S = window.UcuzSepetSaglik;
      health.replaceChildren(el("div", { class: "scan-h" }, gradeEl(h.grade), el("div", { class: "h-mid" }, el("b", {}, h.name), el("span", {}, S.sentence(h)), whyList(h))),
        ...(S.better(list, h) ? [el("button", { type: "button", class: "btn-wide", onclick: () => { dlg.close(); showHealth(h.type); } }, "Daha iyisine bak")] : []));
    }).catch(() => {});
    try {
      const got = await getDepots({ quiet: true });
      if (!got) { dlg.close(); $("btnLoc").click(); $("geoNote").textContent = "Önce konumunu seç, sonra barkodu okut."; return; }
      const { product: p } = await api("/api/barcode", { ...got.loc, barcode: code, depots: got.depots.map((d) => d.id) });
      if (my !== run || !dlg.open) return;
      if (!p) { msg.textContent = "Bu ürünün yakında fiyatı bulunamadı."; res.replaceChildren(health, again); return; }
      const best = {}; for (const o of p.offers) if (!best[o.market] || o.price < best[o.market].price) best[o.market] = o;
      const rows = Object.values(best).sort((a, b) => a.price - b.price);
      msg.textContent = rows.length > 1 ? `En ucuzu ${MARKET_LABEL[rows[0].market] || rows[0].market}: ${tl(rows[0].price)}` : `Yakınında yalnızca ${MARKET_LABEL[rows[0].market] || rows[0].market} fiyatı var.`;
      res.replaceChildren(
        el("div", { class: "scan-p" }, el("div", { class: "prow-img" }, prodImg(p)), el("b", {}, p.title)),
        el("ul", { class: "scan-l" }, ...rows.map((o, i) => el("li", { class: i ? "" : "win" }, badge(o.market), el("b", {}, tl(o.price))))), health,
        el("button", { type: "button", class: "cta", onclick: () => { dlg.close(); addProduct(p); } }, "Listeye ekle"), again);
    } catch (e) { if (my === run) { msg.textContent = e.message || "Fiyat alınamadı."; res.replaceChildren(again); } }
  }
  $("btnScan").addEventListener("click", () => { $("scanNo").value = ""; dlg.showModal(); camera(); });
  $("scanX").addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", stop); // kamera asla açık kalmasın
  $("scanForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const code = $("scanNo").value.replace(/\D/g, "");
    if (!window.UcuzSepetAdd.validBarcode(code)) { msg.textContent = "Numara eksik ya da hatalı. Barkodun altındaki bütün rakamları yaz."; return; }
    stop(); lookup(code);
  });
}
$("btnSendList").addEventListener("click", async () => {
  if (!state.items.length) return;
  const url = `${location.origin}${location.pathname}#liste=${window.UcuzSepetAdd.encodeList(state.items)}`;
  const text = "Alışveriş listem:\n" + state.items.map((i) => `• ${i.qty > 1 ? i.qty + " × " : ""}${i.name}`).join("\n");
  try {
    if (navigator.share) await navigator.share({ text, url });
    else { await navigator.clipboard.writeText(`${text}\n\n${url}`); toast("Liste kopyalandı. İstediğin kişiye yapıştır.", 4000); }
  } catch (e) { if (e?.name !== "AbortError") toast("Liste gönderilemedi."); }
});
// Gelen bağlantı: içerik gösterilir, kullanıcı onaylamadan listeye hiçbir şey eklenmez.
function openIncoming(then) {
  const m = /^#liste=(.+)$/.exec(location.hash); if (!m) return then?.();
  history.replaceState(null, "", location.pathname + location.search);
  const list = window.UcuzSepetAdd.decodeList(m[1]);
  if (!list.length) { toast("Bu liste bağlantısı bozuk."); return then?.(); }
  $("inList").replaceChildren(...list.map((x) => el("li", {}, el("span", {}, x.name), el("b", {}, x.qty > 1 ? `${x.qty} adet` : ""))));
  const dlg = $("inDlg"); dlg.returnValue = "";
  dlg.addEventListener("close", () => {
    if (dlg.returnValue === "add") { list.forEach((x) => addItem(x.name, x.qty)); save(); renderList(); setTab("liste"); }
    then?.();
  }, { once: true });
  dlg.showModal();
}
window.addEventListener("hashchange", () => openIncoming());

// ---------------------------------------------------------------- reklam alanları ve ekstralar
// Yalnızca ekstralar kilitlenir (haftalık menü, fiyat geçmişi); liste, arama, sepet, barkod ve içerik notları asla.
// Her ekstranın ilk kullanımı serbesttir. Kilit tarayıcıda durur; aşılabilir ama gizli bir veri korumadığı için yeterli.
async function extra(key, name, run) {
  const ads = window.UcuzSepetAds;
  if (!ads?.on || Date.now() < state.extraUntil) return run();
  if (!state.extraUsed.includes(key)) { state.extraUsed.push(key); save(); return run(); }
  const dlg = $("extraDlg"); if (dlg.open) return;
  $("extraTitle").textContent = name; dlg.returnValue = "";
  const pick = await new Promise((res) => { dlg.addEventListener("close", () => res(dlg.returnValue), { once: true }); dlg.showModal(); });
  if (pick !== "watch") return;
  const seen = await ads.rewarded();
  if (seen === false) return; // yarıda kapattı
  if (seen) { state.extraUntil = Date.now() + EXTRA_MS; save(); toast("Ekstralar 24 saat açık."); }
  run(); // reklam bulunamazsa (null) kullanıcı cezalandırılmaz, bu seferlik açılır
}
if (window.UcuzSepetAds?.on) {
  const near = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { near.unobserve(e.target); window.UcuzSepetAds.banner(e.target); } }), { rootMargin: "300px" });
  document.querySelectorAll(".ad").forEach((a) => { a.hidden = false; near.observe(a); }); // yer baştan ayrılır, sayfa zıplamaz
}

// ---------------------------------------------------------------- telefona yükleme (PWA, mağaza gerekmez)
{
  const ua = navigator.userAgent, installed = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); // yeni iPad kendini Mac diye tanıtır
  const android = /Android/.test(ua);
  const inApp = /Instagram|FBAN|FBAV|Line\/|; wv\)/.test(ua); // uygulama içi tarayıcılar yüklemeye izin vermez
  let ask = null; // Android/Chrome'un verdiği tek kullanımlık yükleme isteği
  const show = () => {
    $("install").hidden = installed() || state.noInstall || !state.profile || !(ios || android);
    $("btnInstall2").hidden = installed();
  };
  const SHARE = "M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2", ADD = "M4 4h16v16H4zM12 8v8M8 12h8", DOTS = "M12 5v.01M12 12v.01M12 19v.01", OK = "M5 12.5 10 17.5 19 7", WEB = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18";
  const help = () => {
    const name = ios ? "Safari" : "Chrome";
    const steps = inApp ? [[DOTS, "Bu ekranın menüsünü aç"], [WEB, `“${name} ile aç” ya da “Tarayıcıda aç” de`], [ADD, "Orada yeniden “Yükle”ye dokun"]]
      : ios ? [[SHARE, "Paylaş düğmesine dokun"], [ADD, "“Ana Ekrana Ekle”yi seç"], [OK, "“Ekle” de"]]
      : android ? [[DOTS, "Tarayıcının menüsünü aç"], [ADD, "“Ana ekrana ekle” ya da “Uygulamayı yükle”yi seç"], [OK, "“Yükle” de"]]
      : [[WEB, "Bu siteyi telefonunda aç"], [ADD, "Ana sayfadaki “Yükle”ye dokun"]];
    $("instSteps").replaceChildren(...steps.map(([ic, t]) => el("li", {}, svg(ic), el("span", {}, t))));
    // iPhone'da ana ekrandaki uygulamanın kaydı Safari'den ayrıdır
    $("instNote").textContent = inApp ? "" : ios ? "Paylaş düğmesini göremiyorsan önce ••• düğmesine dokun. Yüklenen uygulama boş listeyle başlar." : android ? "" : `Adres: ${location.host}${location.pathname}`;
    $("instDlg").showModal();
  };
  const go = async () => {
    if (!ask) return help();
    const a = ask; ask = null; // istek bir kez kullanılabilir
    try { await a.prompt(); await a.userChoice; } catch { help(); }
  };
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ask = e; show(); });
  window.addEventListener("appinstalled", () => { ask = null; $("install").hidden = true; toast("Yüklendi. Artık ana ekranından açabilirsin.", 4000); });
  $("btnInstall").addEventListener("click", go);
  $("btnInstall2").addEventListener("click", go);
  $("installX").addEventListener("click", () => { state.noInstall = true; save(); show(); });
  document.addEventListener("us:view", show);
}

// ---------------------------------------------------------------- init
$("today").textContent = new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "2-digit", month: "long" });
// Ana ekrana eklenebilir uygulama: service worker sadece güvenli bağlamda (HTTPS veya localhost) çalışır.
// Üst bar: sayfa kaydırılınca buzlu cam zemin (iOS büyük başlık davranışı)
{ const top = document.querySelector(".top"); const onScroll = () => top.classList.toggle("scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true }); onScroll(); }
$("recipeMore").addEventListener("click", () => { recipesAll = !recipesAll; renderRecipes(); if (!recipesAll) $("recipes").scrollIntoView({ block: "start", behavior: "smooth" }); });
if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => {});
loadResults();
renderPkgs(); renderRecipes(); renderList(); renderLocPill();
if (lastResults) { patchShelf(); renderResults(); }
$("swipeFan").replaceChildren(...["domates", "yumurta", "tavuk göğüs"].map((k) => el("i", {}, photo(ingKey(k), { w: 240, h: 320, fallback: "" }))));
setTab(state.tab);
renderMenuCard(); whenNear("cats", renderCategories); whenNear("deals", loadDeals); renderPantry(); renderSpend();
if (state.lat !== "" && !state.locName) reverseName();
openIncoming(() => { if (!state.profile) openOnb(); });
