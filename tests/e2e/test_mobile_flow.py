"""Telefon boyutunda uçtan uca akış: giriş, tarif, konum, arama, sepet, menü, kategori, fırsatlar.
Gerçek API'ye gitmez; sahte upstream (mock_upstream.py) ve uygulama ayrı süreçlerde başlatılır."""
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest

pw = pytest.importorskip("playwright.sync_api")
expect = pw.expect  # otomatik bekleyen kontroller (CSP eval'e izin vermediği için wait_for_function kullanılmaz)
ROOT = Path(__file__).resolve().parents[2]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait(url, timeout=20):
    import urllib.request
    end = time.time() + timeout
    while time.time() < end:
        try:
            urllib.request.urlopen(url, timeout=1)
            return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError(f"{url} açılmadı")


@pytest.fixture(scope="module")
def base_url():
    up, ap = free_port(), free_port()
    env = {**os.environ, "MF_UPSTREAM": f"http://127.0.0.1:{up}", "MF_GEO_UPSTREAM": f"http://127.0.0.1:{up}", "RATE_LIMIT_PER_MIN": "1000"}
    procs = [
        subprocess.Popen([sys.executable, "-m", "uvicorn", "tests.e2e.mock_upstream:app", "--port", str(up), "--log-level", "warning"], cwd=ROOT, env=env),
        subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(ap), "--log-level", "warning"], cwd=ROOT, env=env),
    ]
    try:
        wait(f"http://127.0.0.1:{ap}/healthz")
        yield f"http://127.0.0.1:{ap}"
    finally:
        for p in procs:
            p.terminate()
            p.wait(timeout=10)


@pytest.fixture()
def page(base_url):
    with pw.sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        # Dış görseller testte gereksiz; engelle ki ağ yokken de deterministik çalışsın.
        ctx.route("**/images.unsplash.com/**", lambda r: r.abort())
        ctx.route("**/cdn.marketfiyati.org.tr/**", lambda r: r.abort())
        pg = ctx.new_page()
        pg.errors = []
        pg.on("pageerror", lambda e: pg.errors.append(str(e)))
        pg.goto(base_url)
        yield pg
        b.close()


def more(pg):
    """Keşfet'teki "Daha fazla" bölümünü açar (açıksa dokunmaz)."""
    if pg.locator("#more").is_hidden():
        pg.click("#btnMore")


def onboard(pg, people="2", goal="Protein"):
    pg.wait_for_selector("#onbDlg[open]")
    pg.click("#onbNext")
    pg.click(f'.people button:has-text("{people}")'); pg.click("#onbNext")
    pg.click('.choice-btn:has-text("Haftalık")'); pg.click("#onbNext")
    pg.click(f'.choice-btn:has-text("{goal}")'); pg.click("#onbNext")
    expect(pg.locator("#btnProfile")).to_contain_text(f"{people} kişi")  # profil kaydedildi


def set_location(pg):
    pg.click("#btnLoc"); pg.fill("#addrQ", "İncivez")
    pg.wait_for_selector(".addr-res button"); pg.click(".addr-res button")
    pg.click("#locDlg .cta")


def test_full_flow(page):
    pg = page
    onboard(pg)

    # Tarif -> liste
    pg.click('#recipes .rcard:has-text("Tavuk sote")'); pg.click("#rcAdd")
    pg.click(".toast-act")  # "Listeyi gör"
    expect(pg.locator('[data-tab="liste"]')).to_be_visible()
    expect(pg.locator("#list li")).to_have_count(4)

    # Silme + geri al
    pg.locator("#list li .del-1").first.click(); expect(pg.locator("#list li")).to_have_count(3)
    pg.click(".toast-act"); expect(pg.locator("#list li")).to_have_count(4)

    set_location(pg)
    expect(pg.locator("#btnLoc")).to_contain_text("İncivez")

    pg.click("#btnFind")
    pg.wait_for_selector('[data-tab="sepet"] .hero', timeout=20000)
    assert "₺" in pg.inner_text(".hero .big")
    assert pg.locator(".route").count() == 1

    # Markette işaretleme Liste ile senkron
    pg.locator(".checklist li button").first.click()
    expect(pg.locator(".checklist li.done")).to_have_count(1)

    # Harcama geçmişi kaydı + tasarruf
    expect(pg.locator("#spendWrap")).to_be_visible()
    expect(pg.locator(".sp-col.cur .sp-v")).not_to_have_text("")
    # Yeniden hesaplama aynı alışveriş sayılır (yeni kayıt açmaz)
    pg.click("#btnRecalc")
    expect(pg.locator(".sp-list summary")).to_have_text("Son sepetler (1)")

    # Yeniden yüklenince sonuç korunur
    pg.reload(); pg.wait_for_selector('[data-tab="sepet"] .hero')
    assert pg.errors == []


