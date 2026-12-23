# UcuzSepet

Alışveriş listesindeki her ürün için yakındaki en ucuz marketi bulur. Veriler [marketfiyati.org.tr](https://marketfiyati.org.tr) API'sinden alınır.

## Kurulum

```bash
git clone https://github.com/berkcicekk/ucuzsepet
cd ucuzsepet
```

Windows'ta `baslat.bat` (sadece bu bilgisayar) veya `baslat-telefon.bat` (aynı Wi‑Fi'daki telefonlar) dosyasına çift tıkla. Güncellemek için: `git pull`.

## Çalıştırma (elle)

```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
# http://127.0.0.1:8000
```

Testler (upstream'e istek atmaz, HAR'dan alınmış örnek cevaplarla çalışır; mobil uçtan uca testler Playwright ile):

```bash
pip install -r requirements-dev.txt
python -m playwright install chromium
pytest -q
```

Her push'ta GitHub Actions aynı testleri çalıştırır.

## Telefonda kullanma

- **Bilgisayarda:** `baslat.bat` (sadece bu bilgisayar, `http://127.0.0.1:8000`).
- **Telefondan (aynı Wi‑Fi):** `baslat-telefon.bat` çalıştır; pencerede yazan `http://192.168.x.x:8000` adresini telefonda aç. Windows güvenlik duvarı sorarsa **Özel ağlar** için izin ver. Bu modda ağdaki herkes erişebilir, sadece ev ağında kullan.
  - HTTP üzerinden telefonda otomatik konum çalışmaz; konum panelinde **adres ara** (ör. "Kozlu Zonguldak") ile seç.
- **Ana ekrana ekle:** Safari → Paylaş → Ana Ekrana Ekle (Android Chrome → Ana ekrana ekle). Uygulama tam ekran açılır. Çevrimdışı önbellek (service worker) sadece HTTPS veya localhost'ta devreye girer.

## İnternete yayınlama

**Web sürümü (GitHub Pages, sunucusuz):** https://berkcicekk.github.io/ucuzsepet/

`main`'e her push'ta `.github/workflows/pages.yml` çalışır, `scripts/build_pages.py` ile statik sürümü üretip yayınlar. Bu sürümde istekler tarayıcıdan doğrudan marketfiyati API'sine gider (`app/static/direct.js`). `app/main.py`'deki doğrulama, şube filtresi ve önbellek mantığının aynısı burada tarayıcıda çalışır; CSP bir `<meta>` etiketiyle uygulanır. Yerelde denemek için:

```bash
python scripts/build_pages.py dist && python -m http.server 8080 -d dist
```

Not: Sunucusuz sürümde sunucu tarafı rate limit ve ortak önbellek yoktur. Önbellek her kullanıcının kendi tarayıcısındadır, upstream'e aynı anda en fazla 4 istek gider. marketfiyati API'si CORS'u kapatırsa aşağıdaki sunuculu kuruluma geçilir.

**Render (Docker):** Render hesabında *New → Blueprint* ile bu repoyu seç; `render.yaml` servisi kurar. Adres `https://ucuzsepet-xxxx.onrender.com` olur. Ücretsiz planda servis bir süre kullanılmayınca uyur, ilk açılış yavaş olabilir.

**Kendi sunucun:**

```bash
docker build -t ucuzsepet .
docker run -d -p 8000:8000 --restart unless-stopped ucuzsepet
```

Önüne HTTPS veren bir reverse proxy koy (Caddy/Nginx) ve `FORWARDED_ALLOW_IPS` değerini proxy'nin IP'sine ayarla; aksi halde rate limit herkesi tek IP görür ya da sahte `X-Forwarded-For` ile atlatılabilir. Sağlık kontrolü: `GET /healthz`.

## Akış

1. `POST /api/nearest` → upstream `POST /api/v2/nearest` `{latitude, longitude, distance}`: yarıçaptaki şubeler (`bim-P976`, `sok-6063` …).
2. Adres: `GET /api/geo/search?q=` → `harita.marketfiyati.org.tr/Service/api/v1/AutoSuggestion/Search?words=`, `GET /api/geo/reverse` → `ReverseGeocode?Lat=&Lon=`.
2. Kategoriler: `GET /api/categories` → `GET /api/v3/info/categories`; `POST /api/category` → `POST /api/v3/searchByCategories` (`menu_category` / `main_category`, sadece ağaçtaki isimler kabul edilir).
2. Fiyat geçmişi: `POST /api/history` → upstream `POST /api/v3/price-history` `{uniqueId, depots[], latitude, longitude, distance}`.
3. Listedeki her kalem için `POST /api/search` → upstream `POST /api/v2/search` `{keywords, pages, size, latitude, longitude, distance, depots[]}`.
3. Frontend her kalemde şunu yapar:
   - API'nin alaka sırasındaki ilk 10 ürünü alır, ilk 5 sonuçta en sık geçen `main_category` dışındakileri eler.
   - Kalan ürünlerden en sık görülen birimi (kg / lt / adet) seçer ve o birimdeki en düşük `unitPriceValue` değerine sahip ürünü otomatik seçer. Seçimi dropdown'dan değiştirebilirsin.
