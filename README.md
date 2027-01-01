<p align="center">
  <a href="https://berkcicekk.github.io/ucuzsepet/"><img src="docs/img/tanitim.webp" alt="ucuzsepet: alışveriş listeni yap, yakınındaki en ucuz marketi bul" width="100%"></a>
</p>

<h3 align="center"><a href="https://berkcicekk.github.io/ucuzsepet/">Hemen dene → berkcicekk.github.io/ucuzsepet</a></h3>

<p align="center">
  <a href="https://github.com/berkcicekk/ucuzsepet/actions/workflows/ci.yml"><img src="https://github.com/berkcicekk/ucuzsepet/actions/workflows/ci.yml/badge.svg" alt="CI durumu"></a>
</p>

5 Aralık 2026'da 1 kilo kuru soğan Migros'ta 24,95 ₺, CarrefourSA'da 41,95 ₺ idi. **ucuzsepet** listendeki her ürünü yakınındaki BİM, A101, ŞOK, Migros, CarrefourSA, Tarım Kredi ve Hakmar şubelerinde arar, neyi nereden alırsan en az ödeyeceğini söyler.

Kurulum ve üyelik yok. Telefonda "Yükle"ye dokunursan ana ekranına iner, uygulama gibi açılır. Mağaza gerekmez.

## Nasıl çalışır?

<img src="docs/img/nasil-calisir.webp" alt="Üç adım: listeni yap, en ucuzu bul, nedenini gör" width="100%">

## Neler var?

| | |
|---|---|
| **Sesle ekle** | "İki süt, bir ekmek" de, listene yazılsın. |
| **Barkod okut** | Raftaki ürünü okut, yakındaki marketlerdeki fiyatını gör. |
| **Listeyi gönder** | Bağlantıyı WhatsApp'tan yolla, karşındaki tek dokunuşla alsın. |
| **Kaydırarak liste** | Ürün kartını sağa kaydır, listene girsin. Sola kaydır, geç. |
| **Doğru ürünü seçer** | Krema ararken bitkisel krema, tavuk ararken soslu tavuk getirmez. Paket boyu farklıysa kilo ve litre fiyatına bakar. |
| **Hangisi daha iyi?** | Bisküviden yoğurda 16 türde ürünleri içeriğine göre A'dan E'ye sıralar, nedenini tek cümleyle söyler. |
| **Alışveriş ekranı** | Rafta kocaman yazılı, ekranı kapanmayan liste. |
| **Her zamankiler** | Sık aldıkların tek dokunuşla listende. Fiyatı değişeni de söyler. |
| **Reyon reyon liste** | Ürünler sebze, et, süt, bakliyat gibi bölümlere kendiliğinden ayrılır. Her ürünün en ucuz ve en pahalı fiyatı yan yana durur. |
| **Kaç markete gidersin?** | Tek market, en fazla iki ya da fark etmez. Sepet buna göre kurulur, ne kadar fazla ödeyeceğin yazar. Yürüyüş rotasını da çıkarır. |
| **Şimdi alınır mı?** | Fiyatı son 90 günle kıyaslar: ucuz dönem, normal ya da pahalı dönem. |
| **Rafta farklıysa** | Gördüğün fiyatı yaz, toplam hemen düzelsin. |
| **29 tarif, haftalık menü** | Tarifi seç, malzemesi kişi sayısına göre listene eklensin. |
| **Evdekiler** | Evde olanı işaretle, bir daha listeye girmesin. |
| **Fırsatlar ve fiyat geçmişi** | Yakınındaki indirimler ve ürünlerin 90 günlük fiyatı. |
| **Harcama geçmişi** | Son 6 ayın sepetleri. Kayıtlar yalnızca senin cihazında durur. |

<img src="docs/img/masaustu.webp" alt="Masaüstü görünümü ve telefonda koyu tema" width="100%">

## Bilgisayarında çalıştır

```bash
git clone https://github.com/berkcicekk/ucuzsepet
cd ucuzsepet
```

**Windows:** `baslat.bat` dosyasına çift tıkla. Aynı Wi-Fi'daki telefondan açmak için `baslat-telefon.bat`.

**Mac / Linux:**

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```

Sonra `http://127.0.0.1:8000` adresini aç.

## Geliştiriciler için

FastAPI ve çerçevesiz JavaScript. Yayındaki sürüm sunucusuzdur, GitHub Pages'te çalışır. Testler gerçek API'ye istek atmaz:

```bash
pip install -r requirements-dev.txt
python -m playwright install chromium
pytest -q
```

Mimari, API uçları, seçim kuralları, güvenlik ve yayınlama: **[docs/GELISTIRME.md](docs/GELISTIRME.md)**

---

Fiyatlar [marketfiyati.org.tr](https://marketfiyati.org.tr) verisidir ve kasadakinden farklı olabilir. Bu proje bağımsızdır, marketlerle veya marketfiyati.org.tr ile resmî bir bağı yoktur. Ekran görüntülerindeki fiyatlar 5 Aralık 2026 tarihli örneklerdir, şube adları temsilîdir. İçerik notları [Open Food Facts](https://world.openfoodfacts.org) verisidir (ODbL), gönüllüler girer, tıbbi tavsiye değildir. Yemek fotoğrafları [Unsplash](https://unsplash.com), yazı tipi [Inter](https://rsms.me/inter/) (OFL).
