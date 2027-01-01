# Geliştirme notları

## Yapı

| Yol | Görev |
|---|---|
| `app/main.py` | FastAPI: marketfiyati vekili, doğrulama, önbellek, hız sınırı, güvenlik başlıkları |
| `app/static/app.js` | Arayüz ve durum (localStorage) |
| `app/static/pick.js` | Hangi ürünlerin kıyaslanacağı (saf fonksiyonlar, node ile test edilir) |
| `app/static/add.js` | Konuşma ve metin ayrıştırma, liste bağlantısı, barkod çözme |
| `app/static/plan.js` | Market sayısına göre sepet planı, raf fiyatı düzeltmesi, 90 gün etiketi |
| `app/static/reyon.js` | Ürün adından reyon bulma ve listeyi gruplama |
| `app/static/saglik.js` | İçerik karşılaştırma: sıralama ve sade cümleler |
| `scripts/saglik_veri.py` | Open Food Facts dökümünden Türkiye ürünleri (haftalık, `saglik.yml`) |
| `app/static/direct.js` | Sunucusuz sürümde `/api/*` uçlarının tarayıcıdaki karşılığı |
| `app/static/sw.js` | Çevrimdışı açılış ve önbellek |
| `scripts/build_pages.py` | GitHub Pages için statik sürüm |

`app.js`, `style.css`, `pick.js` veya `direct.js` değişince `index.html` ve `sw.js` içindeki `?v=` ile `sw.js` içindeki `VER` birlikte artırılmalı. Sürümlü dosyalar doğrudan önbellekten okunur; artırılmazsa kullanıcı eski dosyayı görür. Sayfa da önce önbellekten açılır; yeni sürüm arkada iner, bir sonraki açılışta görünür.

## API uçları

| Uç | Upstream |
|---|---|
| `POST /api/nearest` | `POST /api/v2/nearest` |
| `POST /api/search` | `POST /api/v2/search` |
| `GET /api/categories` | `GET /api/v3/info/categories` |
| `POST /api/category` | `POST /api/v3/searchByCategories` |
| `POST /api/barcode` | `POST /api/v2/searchByIdentity` (`identityType: "barcode"`) |
| `POST /api/history` | `POST /api/v3/price-history` |
| `GET /api/geo/search`, `GET /api/geo/reverse` | `harita.marketfiyati.org.tr` AutoSuggestion / ReverseGeocode |
| `GET /healthz` | – |

HAR'da görülen, kullanılmayan uç: `POST /api/v2/searchSimilarProduct`. `/api/v2/search` ayrıca `order`, `market_names[]` ve `refined_volume_weight[]` filtrelerini alır.

## Ürün seçimi

`pick.js` sırasıyla şunları yapar. Bir adım hiç ürün bırakmazsa atlanır.

1. Adı aranan kelimeyle eşleşenleri tutar. "Sütlü" süt sayılmaz.
2. Bilinen kelimelerde beklenen kategoriyi, diğerlerinde ilk sonuçların baskın kategorisini kullanır.
3. Soslu, acılı, bitkisel, aromalı gibi ürünleri eler. Kullanıcı bu kelimeyi yazdıysa elemez.
4. En sık görülen birimde (kg, lt, adet) birim fiyata göre sıralar.
5. Tipik boyun 3 katından büyük ambalajları eler.

"Bölmeye değer mi" eşiği varsayımdır: fark ₺40'tan veya toplamın %5'inden azsa tek market önerilir.

## Kolay ekleme

- **Ses:** tarayıcının konuşma tanıması kullanılır. Chrome sesi kendi sunucusunda işler. Desteklemeyen tarayıcıda (ör. Firefox) düğme görünmez.
- **Barkod:** varsa tarayıcının `BarcodeDetector`'ı, yoksa yalnızca gerektiğinde inen `vendor/zxing.min.js` (ZXing, Apache-2.0). Görüntü cihazdan çıkmaz.
- **Liste bağlantısı:** liste adresin `#` kısmındadır, sunucuya gönderilmez. Alıcı onaylamadan eklenmez.

## Fiyat hesapları

- Market sınırı: önce en çok ürünü bulan, sonra aynı miktara göre en ucuz, eşitse en yakın şube(ler) seçilir.
- Raf fiyatı cihazda `ürün|şube` ile tutulur. 7 gün sonra ya da servis o fiyatı değiştirince düşer. Düzeltmeden sonra plan, yeniden hesaplanana kadar sabit kalır.
- Dönem etiketi: 90 gün ortalamasının %5 altı ucuz, %5 üstü pahalı. 14 günden az veride etiket yok.
- Rafta fiyat denetimi: adrese `?kontrol=1` ekle. Aynıysa ürünü işaretle, farklıysa fiyatı düzelt, sonra "Kontrol sonucunu gönder".

