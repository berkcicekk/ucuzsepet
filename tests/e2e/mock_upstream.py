"""Uçtan uca testler için sahte marketfiyati + harita servisi. tests/fixtures'taki gerçek (HAR'dan alınmış) cevapları döndürür."""
import json
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response

FX = Path(__file__).resolve().parents[1] / "fixtures"
SEARCH = (FX / "search_tavuk_gogus.json").read_text(encoding="utf-8")
CATS = (FX / "categories.json").read_text(encoding="utf-8")
CAT_MEYVE = (FX / "category_meyve.json").read_text(encoding="utf-8")
HISTORY = (FX / "history.json").read_text(encoding="utf-8")

# Şubeleri arama cevabındaki tekliflerden türet (backend sadece istenen şubelerin fiyatlarını döndürür).
_depots = {}
for p in json.loads(SEARCH)["content"]:
    for o in p["productDepotInfoList"]:
        _depots.setdefault(o["depotId"], {"id": o["depotId"], "sellerName": o["depotName"], "marketName": o["marketAdi"],
                                          "location": {"lat": o.get("latitude"), "lon": o.get("longitude")}, "distance": 300.0})
NEAREST = list(_depots.values())

app = FastAPI()
J = "application/json"


@app.post("/api/v2/nearest")
async def nearest():
    return NEAREST


@app.post("/api/v2/search")
async def search(req: Request):
    b = await req.json()
    # Her anahtar kelimeye aynı örnek cevap (tavuk göğsü); "yokurun" bulunamayan ürünü taklit eder.
    return Response('{"numberOfFound":0,"content":[]}' if "yokurun" in b.get("keywords", "") else SEARCH, media_type=J)


@app.get("/api/v3/info/categories")
async def cats():
    return Response(CATS, media_type=J)


@app.post("/api/v3/searchByCategories")
async def by_cat(req: Request):
    b = await req.json()
    return Response(CAT_MEYVE if b.get("menu_category") == ["Meyve ve Sebze"] else SEARCH, media_type=J)


@app.post("/api/v2/searchByIdentity")
async def by_identity(req: Request):
    b = await req.json()
    ok = b.get("identityType") == "barcode" and b.get("identity") == "8690000000005"
    content = json.loads(SEARCH)["content"][4:5] if ok else []
    return {"numberOfFound": len(content), "content": content}


@app.post("/api/v3/price-history")
async def hist():
    return Response(HISTORY, media_type=J)


@app.get("/Service/api/v1/AutoSuggestion/Search")
async def geo_search(words: str):
    return JSONResponse([["İncivez Mh. Merkez Zonguldak", "Y", "", "", "İncivez Mh.", "Merkez", "Zonguldak", 31.7615, 41.4505]])


@app.get("/Service/api/v1/ReverseGeocode")
async def geo_rev(Lat: float, Lon: float):
    return {"Il_Adi": "Zonguldak", "Ilce_Adi": "Merkez", "Mahalle_Adi": "İncivez"}
