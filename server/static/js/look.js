// 外观面板：右上角「外观」按钮。底色 / 主色 / 圆角三组各选一个，点了立刻生效，并记在这个浏览器里。
// 只做一件事：往 <html> 上写 data-theme / data-accent / data-radius，配色和圆角都在 style.css 里跟着变量变。
// index.html 的 <head> 里有同样一小段逻辑，赶在页面画出来之前先套上，免得闪一下默认配色。
const KEY = "sui-look";
const DEFAULTS = { theme: "ink", accent: "gold", radius: "md" }; // 默认 = 墨黑 + 金 + 标准圆角
const THEMES = [["ink", "墨黑"], ["navy", "蓝黑"], ["mocha", "暖褐"], ["ivory", "米白"]];
const ACCENTS = [["gold", "金"], ["amber", "橙"], ["coral", "珊瑚红"], ["rose", "玫红"], ["violet", "青紫"], ["sky", "天蓝"], ["jade", "碧青"], ["grass", "草绿"]];
const RADII = [["none", "无", "0"], ["sm", "小", "3px"], ["md", "标准", "6px"], ["lg", "大", "9px"]];
const PALETTE = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.2a1.8 1.8 0 0 0 1.3-3.05 1.8 1.8 0 0 1 1.3-3.05H18a3 3 0 0 0 3-3c0-4.9-4-8.9-9-8.9z"/><circle cx="7.6" cy="11.2" r=".9"/><circle cx="10.4" cy="7.6" r=".9"/><circle cx="14.8" cy="7.6" r=".9"/></svg>';

const root = document.documentElement;
const get = (k) => root.dataset[k] || DEFAULTS[k];
const set = (k, v) => {
  if (v === DEFAULTS[k]) delete root.dataset[k]; else root.dataset[k] = v; // 默认值不写属性
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.keys(DEFAULTS).map((x) => [x, get(x)])))); } catch { /* 浏览器不让存：这次生效就行 */ }
};
// 临时套上某个选项，从样式表里读它真实的颜色：配色只写在 style.css 一处，这里不重复抄
function peek(attr, v, prop) {
  const old = root.dataset[attr];
  root.dataset[attr] = v;
  const val = getComputedStyle(root).getPropertyValue(prop).trim();
  if (old === undefined) delete root.dataset[attr]; else root.dataset[attr] = old;
  return val;
}

const bar = document.querySelector(".topbar__right");
if (bar) {
  const box = document.createElement("div");
  box.className = "look";
  box.innerHTML = `
    <button class="look__btn" type="button" aria-haspopup="dialog" aria-expanded="false" title="外观：底色、主色、圆角">${PALETTE}<span>外观</span></button>
    <div class="look__panel" role="dialog" aria-label="外观" hidden>
      <div class="look__row"><span class="look__lab">底色</span>
        <div class="look__opts" data-k="theme">${THEMES.map(([v, name]) => `<button class="sw" type="button" data-v="${v}"><i class="sw__bg"></i>${name}</button>`).join("")}</div></div>
      <div class="look__row"><span class="look__lab">主色</span>
        <div class="look__opts" data-k="accent">${ACCENTS.map(([v, name]) => `<button class="sw sw--dot" type="button" data-v="${v}" title="${name}" aria-label="${name}"><i class="sw__dot"></i></button>`).join("")}</div></div>
      <div class="look__row"><span class="look__lab">圆角</span>
        <div class="look__opts" data-k="radius">${RADII.map(([v, name, r]) => `<button class="sw" type="button" data-v="${v}"><i class="sw__r" style="--rv:${r}"></i>${name}</button>`).join("")}</div></div>
      <div class="look__foot"><span>点了立刻生效，自动记在这个浏览器里</span><button class="look__reset" type="button">恢复默认</button></div>
    </div>`;
  bar.insertBefore(box, bar.querySelector("#picker"));

  box.querySelectorAll('[data-k="theme"] .sw').forEach((b) => { // 色块预览：一半面板色、一半页面底色
    b.querySelector(".sw__bg").style.background = `linear-gradient(135deg, ${peek("theme", b.dataset.v, "--panel")} 50%, ${peek("theme", b.dataset.v, "--bg")} 50%)`;
  });
  box.querySelectorAll('[data-k="accent"] .sw').forEach((b) => { b.querySelector(".sw__dot").style.background = peek("accent", b.dataset.v, "--accent"); });

  const btn = box.querySelector(".look__btn"), panel = box.querySelector(".look__panel");
  const open = (on) => { panel.hidden = !on; btn.setAttribute("aria-expanded", String(on)); };
  const paint = () => box.querySelectorAll(".sw").forEach((b) => b.setAttribute("aria-pressed", String(get(b.closest("[data-k]").dataset.k) === b.dataset.v)));
  btn.onclick = () => { paint(); open(panel.hidden); };
  box.addEventListener("click", (e) => {
    const o = e.target.closest(".sw");
    if (o) set(o.closest("[data-k]").dataset.k, o.dataset.v); // 面板开着连续点：不用每选一次就收起
    else if (e.target.closest(".look__reset")) Object.keys(DEFAULTS).forEach((k) => set(k, DEFAULTS[k]));
    paint();
  });
  document.addEventListener("click", (e) => { if (!box.contains(e.target)) open(false); }); // 点外面收起
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) { open(false); btn.focus(); } });
  paint();
}
