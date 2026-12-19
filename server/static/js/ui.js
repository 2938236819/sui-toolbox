// UI 层：渲染（工具下拉 / 上传格 / 参数表单 / 结果区）和纯界面事件，不碰网络
import { showPlayer, hidePlayer } from "./player.js";
export const $ = (sel) => document.querySelector(sel);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const svg = (id, cls = "icon") => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const chip = (txt) => `<span class="chip">${esc(txt)}</span>`;
export const KB = /Mac/i.test(navigator.userAgentData?.platform ?? navigator.platform) ? "⌘V" : "Ctrl+V"; // 粘贴快捷键，按系统显示
document.documentElement.style.setProperty("--kb", JSON.stringify(KB)); // 上传格角上的「按 ⌘V 粘贴到这格」提示要用

// 缩略图地址：同一个 File 只建一个 objectURL，移除时 revoke
const urls = new Map();
const objUrl = (f) => urls.get(f) || (urls.set(f, URL.createObjectURL(f)), urls.get(f));
export const revoke = (f) => { if (urls.has(f)) URL.revokeObjectURL(urls.get(f)); urls.delete(f); };

// 读图片尺寸，写成「宽 × 高」填进 el
function showDim(el, src) {
  const im = new Image();
  im.onload = () => { el.textContent = `${im.naturalWidth} × ${im.naturalHeight}`; };
  im.src = src;
}

/* ---- 通用下拉：右上角切工具、参数里的选项都用它。每项 = 文字（可带一句说明），选中项打勾。
   事件全部委托在 document 上，重画参数表后不用逐个挂。用法：根元素带 data-dd，里面一个 [data-toggle] 按钮 + 一个 [data-panel] 面板 ---- */
const setDdOpen = (root, on) => { root.querySelector("[data-panel]").hidden = !on; root.querySelector("[data-toggle]").setAttribute("aria-expanded", String(on)); };

export function mountDropdowns(onToolPick) {
  document.addEventListener("click", (e) => {
    const root = e.target.closest("[data-dd]"), opt = e.target.closest('[role="option"]');
    document.querySelectorAll("[data-dd]").forEach((r) => { if (r !== root) setDdOpen(r, false); }); // 同一时间只开一个
    if (root && e.target.closest("[data-toggle]")) { setDdOpen(root, root.querySelector("[data-panel]").hidden); return; }
    if (root && opt) {
      setDdOpen(root, false);
      root.querySelector("[data-toggle]").focus();
      if (opt.closest(".csel")) { // 参数选项：记值、更新选中态和按钮文字（值存在隐藏 input 里，collectParams 照常读）
        const csel = opt.closest(".csel");
        csel.querySelector("input").value = opt.dataset.value;
        csel.querySelector(".csel__value").textContent = opt.querySelector(".dd__txt").textContent;
        root.querySelectorAll('[role="option"]').forEach((x) => x.setAttribute("aria-selected", String(x === opt)));
      } else onToolPick(opt.dataset.id);
    }
  });
  document.addEventListener("keydown", (e) => {
    const root = e.target.closest("[data-dd]");
    if (!root) return;
    if (e.key === "Escape") { if (!root.querySelector("[data-panel]").hidden) { setDdOpen(root, false); root.querySelector("[data-toggle]").focus(); } }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { // 焦点在按钮上 = 展开并跳到第一项/最后一项；在选项上 = 上下移动
      e.preventDefault();
      setDdOpen(root, true);
      const all = [...root.querySelectorAll('[role="option"]')], i = all.indexOf(document.activeElement);
      (i < 0 ? all[e.key === "ArrowDown" ? 0 : -1] : all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]).focus();
    }
  });
  document.addEventListener("focusin", (e) => { // Tab 把焦点带出下拉：收起
    document.querySelectorAll("[data-dd]").forEach((r) => { if (!r.contains(e.target)) setDdOpen(r, false); });
  });
}

