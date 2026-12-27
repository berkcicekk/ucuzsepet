"""Open Food Facts dökümünden Türkiye'de satılan ürünlerin besin verisini ayıklar -> app/static/data/saglik.json

Haftada bir GitHub Actions'ta çalışır (.github/workflows/saglik.yml). Toplu kullanım için API yerine resmî döküm okunur;
dosya diske yazılmadan akıtılır. Veri: Open Food Facts, ODbL 1.0 (https://world.openfoodfacts.org).
"""
import csv
import gzip
import json
import re
import sys
import urllib.request
from collections import Counter
from pathlib import Path

URL = "https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz"
OUT = Path(__file__).resolve().parents[1] / "app" / "static" / "data"
NUT = {"kcal": "energy-kcal_100g", "fat": "fat_100g", "sat": "saturated-fat_100g", "sugar": "sugars_100g", "salt": "salt_100g",
       "prot": "proteins_100g", "fib": "fiber_100g"}
LIMIT = {"kcal": 950, "fat": 100, "sat": 100, "sugar": 100, "salt": 100, "prot": 100, "fib": 100}


def num(v, top):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return round(x, 2) if 0 <= x <= top else None  # olanaksız değeri at (gönüllü verisi)


def tags(v, lang="en"):
    return [t.split(":", 1)[1] for t in (v or "").split(",") if t.startswith(lang + ":")]


def convert(r):
    name = re.sub(r"\s+", " ", (r.get("product_name") or "").strip())[:90]
    code = (r.get("code") or "").strip()
    if len(name) < 3 or not re.fullmatch(r"\d{8,13}", code):
        return None
    n = {k: num(r.get(c), LIMIT[k]) for k, c in NUT.items()}
    if n["sat"] is not None and n["fat"] is not None and n["sat"] > n["fat"] + 0.5:
        return None  # tutarsız kayıt
    grade = (r.get("nutriscore_grade") or "").strip().lower()
    ana = r.get("ingredients_analysis_tags") or ""
    return {"c": code, "n": name, "b": (r.get("brands") or "").split(",")[0].strip()[:40], "q": (r.get("quantity") or "").strip()[:20],
            "g": grade if grade in "abcde" and len(grade) == 1 else "", "v": int(float(r["nova_group"])) if (r.get("nova_group") or "").strip() else 0,
            "a": tags(r.get("additives_tags"))[:20], "t": tags(r.get("categories_tags"))[:12],
            "al": tags(r.get("allergens"))[:10], "p": 1 if "en:palm-oil," in ana + "," else 0 if "en:palm-oil-free" in ana else -1,
            "i": 1 if (r.get("ingredients_text") or "").strip() else 0, "u": n}


def main():
    csv.field_size_limit(sys.maxsize)
    req = urllib.request.Request(URL, headers={"User-Agent": "UcuzSepet/1.0 (https://github.com/berkcicekk/ucuzsepet)"})
    rows, seen, total = [], 0, 0
    with urllib.request.urlopen(req, timeout=120) as resp, gzip.open(resp, "rt", encoding="utf-8", errors="replace", newline="") as f:
        rd = csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE)
        head = next(rd)
        ci = head.index("countries_tags")
        for row in rd:
            total += 1
            if len(row) <= ci or "en:turkey" not in row[ci]:
                continue
            seen += 1
            p = convert(dict(zip(head, row)))
            if p:
                rows.append(p)
    if seen < 1000:
        raise SystemExit(f"Beklenenden az ürün ({seen}); eski dosya korunuyor.")
    full = [p for p in rows if all(p["u"][k] is not None for k in ("sat", "sugar", "salt"))]
    cat = Counter(t for p in full for t in p["t"])
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "saglik.json").write_text(json.dumps({"n": len(full), "p": full}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    stats = {"dokum": total, "turkiye": seen, "adli": len(rows), "besin_tam": len(full), "nutriscore": sum(bool(p["g"]) for p in full),
             "icindekiler": sum(p["i"] for p in full), "katki": sum(bool(p["a"]) for p in full), "tr869": sum(p["c"][:3] in ("868", "869") for p in full),
             "kategoriler": cat.most_common(150)}
    (OUT / "saglik-ozet.json").write_text(json.dumps(stats, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in stats.items() if k != "kategoriler"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