def test_menu_categories_deals(page):
    pg = page
    onboard(pg, people="1", goal="Ucuz")
    set_location(pg)

    more(pg); pg.locator("#deals").scroll_into_view_if_needed()  # bölüm ekrana yaklaşınca yüklenir
    pg.wait_for_selector(".deal-card", timeout=15000)
    assert pg.locator(".deal-card .pct").count() > 0
    # Kategori filtresi
    pg.click('#dealChips button:has-text("Meyve-sebze")')
    expect(pg.locator('#dealChips button.on')).to_have_text("Meyve-sebze")
    expect(pg.locator(".deal-card").first).to_be_visible()
    # Listedeki ürün indirimdeyse öne çıkar
    pg.locator(".deal-card .add-btn").first.click()
    pg.click('#dealChips button:has-text("Tümü")')
    expect(pg.locator(".deal-card.mine").first).to_be_visible()
    expect(pg.locator("#dealNote")).to_contain_text("listende")

    pg.click('.cat:has-text("Meyve ve Sebze")')
    pg.wait_for_selector("#catList .prow", timeout=15000)
    pg.locator("#catList .add-btn").first.click()
    pg.click("#catDlg .x-btn")

    more(pg); pg.click("#btnMenu"); pg.wait_for_selector("#menuDlg[open]")
    pg.click('#menuDays button:has-text("5 gün")')
    expect(pg.locator(".mrow")).to_have_count(5)
    pg.click('#menuMeals button:has-text("Kahvaltı")')
    expect(pg.locator(".mrow")).to_have_count(10)
    pg.click("#menuAdd")
    expect(pg.locator("#plan .chip").nth(2)).to_be_attached()  # en az 3 farklı tarif planlandı
    assert pg.errors == []


def test_pantry_skips_owned(page):
    pg = page
    onboard(pg, people="1", goal="Dengeli")
    pg.click('.tabbar button[data-go="liste"]')
    pg.click("#btnPantry"); pg.fill("#pantryIn", "pirinç"); pg.press("#pantryIn", "Enter")
    pg.click('#pantryStaples button:has-text("tereyağı")')
    expect(pg.locator("#pantryList .chip")).to_have_count(2)
    pg.click("#pantryDlg .x-btn")
    expect(pg.locator("#pantryCount")).to_have_text("Evdekiler (2)")

    pg.click('.tabbar button[data-go="kesfet"]')
    pg.click('#recipes .rcard:has-text("Tavuklu pilav")')
    expect(pg.locator("#rcIngs .home-tag")).to_have_count(2)  # pirinç + tereyağı evde
    pg.click("#rcAdd")
    expect(pg.locator("#toast")).to_contain_text("2 malzeme evde var")
    pg.click(".toast-act")
    expect(pg.locator("#list li")).to_have_count(1)  # sadece tavuk göğüs
    # Aldıklarını kilere taşı
    pg.locator("#list li .nm").first.click()
    pg.click("#btnToPantry")
    expect(pg.locator("#list li")).to_have_count(0)
    expect(pg.locator("#pantryCount")).to_have_text("Evdekiler (3)")
    assert pg.errors == []


def test_recipe_filters(page):
    pg = page
    onboard(pg, people="1", goal="Dengeli")
    expect(pg.locator("#recipeCount")).to_have_text("29 tarif")
    pg.click('#recipeChips button:has-text("Kahvaltı")')
    expect(pg.locator("#recipes .rcard")).to_have_count(8)
    pg.click('#recipeChips button:has-text("20 dk altı")')
    for t in pg.locator("#recipes .rc-meta span:first-child").all_inner_texts():
        assert int(t.split()[0]) <= 20
    pg.click('#recipeChips button:has-text("Tümü")')
    expect(pg.locator("#recipes .rcard")).to_have_count(29)
    assert pg.errors == []


