"""
UcuzSepet - marketfiyati.org.tr verisiyle alışveriş listesindeki her ürün için en ucuz marketi bulur.

Mimari: Tarayıcı -> bu FastAPI uygulaması (proxy + doğrulama + cache + rate limit) -> api.marketfiyati.org.tr
Neden proxy: upstream'e sadece beyaz listedeki endpoint'ler, doğrulanmış parametrelerle gider;
cache ile aynı aramalar upstream'e tekrar tekrar gönderilmez (kamu servisine yük bindirmemek için).
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import time
from contextlib import asynccontextmanager
from collections import OrderedDict, defaultdict, deque
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

log = logging.getLogger("ucuzsepet")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

UPSTREAM = os.getenv("MF_UPSTREAM", "https://api.marketfiyati.org.tr")
GEO_UPSTREAM = os.getenv("MF_GEO_UPSTREAM", "https://harita.marketfiyati.org.tr")  # adres arama (HAR: AutoSuggestion, ReverseGeocode)
UPSTREAM_TIMEOUT = float(os.getenv("MF_TIMEOUT", "15"))
CACHE_TTL = int(os.getenv("MF_CACHE_TTL", "600"))  # sn; fiyatlar günde birkaç kez indexleniyor (HAR: indexTime)
RATE_LIMIT_PER_MIN = int(os.getenv("RATE_LIMIT_PER_MIN", "60"))
MAX_CONCURRENCY = int(os.getenv("MF_MAX_CONCURRENCY", "4"))  # upstream'e aynı anda en fazla N istek

# HAR'da görülen depot id formatı: "bim-P976", "sok-6063", "carrefour-3566"
DEPOT_RE = re.compile(r"^[a-z0-9]{2,20}-[A-Za-z0-9]{1,12}$")
STATIC_DIR = Path(__file__).parent / "static"


# ---------------------------------------------------------------- input modelleri
class Location(BaseModel):
    latitude: float = Field(ge=35.5, le=42.5)   # Türkiye sınırları dışını reddet
    longitude: float = Field(ge=25.5, le=45.0)
    distance: int = Field(default=3, ge=1, le=10)  # km; HAR'da 1..8 arası kullanılmış


class SearchIn(Location):
    keyword: str = Field(min_length=2, max_length=60)
    depots: list[str] = Field(min_length=1, max_length=120)

    @field_validator("keyword")
    @classmethod
    def clean_kw(cls, v: str) -> str:
        v = " ".join(v.split())  # whitespace normalize
        if any(ord(c) < 32 for c in v):
            raise ValueError("geçersiz karakter")
        return v

    @field_validator("depots")
    @classmethod
    def check_depots(cls, v: list[str]) -> list[str]:
        bad = [d for d in v if not DEPOT_RE.match(d)]
        if bad:
            raise ValueError(f"geçersiz depot id: {bad[:3]}")
        return list(dict.fromkeys(v))  # dedupe, sırayı koru


class CategoryIn(Location):
    menu: str | None = Field(default=None, max_length=60)
    main: str | None = Field(default=None, max_length=60)
    depots: list[str] = Field(min_length=1, max_length=120)
    page: int = Field(default=0, ge=0, le=4)

    @field_validator("depots")
    @classmethod
    def check_depots(cls, v: list[str]) -> list[str]:
        if any(not DEPOT_RE.match(d) for d in v):
            raise ValueError("geçersiz depot id")
        return list(dict.fromkeys(v))


PRODUCT_ID_RE = re.compile(r"^[A-Za-z0-9]{1,16}$")  # HAR: "107P", "1YQT"


class BarcodeIn(Location):
    barcode: str = Field(pattern=r"^(\d{8}|\d{12}|\d{13})$")
    depots: list[str] = Field(min_length=1, max_length=120)

    @field_validator("depots")
    @classmethod
    def _depots(cls, v):
        if any(not DEPOT_RE.match(d) for d in v):
            raise ValueError("geçersiz depot id")
        return list(dict.fromkeys(v))


class HistoryIn(Location):
    id: str
    depots: list[str] = Field(min_length=1, max_length=10)

    @field_validator("id")
    @classmethod
    def check_id(cls, v: str) -> str:
        if not PRODUCT_ID_RE.match(v):
            raise ValueError("geçersiz ürün id")
        return v

    @field_validator("depots")
    @classmethod
    def check_depots(cls, v: list[str]) -> list[str]:
        if any(not DEPOT_RE.match(d) for d in v):
            raise ValueError("geçersiz depot id")
        return list(dict.fromkeys(v))


# ---------------------------------------------------------------- cache & rate limit
class TTLCache:
    """Basit LRU+TTL cache. Tek process içindir; çoklu worker'da Redis'e geçilmeli."""

    def __init__(self, ttl: int, maxsize: int = 2000):
        self.ttl, self.maxsize = ttl, maxsize
        self._d: OrderedDict[str, tuple[float, Any]] = OrderedDict()

    def get(self, k: str):
        item = self._d.get(k)
        if not item:
            return None
        ts, val = item
        if time.monotonic() - ts > self.ttl:
            self._d.pop(k, None)
            return None
        self._d.move_to_end(k)
        return val

    def set(self, k: str, v: Any):
        self._d[k] = (time.monotonic(), v)
        self._d.move_to_end(k)
        while len(self._d) > self.maxsize:
            self._d.popitem(last=False)


cache = TTLCache(CACHE_TTL)
_hits: dict[str, deque] = defaultdict(deque)


def rate_limit(request: Request):
    # Not: reverse proxy arkasındaysan gerçek IP için uvicorn --proxy-headers + güvenilir proxy ayarı gerekir.
    ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    q = _hits[ip]
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= RATE_LIMIT_PER_MIN:
        raise HTTPException(429, "Çok fazla istek, biraz bekleyin.")
    q.append(now)


# ---------------------------------------------------------------- upstream client
_sem = asyncio.Semaphore(MAX_CONCURRENCY)
_client: httpx.AsyncClient | None = None
_geo_client: httpx.AsyncClient | None = None


@asynccontextmanager
async def lifespan(_app):
    yield
    for c in (_client, _geo_client):
        if c:
            await c.aclose()  # kapanışta bağlantı havuzlarını temizle


app = FastAPI(title="UcuzSepet", docs_url=None, redoc_url=None, openapi_url=None,  # prod'da API docs kapalı
              lifespan=lifespan)


def get_client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            base_url=UPSTREAM,
            timeout=UPSTREAM_TIMEOUT,
            headers={"Content-Type": "application/json", "Accept": "application/json",
                     "User-Agent": "UcuzSepet/1.0"},
            follow_redirects=False,  # upstream'in bizi başka hosta yönlendirmesine izin verme
        )
    return _client


def get_geo_client() -> httpx.AsyncClient:
    global _geo_client
    if _geo_client is None:
        _geo_client = httpx.AsyncClient(base_url=GEO_UPSTREAM, timeout=UPSTREAM_TIMEOUT,
                                        headers={"Accept": "application/json", "User-Agent": "UcuzSepet/1.0"},
                                        follow_redirects=False)
    return _geo_client


async def geo_get(path: str, params: dict) -> Any:
    # Sabit iki path; kullanıcı girdisi sadece query parametresi olarak (httpx encode eder) gider.
    assert path in {"/Service/api/v1/AutoSuggestion/Search", "/Service/api/v1/ReverseGeocode"}
    key = "geo" + path + repr(sorted(params.items()))
    if (hit := cache.get(key)) is not None:
        return hit
    async with _sem:
        try:
            r = await get_geo_client().get(path, params=params)
            r.raise_for_status()
            data = r.json()
        except httpx.TimeoutException:
            raise HTTPException(504, "Adres servisi zaman aşımına uğradı.")
        except (httpx.HTTPError, ValueError) as e:
            log.warning("geo hata %s: %s", path, e)
            raise HTTPException(502, "Adres servisine ulaşılamadı.")
    cache.set(key, data)
    return data


def in_turkey(lat: Any, lng: Any) -> bool:
    try:
        return 35.5 <= float(lat) <= 42.5 and 25.5 <= float(lng) <= 45.0
    except (TypeError, ValueError):
        return False


async def upstream_get(path: str) -> Any:
    assert path in {"/api/v3/info/categories"}
    if (hit := cache.get(path)) is not None:
        return hit
    async with _sem:
        try:
            r = await get_client().get(path)
            r.raise_for_status()
            data = r.json()
        except httpx.TimeoutException:
            raise HTTPException(504, "Market fiyatı servisi zaman aşımına uğradı.")
        except (httpx.HTTPError, ValueError) as e:
            log.warning("upstream hata %s: %s", path, e)
            raise HTTPException(502, "Market fiyatı servisine ulaşılamadı.")
    cache.set(path, data)
    return data


async def upstream_post(path: str, body: dict) -> Any:
    # Sadece sabit, beyaz listedeki path'ler çağrılır; path kullanıcıdan gelmez (SSRF yok).
    assert path in {"/api/v2/nearest", "/api/v2/search", "/api/v2/searchByIdentity", "/api/v3/price-history", "/api/v3/searchByCategories"}
    key = path + repr(sorted(body.items()))
    if (hit := cache.get(key)) is not None:
        return hit
    async with _sem:
        try:
            r = await get_client().post(path, json=body)
            r.raise_for_status()
            data = r.json()
        except httpx.TimeoutException:
            raise HTTPException(504, "Market fiyatı servisi zaman aşımına uğradı.")
        except (httpx.HTTPError, ValueError) as e:
            log.warning("upstream hata %s: %s", path, e)  # detay sadece logda, kullanıcıya sızdırılmaz
            raise HTTPException(502, "Market fiyatı servisine ulaşılamadı.")
    cache.set(key, data)
    return data


# ---------------------------------------------------------------- yardımcılar
def unit_of(unit_price: str | None) -> str:
    """'255,71 ₺/Kg' -> 'kg'. Farklı birimleri (Kg vs Adet) birbiriyle kıyaslamamak için."""
    if unit_price and "/" in unit_price:
        return unit_price.rsplit("/", 1)[1].strip().lower()
    return "?"


def normalize_product(p: dict, allowed: set[str] | None = None) -> dict:
    offers = []
    for o in p.get("productDepotInfoList") or []:
        # Sadece istenen şubeler: "Marketlerim" filtresi upstream'e güvenmeden burada da uygulanır.
        if allowed is not None and o.get("depotId") not in allowed:
            continue
        try:
            price = float(o["price"])
        except (KeyError, TypeError, ValueError):
            continue  # bozuk kaydı atla, tüm cevabı düşürme
        try:
            was = float(o["discountlessPrice"]) if o.get("discountlessPrice") else None
        except (TypeError, ValueError):
            was = None
        if was is not None and was <= price:
            was = None  # indirimsiz fiyat şimdiki fiyattan büyük değilse indirim yok say
        offers.append({
            "depotId": o.get("depotId"),
            "depotName": o.get("depotName"),
            "market": o.get("marketAdi"),
            "price": price,
            "unitPrice": o.get("unitPrice"),
            "unitPriceValue": o.get("unitPriceValue"),
            "unit": unit_of(o.get("unitPrice")),
            "discount": bool(o.get("discount")),
            "was": was,  # indirimsiz fiyat (HAR: discountlessPrice); yoksa None
            "promotionText": o.get("promotionText"),
            "lat": o.get("latitude"), "lng": o.get("longitude"),  # mağaza rotası için şube konumu
            "indexTime": o.get("indexTime"),
        })
    offers.sort(key=lambda o: o["price"])
    return {
        "id": p.get("id"),
        "title": p.get("title"),
        "brand": p.get("brand"),
        "size": p.get("refinedVolumeOrWeight") or p.get("refinedQuantityUnit"),
        "imageUrl": p.get("imageUrl"),
        "mainCategory": p.get("main_category"),  # alaka filtresi için (HAR: search cevabında sub_category yok)
        "offers": offers,
    }


# ---------------------------------------------------------------- endpoint'ler
@app.post("/api/nearest")
async def nearest(loc: Location, request: Request):
    rate_limit(request)
    data = await upstream_post("/api/v2/nearest", loc.model_dump())
    if not isinstance(data, list):
        raise HTTPException(502, "Beklenmeyen servis cevabı.")
    return [
        {"id": d.get("id"), "name": d.get("sellerName"), "market": d.get("marketName"),
         "distance": round(d.get("distance") or 0)}
        for d in data if isinstance(d, dict) and DEPOT_RE.match(str(d.get("id", "")))
    ]


@app.post("/api/search")
async def search(q: SearchIn, request: Request):
    rate_limit(request)
    body = {
        "keywords": q.keyword, "pages": 0, "size": 24,
        "latitude": q.latitude, "longitude": q.longitude, "distance": q.distance,
        "depots": q.depots,
    }
    data = await upstream_post("/api/v2/search", body)
    if not isinstance(data, dict):
        raise HTTPException(502, "Beklenmeyen servis cevabı.")
    allowed = set(q.depots)
    products = [normalize_product(p, allowed) for p in data.get("content") or [] if isinstance(p, dict)]
    return {"keyword": q.keyword, "found": data.get("numberOfFound", 0),
            "products": [p for p in products if p["offers"]]}


async def category_tree() -> list[dict]:
    """Upstream kategori ağacını 2 seviyeye indir: [{name, children:[name,...]}]."""
    data = await upstream_get("/api/v3/info/categories")
    out = []
    for c in (data.get("content") if isinstance(data, dict) else None) or []:
        if isinstance(c, dict) and isinstance(c.get("name"), str):
            kids = [k["name"] for k in c.get("children") or [] if isinstance(k, dict) and isinstance(k.get("name"), str)]
            out.append({"name": c["name"][:60], "children": [k[:60] for k in kids][:60]})
    return out


@app.get("/api/categories")
async def categories(request: Request):
    rate_limit(request)
    return await category_tree()


@app.post("/api/category")
async def category_products(q: CategoryIn, request: Request):
    """Kategoriye göre ürünler (HAR: searchByCategories). Kategori adı ağaçta olmalı (beyaz liste)."""
    rate_limit(request)
    tree = await category_tree()
    menus = {c["name"]: set(c["children"]) for c in tree}
    if q.menu and q.menu in menus and not q.main:
        body_cat = {"menu_category": [q.menu]}
    elif q.main and any(q.main in kids for kids in menus.values()):
        body_cat = {"main_category": [q.main]}
    else:
        raise HTTPException(422, "Bilinmeyen kategori.")
    body = {"pages": q.page, "size": 24, **body_cat, "latitude": q.latitude, "longitude": q.longitude,
            "distance": q.distance, "depots": q.depots}
    data = await upstream_post("/api/v3/searchByCategories", body)
    if not isinstance(data, dict):
        raise HTTPException(502, "Beklenmeyen servis cevabı.")
    allowed = set(q.depots)
    products = [normalize_product(p, allowed) for p in data.get("content") or [] if isinstance(p, dict)]
    return {"found": data.get("numberOfFound", 0), "page": q.page, "products": [p for p in products if p["offers"]]}


@app.post("/api/barcode")
async def barcode(q: BarcodeIn, request: Request):
    """Barkoddan ürün: aynı uç HAR'da identityType="id" ile görüldü; "barcode" değeri açık kaynak istemcilerde belgeli."""
    rate_limit(request)
    data = await upstream_post("/api/v2/searchByIdentity", {
        "identity": q.barcode, "identityType": "barcode", "pages": 0, "size": 1, "latitude": q.latitude,
        "longitude": q.longitude, "distance": q.distance, "depots": q.depots})
    if not isinstance(data, dict):
        raise HTTPException(502, "Beklenmeyen servis cevabı.")
    allowed = set(q.depots)
    found = [normalize_product(p, allowed) for p in (data.get("content") or [])[:1] if isinstance(p, dict)]
    return {"product": found[0] if found and found[0]["offers"] else None}


