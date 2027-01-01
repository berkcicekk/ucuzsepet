"""GitHub Pages (sunucusuz) sürümü: scripts/build_pages.py çıktısı bir alt yoldan (/ucuzsepet/) servis edilir,
marketfiyati ve harita istekleri tarayıcıda yakalanıp sahte upstream'e (mock_upstream.py) yönlendirilir."""
import subprocess
import sys
from pathlib import Path

import pytest

from tests.e2e.test_mobile_flow import ROOT, free_port, onboard, set_location, wait

pw = pytest.importorskip("playwright.sync_api")
expect = pw.expect


@pytest.fixture(scope="module")
def static_site(tmp_path_factory):
    site = tmp_path_factory.mktemp("pages")
    subprocess.run([sys.executable, str(ROOT / "scripts" / "build_pages.py"), str(site / "ucuzsepet")], check=True)
    up, web = free_port(), free_port()
    procs = [
        subprocess.Popen([sys.executable, "-m", "uvicorn", "tests.e2e.mock_upstream:app", "--port", str(up), "--log-level", "warning"], cwd=ROOT),
        subprocess.Popen([sys.executable, "-m", "http.server", str(web), "--bind", "127.0.0.1", "-d", str(site)],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL),
    ]
    try:
        wait(f"http://127.0.0.1:{web}/ucuzsepet/")
        yield f"http://127.0.0.1:{web}/ucuzsepet/", f"http://127.0.0.1:{up}"
    finally:
        for p in procs:
            p.terminate()
            p.wait(timeout=10)


def _proxy_to(mock):
    def handler(route):
        req = route.request
        if req.method == "OPTIONS":  # CORS ön kontrolü
            return route.fulfill(status=204, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "content-type",
                                                      "access-control-allow-methods": "GET, POST"})
        path = req.url.split("/", 3)[3]
        resp = route.fetch(url=f"{mock}/{path}")
        route.fulfill(response=resp, headers={**resp.headers, "access-control-allow-origin": "*"})
    return handler


@pytest.fixture()
def spage(static_site):
    url, mock = static_site
    with pw.sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        ctx.route("**/images.unsplash.com/**", lambda r: r.abort())
        ctx.route("**/cdn.marketfiyati.org.tr/**", lambda r: r.abort())
        ctx.route("https://api.marketfiyati.org.tr/**", _proxy_to(mock))
        ctx.route("https://harita.marketfiyati.org.tr/**", _proxy_to(mock))
        pg = ctx.new_page()
        pg.errors, pg.csp = [], []
        pg.on("pageerror", lambda e: pg.errors.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and "Content Security Policy" in m.text and pg.csp.append(m.text))
        pg.goto(url)
        yield pg
        b.close()


def test_static_flow(spage):
    pg = spage
    onboard(pg)
    pg.click('#recipes .rcard:has-text("Tavuk sote")'); pg.click("#rcAdd")
    set_location(pg)
    expect(pg.locator("#btnLoc")).to_contain_text("İncivez")  # adres arama + seçim harita servisinden
    pg.click("#btnFind")
    pg.wait_for_selector('[data-tab="sepet"] .hero', timeout=20000)
    assert "₺" in pg.inner_text(".hero .big")
    pg.click('[data-go="kesfet"]')
    pg.click("#btnMore"); pg.locator("#deals").scroll_into_view_if_needed()
    pg.wait_for_selector(".deal-card", timeout=15000)  # kategori + fırsat istekleri de doğrudan
    assert pg.errors == [] and pg.csp == []
