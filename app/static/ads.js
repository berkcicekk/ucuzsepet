// UcuzSepet reklam katmanı. Uygulama reklam ağını tanımaz, yalnızca buradaki iki işlevi çağırır:
//   banner(kutu)  -> kutuya küçük reklam koyar
//   rewarded()    -> true: izlendi, false: kullanıcı yarıda kapattı, null: gösterilecek reklam yok
// Ağ bağlanana kadar MODE "off": hiçbir alan görünmez, hiçbir özellik kilitlenmez.
// Önizleme: adresin sonuna ?reklam=demo ekle (yalnızca o açılışta, yalnızca o kişide).
(() => {
  "use strict";
  const MODE = "off"; // "off" | "live"
  const demo = new URLSearchParams(location.search).get("reklam") === "demo";
  const mode = demo ? "demo" : MODE;
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  const demoAds = {
    banner(box) { box.append(make("span", "ad-demo", "Örnek reklam")); },
    rewarded() {
      return new Promise((res) => {
        const d = make("dialog", "ad-full"), left = make("b", "", "5"), x = make("button", "", "Vazgeç");
        x.type = "button"; d.setAttribute("aria-label", "Örnek reklam");
        d.append(make("p", "", "Örnek reklam"), left, x); document.body.append(d);
        let n = 5;
        const t = setInterval(() => { left.textContent = String(--n); if (n <= 0) end(true); }, 1000);
        const end = (ok) => { clearInterval(t); d.remove(); res(ok); };
        x.addEventListener("click", () => end(false));
        d.addEventListener("cancel", (e) => { e.preventDefault(); end(false); });
        d.showModal();
      });
    },
  };
  // Gerçek ağ buraya bağlanacak. Bağlanana kadar "live" seçilse bile kimse kilitli kalmaz.
  const liveAds = { banner(box) { box.hidden = true; }, async rewarded() { return null; } };
  const net = mode === "demo" ? demoAds : liveAds;

  window.UcuzSepetAds = {
    on: mode !== "off",
    banner(box) { try { net.banner(box); } catch { box.hidden = true; } }, // reklam hatası uygulamayı bozmasın
    async rewarded() { try { return await net.rewarded(); } catch { return null; } },
  };
})();
