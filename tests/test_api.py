import sys, pathlib; sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import json, os, httpx, pytest
from fastapi.testclient import TestClient
from pathlib import Path
FX = Path(__file__).parent / "fixtures"  # HAR'dan alınmış gerçek cevap örnekleri
SEARCH = (FX / "search_tavuk_gogus.json").read_text(encoding="utf-8")
NEAREST = (FX / "nearest.json").read_text(encoding="utf-8")
HISTORY = (FX / "history.json").read_text(encoding="utf-8")
CATS = (FX / "categories.json").read_text(encoding="utf-8")
CATP = (FX / "category_meyve.json").read_text(encoding="utf-8")
calls = []
def handler(req: httpx.Request):
    calls.append((req.url.path, json.loads(req.content) if req.content else None))
    path = req.url.path
    text = (CATS if path.endswith("info/categories") else CATP if "searchByCategories" in path else HISTORY if "price-history" in path
            else SEARCH if path.endswith("search") or path.endswith("searchByIdentity") else NEAREST)
    return httpx.Response(200, text=text, headers={"content-type":"application/json"})

import app.main as m
m._client = httpx.AsyncClient(base_url="https://x", transport=httpx.MockTransport(handler))
c = TestClient(m.app)
LOC = {"latitude":41.45,"longitude":31.76,"distance":3}

def test_nearest():
    r = c.post("/api/nearest", json=LOC); assert r.status_code == 200
    d = r.json(); assert d and {"id","name","market","distance"} <= d[0].keys()
def test_search_and_cache():
    n = len(calls)
    body = {**LOC, "keyword":"tavuk  göğsü", "depots":["bim-P976","sok-6063"]}
    r = c.post("/api/search", json=body); assert r.status_code == 200, r.text
    p = r.json()["products"]; assert p and p[0]["offers"][0]["unit"] in {"kg","adet","l","?"}
    assert all(x["offers"] == sorted(x["offers"], key=lambda o:o["price"]) for x in p)
    assert calls[-1][1]["keywords"] == "tavuk göğsü"
    c.post("/api/search", json=body); assert len(calls) == n+1  # 2. istek cache'ten
@pytest.mark.parametrize("bad", [
    {**LOC, "keyword":"x", "depots":["bim-1"]},
    {**LOC, "keyword":"süt", "depots":["../../etc"]},
    {**LOC, "keyword":"süt", "depots":[]},
    {"latitude":10,"longitude":31,"distance":3,"keyword":"süt","depots":["bim-1"]},
    {**LOC, "distance":50, "keyword":"süt","depots":["bim-1"]},
])
def test_validation(bad):
    assert c.post("/api/search", json=bad).status_code == 422
def test_headers_and_docs_off():
    r = c.get("/"); assert r.status_code == 200 and "Content-Security-Policy" in r.headers
    assert c.get("/docs").status_code == 404
def test_upstream_error_hidden():
    m.cache._d.clear()
    old = m._client
    m._client = httpx.AsyncClient(base_url="https://x", transport=httpx.MockTransport(lambda r: httpx.Response(500, text="internal secret trace")))
    r = c.post("/api/search", json={**LOC,"keyword":"peynir","depots":["bim-1"]})
    m._client = old
    assert r.status_code == 502 and "secret" not in r.text
def test_rate_limit():
    m._hits.clear(); m.RATE_LIMIT_PER_MIN = 3
    codes = [c.post("/api/nearest", json=LOC).status_code for _ in range(5)]
    m.RATE_LIMIT_PER_MIN = 60; m._hits.clear()
    assert codes[-1] == 429

def test_history():
    r = c.post("/api/history", json={**LOC, "id": "107P", "depots": ["a101-B402"]})
    assert r.status_code == 200, r.text
    d = r.json(); assert d[0]["market"] == "a101" and len(d[0]["series"]) == 90
    assert calls[-1][1]["uniqueId"] == "107P"
@pytest.mark.parametrize("bad", ["../x", "a b", "", "x"*40])
def test_history_bad_id(bad):
    assert c.post("/api/history", json={**LOC, "id": bad, "depots": ["a101-B402"]}).status_code == 422