/* ---- 右上角工具下拉：每项 = 名称 + 一句说明，当前工具打勾 ---- */
export function mountPicker(tools, onPick) {
  $("#picker-panel").innerHTML = tools.map((t) => `
    <button class="dd__opt" type="button" role="option" data-id="${esc(t.id)}" aria-selected="false">
      <span class="dd__opt-name"><span class="dd__txt">${esc(t.name)}</span>${svg("i-check")}</span>
      <span class="dd__opt-desc">${esc(t.desc)}</span>
    </button>`).join("");
  mountDropdowns(onPick);
}

export function renderPicker(tools, id) {
  $("#picker-name").textContent = tools.find((t) => t.id === id)?.name ?? "";
  document.querySelectorAll("#picker [role='option']").forEach((o) => o.setAttribute("aria-selected", String(o.dataset.id === id)));
}

export function renderTool(t) {
  $("#t-name").textContent = t.name;
  $("#t-desc").textContent = t.desc;
  document.title = `${t.name} · 素材工具箱`;
}

/* ---- 上传格：工具声明了几个 slots 就画几格，每格写清要准备什么 ---- */
const emptyHTML = (s) => `
  <button class="slot__add" type="button" data-act="add">
    ${svg("i-upload", "icon icon--xl")}
    <span class="slot__label">${esc(s.label)}${s.optional ? chip("可选") : ""}</span>
    <span class="slot__hint">${esc(s.hint || "")}</span>
    <span class="slot__act">点击选择${s.multi ? "（可多选）" : ""}、拖到这里，或按 ${KB} 粘贴</span>
  </button>`;

const tag = (s, n = 0) => `<span class="slot__tag">${esc(s.label)}${s.multi && n ? ` · ${n} 张` : ""}${s.optional ? chip("可选") : ""}</span>`;

const fillHTML = (s, f, isNew) => `
  <div class="slot__fill${isNew ? " is-new" : ""}">
    ${tag(s)}
    <button class="slot__preview checker" type="button" data-act="add" aria-label="更换${esc(s.label)}"><img src="${objUrl(f)}" alt=""></button>
    <div class="slot__cap"><span class="slot__name">${esc(f.name)}</span><span class="slot__dim"></span>
      <button class="x" type="button" data-act="remove" data-i="0" title="移除" aria-label="移除">${svg("i-close")}</button></div>
  </div>`;

const multiHTML = (s, files, fresh) => `
  <div class="slot__multi">
    ${tag(s, files.length)}
    <div class="slot__grid">
      ${files.map((f, i) => `
      <div class="mini${fresh.has(f) ? " is-new" : ""}">
        <div class="mini__img checker"><img src="${objUrl(f)}" alt="" loading="lazy"></div>
        <div class="mini__name" title="${esc(f.name)}">${i + 1}. ${esc(f.name)}</div>
        <button class="x" type="button" data-act="remove" data-i="${i}" title="移除" aria-label="移除">${svg("i-close")}</button>
        ${files.length > 1 ? `<span class="mini__mv">${ // 顺序有意义的多图格（如关键帧）：鼠标移上来可以挪动先后
          ["left", "right"].map((d) => `<button class="mv" type="button" data-act="${d}" data-i="${i}" title="${d === "left" ? "往前" : "往后"}挪一位" aria-label="${d === "left" ? "往前" : "往后"}挪一位"${(d === "left" ? i === 0 : i === files.length - 1) ? " disabled" : ""}>${svg("i-chevron", "icon icon--" + d)}</button>`).join("")
        }</span>` : ""}
      </div>`).join("")}
      <button class="mini-add" type="button" data-act="add">${svg("i-plus")}继续添加</button>
    </div>
  </div>`;