def test_desktop_layout(base_url):
    """Geniş ekranda kenar çubuğu + ızgara düzeni; mobil öğeler üst üste binmez."""
    with pw.sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        ctx.route("**/images.unsplash.com/**", lambda r: r.abort())
        ctx.route("**/cdn.marketfiyati.org.tr/**", lambda r: r.abort())
        pg = ctx.new_page()
        pg.goto(base_url)
        onboard(pg)
        nav = pg.locator(".tabbar").bounding_box()
        assert nav["x"] < 40 and nav["height"] > nav["width"] / 2  # solda, dikey
        main = pg.locator("main").bounding_box()
        assert main["x"] >= 260  # içerik kenar çubuğunun sağında
        # Tarif ızgarası: ilk 8 görünür, "Tümünü gör" açınca hepsi
        expect(pg.locator("#recipes .rcard:visible")).to_have_count(8)
        pg.click("#recipeMore")
        assert pg.locator("#recipes .rcard:visible").count() > 8
        # Tarif penceresi ortada açılır
        pg.locator("#recipes .rcard").first.click()
        box = pg.locator("#recipeDlg").bounding_box()
        assert box["y"] > 10 and box["y"] + box["height"] < 900
        b.close()


def _drag(pg, dx):
    box = pg.locator("#swStack .sw-card").last.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    pg.mouse.move(x, y); pg.mouse.down()
    for k in range(1, 9):
        pg.mouse.move(x + dx * k / 8, y + 6 * k / 8)
    pg.mouse.up()


def test_swipe_builds_list(page):
    """Kaydırarak seçim: sağa sürükle = ekle, sola = geç, geri al, klavye, hepsini ekle."""
    pg = page
    onboard(pg)
    more(pg); pg.click(".pkg >> nth=0")                      # paket kaydırmalı seçimi açar
    expect(pg.locator("#swipeDlg")).to_be_visible()
    first = pg.inner_text("#swStack .sw-card >> nth=-1 >> h4")
    _drag(pg, 220)                                  # sağa: ekle
    expect(pg.locator("#swProg")).to_contain_text("2 /")
    _drag(pg, -220)                                 # sola: geç
    expect(pg.locator("#swProg")).to_contain_text("3 /")
    pg.click("#swUndo")                             # geçmeyi geri al
    expect(pg.locator("#swProg")).to_contain_text("2 /")
    pg.keyboard.press("ArrowRight")                 # klavye: ekle
    expect(pg.locator("#swProg")).to_contain_text("3 /")
    pg.click("#swNo")                               # buton: geç
    expect(pg.locator("#swProg")).to_contain_text("4 /")
    pg.click("#swAll")                              # kalanların hepsi
    expect(pg.locator("#swDone")).to_be_visible()
    added = pg.inner_text("#swDoneT")
    n = int(added.split()[0])
    pg.click("#swGo")
    expect(pg.locator('[data-tab="liste"]')).to_be_visible()
    assert pg.locator("#list li").count() == n
    assert pg.locator(f'#list li .nm:text-is("{first.lower()}")').count() + pg.locator("#list li", has_text=first.lower()).count() >= 1
    # Kısa sürükleme karar sayılmaz, kart yerine döner
    pg.click('[data-go="kesfet"]'); more(pg); pg.click("#btnSwipe")
    expect(pg.locator("#swProg")).to_contain_text("1 /")
    _drag(pg, 40)
    pg.wait_for_timeout(400)
    expect(pg.locator("#swProg")).to_contain_text("1 /")


def test_dock_and_hello(page):
    """Alt menüde boş listede arama butonu yok; ürün eklenince gelir. Sekme değişince sayfa görünür kalır."""
    pg = page
    onboard(pg)
    expect(pg.locator("#hello h1")).to_be_visible()
    expect(pg.locator("#btnFind")).to_be_hidden()
    pg.click('#recipes .rcard:has-text("Tavuk sote")'); pg.click("#rcAdd")
    expect(pg.locator("#btnFind")).to_be_visible()
    for tab in ("liste", "sepet", "kesfet"):
        pg.click(f'.tabbar button[data-go="{tab}"]')
        expect(pg.locator(f'main [data-tab="{tab}"]')).to_be_visible()
    assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth")  # yatay taşma yok
    more(pg); pg.click("#btnPantry2"); expect(pg.locator("#pantryDlg")).to_be_visible()
    assert pg.errors == []


