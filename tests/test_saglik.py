"""İçerik karşılaştırma: veri ayıklama kuralları ve cümle/sıralama mantığı."""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import saglik_veri as v  # noqa: E402

node = pytest.mark.skipif(not shutil.which("node"), reason="node yok")
BASE = {"code": "8690000000005", "product_name": "Kakaolu Fındık Kreması", "brands": "Marka,X", "quantity": "400 g", "nutriscore_grade": "e", "nova_group": "4",
        "categories_tags": "en:spreads,en:hazelnut-spreads", "ingredients_text": "x", "energy-kcal_100g": "540", "fat_100g": "31", "saturated-fat_100g": "10",
        "sugars_100g": "55", "salt_100g": "0.1", "proteins_100g": "6"}


def rows(*over):
    return v.compact([p for p in (v.convert({**BASE, **o}) for o in over) if p])


def test_convert_and_type():
    r = rows({})[0]
    assert r[0] == "8690000000005" and r[4] == "e" and r[12] == "surme" and r[13] == 1


def test_bad_records_dropped():
    assert v.convert({**BASE, "code": "12"}) is None
    assert v.convert({**BASE, "saturated-fat_100g": "60"}) is None                 # doymuş yağ > toplam yağ
    assert rows({"energy-kcal_100g": "110", "fat_100g": "6", "saturated-fat_100g": "2", "sugars_100g": "11"}) == []  # porsiyon değeri girilmiş
    assert rows({"nutriscore_grade": "unknown"})[0][13] == 0                       # notu yoksa listelenmez
    assert rows({"product_name": "Hazelnut spread with milk"})[0][13] == 0         # yabancı adlı


def js(expr, arg):
    code = f"require(process.argv[1]); const S = UcuzSepetSaglik, x = JSON.parse(process.argv[2]); console.log(JSON.stringify({expr}))"
    out = subprocess.run(["node", "-e", code, str(ROOT / "app/static/saglik.js"), json.dumps(arg)], capture_output=True, text=True, encoding="utf-8", check=True)
    return json.loads(out.stdout)


@node
def test_sentence_and_rank():
    data = rows({}, {"code": "8690000000012", "product_name": "Şekersiz Ezme", "nutriscore_grade": "c", "sugars_100g": "4", "saturated-fat_100g": "3"})
    assert js("S.sentence(S.unpack(x))", next(r for r in data if r[4] == "e")) == "Şekeri ve doymuş yağı çok."
    assert js("S.byType(x.map(S.unpack), 'surme').map((p) => p.grade)", data) == ["c", "e"]
    assert js("S.better(x.map(S.unpack), S.unpack(x.find((r) => r[4] === 'e')))", data) == 1
    assert js("[S.typeOf('çay'), S.typeOf('Bisküvi'), S.typeOf('krem çikolata'), S.typeOf('nutella')]", None) == ["cay", "biskuvi", "surme", None]
    assert js("[S.unpack(['x']), S.unpack(null)]", None) == [None, None]


@node
def test_shipped_data_covers_every_type():
    d = json.loads((ROOT / "app/static/data/saglik.json").read_text(encoding="utf-8"))
    keys = js("S.TYPES.map((t) => t[0])", None)
    have = {r[12] for r in d["p"] if r[13]}
    assert set(keys) - {"cay"} <= have and set(v.TYPES) == set(keys) - {"cay"}