// fresh = 刚放进去的文件：这一帧描一圈金边闪一下，让人看见落在了哪格
export function renderSlots(t, picked, fresh = new Set()) {
  const box = $("#slots");
  box.innerHTML = t.slots.map((s) => {
    const files = picked[s.id] || [];
    const body = s.multi ? (files.length ? multiHTML(s, files, fresh) : emptyHTML(s))
      : files.length ? fillHTML(s, files[0], fresh.has(files[0])) : emptyHTML(s);
    return `<div class="slot${s.multi ? " slot--multi" : ""}" data-slot="${esc(s.id)}" data-multi="${s.multi ? 1 : 0}">${body}</div>`;
  }).join("");
  box.querySelectorAll(".slot:not([data-multi='1'])").forEach((el) => {
    const dim = el.querySelector(".slot__dim");
    if (!dim) return;
    el.querySelector(".slot__preview img").onerror = () => { dim.textContent = "读不出这张图"; }; // 坏图：先在格子里说，不用等点了按钮
    showDim(dim, objUrl(picked[el.dataset.slot][0]));
  });
  // 卡片右上角的「要准备多少」：多图格按 min 累加（没写 min = 1 张），可选的格子不算
  const atLeast = t.slots.filter((s) => !s.optional).reduce((n, s) => n + (s.multi ? s.min ?? 1 : 1), 0);
  $("#input-meta").textContent = t.slots.some((s) => s.multi) ? (atLeast > 1 ? `至少 ${atLeast} 张` : "张数不限") : `需要 ${atLeast} 张图`;
  stopPipette(false); // 格子重画了、图元素换成新的：正在进行的取色先收起
  document.querySelectorAll(".cpick").forEach((c) => { c.querySelector("[data-pick]").disabled = !(picked[c.dataset.from] || []).length; }); // 没图就没法取色
  renderFilePickers(t, picked);
}

/* ---- 文件挑选（type = files 的参数）：留下哪些、按什么顺序，交给下一步 ----
   状态按「文件本身」记（fpk：参数 id → 留下的 File[]，按顺序），格子里的文件增删、挪动后不会错位；
   和「全部按原顺序」一样时不设置（隐藏输入框留空），否则存成序号列表的 JSON，collectParams 照常读 */
const fpk = new Map(); // 参数 id → File[]
const fpkSame = (sel, files) => sel.length === files.length && sel.every((f, i) => f === files[i]);

export function renderFilePickers(t, picked) {
  for (const box of document.querySelectorAll(".fpk")) {
    const m = (t.params || []).find((p) => `p-${p.id}` === box.dataset.param);
    const files = picked[box.dataset.slot] || [];
    if (!m || !files.length) { // 还没有文件：格子空着，选择也清掉
      box.querySelector(".fpk__grid").innerHTML = `<span class="fpk__empty">先把文件放进上面的格子，这里才能挑</span>`;
      box.querySelector(".fpk__count").textContent = "";
      if (!files.length) fpk.delete(m?.id);
      continue;
    }
    let sel = fpk.has(m.id) ? fpk.get(m.id).filter((f) => files.includes(f)) : [...files]; // 没设置 = 全部；被移走的文件自动不再留
    if (fpkSame(sel, files)) fpk.delete(m.id); else fpk.set(m.id, sel);
    box.querySelector("input").value = fpk.has(m.id) ? JSON.stringify(sel.map((f) => files.indexOf(f))) : "";
    box.querySelector(".fpk__count").textContent = `留下 ${sel.length} / ${files.length} 张`;
    box.querySelector(".fpk__grid").innerHTML = files.map((f, i) => {
      const pos = sel.indexOf(f), on = pos >= 0;
      return `<div class="fpk__tile checker${on ? " is-on" : ""}" data-i="${i}" role="checkbox" aria-checked="${on}" tabindex="0" aria-label="第 ${i + 1} 张：${esc(f.name)}${on ? `，排在第 ${pos + 1}` : "，没留"}" title="第 ${i + 1} 张：${esc(f.name)}">
        <img src="${objUrl(f)}" alt="" loading="lazy">
        ${on ? `<span class="fpk__ord">${pos + 1}</span>
          <span class="fpk__mv"><button class="mv" type="button" data-mv="-1" title="往前挪一位" aria-label="第 ${i + 1} 张往前挪一位"${pos === 0 ? " disabled" : ""}>${svg("i-chevron", "icon icon--left")}</button>
          <button class="mv" type="button" data-mv="1" title="往后挪一位" aria-label="第 ${i + 1} 张往后挪一位"${pos === sel.length - 1 ? " disabled" : ""}>${svg("i-chevron", "icon icon--right")}</button></span>` : ""}
        <span class="fpk__no">${i + 1}</span>
      </div>`;
    }).join("");
  }
}

