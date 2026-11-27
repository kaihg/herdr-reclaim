// S9 spike：herdr 的 image() 能不能當點陣地圖的素材（美術換點陣圖前的三個問題）。
//   1. 縮放取樣：herdr 有 `zoom` 設定（預設 1.2），邏輯 64 px 在 1 倍螢幕上是 76.8 實體像素。
//      比較「不補償」與「尺寸除以 zoom」（= 實體 1:1）時像素是否銳利、格與格之間有沒有接縫。
//   2. 效能：每格一張地面＋道路疊圖＋建築，每 33 ms 重繪一次並整片平移（模擬捲動）；
//      畫面上寫 JS 建樹時間與實際 render 頻率（render 慢下來，timer 的 33 ms 就追不上）。
//   3. 路徑快取：`s9/swap.png` 由 run.sh 在執行中換掉內容；第三階段改用新檔名 `s9/swap-v2.png`。
//
// 素材路徑以 app home（HERDR_APP_HOME）為根，不是 mod 目錄（第一輪 app.log 的 gpui_shell::assets 警告）。
// 素材放在 mod 目錄外才不會在換檔時觸發 mod 重載。
import { View, div, image } from "gpui-kit";
import { settings } from "herdr";

const W = 64, H = 32;
const T = "mods/s9-pixel-image/t/";
// 每一階段：格數、是否依 zoom 補償、是否用外擴 1 像素的素材。
const PHASES = [
  { n: 16, comp: false, bleed: false },
  { n: 16, comp: true, bleed: false },
  { n: 16, comp: true, bleed: true },
  { n: 48, comp: true, bleed: true },
];
const PHASE_MS = 6000;
const now = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());

export default class Probe extends View {
  init(_props, cx) {
    this.started = Date.now();
    this.tick = 0;
    this.stats = PHASES.map(() => null);
    this.zoom = Number(settings()?.zoom) || 1;
    cx.timer.every(33, (cx) => { this.tick++; cx.notify(); });
  }

  phaseIndex() {
    return Math.min(PHASES.length - 1, Math.floor((Date.now() - this.started) / PHASE_MS));
  }

  render() {
    const t0 = now();
    const i = this.phaseIndex();
    const p = PHASES[i];
    const grid = this.grid(p);
    const ms = now() - t0;
    const s = (this.stats[i] ??= { count: 0, sum: 0, max: 0, elements: grid.count, from: Date.now() });
    s.count++; s.sum += ms; s.max = Math.max(s.max, ms);
    const line = this.stats.map((st, k) => st && `P${k} N=${PHASES[k].n} 元素 ${st.elements} 建樹 avg ${(st.sum / st.count).toFixed(1)} max ${st.max.toFixed(1)} ms render ${(st.count / Math.max(0.001, (Date.now() - st.from) / 1000)).toFixed(1)}/s`)
      .filter(Boolean).join(" | ");
    return div().size_full().bg("#121216").text_color("#e0e0e0").text_size(11).flex().flex_col().overflow_hidden()
      .child(div().p(4).child(`S9 P${i} N=${p.n} comp=${p.comp} bleed=${p.bleed} zoom=${this.zoom} tick ${this.tick}`))
      .child(div().p(4).child(line))
      .child(this.sampling(i))
      .child(grid.el);
  }

  sampling(i) {
    const z = this.zoom;
    const box = (label, el) => div().flex().flex_col().gap(2).p(4).child(div().child(label)).child(el);
    return div().flex().flex_row().gap(8).p(4).bg("#202028")
      .child(box("1x@64", image(`${T}checker-1x.png`).w(W).h(H)))
      .child(box("1x@64/z", image(`${T}checker-1x.png`).w(W / z).h(H / z)))
      .child(box("1x@128/z", image(`${T}checker-1x.png`).w(2 * W / z).h(2 * H / z)))
      .child(box("2xfile@128/z", image(`${T}checker-2x.png`).w(2 * W / z).h(2 * H / z)))
      .child(box("house/z", image(`${T}house.png`).w(96 / z).h(96 / z)))
      .child(box(i >= 2 ? "swap-v2" : "swap", image(i >= 2 ? "s9/swap-v2.png" : "s9/swap.png").w(W).h(H)));
  }

  grid({ n, comp, bleed }) {
    const z = comp ? this.zoom : 1;
    const tw = W / z, th = H / z;
    const shift = (this.tick % 32) / z;
    const layer = div().relative().size_full();
    let count = 0;
    const place = (el, x, y, w, h, lift = 0) => {
      count++;
      const c = n / 2;
      return el.absolute()
        .left(((x - c) - (y - c)) * (tw / 2) + 420 / z - shift)
        .top(((x - c) + (y - c)) * (th / 2) + 160 / z - lift)
        .w(w).h(h);
    };
    const road = (x, y) => x % 4 === 0 || y % 4 === 0;
    const g = bleed ? "grass-b" : "grass-";
    const r = bleed ? "road-b" : "road-";
    // 三層：地面 → 道路 → 建築（外擴的地面才不會蓋到前一格的路面）。
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
      layer.child(place(image(`${T}${g}${(x * 7 + y * 3) % 3}.png`), x, y, tw, th));
    }
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
      if (!road(x, y)) continue;
      const mask = (road(x, y - 1) && y > 0 ? 1 : 0) | (road(x + 1, y) && x < n - 1 ? 2 : 0)
        | (road(x, y + 1) && y < n - 1 ? 4 : 0) | (road(x - 1, y) && x > 0 ? 8 : 0);
      layer.child(place(image(`${T}${r}${String(mask).padStart(2, "0")}.png`), x, y, tw, th));
    }
    // 建築：每個街區一棟 2×1（96×96 圖，底部菱形對齊占地）。
    for (let x = 1; x < n - 1; x += 4) for (let y = 1; y < n - 1; y += 4) {
      layer.child(place(image(`${T}house.png`), x, y, 96 / z, 96 / z, 48 / z));
    }
    return { el: div().flex_1().overflow_hidden().child(layer), count };
  }
}