def test_reset_and_logo_home(page):
    """Listeyi sıfırla: liste ve hesap gider, geri alınabilir. Logo ana sayfaya döner."""
    pg = page
    onboard(pg)
    pg.click('#recipes .rcard:has-text("Tavuk sote")'); pg.click("#rcAdd")
    set_location(pg); pg.click("#btnFind"); pg.wait_for_selector('[data-tab="sepet"] .hero', timeout=20000)
    pg.click('.tabbar button[data-go="liste"]'); pg.click("#btnClear")
    expect(pg.locator("#list li")).to_have_count(0)
    expect(pg.locator("#btnClear")).to_be_hidden()
    pg.click(".toast-act")
    expect(pg.locator("#list li")).to_have_count(4)
    pg.click('.tabbar button[data-go="sepet"]'); expect(pg.locator(".hero .big")).to_be_visible()
    pg.click('.tabbar button[data-go="liste"]'); pg.click("#btnClear")
    pg.reload()
    expect(pg.locator("#list li")).to_have_count(0)
    pg.click('.tabbar button[data-go="sepet"]'); expect(pg.locator("#sepetEmpty")).to_be_visible()
    pg.click("#btnHome")
    expect(pg.locator("#hello")).to_be_visible()
    assert pg.errors == []


@pytest.mark.parametrize("scheme", ["light", "dark"])
def test_onboarding_selection_visible(base_url, scheme):
    """Seçilen kutu her iki temada da diğerlerinden farklı zeminde ve ✓ ile görünür."""
    with pw.sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_context(viewport={"width": 390, "height": 844}, color_scheme=scheme).new_page()
        pg.goto(base_url); pg.click("#onbNext")
        pg.click('.people button:has-text("3")')
        bg = "e => getComputedStyle(e).backgroundColor"
        on = pg.locator(".people button.on"); expect(on).to_have_count(1); expect(on).to_have_attribute("aria-pressed", "true")
        expect(on).to_have_css("background-color", "rgb(200, 245, 66)")
        assert pg.locator(".people button:not(.on)").first.evaluate(bg) != "rgb(200, 245, 66)"
        assert "✓" in on.evaluate("e => getComputedStyle(e, '::after').content")
        b.close()


def test_first_run_guide_and_how(page):
    """İlk giriş: rehber adım adım ilerler, konum seçilince arama sürer, fiyat tablosu açılır; sonra rehber kapanır."""
    pg = page
    onboard(pg)
    expect(pg.locator("#guide .g-step.now")).to_contain_text("Listeni yap")
    pg.click('#recipes .rcard:has-text("Tavuk sote")'); pg.click("#rcAdd")
    expect(pg.locator("#guide .g-step.now")).to_contain_text("Konumunu seç")
    pg.click("#guide .g-step >> nth=2")                 # konumsuz "En ucuzu bul" -> konum penceresi
    expect(pg.locator("#locDlg")).to_be_visible()
    pg.fill("#addrQ", "İncivez"); pg.click(".addr-res button >> nth=0"); pg.click("#locDlg .cta")
    pg.wait_for_selector('[data-tab="sepet"] .hero', timeout=20000)   # arama kendiliğinden sürdü
    pg.click(".how-btn")
    expect(pg.locator("#howDlg .pt tbody tr")).to_have_count(4)
    expect(pg.locator("#howDlg .pt td.win")).to_have_count(4)          # her satırda tek seçim
    money = lambda t: float(t.replace("≈", "").replace("₺", "").replace(".", "").replace(",", ".").strip())
    vals = [money(x) for x in pg.locator("#howDlg .bars b").all_inner_texts()]
    assert vals[0] == min(vals)                                        # bizim sepet en ucuz
    pg.click("#howDlg .x-btn"); pg.click('.tabbar button[data-go="kesfet"]')
    expect(pg.locator("#guide")).to_be_hidden()
    pg.click("#btnHelp"); expect(pg.locator("#guide")).to_be_visible()
    assert pg.errors == []


def test_startup_is_light_and_second_visit_cached(page, base_url):
    """Açılışta ağır fırsat sorguları atılmaz; ikinci açılışta uygulama dosyaları ağdan istenmez, ağ yokken de açılır."""
    pg = page
    onboard(pg); set_location(pg)
    pg.evaluate("navigator.serviceWorker.ready.then(() => 1)")
    reqs = []
    pg.on("request", lambda r: reqs.append(r.url))
    pg.reload(); expect(pg.locator("#hello")).to_be_visible(); pg.wait_for_timeout(800)
    assert not [u for u in reqs if "/api/category" in u or "/api/categories" in u]
    pg.context.set_offline(True)
    pg.reload(); expect(pg.locator("#hello")).to_be_visible(timeout=5000)
    pg.context.set_offline(False)


def _quiet_onboard(pg, url):
    pg.goto(url); onboard(pg); set_location(pg); pg.click('.tabbar button[data-go="liste"]')


