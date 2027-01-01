"""Sepet planı, raf fiyatı ve 90 gün etiketi: parayı etkileyen hesaplar."""
import itertools
import json
import random
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="node yok")


def js(body, arg=None):
    code = "require(process.argv[1]); const P = globalThis.UcuzSepetPlan, A = JSON.parse(require('fs').readFileSync(0, 'utf8')); console.log(JSON.stringify((() => {" + body + "})()))"
    r = subprocess.run(["node", "-e", code, str(ROOT / "app/static/plan.js")], input=json.dumps(arg), capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def prod(pid, offers, size=1, unit="kg"):
    o = [{"depotId": d, "price": pr, "unitPriceValue": pr / size, "unitPrice": f"{pr / size:.2f} ₺/Kg", "unit": unit} for d, pr in offers.items()]
    return {"id": pid, "offers": sorted(o, key=lambda x: x["price"])}


def row(pick, *others, qty=1, **kw):
    return {"pick": pick, "comparable": [pick, *others], "qty": qty, **kw}


PLAN = "return A.k.map((k) => P.plan(A.rows, k).map((b) => b && [b.p.id, b.o.depotId]))"


def test_limits():
    rows = [row(prod("a", {"X": 10, "Y": 12, "Z": 30})), row(prod("b", {"Y": 20, "Z": 21})), row(prod("c", {"Z": 5, "X": 9}))]
    free, two, one = js(PLAN, {"rows": rows, "k": [0, 2, 1]})
    assert free == [["a", "X"], ["b", "Y"], ["c", "Z"]]
    assert one == [["a", "Z"], ["b", "Z"], ["c", "Z"]]      # hepsini bulan tek şube, daha pahalı olsa da
    assert two == [["a", "X"], ["b", "Z"], ["c", "Z"]]      # X+Z 36, X+Y 39, Y+Z 37


def test_missing_remembered_and_sizes():
    # Hiçbir şube hepsini bulamıyorsa en çok bulan seçilir, eksik satır null kalır
    assert js(PLAN, {"rows": [row(prod("a", {"X": 1})), row(prod("b", {"Y": 1, "X": 9})), row(prod("c", {"Q": 1}))], "k": [1]}) == [[["a", "X"], ["b", "X"], None]]
    # Hatırlanan ürün o şubede varsa ucuz muadili onun yerine geçmez
    r = row(prod("a", {"X": 10}), prod("b", {"X": 5}), remembered=True)
    assert js(PLAN, {"rows": [r], "k": [1]}) == [[["a", "X"]]]
    # Birimi bilinmeyen farklı ürün kıyaslanmaz; çok farklı boy ancak başka yoksa seçilir
    odd = prod("u", {"X": 1}); odd["offers"][0]["unitPriceValue"] = None
    assert js(PLAN, {"rows": [row(prod("a", {"Y": 10}), odd), row(prod("z", {"X": 3}))], "k": [2]}) == [[["a", "Y"], ["z", "X"]]]
    assert js(PLAN, {"rows": [row(prod("a", {"Y": 10}), prod("big", {"X": 45}, 5), prod("same", {"X": 11}))], "k": [1]}) == [[["a", "Y"]]]
    assert js(PLAN, {"rows": [{"pick": None, "comparable": [], "qty": 1}], "k": [0, 1, 2]}) == [[None]] * 3


def test_plan_matches_brute_force():
    rnd = random.Random(7)
    for _ in range(40):
        depots = "ABCDEF"
        rows = [row(prod(f"p{i}", {d: rnd.randint(5, 90) for d in rnd.sample(depots, rnd.randint(1, 5))}), qty=rnd.randint(1, 3)) for i in range(6)]
        for k in (1, 2):
            best = min((sum(r["pick"]["offers"] != [] and not any(o["depotId"] in s for o in r["pick"]["offers"]) for r in rows),
                        sum(min((o["price"] for o in r["pick"]["offers"] if o["depotId"] in s), default=0) * r["qty"] for r in rows))
                       for s in itertools.combinations(depots, k))
            got = js("const b = P.plan(A.rows, A.k); return [b.filter((x) => !x).length, b.reduce((t, x, i) => t + (x ? x.o.price * A.rows[i].qty : 0), 0), new Set(b.filter(Boolean).map((x) => x.o.depotId)).size]", {"rows": rows, "k": k})
            assert got[0] == best[0] and got[1] == pytest.approx(best[1]) and got[2] <= k


def test_same_amount():
    # 30'lu yumurta 150 ₺ seçiliyken 10'lu 60 ₺: kasada az ama aynı miktar 180 ₺ eder
    r = row(prod("y30", {"X": 150}, 30, "adet"), prod("y10", {"Y": 60}, 10, "adet"))
    assert js("return [P.sameAmount(A, A.pick, A.pick.offers[0]), P.sameAmount(A, A.comparable[1], A.comparable[1].offers[0])]", r) == [150, pytest.approx(180)]


def test_shelf_price():
    out = js("""const p = A, s = {}, now = 1e12, o = p.offers[0], k = P.keyOf(p, o), snap = () => p.offers.map((x) => [x.depotId, x.price, +x.unitPriceValue.toFixed(2)]);
      s[k] = { price: 30, was: 20, at: now }; P.applyShelf([p, p], s, now); const a = snap(); P.applyShelf([p], s, now); const twice = snap(), txt = o.unitPrice;
      const back = JSON.parse(JSON.stringify(p)); P.applyShelf([back], s, now + 8 * 864e5); const old = back.offers.map((x) => x.price), left = Object.keys(s).length;
      s[k] = { price: 30, was: 20, at: now }; const fresh = { id: p.id, offers: [{ depotId: "X", price: 22, unitPriceValue: 44, unitPrice: "44,00 ₺/Kg" }] }; P.applyShelf([fresh], s, now);
      return { a, twice, txt, old, left, fresh: fresh.offers[0].price, drop: Object.keys(s).length };""", prod("a", {"X": 20, "Y": 25}, 0.5))
    assert out["a"] == out["twice"] == [["Y", 25, 50], ["X", 30, 60]]   # düzeltilen pahalandı, sıra değişti; iki kez uygulamak bozmaz
    assert out["txt"] == "60,00 ₺/Kg"
    assert out["old"] == [20, 25] and out["left"] == 0                   # 7 gün sonra servis fiyatına döner
    assert out["fresh"] == 22 and out["drop"] == 0                       # servis fiyatı yenilendiyse eski düzeltme düşer


def test_parse_price():
    cases = {"24,95": 24.95, "24.95": 24.95, "₺25": 25, "1.249,90": 1249.9, "1.249": 1249, "12,5 TL": 12.5, "": None, "abc": None, "0": None, "-5": None, "1e9": None, "5,5,5": None, "9999999": None}
    assert js("return A.map((x) => P.parsePrice(x))", list(cases)) == list(cases.values())


def test_season():
    assert js("return [P.season(90, P.stats(A)), P.season(100, P.stats(A)), P.season(106, P.stats(A)), P.season(90, P.stats(A.slice(0, 13))), P.season(null, P.stats(A))]", [100] * 30) == ["ucuz", "normal", "pahali", None, None]
