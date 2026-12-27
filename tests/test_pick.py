"""Ürün seçim mantığı (app/static/pick.js), gerçek marketfiyati kayıtlarından alınmış ürün adlarıyla."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="node yok")
JS = """
require(process.argv[1]); const inp = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const r = UcuzSepetPick.comparableProducts(inp.products, inp.kw);
console.log(JSON.stringify(r.comparable.map((p) => p.title)));
"""


def pick(kw, products=None):
    products = products or json.loads((ROOT / "tests/fixtures/products_real.json").read_text(encoding="utf-8"))
    out = subprocess.run(["node", "-e", JS, str(ROOT / "app/static/pick.js")], input=json.dumps({"kw": kw, "products": products}),
                         capture_output=True, text=True, encoding="utf-8", check=True)
    return json.loads(out.stdout)


def prod(title, price, per_unit, unit="kg", cat="X"):
    return {"title": title, "mainCategory": cat, "offers": [{"price": price, "unitPriceValue": per_unit, "unit": unit}]}


@pytest.mark.parametrize("kw, bad", [
    ("tavuk göğüs", r"soslu|acılı|çıtır|döner|ızgara|tatlı|pakmaya"),
    ("krema", r"bitkisel|fındık|pasta|sütlü"),
    ("süt", r"milkshake|çikolata|kakao"),
    ("bal", r"balık|ballı"),
    ("limon", r"suyu|kolonya|limonata"),
    ("domates", r"salça"),
    ("sucuk", r"acılı"),
])
def test_wrong_products_excluded(kw, bad):
    titles = pick(kw)
    assert titles and not [t for t in titles if re.search(bad, t.lower())]


def test_explicit_word_wins():
    assert pick("acılı sucuk") == ["Torku Acılı Sucuk 225 Gr"]


def test_brand_search_keeps_jars():
    assert any("750 Gr" in t for t in pick("nutella"))


def test_bulk_pack_does_not_win():
    ps = [prod("Zeytinyağı 1 Lt", 300, 300), prod("Zeytinyağı 500 Ml", 170, 340), prod("Zeytinyağı 1 Lt B", 310, 310), prod("Zeytinyağı 5 Lt", 1000, 200)]
    assert pick("zeytinyağı", ps)[0] == "Zeytinyağı 1 Lt" and "Zeytinyağı 5 Lt" not in pick("zeytinyağı", ps)


def test_never_empty_when_nothing_matches():
    assert pick("bilinmeyen", [prod("Soslu Bir Şey", 10, 10)]) == ["Soslu Bir Şey"]


def test_every_preset_keyword_known():
    """Hazır paket ve tariflerdeki her kelimenin beklenen kategorisi olmalı."""
    app = (ROOT / "app/static/app.js").read_text(encoding="utf-8")
    data = app[app.index("const PRESETS"):app.index("const IMG")]
    js = (ROOT / "app/static/pick.js").read_text(encoding="utf-8")
    kws = set(re.findall(r'\["([^"]+)", [\d.]+', data))
    assert len(kws) > 40 and not [k for k in kws if f'"{k}"' not in js]
    tree = json.loads((ROOT / "tests/fixtures/categories.json").read_text(encoding="utf-8"))
    names = {k["name"] for c in tree["content"] for k in c.get("children", [])}
    block = js[js.index("const CAT = {"):js.index("const EXPECT")]
    assert not [c for c in re.findall(r'"([^"]+)": \[', block) if c not in names]


def test_cap_keeps_every_store():
    ps = [prod(f"Krema {i}", 50 + i, 250 + i * 5) for i in range(15)]
    for i, p in enumerate(ps):
        p["offers"][0]["depotId"] = "bim-1" if i < 14 else "migros-1"
    got = pick("krema", ps)
    assert len(got) == 13 and "Krema 14" in got and "Krema 13" not in got
