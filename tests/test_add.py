"""Serbest metin/konuşma ayrıştırma, liste bağlantısı ve barkod doğrulama (app/static/add.js)."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="node yok")
VOCAB = ["süt", "ekmek", "yumurta", "domates", "tavuk göğüs", "lor peyniri", "makarna"]


def js(expr, arg):
    code = f"require(process.argv[1]); const A = UcuzSepetAdd, x = JSON.parse(process.argv[2]), V = {json.dumps(VOCAB)}; console.log(JSON.stringify({expr}))"
    out = subprocess.run(["node", "-e", code, str(ROOT / "app/static/add.js"), json.dumps(arg)], capture_output=True, text=True, encoding="utf-8", check=True)
    return json.loads(out.stdout)


@pytest.mark.parametrize("text, want", [
    ("iki süt bir ekmek yumurta", {"süt": 2, "ekmek": 1, "yumurta": 1}),
    ("süt, yumurta, 2 ekmek", {"süt": 1, "yumurta": 1, "ekmek": 2}),
    ("yarım kilo domates ve 500 gram lor peyniri", {"domates": 1, "lor peyniri": 1}),
    ("bana üç paket makarna bir de tavuk göğüs ekle", {"makarna": 3, "tavuk göğüs": 1}),
    ("kırmızı lahana iki tane avokado", {"kırmızı lahana": 1, "avokado": 2}),
    ("", {}),
])
def test_parse(text, want):
    assert {i["name"]: i["qty"] for i in js("A.parseItems(x, V)", text)} == want


def test_link_roundtrip_and_garbage():
    items = [{"name": "yoğurt", "qty": 2}, {"name": "ıspanak", "qty": 1}]
    assert js("A.decodeList(A.encodeList(x))", items) == items
    for bad in ["", "!!", "AAAAAAA", "W10", "eyJhIjoxfQ"]:
        assert js("A.decodeList(x)", bad) == []


def test_barcode_checksum():
    assert js("x.map(A.validBarcode)", ["8690000000005", "8690000000004", "96385074", "abc", ""]) == [True, False, True, False, False]