4. Özet ekranında iki hesap var: "her ürünü en ucuz şubesinden al" toplamı ve "tek zincirden alırsan" tahmini.

## Özellikler

- **3 sekme:** Keşfet (tarifler, paketler) · Liste · Sepet (sonuç). Arama bitince Sepet'e geçer; son sonuç saklanır (1 hafta), uygulama kapanıp açılınca markette yeniden arama gerekmez.
- **Adres arama:** konumu mahalle/ilçe yazarak seç (marketfiyati'nin harita servisi); GPS ile seçince mahalle/ilçe adı otomatik bulunur.
- **Ürün seçimini hatırlama:** bir kalem için başka ürün seçersen (ör. belirli bir süt) sonraki aramalarda o ürün kullanılır.
- **29 tarif** (8 kahvaltı, 21 akşam), filtre: kahvaltı / akşam / protein / ekonomik / 20 dk altı.
- **Kiler (evdekiler):** evde olan malzemeler tarif, menü ve paketlerde listeye girmez; alınanlar tek dokunuşla kilere taşınır.
- **Harcama geçmişi:** hesaplanan sepetler cihazda tutulur; son 6 ay grafiği ve tahmini tasarruf.
- **Koyu tema:** telefon koyu moddaysa otomatik.
- **Haftalık menü planlayıcı:** 3/5/7 gün, akşam veya kahvaltı+akşam; profile uygun ve ortak malzemeli tarifleri seçer (israf azalır), ↻ ile tek tarifi değiştir, tek dokunuşla malzemeleri listeye ekle.
- **Yakındaki fırsatlar:** gıda kategorilerinde indirimsiz fiyatı bilinen ürünler, indirim oranına göre.
- **Kategoriler:** marketfiyati kategori ağacıyla gez, ürünü doğrudan listeye ekle (o ürün hatırlanır).
- **Bölmek değer mi?** Tüm listeyi tek şubeden almak ile bölmek arasındaki fark ₺40 / %5'in altındaysa "tek markete git" önerir.
- **Rota:** şubeleri yakından uzağa sıralar, Google Haritalar'da yürüyüş rotası açar.
- **Ekleme önerileri**, silme/temizlemede **Geri al**, Sepet'te market market **işaretleyerek alışveriş** (Liste ile senkron).

- **Profil (giriş):** kişi sayısı, haftalık/günlük, öncelik, isteğe bağlı bütçe → paket ve tarif önerileri, miktar ölçekleme.
- **Hazır paketler** ve kendi kaydettiğin paketler.
- **Tarifler (Jow/Mealime fikri):** 12 basit tarif; porsiyon seç → malzemeler listeye eklenir, ortak malzemeler birleşir; tarif çıkarılınca eklediği miktarlar geri düşülür. Sonuçta tarif başı ve porsiyon başı tahmini maliyet.
- **Marketlerim (ShopIt fikri):** sadece seçili zincirlerde ara (backend de cevabı istenen şubelere süzer).
- **Bütçe çubuğu**, **listeyi paylaş** (Web Share / panoya kopyala).
- **Aldım işareti:** mağazada ürüne dokununca üstü çizilir.
- **Fiyat geçmişi (PosoKanei/Grocerize fikri):** 90 günlük grafik + "90 günün en düşüğü / ortalamanın üstünde" etiketi.
- **Kasada daha az ödeten paket** önerisi (Grocery Go fikri).

## HAR'da görülen ama kullanılmayan endpoint'ler

| Endpoint | Body | İşlevi |
|---|---|---|
| `POST /api/v2/searchByIdentity` | `{identity, identityType:"id", ...}` | ürün detayı |
| `POST /api/v2/searchSimilarProduct` | `{id, keywords, ...}` | benzer ürünler |
| `GET /api/v3/info/categories` | – | kategori ağacı |
| `POST /api/v3/searchByCategories` | `{menu_category[] \| main_category[], ...}` | kategoriye göre listeleme |

`/api/v2/search` için ek filtreler: `order:{name:"lowest_price", type:"asc"\|"desc"}`, `market_names[]`, `refined_volume_weight[]`.

## Güvenlik

- Upstream'e yalnızca sabit iki path gider. Path kullanıcıdan gelmez (SSRF yok) ve redirect takip edilmez.
- Pydantic ile doğrulanan girdiler: koordinat Türkiye sınırları içinde olmalı, mesafe 1–10 km arası, keyword 2–60 karakter, depot id regex'e uymalı.
- IP başına dakikada 60 istek limiti var. Upstream'e en fazla 4 eşzamanlı istek gider. 10 dakikalık TTL cache var.
- CSP, nosniff ve frame-deny header'ları ekli. API docs kapalı. Upstream hata detayları sadece logda tutulur, kullanıcıya gösterilmez.
- Frontend'de API verisi `textContent` ile basılır (XSS yok). Görsel URL'leri `cdn.marketfiyati.org.tr` ile sınırlı.

## Ortam değişkenleri

`MF_UPSTREAM`, `MF_GEO_UPSTREAM`, `MF_TIMEOUT`, `MF_CACHE_TTL`, `RATE_LIMIT_PER_MIN`, `MF_MAX_CONCURRENCY`