// 一张都没留：返回一句提示（「开始处理」按钮会因此灰掉），否则返回 ""
export const filePickProblem = (t) => (t?.params || []).some((m) => m.type === "files" && document.getElementById(`p-${m.id}`)?.value === "[]")
  ? "文件挑选：一张都没留" : "";

// getTool / getPicked：取当前工具和各格子的文件；onChange：状态变了（刷新按钮和提示）
export function mountFilePickers(getTool, getPicked, onChange) {
  const apply = (e) => {
    const box = e.target.closest(".fpk");
    if (!box) return;
    const act = e.target.closest("[data-fpk]")?.dataset.fpk, mv = e.target.closest("[data-mv]"), tile = e.target.closest(".fpk__tile");
    if (!act && !mv && !tile) return;
    const m = getTool().params.find((p) => `p-${p.id}` === box.dataset.param), files = getPicked()[box.dataset.slot] || [];
    let sel = fpk.has(m.id) ? fpk.get(m.id).filter((f) => files.includes(f)) : [...files];
    if (act === "all" || act === "reset") sel = [...files];
    else if (act === "none") sel = [];
    else if (act === "reverse") sel = sel.reverse();
    else if (mv) { // 把某张留着的文件在顺序里往前 / 往后挪一位
      const pos = sel.indexOf(files[+mv.closest(".fpk__tile").dataset.i]), j = pos + +mv.dataset.mv;
      if (pos >= 0 && j >= 0 && j < sel.length) [sel[pos], sel[j]] = [sel[j], sel[pos]];
    } else if (tile) { // 点一下：留 ↔ 不留（新留的排在最后）
      const f = files[+tile.dataset.i];
      sel = sel.includes(f) ? sel.filter((x) => x !== f) : [...sel, f];
    }
    if (fpkSame(sel, files)) fpk.delete(m.id); else fpk.set(m.id, sel);
    onChange();
  };
  $("#params").addEventListener("click", apply);
  $("#params").addEventListener("keydown", (e) => { // 键盘：焦点在某一格上按空格 / 回车 = 点一下
    if ((e.key === " " || e.key === "Enter") && e.target.classList.contains("fpk__tile")) { e.preventDefault(); apply(e); }
  });
}

// 点格子 = 弹文件选择框（共用一个隐藏 input，按格子决定能不能多选）
export function mountSlots({ onAssign, onRemove, onMove }) {
  const box = $("#slots"), fp = $("#fpick");
  fp.onchange = () => onAssign(fp.dataset.slot, [...fp.files]);
  box.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]");
    if (!act) return;
    const el = act.closest(".slot");
    if (act.dataset.act === "remove") onRemove(el.dataset.slot, +act.dataset.i);
    else if (act.dataset.act === "left" || act.dataset.act === "right") onMove(el.dataset.slot, +act.dataset.i, act.dataset.act === "left" ? -1 : 1);
    else { fp.multiple = el.dataset.multi === "1"; fp.dataset.slot = el.dataset.slot; fp.value = ""; fp.click(); }
  });
}

// 鼠标停在哪格上，⌘V 就进哪格；没停在格子上返回 null（按默认顺序放）
export const hoveredSlot = () => document.querySelector(".slot:hover")?.dataset.slot ?? null;