@app.post("/api/history")
async def history(q: HistoryIn, request: Request):
    """Ürünün zincir bazında günlük fiyat geçmişi (HAR: 90 gün). Upstream: /api/v3/price-history."""
    rate_limit(request)
    body = {"uniqueId": q.id, "depots": q.depots, "latitude": q.latitude,
            "longitude": q.longitude, "distance": q.distance}
    data = await upstream_post("/api/v3/price-history", body)
    if not isinstance(data, list):
        raise HTTPException(502, "Beklenmeyen servis cevabı.")
    out = []
    for chain in data:
        if not isinstance(chain, dict) or not isinstance(chain.get("series"), list):
            continue
        pts = []
        for pt in chain["series"]:
            try:
                pts.append([str(pt["name"])[:10], float(pt["value"])])
            except (KeyError, TypeError, ValueError):
                continue  # bozuk noktayı atla
        if pts:
            out.append({"market": str(chain.get("name", "?"))[:20], "series": pts})
    return out


@app.get("/api/geo/search")
async def geo_search(q: str, request: Request):
    """Adres/mahalle/ilçe arama. HAR'daki dizi biçimi: [0]=tam adres, [4]=mahalle, [5]=ilçe, [6]=il, [7]=boylam, [8]=enlem."""
    rate_limit(request)
    q = " ".join(q.split())
    if not 2 <= len(q) <= 60 or any(ord(c) < 32 for c in q):
        raise HTTPException(422, "Geçersiz arama.")
    data = await geo_get("/Service/api/v1/AutoSuggestion/Search", {"words": q})
    out, seen = [], set()
    for row in data if isinstance(data, list) else []:
        if not isinstance(row, list) or len(row) < 9 or not in_turkey(row[8], row[7]):
            continue
        label = " ".join(str(row[0]).split())[:120]
        if label in seen:
            continue
        seen.add(label)
        out.append({"label": label, "short": ", ".join(x for x in (str(row[4]), f"{row[5]}/{row[6]}") if x.strip("/ "))[:80],
                    "lat": round(float(row[8]), 6), "lng": round(float(row[7]), 6)})
        if len(out) >= 8:
            break
    return out