def test_scan_barcode_with_camera(base_url):
    """Sahte kamera gerçek bir EAN-13 görüntüsü verir; ürün bulunur, fiyatlar listelenir, kamera kapanır."""
    video = ROOT / "tests" / "fixtures" / "barkod.mjpeg"
    with pw.sync_playwright() as p:
        b = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={video}"])
        ctx = b.new_context(viewport={"width": 390, "height": 844}, permissions=["camera"])
        pg = ctx.new_page(); errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        _quiet_onboard(pg, base_url)
        pg.click("#btnScan")
        expect(pg.locator("#scanRes .scan-l li.win")).to_be_visible(timeout=15000)
        expect(pg.locator("#scanCam")).to_be_hidden()
        assert pg.evaluate("document.getElementById('scanVid').srcObject === null")
        title = pg.inner_text(".scan-p b")
        pg.click("#scanRes .cta")
        expect(pg.locator("#list li", has_text=title.split()[0].lower())).to_have_count(1)
        # Elle numara: hatalı ve bulunamayan
        pg.click("#btnScan"); expect(pg.locator("#scanRes .scan-l li.win")).to_be_visible(timeout=15000); pg.click("#scanX")
        assert errors == []
        b.close()


def test_scan_without_camera(page):
    pg = page
    onboard(pg); set_location(pg); pg.click('.tabbar button[data-go="liste"]')
    pg.click("#btnScan"); pg.fill("#scanNo", "123"); pg.click("#scanGo")
    expect(pg.locator("#scanMsg")).to_contain_text("eksik")
    pg.fill("#scanNo", "96385074"); pg.click("#scanGo")
    expect(pg.locator("#scanMsg")).to_contain_text("bulunamadı")
    assert pg.errors == []


def test_voice_and_shared_link(base_url):
    fake = """class R{start(){setTimeout(()=>{this.onresult({results:[[{transcript:'iki süt bir ekmek ve yumurta'}]]});this.onend()},50)}stop(){}};window.webkitSpeechRecognition=R;window.SpeechRecognition=R;
              navigator.share = async (d) => { window.shared = d }"""
    with pw.sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_context(viewport={"width": 390, "height": 844}).new_page(); pg.add_init_script(fake)
        _quiet_onboard(pg, base_url)
        pg.click("#btnVoice"); expect(pg.locator("#list li")).to_have_count(3)
        pg.fill("#newItem", "muz, 3 elma"); pg.press("#newItem", "Enter"); expect(pg.locator("#list li")).to_have_count(5)
        pg.click("#btnSendList")
        d = pg.evaluate("window.shared"); assert "2 × süt" in d["text"] and "#liste=" in d["url"]
        # Alıcı: ilk kez açan biri önce gelen listeyi görür, onaylayınca eklenir, sonra tanıtım gelir
        other = b.new_context(viewport={"width": 390, "height": 844}).new_page(); other.goto(d["url"])
        expect(other.locator("#inDlg li")).to_have_count(5); assert "#liste" not in other.url
        other.click("#inDlg .cta"); expect(other.locator("#onbDlg")).to_be_visible(); expect(other.locator("#list li")).to_have_count(5)
        other.goto(base_url + "#liste=bozuk!!"); other.wait_for_timeout(300); expect(other.locator("#inDlg")).to_be_hidden()
        b.close()


def test_health_compare(page):
    pg = page
    onboard(pg); set_location(pg)
    more(pg); pg.click("#btnHealth"); pg.click('.h-types button:has-text("Sürülebilir çikolata")')
    expect(pg.locator(".h-list li").first).to_be_visible()
    grades = pg.locator(".h-list .grade").all_inner_texts(); assert grades == sorted(grades)
    expect(pg.locator(".h-price").first).to_have_text("")       # barkod sahte serviste yok: fiyat uydurulmaz
    pg.click(".why summary >> nth=0"); expect(pg.locator(".why li").first).to_be_visible()
    pg.click(".h-list .add-btn >> nth=0"); expect(pg.locator("#listCount")).to_have_text("1")
    pg.click("#hBody .link"); pg.fill("#hBody input", "çay"); pg.press("#hBody input", "Enter")
    expect(pg.locator(".tips li")).to_have_count(3)
    pg.click("#hX"); assert pg.errors == []