// 拖拽：拖到哪格就放哪格；拖到页面别处 = 按格子顺序依次填
export function mountDrop(onAssign) {
  let over = null;
  const clear = () => { over?.classList.remove("is-over"); over = null; };
  const isFileDrag = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  document.addEventListener("dragover", (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    const tgt = e.target.closest?.(".slot") || $("#card-input");
    if (tgt !== over) clear();
    over = tgt;
    tgt.classList.add("is-over");
  });
  document.addEventListener("drop", (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    clear();
    onAssign(e.target.closest?.(".slot")?.dataset.slot ?? null, [...e.dataTransfer.files]);
  });
  document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) clear(); });
}

// 粘贴：截图或「复制图片」的内容按 KB 直接进格子。往输入框里贴文字时不拦；其它粘贴一律接手，交给 onPaste 决定放哪格
export function mountPaste(onPaste) {
  document.addEventListener("paste", (e) => {
    const cd = e.clipboardData;
    if (!cd) return;
    const editing = e.target.closest?.("input, textarea, select, [contenteditable='true']");
    const imgs = [...cd.files].filter((f) => f.type.startsWith("image/"));
    if (editing && !imgs.length) return; // 输入框里贴文字（或剪贴板没图）：放行，交给浏览器
    e.preventDefault();
    onPaste(imgs);
  });
}

/* ---- 吸管取色：点「从图上取色」后，在上传的图上移动有放大镜跟随，在图上点一下 = 取走那个颜色 ---- */
let pipette = null; // 取色中的状态 { ctrl, slot, img, zoom, probe, hex }

// 把颜色控件画成「当前值」的样子：没值 = 自动（斜块 + auto 文案）
function paintColor(ctrl) {
  const v = ctrl.querySelector("input").value;
  Object.assign(ctrl.querySelector(".cpick__swatch").style, v ? { background: v } : { background: "" });
  ctrl.querySelector(".cpick__swatch").classList.toggle("cpick__swatch--auto", !v);
  ctrl.querySelector(".cpick__value").textContent = v || ctrl.dataset.auto;
  ctrl.querySelector("[data-clear]").hidden = !v;
}

// commit = 把最后指着的颜色记下来；否则只是收起
function stopPipette(commit) {
  if (!pipette) return;
  const p = pipette;
  pipette = null;
  $("#loupe").hidden = true;
  p.slot.classList.remove("is-picking");
  p.ctrl.querySelector("[data-pick]").classList.remove("is-on");
  if (commit && p.hex) p.ctrl.querySelector("input").value = p.hex;
  paintColor(p.ctrl);
}

function startPipette(ctrl) {
  stopPipette(false);
  const slot = document.querySelector(`.slot[data-slot="${ctrl.dataset.from}"]`), img = slot?.querySelector(".slot__preview img");
  if (!img?.naturalWidth) return;
  const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  probe.canvas.width = probe.canvas.height = 11;
  pipette = { ctrl, slot, img, probe, zoom: $("#loupe canvas").getContext("2d"), hex: "" };
  slot.classList.add("is-picking");
  ctrl.querySelector("[data-pick]").classList.add("is-on");
}