@app.get("/api/geo/reverse")
async def geo_reverse(lat: float, lng: float, request: Request):
    """Koordinattan kısa konum adı (ör. 'İncivez, Merkez/Zonguldak')."""
    rate_limit(request)
    if not in_turkey(lat, lng):
        raise HTTPException(422, "Konum Türkiye dışında.")
    d = await geo_get("/Service/api/v1/ReverseGeocode", {"Lat": round(lat, 6), "Lon": round(lng, 6)})
    if not isinstance(d, dict):
        raise HTTPException(502, "Beklenmeyen servis cevabı.")
    parts = [str(d.get("Mahalle_Adi") or ""), f"{d.get('Ilce_Adi') or ''}/{d.get('Il_Adi') or ''}"]
    return {"short": ", ".join(p for p in parts if p.strip("/ "))[:80]}


@app.exception_handler(Exception)
async def _unhandled(request: Request, exc: Exception):
    log.exception("beklenmeyen hata")
    return JSONResponse({"detail": "Sunucu hatası."}, status_code=500)  # stack trace dışarı çıkmaz


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path == "/" or request.url.path.startswith("/static/"):
        resp.headers["Cache-Control"] = "no-cache"  # güncellemeler hemen görünsün (ETag ile yeniden doğrulanır)
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "no-referrer"
    # Ürün görselleri cdn.marketfiyati.org.tr (HAR imageUrl), yemek görselleri images.unsplash.com
    resp.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' https://cdn.marketfiyati.org.tr https://images.unsplash.com data:; "
        "style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' https://images.unsplash.com; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'"
    )
    return resp


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/healthz")
async def healthz():
    return {"ok": True}  # platform sağlık kontrolü; upstream'e istek atmaz


@app.get("/sw.js")
async def service_worker():
    # Kök kapsamda servis edilmeli ki tüm sayfayı kontrol edebilsin.
    return FileResponse(STATIC_DIR / "sw.js", media_type="application/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/")
async def index():
    return FileResponse(STATIC_DIR / "index.html")