def test_search_filters_to_requested_depots():
    m.cache._d.clear()
    r = c.post("/api/search", json={**LOC, "keyword": "tavuk göğüs", "depots": ["a101-B402"]})
    offers = [o for p in r.json()["products"] for o in p["offers"]]
    assert all(o["depotId"] == "a101-B402" for o in offers)


# ---------------------------------------------------------------- adres servisi
GEO_SEARCH = [["Meşrutiyet Mh. Gazipaşa Cd. Zonguldak Merkez Zonguldak ","Y","","Gazipaşa Cd.","Meşrutiyet Mh.","Merkez","Zonguldak",31.79,41.45],
              ["Dışarıda", "Y", "", "", "X Mh.", "Y", "Z", 2.35, 48.85],  # Türkiye dışı -> elenmeli
              ["kısa"]]
GEO_REV = {"Il_Adi": "Zonguldak", "Ilce_Adi": "Merkez", "Mahalle_Adi": "İncivez"}
geo_calls = []
def geo_handler(req: httpx.Request):
    geo_calls.append((req.url.path, dict(req.url.params)))
    body = GEO_SEARCH if "AutoSuggestion" in req.url.path else GEO_REV
    return httpx.Response(200, json=body)
m._geo_client = httpx.AsyncClient(base_url="https://geo", transport=httpx.MockTransport(geo_handler))

def test_geo_search():
    m._hits.clear()
    r = c.get("/api/geo/search", params={"q": "  Zonguldak   merkez "})
    assert r.status_code == 200, r.text
    d = r.json(); assert len(d) == 1 and d[0]["short"] == "Meşrutiyet Mh., Merkez/Zonguldak" and d[0]["lat"] == 41.45
    assert geo_calls[-1][1]["words"] == "Zonguldak merkez"
@pytest.mark.parametrize("q", ["a", "x"*61, "ab\x00c"])
def test_geo_search_bad(q):
    assert c.get("/api/geo/search", params={"q": q}).status_code == 422
def test_geo_reverse():
    r = c.get("/api/geo/reverse", params={"lat": 41.45, "lng": 31.76})
    assert r.json() == {"short": "İncivez, Merkez/Zonguldak"}
    assert c.get("/api/geo/reverse", params={"lat": 48.8, "lng": 2.3}).status_code == 422


# ---------------------------------------------------------------- kategoriler / indirim
def test_categories_tree():
    m._hits.clear()
    d = c.get("/api/categories").json()
    names = [x["name"] for x in d]
    assert "Meyve ve Sebze" in names and all(isinstance(x["children"], list) for x in d)
def test_category_products_and_discount_fields():
    r = c.post("/api/category", json={**LOC, "menu": "Meyve ve Sebze", "depots": ["bim-P976"]})
    assert r.status_code == 200, r.text
    ps = r.json()["products"]; assert ps
    o = ps[0]["offers"][0]; assert o["depotId"] == "bim-P976" and "was" in o and "lat" in o
    assert calls[-1][1]["menu_category"] == ["Meyve ve Sebze"]
    assert any(o["was"] and o["was"] > o["price"] for p in ps for o in p["offers"])  # HAR'da Ayva: 79 -> 69
def test_category_unknown_rejected():
    assert c.post("/api/category", json={**LOC, "menu": "Silah", "depots": ["bim-P976"]}).status_code == 422
    assert c.post("/api/category", json={**LOC, "depots": ["bim-P976"]}).status_code == 422

def test_healthz():
    assert c.get("/healthz").json() == {"ok": True}

def test_barcode():
    deps = ["bim-P976", "sok-6063", "a101-B402"]
    r = c.post("/api/barcode", json={**LOC, "barcode": "8690000000005", "depots": deps})
    assert r.status_code == 200 and "product" in r.json()
    path, body = calls[-1]
    assert path.endswith("/api/v2/searchByIdentity") and body["identityType"] == "barcode" and body["identity"] == "8690000000005"


@pytest.mark.parametrize("bad", ["", "123", "86900000000055", "869000000000a", "../../../x1"])
def test_barcode_bad(bad):
    assert c.post("/api/barcode", json={**LOC, "barcode": bad, "depots": ["bim-P976"]}).status_code == 422