// 鼠标位置 → 图上的像素。放大镜里摆中间那颗像素周围 11×11，中间白框住的就是它；鼠标不在图上返回 ""
function sample(e) {
  const p = pipette, r = p.img.getBoundingClientRect(), loupe = $("#loupe"), W = p.img.naturalWidth, H = p.img.naturalHeight;
  const x = Math.floor((e.clientX - r.left) / r.width * W), y = Math.floor((e.clientY - r.top) / r.height * H);
  if (x < 0 || y < 0 || x >= W || y >= H) { loupe.hidden = true; return ""; }
  const k = Math.min(11, W, H), x0 = Math.max(0, Math.min(x - (k >> 1), W - k)), y0 = Math.max(0, Math.min(y - (k >> 1), H - k));
  const z = loupe.querySelector("canvas"), s = z.width / k;
  p.zoom.imageSmoothingEnabled = false;
  p.zoom.clearRect(0, 0, z.width, z.height);
  p.zoom.drawImage(p.img, x0, y0, k, k, 0, 0, z.width, z.height);
  p.zoom.lineWidth = 4; p.zoom.strokeStyle = "#000"; p.zoom.strokeRect((x - x0) * s + 2, (y - y0) * s + 2, s - 4, s - 4);
  p.zoom.lineWidth = 2; p.zoom.strokeStyle = "#fff"; p.zoom.strokeRect((x - x0) * s + 1, (y - y0) * s + 1, s - 2, s - 2);
  p.probe.clearRect(0, 0, 11, 11);
  p.probe.drawImage(p.img, x0, y0, k, k, 0, 0, k, k);
  const [cr, cg, cb, ca] = p.probe.getImageData(x - x0, y - y0, 1, 1).data;
  p.hex = ca < 16 ? "" : "#" + [cr, cg, cb].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase(); // 全透明的像素没有颜色可取
  loupe.querySelector(".loupe__hex").textContent = p.hex || "透明";
  loupe.style.left = Math.max(8, Math.min(e.clientX + 18, innerWidth - z.width - 8)) + "px";
  loupe.style.top = (e.clientY - z.height - 46 > 8 ? e.clientY - z.height - 46 : e.clientY + 22) + "px"; // 优先放在鼠标上方，顶到窗口就放下面
  loupe.hidden = false;
  Object.assign(p.ctrl.querySelector(".cpick__swatch").style, { background: p.hex || "" });
  p.ctrl.querySelector(".cpick__value").textContent = p.hex || "透明";
  return p.hex;
}

export function mountPipette() {
  $("#params").addEventListener("click", (e) => {
    const ctrl = e.target.closest(".cpick");
    if (!ctrl) return;
    if (e.target.closest("[data-pick]")) startPipette(ctrl);
    else if (e.target.closest("[data-clear]")) { ctrl.querySelector("input").value = ""; paintColor(ctrl); }
  });
  document.addEventListener("pointermove", (e) => { if (pipette) sample(e); });
  document.addEventListener("click", (e) => { // 取色中：点在图上 = 取色，点在别处 = 取消。用捕获阶段，先于「点缩略图换图」拦下
    if (!pipette) return;
    e.preventDefault(); e.stopPropagation();
    stopPipette(e.target === pipette.img);
  }, true);
  document.addEventListener("keydown", (e) => { if (pipette && e.key === "Escape") stopPipette(false); });
}

