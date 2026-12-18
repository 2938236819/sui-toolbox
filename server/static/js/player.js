// 精灵预览：结果是一串帧的工具（切帧 / 抠背景 / 帧插值 / 帧对齐），跑完在结果区左侧按顺序播放。
// ui.js 的 renderResult 调 showPlayer / hidePlayer。速度和缩放记在这个浏览器里，下次沿用。
const KEY = "sui-player";
let pref = { fps: 10, zoom: "fit" }; // 默认：每秒 10 帧、缩放「适应」（整张放进预览框）
try { pref = { ...pref, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { /* 没存过或存坏了：用默认 */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch { /* 浏览器不让存：这次生效就行 */ } };
const icon = (id, cls = "icon") => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const chev = (d) => `<svg class="icon icon--${d}" aria-hidden="true"><use href="#i-chevron"/></svg>`;

let el, img, no, go, fpsEl, loopEl;
let list = [], i = 0, loop = 0, playing = false, raf = 0, acc = 0, was = 0, onShot = null;

function mount() {
  document.body.insertAdjacentHTML("afterbegin", `<svg class="sprite" aria-hidden="true"><symbol id="i-pause" viewBox="0 0 24 24"><path d="M8.5 5v14M15.5 5v14"/></symbol></svg>`);
  document.querySelector("#result .card__head").insertAdjacentHTML("afterend", `
    <div class="player" id="player" hidden>
      <span class="player__title">动画预览</span>
      <div class="player__view">
        <div class="player__stage checker"><img alt=""></div>
        <span class="player__no"></span>
      </div>
      <div class="player__bar">
        <button class="pbtn pbtn--go" type="button" data-p="play" title="播放 / 暂停" aria-label="播放或暂停"></button>
        <button class="pbtn" type="button" data-p="prev" title="上一帧" aria-label="上一帧">${chev("left")}</button>
        <button class="pbtn" type="button" data-p="next" title="下一帧" aria-label="下一帧">${chev("right")}</button>
        <button class="pbtn pbtn--grp" type="button" data-p="gprev" title="跳到上一组（切帧里就是上一行）">上一组</button>
        <button class="pbtn pbtn--grp" type="button" data-p="gnext" title="跳到下一组（切帧里就是下一行）">下一组</button>
      </div>
      <div class="player__bar">
        <label class="player__lab">速度<input class="player__range" type="range" min="1" max="30" step="1" aria-label="每秒几帧"><b class="player__fps"></b>帧/秒</label>
        <label class="player__lab" title="分成几帧一组循环播放；留空 = 全部帧连着播">每组<input class="pnum" type="number" min="1" placeholder="全部" aria-label="每组几帧">帧</label>
      </div>
      <div class="player__bar">
        <span class="player__lab">缩放</span>
        <span class="seg">${[["fit", "适应"], ["1", "1×"], ["2", "2×"], ["4", "4×"]].map(([v, t]) => `<button type="button" data-z="${v}">${t}</button>`).join("")}</span>
      </div>
    </div>`);
  el = document.getElementById("player");
  img = el.querySelector("img"); no = el.querySelector(".player__no"); go = el.querySelector("[data-p='play']");
  fpsEl = el.querySelector(".player__fps"); loopEl = el.querySelector(".pnum");
  img.onload = applyZoom;

  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.p === "play") { playing = !playing; syncPlay(); }
    else if (b.dataset.p === "prev" || b.dataset.p === "next") { playing = false; syncPlay(); seek(b.dataset.p === "next" ? 1 : -1); }
    else if (b.dataset.p === "gprev" || b.dataset.p === "gnext") { playing = false; syncPlay(); jump(b.dataset.p === "gnext" ? 1 : -1); }
    else if (b.dataset.z) { pref.zoom = b.dataset.z; save(); applyZoom(); }
  });
  const range = el.querySelector(".player__range");
  range.value = pref.fps;
  fpsEl.textContent = pref.fps;
  range.oninput = () => { pref.fps = +range.value; fpsEl.textContent = pref.fps; acc = 0; save(); };
  loopEl.oninput = () => setLoop(Math.round(+loopEl.value) || 0);
}

const n = () => list.length;
const seek = (d) => { i = (i + d + n()) % n(); paint(); };
function jump(d) { // 上一组 / 下一组
  const G = Math.ceil(n() / loop);
  const g = ((Math.floor(i / loop) + d) % G + G) % G;
  i = Math.min(g * loop, n() - 1);
  paint();
}
function setLoop(v) { // 每组几帧：小于 2 或不小于总帧数 = 不分组
  loop = v > 1 && v < n() ? v : 0;
  el.classList.toggle("has-loop", loop > 1);
}
function applyZoom() {
  el.querySelectorAll("[data-z]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.z === pref.zoom)));
  img.classList.toggle("is-zoom", pref.zoom !== "fit");
  img.style.width = pref.zoom !== "fit" && img.naturalWidth ? img.naturalWidth * +pref.zoom + "px" : "";
}
function paint() {
  img.src = list[i];
  no.textContent = `${i + 1} / ${n()}`;
  const g = document.getElementById("gallery"); // 结果缩略图里，正在播放的那一格描亮
  onShot?.classList.remove("is-on");
  onShot = g?.children[i] ?? null;
  onShot?.classList.add("is-on");
}
function tick(t) { // 固定步长：攒够一帧的时间才前进一格，到一组的末尾跳回这一组开头
  const step = 1000 / pref.fps;
  acc += t - was; was = t;
  if (acc >= step) { acc %= step; i++; if (loop > 1 && i % loop === 0) i -= loop; if (i >= n()) i = 0; paint(); }
  raf = requestAnimationFrame(tick);
}
function syncPlay() {
  go.innerHTML = icon(playing ? "i-pause" : "i-play", playing ? "icon" : "icon icon--fill");
  go.title = go.ariaLabel = playing ? "暂停" : "播放";
  cancelAnimationFrame(raf);
  if (playing && !el.hidden) { was = performance.now(); acc = 0; raf = requestAnimationFrame(tick); }
}

// urls = 结果帧的地址，按顺序；loop = 默认几帧一组（工具定义里声明的，如切帧按列数）
export function showPlayer(urls, { loop: per = 0 } = {}) {
  if (!el) mount();
  list = urls;
  urls.forEach((u) => { new Image().src = u; }); // 先读进来，播的时候不卡
  i = 0; loopEl.value = per || "";
  setLoop(per);
  el.hidden = false;
  playing = !matchMedia("(prefers-reduced-motion: reduce)").matches; // 系统设了「减少动态效果」就先停着，等用户点播放
  applyZoom(); paint(); syncPlay();
}

export function hidePlayer() {
  if (!el || el.hidden) return;
  playing = false; syncPlay();
  el.hidden = true; list = [];
  onShot?.classList.remove("is-on");
}