def test_shopping_mode_usual_and_price_change(page):
    pg = page
    onboard(pg); set_location(pg)
    pg.click('#recipes .rcard:has-text("Tavuk sote")'); pg.click("#rcAdd")
    pg.click("#btnFind"); pg.wait_for_selector(".go-btn", timeout=20000)
    # Bir hafta önceye taşı: aynı ürün o zaman 10 TL daha pahalıydı
    pg.evaluate("""() => { const s = JSON.parse(localStorage['ucuzsepet.v2']); for (const u of Object.values(s.usual)) { u.at -= 6e8; u.pat -= 6e8; u.price += 10 }
                   localStorage['ucuzsepet.v2'] = JSON.stringify(s) }""")
    pg.reload(); pg.click("#btnRecalc")
    expect(pg.locator(".chg-note")).to_contain_text("4 ürün ucuzladı")
    pg.click(".go-btn"); expect(pg.locator(".go-list .go-it")).to_have_count(4)
    pg.click(".go-list .go-it >> nth=0"); expect(pg.locator("#goCount")).to_contain_text("4 üründen 1")
    for i in range(1, 4): pg.click(f".go-list .go-it >> nth={i}")
    expect(pg.locator("#goCount")).to_have_text("Hepsi tamam")
    pg.click("#goEnd"); expect(pg.locator("#list li")).to_have_count(0)
    expect(pg.locator("#btnUsual")).to_contain_text("(4)")
    pg.click("#btnUsual"); pg.click("#swAll"); pg.click("#swGo"); expect(pg.locator("#list li")).to_have_count(4)
    assert pg.errors == []


@pytest.mark.parametrize("ua,step", [("iPhone; CPU iPhone OS 18_0 like Mac OS X", "Paylaş"), ("Linux; Android 15; Pixel 8", "menüsünü")])
def test_install_card(base_url, ua, step):
    """Telefonda yükleme kartı çıkar: tarayıcı izin veriyorsa doğrudan sorar, vermiyorsa adımları gösterir."""
    with pw.sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 390, "height": 844}, user_agent=f"Mozilla/5.0 ({ua}) AppleWebKit/605 Safari/604")
        ctx.route("**/images.unsplash.com/**", lambda r: r.abort())
        pg = ctx.new_page(); pg.goto(base_url); onboard(pg)
        pg.click("#btnInstall")
        expect(pg.locator("#instSteps li").first).to_contain_text(step)
        pg.click("#instDlg .primary")
        pg.evaluate("""() => { const e = new Event("beforeinstallprompt", { cancelable: true });
            e.prompt = async () => { window.asked = true; }; e.userChoice = Promise.resolve({}); window.dispatchEvent(e); }""")
        pg.click("#btnInstall")
        assert pg.evaluate("window.asked") is True
        expect(pg.locator("#instDlg")).to_be_hidden()
        pg.click("#installX"); expect(pg.locator("#install")).to_be_hidden()
        pg.reload(); expect(pg.locator("#btnInstall2")).to_be_visible(); expect(pg.locator("#install")).to_be_hidden()
        b.close()


def test_ads_off_then_demo(page, base_url):
    """Reklam kapalıyken alan ve kilit yok; önizlemede ilk kullanım serbest, sonra bir reklam 24 saat açar."""
    pg = page
    pg.goto(base_url); onboard(pg)
    expect(pg.locator(".ad:visible")).to_have_count(0)
    for _ in range(2):  # kapalıyken kaç kez açılırsa açılsın kilit yok
        more(pg); pg.click("#btnMenu"); expect(pg.locator("#menuDlg")).to_be_visible(); pg.click("#menuDlg .x-btn")
    pg.goto(base_url + "/?reklam=demo")
    expect(pg.locator(".ad:visible")).to_have_count(1)
    more(pg); pg.click("#btnMenu"); expect(pg.locator("#menuDlg")).to_be_visible(); pg.click("#menuDlg .x-btn")
    more(pg); pg.click("#btnMenu"); expect(pg.locator("#extraDlg")).to_be_visible()
    pg.click("#extraDlg .ghost"); expect(pg.locator("#menuDlg")).to_be_hidden()
    more(pg); pg.click("#btnMenu"); pg.click("#extraDlg .primary"); pg.click(".ad-full button")  # yarıda bırakınca açılmaz
    expect(pg.locator("#menuDlg")).to_be_hidden()
    more(pg); pg.click("#btnMenu"); pg.click("#extraDlg .primary")
    expect(pg.locator("#menuDlg")).to_be_visible(timeout=9000); pg.click("#menuDlg .x-btn")
    pg.reload(); more(pg); pg.click("#btnMenu"); expect(pg.locator("#menuDlg")).to_be_visible()  # açık kaldı
    # Fiyat geçmişi aynı kilidi kullanır: süre dolmuş ve ilk hak harcanmışsa sorar
    pg.click("#menuDlg .x-btn"); set_location(pg)
    pg.click('#recipes .rcard:has-text("Tavuk sote")'); pg.click("#rcAdd"); pg.click("#btnFind"); pg.wait_for_selector(".go-btn")
    pg.evaluate("() => { state.extraUntil = 0; state.extraUsed = ['menu', 'history']; }")
    pg.click("#results summary >> nth=0"); pg.click("#results .hist .link >> nth=0")
    expect(pg.locator("#extraTitle")).to_have_text("Fiyat geçmişi")