/* ---- 参数表单：按 schema 自动渲染（下拉 / 颜色 / number / text / 开关） ---- */
export function renderParams(t) {
  $("#params").innerHTML = (t.params || []).map((m) => {
    const id = `p-${m.id}`;
    const hint = m.hint ? `<span class="param__hint">${esc(m.hint)}</span>` : "";
    if (m.type === "select") {
      const cur = m.default ?? m.options[0][0];
      const txt = (v) => m.options.find(([v2]) => v2 === v)?.[1] ?? v;
      return `<div class="param"><span class="param__label" id="l-${esc(m.id)}">${esc(m.label)}</span>
        <div class="csel" data-dd>
          <input type="hidden" id="${id}" value="${esc(cur)}">
          <button class="field csel__btn" type="button" data-toggle aria-haspopup="listbox" aria-expanded="false" aria-labelledby="l-${esc(m.id)}">
            <span class="csel__value">${esc(txt(cur))}</span>${svg("i-chevron")}
          </button>
          <div class="dd__panel csel__panel" data-panel role="listbox" hidden>${m.options.map(([v, name]) => `
            <button class="dd__opt" type="button" role="option" data-value="${esc(v)}" aria-selected="${v === cur}">
              <span class="dd__opt-name"><span class="dd__txt">${esc(name)}</span>${svg("i-check")}</span>
            </button>`).join("")}</div>
        </div>${hint}</div>`;
    }
    if (m.type === "color") { // 颜色：用吸管在上传的图上点出来（见 mountPipette），值存在隐藏 input 里
      return `<div class="param"><span class="param__label" id="l-${esc(m.id)}">${esc(m.label)}</span>
        <div class="cpick" data-from="${esc(m.pick_from ?? t.slots.find((s) => !s.multi)?.id)}" data-auto="${esc(m.auto ?? "自动")}">
          <input type="hidden" id="${id}" value="${esc(m.default ?? "")}">
          <span class="field cpick__field">
            <span class="cpick__swatch"></span><span class="cpick__value"></span>
            <button class="x cpick__clear" type="button" data-clear title="恢复自动" aria-label="恢复自动">${svg("i-close")}</button>
            <button class="cpick__btn" type="button" data-pick aria-labelledby="l-${esc(m.id)}">${svg("i-pipette")}从图上取色</button>
          </span>
        </div>${hint}</div>`;
    }
    if (m.type === "files") { // 文件挑选：把这个格子里已有的文件列出来，点一下切换留不留；留着的有顺序号（见 mountFilePickers）
      return `<div class="param param--files"><span class="param__label" id="l-${esc(m.id)}">${esc(m.label)}</span>
        <div class="fpk" data-param="${id}" data-slot="${esc(m.slot ?? t.slots[0]?.id)}">
          <div class="fpk__bar"><span class="fpk__count"></span>
            <button class="fpk__btn" type="button" data-fpk="all">全留</button>
            <button class="fpk__btn" type="button" data-fpk="none">全不留</button>
            <button class="fpk__btn" type="button" data-fpk="reverse">倒序</button>
            <button class="fpk__btn" type="button" data-fpk="reset">恢复原顺序</button></div>
          <div class="fpk__grid nowheel"></div>
          <input type="hidden" id="${id}" value="">
        </div>${hint}</div>`;
    }
    if (m.type === "checkbox") {
      return `<label class="param param--switch"><span><span class="param__label">${esc(m.label)}</span>${hint}</span>
        <span class="switch"><input type="checkbox" id="${id}"${m.default ? " checked" : ""}><span class="switch__track"></span></span></label>`;
    }
    const num = ["min", "max", "step"].filter((k) => m[k] !== undefined).map((k) => ` ${k}="${m[k]}"`).join("");
    return `<label class="param"><span class="param__label">${esc(m.label)}</span>
      <input class="field" id="${id}" type="${m.type === "number" ? "number" : "text"}"${m.default !== undefined ? ` value="${esc(m.default)}"` : ""}${m.placeholder ? ` placeholder="${esc(m.placeholder)}"` : ""}${num}>${hint}</label>`;
  }).join("") || `<p class="params__none">这个工具没有需要设置的参数</p>`;
  document.querySelectorAll(".cpick").forEach(paintColor);
}

// 按 schema 收集参数值（number/checkbox 自动转型）；数字超出 min/max 就地报错
export function collectParams(t) {
  const out = {};
  for (const m of t.params || []) {
    const el = document.getElementById(`p-${m.id}`);
    if (!el) continue;
    if (m.type === "checkbox") out[m.id] = el.checked;
    else if (m.type === "files") out[m.id] = el.value ? JSON.parse(el.value) : null;
    else if (m.type === "number") {
      if (el.value === "" || !el.checkValidity()) {
        el.focus();
        const unit = m.step !== undefined ? "整数" : "数";
        const range = m.min !== undefined && m.max !== undefined ? `要填 ${m.min} 到 ${m.max} 之间的${unit}`
          : m.min !== undefined ? `最小填 ${m.min}` : m.max !== undefined ? `最大填 ${m.max}` : "填的不对";
        throw new Error(`「${m.label}」${range}`);
      }
      out[m.id] = Number(el.value);
    } else out[m.id] = el.value;
  }
  return out;
}

