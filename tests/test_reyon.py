"""Reyon kuralları: benzer kelimeler yanlış reyona düşmemeli."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
CASES = {"domates": "sebze", "domates salçası": "temel", "taze fasulye": "sebze", "kuru fasulye": "bakliyat", "sivri biber": "sebze", "pul biber": "temel",
         "süt": "sut", "sütlü çikolata": "atistir", "yulaf sütü": "sut", "bal": "kahvalti", "balık": "et", "zeytin": "kahvalti", "zeytinyağı": "temel",
         "tavuk göğüs": "et", "tavuk suyu": "temel", "şeftali suyu": "icecek", "çamaşır suyu": "temizlik", "kola": "icecek", "kolonya": "temizlik",
         "un": "temel", "KIRMIZI MERCİMEK": "bakliyat", "tereyağı": "sut", "ülker": "diger", "<b>": "diger"}


@pytest.mark.skipif(not shutil.which("node"), reason="node yok")
def test_aisles():
    js = """require(process.argv[1]); const R = globalThis.UcuzSepetReyon, c = JSON.parse(process.argv[2]);
    console.log(JSON.stringify({ a: Object.fromEntries(c.map((k) => [k, R.aisleOf(k)])), brand: R.aisleOf("ülker", "Bisküvi ve Kraker"),
      order: R.group(["süt", "elma", "muz"], (x) => x).map((g) => [g.key, g.items]) }))"""
    out = json.loads(subprocess.run(["node", "-e", js, str(ROOT / "app/static/reyon.js"), json.dumps(list(CASES))], capture_output=True, text=True, check=True).stdout)
    assert out["a"] == CASES
    assert out["brand"] == "atistir"  # ad tanınmazsa servisin kategorisi kullanılır
    assert out["order"] == [["sebze", ["elma", "muz"]], ["sut", ["süt"]]]