def test_aisles_and_price_table(page, base_url):
    """Liste reyonlara ayrılır; hesaptan sonra listede ve sepette en ucuz / en pahalı görünür, açılan sıra ucuzdan pahalıya gider."""
    pg = page
    pg.goto(base_url); onboard(pg); set_location(pg)
    pg.click('#recipes .rcard:has-text("Tavuk sote")'); pg.click("#rcAdd"); pg.click('.tabbar [data-go="liste"]')
    heads = pg.locator("#list .aisle-h"); expect(heads).to_have_count(2)
    expect(heads.nth(0)).to_contain_text("Sebze ve meyve"); expect(heads.nth(1)).to_contain_text("Et, tavuk ve balık")
    expect(pg.locator("#list .li-pr")).to_have_count(0)  # fiyat hesaplanmadan uydurulmaz
    pg.click("#btnFind"); pg.wait_for_selector(".go-btn")
    expect(pg.locator("#results .aisle-h")).to_have_count(2)
    assert pg.locator("#results .it-lh .lo").count() >= 1
    pg.evaluate("() => document.querySelectorAll('#results details').forEach((d) => { d.open = true; })")
    money = "(l) => [...l.querySelectorAll('li b')].map((b) => +b.textContent.replace(/[^0-9,]/g, '').replace(',', '.'))"
    ranks = [pg.locator("#results .rank").nth(i).evaluate(money) for i in range(pg.locator("#results .rank").count())]
    assert ranks and all(r == sorted(r) and len(r) > 1 for r in ranks)
    pg.reload(); pg.click('.tabbar [data-go="liste"]')
    assert pg.locator("#list .li-pr").count() >= 1  # yeniden açılınca da durur


def _many_stores(route):
    """Her ürün dört şubenin bir kısmında, farklı fiyatla: market sayısı seçimi anlamlı olsun."""
    table = {"tavuk göğüs": {"bim-1": 200, "a101-1": 180, "migros-1": 230}, "sivri biber": {"bim-1": 60, "sok-1": 40, "migros-1": 75},
             "domates": {"a101-1": 50, "sok-1": 45, "migros-1": 48}, "soğan": {"migros-1": 24.95, "a101-1": 30}}
    kw = route.request.post_data_json["keyword"]
    offers = [{"depotId": d, "depotName": d, "market": d.split("-")[0], "price": p, "unitPrice": f"{p} ₺/Kg", "unitPriceValue": p, "unit": "kg", "discount": False,
               "lat": 41.45 + i / 1000, "lng": 31.79, "indexTime": "02.01.2027 08:00"} for i, (d, p) in enumerate(sorted(table.get(kw, {}).items(), key=lambda x: x[1]))]
    prods = [{"id": "X" + str(len(kw)), "title": kw + " 1 Kg", "mainCategory": None, "imageUrl": None, "offers": offers}] if offers else []
    route.fulfill(json={"products": prods, "found": len(prods)})


def _basket(pg, base_url, query=""):
    pg.goto(base_url + "/" + query); onboard(pg); set_location(pg)
    pg.click('#recipes .rcard:has-text("Tavuk sote")'); pg.click("#rcAdd"); pg.click("#btnFind"); pg.wait_for_selector(".go-btn")


def _tl(txt):
    return float(re.sub(r"[^0-9,]", "", txt).replace(",", "."))


def test_simple_home(page, base_url):
    """Ana sayfada yazıp ekleme ve hazır düğmeler yeter; gerisi "Daha fazla"nın içinde."""
    pg = page
    pg.goto(base_url); onboard(pg)
    expect(pg.locator("#more")).to_be_hidden(); expect(pg.locator("#recipes .rcard").first).to_be_visible()
    pg.fill("#homeItem", "zeytin"); pg.press("#homeItem", "Enter"); expect(pg.locator("#listCount")).to_have_text("1")
    pg.fill("#homeItem", "2 elma, muz"); pg.press("#homeItem", "Enter"); expect(pg.locator("#listCount")).to_have_text("3")
    pg.click('#quickChips button:has-text("Süt")'); expect(pg.locator("#listCount")).to_have_text("4")
    pg.click('#quickChips button:has-text("Süt")'); expect(pg.locator("#listCount")).to_have_text("3")
    pg.click("#btnMore"); expect(pg.locator("#btnSwipe")).to_be_visible(); expect(pg.locator("#btnMore")).to_have_attribute("aria-expanded", "true")
    pg.click("#btnMore"); expect(pg.locator("#more")).to_be_hidden()