## Reklam

- Tek bağlantı noktası `app/static/ads.js`. `MODE` şu an `"off"`: alanlar görünmez, kilit yoktur. Önizleme: `?reklam=demo`.
- Alanlar: Keşfet'te paketlerin altı, listenin altı, sepetin en altı. Alışveriş ekranı ve pencerelerde reklam yok.
- Ekstralar: haftalık menü ve fiyat geçmişi. İlk kullanım serbest, sonra bir reklam ikisini 24 saat açar. Reklam yoksa kilit de uygulanmaz.
- Bağlarken: `liveAds` doldurulur, reklam ağının adresleri CSP'ye eklenir (`scripts/build_pages.py` ve `app/main.py`), çerez onayı ve gizlilik metni eklenir.
- GitHub Pages ticari siteler için barındırma olarak sunulmuyor; reklam açılmadan önce kendi alan adımıza ve barındırmaya geçilmeli.
- marketfiyati.org.tr verisinin ticari kullanım koşulu doğrulanamadı; reklam açılmadan önce TÜBİTAK'tan yazılı bilgi alınmalı.

## İçerik notları

- Kaynak Open Food Facts'in toplu dökümüdür, API'ye istek atılmaz. `app/static/data/saglik.json` ODbL 1.0 lisanslıdır.
- Listeye yalnızca Türkiye barkodlu, Nutri-Score notu olan, Türkçe adlı kayıtlar girer. Kalorisi türüne göre olanaksız kayıtlar (porsiyon değeri girilmiş) elenir.
- Fiyat ürün adıyla değil barkodla aranır. Adla eşleştirme denendi: 272 üründen 29'u tuttu ve yanlışlar vardı.
- "Az / orta / çok" sınırları İngiltere'nin gıda etiketi trafik ışığı değerleridir.
- Alerjen bilgisi bilerek gösterilmez: gönüllü verisinde eksik olması tehlikeli olur.

## Yayınlama

**GitHub Pages:** `main`'e her push'ta `.github/workflows/pages.yml` yayınlar. Yerelde denemek için:

```bash
python scripts/build_pages.py dist && python -m http.server 8080 -d dist
```

Bu sürümde istekler tarayıcıdan doğrudan marketfiyati API'sine gider. Sunucu tarafı hız sınırı ve ortak önbellek yoktur. API başka sitelerden gelen istekleri (CORS) kapatırsa sunuculu kuruluma geçmek gerekir.

**Render:** *New → Blueprint* ile repoyu seç, `render.yaml` servisi kurar.

**Docker:**

```bash
docker build -t ucuzsepet .
docker run -d -p 8000:8000 --restart unless-stopped ucuzsepet
```

Önüne HTTPS veren bir ters vekil koy ve `FORWARDED_ALLOW_IPS` değerini onun IP'sine ayarla. Aksi halde hız sınırı herkesi tek IP görür ya da sahte `X-Forwarded-For` ile atlatılabilir.

## Telefondan yerel kullanım

`baslat-telefon.bat` penceresinde yazan `http://192.168.x.x:8000` adresini telefonda aç. Güvenlik duvarı sorarsa **Özel ağlar** için izin ver. Bu modda ağdaki herkes erişebilir, yalnızca ev ağında kullan. HTTP üzerinden otomatik konum ve çevrimdışı önbellek çalışmaz; konumu adres arayarak seç.

## Güvenlik

- Upstream yolları sabit beyaz listededir, kullanıcı girdisi yola karışmaz, yönlendirme izlenmez.
- Girdiler doğrulanır: koordinat Türkiye içinde, mesafe 1–10 km, kelime 2–60 karakter, şube kimliği düzenli ifadeye uygun.
- Sunuculu sürümde IP başına dakikada 60 istek, upstream'e en fazla 4 eşzamanlı istek, 10 dakikalık önbellek.
- CSP, nosniff ve frame-deny başlıkları. API belgeleri kapalı, upstream hata ayrıntısı yalnızca logda.
- API verisi `textContent` ile basılır. Ürün görselleri yalnızca `cdn.marketfiyati.org.tr` adresinden yüklenir.

## Ortam değişkenleri

`MF_UPSTREAM`, `MF_GEO_UPSTREAM`, `MF_TIMEOUT`, `MF_CACHE_TTL`, `RATE_LIMIT_PER_MIN`, `MF_MAX_CONCURRENCY`, `FORWARDED_ALLOW_IPS`
