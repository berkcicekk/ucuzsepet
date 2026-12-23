"""Telefon boyutunda uçtan uca akış: giriş, tarif, konum, arama, sepet, menü, kategori, fırsatlar.
Gerçek API'ye gitmez; sahte upstream (mock_upstream.py) ve uygulama ayrı süreçlerde başlatılır."""
import os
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
    pg.locator("#list li .x").first.click(); expect(pg.locator("#list li")).to_have_count(3)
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

    pg.click("#btnMenu"); pg.wait_for_selector("#menuDlg[open]")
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