/* ---- 「还差什么」：素材没齐就点名缺哪格，齐了变绿 ---- */
// full = 粘贴时格子都已填好（不偷偷覆盖）；note = 临时提示（如剪贴板里没有图）
export function renderRunHint({ missing = [], ignored = 0, full, note } = {}) {
  const h = $("#run-hint");
  if (note || full) { h.className = "run__hint run__hint--note"; h.innerHTML = `${svg("i-clipboard")}${esc(note ?? `${full.map((x) => `「${esc(x)}」`).join("")}都已填好：想换哪张，把鼠标放到那格上再按 ${KB}`)}`; }
  else if (missing.length) { h.className = "run__hint"; h.innerHTML = `${svg("i-upload")}还差：${missing.map(esc).join("、")}`; }
  else { h.className = "run__hint run__hint--ok"; h.textContent = ignored ? `素材齐了（另有 ${ignored} 个用不上，已忽略）` : "素材齐了，可以开始"; }
}

/* ---- 结果区：常驻。空态说明会输出什么；跑完换成缩略图墙 ---- */
// anim = 这个工具的输出是一串帧（工具定义里的 anim）；loop = 默认几帧一组循环（如切帧按列数）
// sheet = 结果照精灵图排成几列（切帧的列数），每张标格子编号；0 = 不按格子排
export function renderResult({ state, outputs = "", job, files = [], seconds, anim = false, loop = 0, sheet = 0 }) {
  const done = state === "done", busy = state === "busy";
  const card = $("#result");
  const play = done && anim && files.length > 1; // 结果是一串帧：左侧直接播放（player.js）
  card.classList.toggle("card--anim", play);
  if (play) showPlayer(files.map((f) => `/output/${job}/${encodeURIComponent(f)}`), { loop });
  else hidePlayer();
  card.classList.toggle("card--ready", done);
  card.classList.toggle("card--busy", busy);
  $("#result-empty").hidden = done;
  $("#gallery").hidden = !done;
  $("#zip-link").hidden = !done;
  $("#result-title").textContent = busy ? "正在处理…" : "结果会显示在这里";
  $("#result-sub").textContent = busy ? "好了会自动出现，请不要关页面" : "点上面的「开始处理」，每张结果的预览会出现在这里，可以单张下载，也可以打包下载";
  if (outputs) $("#result-out").innerHTML = `这个工具会输出：<b>${esc(outputs)}</b>`;
  $("#result-meta").textContent = done ? `共 ${files.length} 个文件${seconds ? ` · 用时 ${seconds} 秒` : ""}` : "";
  if (!done) return;

  $("#zip-link").href = `/output/${job}.zip`;
  const g = $("#gallery");
  g.className = "gallery" + (files.length === 1 ? " gallery--one" : "") + (sheet ? " gallery--sheet" : "");
  g.style.setProperty("--sheet-cols", sheet || 0);
  // 切帧的结果照精灵图的列数排、带格子编号：和 toonflow「分格切图」的预览一样，第 1 列就是 1、6、11、16
  g.innerHTML = files.map((f, i) => `
    <a class="shot" href="/output/${job}/${encodeURIComponent(f)}" download="${esc(f)}" title="点击下载">
      ${sheet ? `<span class="shot__no">${i + 1}</span>` : ""}
      <span class="shot__img checker"><img src="/output/${job}/${encodeURIComponent(f)}" alt="" loading="lazy"></span>
      <span class="shot__meta"><span class="shot__name">${esc(f)}</span><span class="shot__dim"></span></span>
      <span class="shot__dl">${svg("i-download")}</span>
    </a>`).join("");
  g.querySelectorAll(".shot").forEach((a) => showDim(a.querySelector(".shot__dim"), a.href));
}

export function showError(msg, title = "处理失败") {
  $("#error").classList.toggle("alert--on", !!msg);
  $("#error-title").textContent = title;
  $("#error-text").textContent = msg || "";
}

export function setBusy(on) {
  $("#go").disabled = on;
  $("#go-text").textContent = on ? "处理中…" : "开始处理";
}
