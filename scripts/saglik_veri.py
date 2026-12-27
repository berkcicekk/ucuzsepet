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
from datetime import date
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


# Uygulamadaki türler: anahtar -> (gereken etiketlerden biri, bulunmaması gereken etiketler, adda geçmemesi gerekenler)
TYPES = {
    "surme": ({"chocolate-spreads", "hazelnut-spreads", "cocoa-and-hazelnuts-spreads"}, set(), r"recel|jam|honey|\bbal\b"),
    "fistik": ({"peanut-butters"}, set(), r""),
    "biskuvi": ({"biscuits", "biscuits-and-crackers"}, {"wafers", "cakes", "crackers-appetizers", "breads"}, r"gofret|wafer|kraker|grissini|\bkek\b"),
    "gofret": ({"wafers"}, set(), r""),
    "kek": ({"cakes"}, {"biscuits"}, r"biskuvi"),
    "cikolata": ({"chocolates"}, {"biscuits", "wafers", "spreads"}, r"gofret|biskuvi|surulebilir|krema"),
    "gevrek": ({"breakfast-cereals"}, {"bars"}, r"\bbar\b"),
    "cips": ({"crisps", "chips-and-fries"}, {"frozen-foods"}, r"parmak patates|dondurulmus"),
    "yogurt": ({"yogurts"}, {"drinks", "doogh-and-ayran", "ayran"}, r"ayran|\bsut\b|kefir|quark"),
    "sut": ({"milks"}, {"yogurts", "doogh-and-ayran"}, r"ayran|yogurt|kefir|toz"),
    "peynir": ({"cheeses"}, set(), r""),
    "gazli": ({"sodas", "colas", "carbonated-drinks"}, {"waters", "mineral-waters", "carbonated-waters"}, r"maden suyu|soda$"),
    "meyvesuyu": ({"fruit-juices", "juices-and-nectars", "fruit-based-beverages"}, {"sodas"}, r"gazli|gazoz"),
    "sogukcay": ({"iced-teas"}, set(), r""),
    "dondurma": ({"ice-creams"}, set(), r""),
    "ketcap": ({"ketchup", "mayonnaises"}, set(), r""),
}
# 100 g/ml için türün alabileceği kalori aralığı: porsiyon değeri girilmiş kayıtlar sıralamayı bozmasın.
KCAL = {"surme": (430, 700), "fistik": (450, 720), "biskuvi": (340, 600), "gofret": (420, 620), "kek": (300, 520), "cikolata": (400, 680), "gevrek": (300, 520),
        "cips": (360, 600), "yogurt": (25, 220), "sut": (20, 110), "peynir": (50, 480), "gazli": (0, 60), "meyvesuyu": (0, 80), "sogukcay": (0, 50),
        "dondurma": (90, 400), "ketcap": (20, 750)}
FOLD = str.maketrans("ıçğöşüâîû", "icgosuaiu")
# Gönüllüler bazı adları yabancı dilde girmiş: listede göstermeyiz (barkodla bakınca yine bulunur).
FOREIGN = re.compile(r"\b(spread|milk|with|and|chocolate|cocoa|hazelnut|apple|flavou?red|biscuits?|cake|drink|juice|nectar|yogh?urt with|cheese|creme|cream|butter|"
                     r"strawberry|orange|raspberry|lemon|cherry|chips|potato|the|of|al|di|de|mit|und|avec|et|suc|cu|pour|lait|ice|wafers?|filled|coated|dark|white|sauce|"
                     r"hot|sweet|classic with|natural|fresh|whole|low fat|bar with|sour|soft|carbonated|flavor|haselnuss\w*|gaufrettes?|aux?|noisettes?|cacao|zucker|mint|coconut|banana)\b")


def fold(s):
    return s.replace("İ", "i").replace("I", "ı").lower().translate(FOLD)


def kind(p):
    t, n = set(p["t"]), fold(p["n"])
    for k, (need, no, bad) in TYPES.items():
        if t & need and not t & no and not (bad and re.search(bad, n)):
            return k
    return ""


def plausible(p, k):
    u = p["u"]
    if not k:
        return True
    lo, hi = KCAL[k]
    if u["kcal"] is None or not lo <= u["kcal"] <= hi:
        return False
    # Şeker, yağ ve proteinin tek başına verdiği kalori toplamı aşamaz
    return 4 * u["sugar"] + 9 * (u["fat"] or u["sat"]) + 4 * (u["prot"] or 0) <= u["kcal"] * 1.2 + 15 and not (k == "peynir" and u["salt"] == 0)


def compact(full):
    """Tarayıcıya giden sade biçim: [barkod, ad, marka, miktar, not, işlenme, katkı sayısı, palm, kcal, şeker, doymuş yağ, tuz, tür, listede göster]"""
    out, seen = [], set()
    for p in sorted(full, key=lambda x: (-len(x["a"]) - x["i"], x["c"])):
        k, n = kind(p), fold(p["n"])
        if not plausible(p, k):
            continue
        key = (k, fold(p["b"]), re.sub(r"[^a-z0-9]", "", n.replace(fold(p["b"]), "")))
        show = int(bool(k and p["g"] and p["b"] and p["c"][:3] in ("868", "869") and not FOREIGN.search(n) and re.search(r"[a-z]{3}", n) and key not in seen))
        if show:
            seen.add(key)
        u = p["u"]
        out.append([p["c"], p["n"], p["b"], p["q"], p["g"], p["v"], len(p["a"]) if p["i"] else -1, int(p["p"] == 1), u["kcal"], u["sugar"], u["sat"], u["salt"], k, show])
    return out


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
    small = compact(full)
    cat = Counter(t for p in full for t in p["t"])
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "saglik.json").write_text(json.dumps({"at": date.today().isoformat(), "p": small}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    stats = {"dokum": total, "turkiye": seen, "adli": len(rows), "besin_tam": len(full), "nutriscore": sum(bool(p["g"]) for p in full),
             "icindekiler": sum(p["i"] for p in full), "katki": sum(bool(p["a"]) for p in full), "tr869": sum(p["c"][:3] in ("868", "869") for p in full),
             "turler": Counter(x[12] for x in small if x[13]).most_common(),
             "kategoriler": cat.most_common(150)}
    print(json.dumps({k: v for k, v in stats.items() if k != "kategoriler"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
