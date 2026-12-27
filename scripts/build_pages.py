"""GitHub Pages için statik sürüm üretir (sunucu gerektirmez).

Kullanım:  python scripts/build_pages.py [çıktı_klasörü]   (varsayılan: dist)

- app/static/* -> <çıktı>/static/
- index.html -> <çıktı>/index.html : "direct" modu açılır (istekler tarayıcıdan doğrudan marketfiyati API'sine gider)
  ve sunucu başlığı yerine aynı CSP bir <meta> etiketiyle uygulanır.
- sw.js kök dizine konur ki tüm siteyi kapsasın.
"""
import hashlib
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "app" / "static"

# Pages özel başlık gönderemez; CSP meta ile verilir (frame-ancestors meta'da desteklenmez).
CSP = ("default-src 'self'; img-src 'self' https://cdn.marketfiyati.org.tr https://images.unsplash.com data:; "
       "style-src 'self' 'unsafe-inline'; script-src 'self'; "
       "connect-src 'self' https://api.marketfiyati.org.tr https://harita.marketfiyati.org.tr https://images.unsplash.com; "
       "worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'")
HEAD_INJECT = (f'<meta http-equiv="Content-Security-Policy" content="{CSP}">\n'
               '<meta name="referrer" content="no-referrer">\n'
               '<meta name="us-mode" content="direct">\n'
               '<link rel="preconnect" href="https://api.marketfiyati.org.tr" crossorigin>\n')


def build(out: Path) -> None:
    out = out.resolve()
    if out == ROOT or out == SRC:
        raise SystemExit("Çıktı klasörü proje kökü olamaz.")
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(SRC, out / "static", ignore=shutil.ignore_patterns("index.html", "sw.js", "__pycache__"))
    html = (SRC / "index.html").read_text(encoding="utf-8")
    marker = '<meta charset="utf-8">\n'
    if marker not in html:
        raise SystemExit("index.html beklenen biçimde değil (charset meta bulunamadı).")
    (out / "index.html").write_text(html.replace(marker, marker + HEAD_INJECT, 1), encoding="utf-8")
    # Sayfa önce önbellekten açılır; yeni sürümün fark edilmesi için sw.js her içerik değişiminde değişmeli.
    # Haftalık veri dosyası dahil edilmez: o kendi başına tazelenir.
    h = hashlib.sha256()
    for f in sorted(x for x in SRC.rglob("*") if x.is_file() and "data" not in x.relative_to(SRC).parts and "__pycache__" not in x.parts):
        h.update(f.read_bytes())
    h.update(HEAD_INJECT.encode())
    sw = (SRC / "sw.js").read_text(encoding="utf-8")
    ver = re.search(r'const VER = "(us-v\d+)"', sw)
    if not ver:
        raise SystemExit("sw.js içinde VER bulunamadı.")
    (out / "sw.js").write_text(sw.replace(ver[0], f'const VER = "{ver[1]}-{h.hexdigest()[:8]}"', 1), encoding="utf-8")
    (out / ".nojekyll").write_text("")  # Jekyll işlemesin
    (out / "404.html").write_text((out / "index.html").read_text(encoding="utf-8"), encoding="utf-8")
    print(f"Statik sürüm hazır: {out}")


if __name__ == "__main__":
    build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist")