def test_store_limit(page, base_url):
    """Market sayısı seçilince sepet gerçekten o kadar marketten kurulur; toplam, liste ve alışveriş ekranı aynı şeyi söyler."""
    pg = page
    pg.route("**/api/search", _many_stores); _basket(pg, base_url)
    # Elle hesap: en ucuz 180+40+45+24,95 = 289,95. Tek markette yalnızca Migros hepsini bulur: 377,95. İkili A101+ŞOK: 295,00
    assert pg.locator(".stc-b b").all_inner_texts() == ["+₺88", "+₺5", "en ucuz"]
    for name, limit in (("Tek market", 1), ("En fazla 2", 2), ("Fark etmez", 9)):
        pg.click(f'.stc-b button:has-text("{name}")')
        expect(pg.locator(".stc-b .on")).to_contain_text(name)
        stores = pg.evaluate("[...new Set([...buys.values()].filter(Boolean).map((b) => b.o.depotId))].length"); assert stores <= limit
        assert pg.locator("#summary2 .checklist").count() == stores
        total = _tl(pg.inner_text(".hero .big")); assert total == {1: 377.95, 2: 295.0, 9: 289.95}[limit]
        assert sum(_tl(x) for x in pg.locator("#summary2 .checklist li > span:last-child").all_inner_texts()) == pytest.approx(total, abs=0.02)
        pg.click(".go-btn"); assert pg.locator("#goList .go-it").count() == 4; pg.click("#goX")
    pg.click('.stc-b button:has-text("Tek market")'); big = pg.inner_text(".hero .big")
    pg.reload(); pg.click('.tabbar [data-go="sepet"]'); assert pg.inner_text(".hero .big") == big  # seçim hatırlanır


def test_shelf_correction(page, base_url):
    """Rafta farklı fiyat yazılınca toplam tam o fark kadar değişir, yenilemede durur, geri alınınca eskiye döner."""
    pg = page
    _basket(pg, base_url)
    before = _tl(pg.inner_text(".hero .big"))
    pg.click(".go-btn"); cell = pg.locator(".go-pr").first; old = _tl(cell.locator("b").inner_text()); cell.click()
    pg.fill("#shIn", "abc"); pg.click("#shForm .primary"); expect(pg.locator("#shMsg")).to_contain_text("rakamla")
    pg.fill("#shIn", str(old * 10).replace(".", ",")); pg.click("#shForm .primary"); expect(pg.locator("#shMsg")).to_contain_text("çok farklı")
    new = round(old + 7.5, 2); pg.fill("#shIn", f"{new}".replace(".", ",")); pg.click("#shForm .primary")
    expect(pg.locator("#shelfDlg")).to_be_hidden(); expect(pg.locator("#goList")).to_contain_text("düzeltildi")
    # sahte servis her aramaya aynı ürünleri döndürür: düzeltme o ürünü içeren her satıra yansır
    qty = pg.evaluate("[...buys].filter(([, b]) => b?.o.orig).reduce((n, [r]) => n + r.item.qty, 0)"); assert qty >= 1
    assert _tl(pg.inner_text(".hero .big")) == pytest.approx(before + 7.5 * qty, abs=0.011)
    pg.reload(); assert _tl(pg.inner_text(".hero .big")) == pytest.approx(before + 7.5 * qty, abs=0.011)
    pg.click(".go-btn"); pg.click('.go-pr:has-text("düzeltildi")'); pg.click("#shUndo"); pg.click("#goX")
    assert _tl(pg.inner_text(".hero .big")) == pytest.approx(before, abs=0.011)


def test_season_label_and_check_mode(page, base_url):
    pg = page
    _basket(pg, base_url, "?kontrol=1")
    pg.locator("#results").scroll_into_view_if_needed()
    expect(pg.locator("#results .sea:visible").first).to_have_text(re.compile("Ucuz dönem|Normal fiyat|Pahalı dönem"), timeout=8000)
    assert pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('ucuzsepet.hist.v1'))).length") >= 1
    pg.evaluate("() => { navigator.share = async (d) => { window.sent = d.text; }; }")
    pg.click(".go-btn"); pg.click(".go-it >> nth=0"); pg.click("#goCheck")
    assert "Aynı 1, farklı 0" in pg.evaluate("window.sent")
