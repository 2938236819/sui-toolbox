// 素材库管理端。列表和表单照后端给的字段清单（GET /api/library → collections）自动生成：
// 以后加一类内容，后端加一份清单和默认数据就行，这个页面不用改。
import { $, KB, mountDropdowns, mountPaste, showError } from "./ui.js";
import { W, H, DIRS, draw } from "./rig-engine.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const svg = (id, cls = "icon") => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const fmt = (v) => String(Math.round(v * 100) / 100);
const imgURL = (id, view) => `/api/library/parts/${id}/image?view=${encodeURIComponent(view)}`;

// draft[编号] = 这一项还没保存的修改。切到别的项再切回来，修改还在
const S = { lib: null, kind: "motions", sel: {}, draft: {}, dir: 0, bones: false, playing: true, slot: "all", t0: performance.now() };

async function api(path, body) {
  const fd = body instanceof FormData;
  const r = await fetch(`/api/library${path}`, fd ? { method: "POST", body } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  const msg = typeof data.detail === "string" ? data.detail : data.error;
  if (!r.ok) throw new Error(msg || (Array.isArray(data.detail) ? "发过去的内容不完整" : `工具箱没接住这次请求（${r.status}）`));
  return data;
}

const items = () => S.lib.items[S.kind];
const saved = (id) => items().find((x) => x.id === id);
const dirty = (id) => !!S.draft[id];
// 正在编辑的那一项 = 存过的 + 还没保存的修改。params 在动作里是滑杆数值（键值对），在工具里是参数清单（数组，不会有修改）；defaults = 工具参数的默认值
const mergeInto = (base, extra) => (Array.isArray(base) ? base : { ...base, ...extra });
const current = () => { const id = S.sel[S.kind], it = saved(id), d = S.draft[id]; return it && { ...it, ...d, params: mergeInto(it.params, d?.params), defaults: { ...it.defaults, ...d?.defaults } }; };
const patch = (id, part) => { const d = S.draft[id]; S.draft[id] = { ...d, ...part, params: mergeInto(d?.params, part.params), defaults: { ...d?.defaults, ...part.defaults } }; };
const status = (msg) => { const el = $("#status"); if (el) el.textContent = msg; };

// ---- 照字段清单画表单。type：text 文字 / select 下拉（站点通用的自绘下拉）/ sliders 滑杆（清单跟着「动作类型」走）/
//      images 每个朝向一张图 / switch 开关 / defaults 工具参数的默认值 ----
const optionsFor = (f) => f.options ?? (f.from === "rig.slots" ? S.lib.rig.slots.map((s) => [s.id, s.name]) : S.lib.rig.views.map((v) => [v, v]));
const selectHTML = (key, label, v, o, attr = "data-f") => `<div class="param"><span class="param__label">${esc(label)}</span>
  <div class="csel" data-dd><input type="hidden" ${attr}="${key}" value="${esc(v)}">
    <button class="field csel__btn" type="button" data-toggle aria-haspopup="listbox" aria-expanded="false"><span class="csel__value">${esc(o.find(([x]) => x === v)?.[1] ?? v)}</span>${svg("i-chevron")}</button>
    <div class="dd__panel csel__panel" data-panel role="listbox" hidden>${o.map(([x, n]) => `<button class="dd__opt" type="button" role="option" data-value="${esc(x)}" aria-selected="${x === v}"><span class="dd__opt-name"><span class="dd__txt">${esc(n)}</span>${svg("i-check")}</span></button>`).join("")}</div>
  </div></div>`;
const switchHTML = (key, label, on, attr = "data-f") => `<label class="param param--switch"><span><span class="param__label">${esc(label)}</span></span><span class="switch"><input type="checkbox" ${attr}="${key}"${on ? " checked" : ""}><span class="switch__track"></span></span></label>`;
// 工具参数的「默认值」控件跟着参数自己的类型走（数字框 / 下拉 / 开关 / 文字框）；取色、文件挑选的默认值不在这里改
function paramHTML(p) {
  const v = p.default ?? "";
  if (p.type === "number") return `<label class="param"><span class="param__label">${esc(p.label)}（默认）</span><input class="field" type="number" data-p="${p.id}"${["min", "max", "step"].filter((k) => p[k] !== undefined && p[k] !== null).map((k) => ` ${k}="${p[k]}"`).join("")} value="${esc(v)}"></label>`;
  if (p.type === "select") return selectHTML(p.id, `${p.label}（默认）`, v, p.options, "data-p");
  if (p.type === "checkbox") return switchHTML(p.id, `${p.label}（默认开）`, !!v, "data-p");
  if (p.type === "text") return `<label class="param"><span class="param__label">${esc(p.label)}（默认）</span><input class="field" data-p="${p.id}" maxlength="200" value="${esc(v)}"></label>`;
  return `<div class="param"><span class="param__label">${esc(p.label)}</span><span class="param__hint">这一项的默认值不在这里改。</span></div>`;
}
function fieldsHTML(col, cur) {
  return col.fields.map((f) => {
    const v = cur[f.key] ?? "";
    if (f.type === "text") return `<label class="param"><span class="param__label">${esc(f.label)}</span><input class="field" data-f="${f.key}" maxlength="${f.max ?? 30}" value="${esc(v)}"></label>`;
    if (f.type === "select") return selectHTML(f.key, f.label, v, optionsFor(f));
    if (f.type === "switch") return switchHTML(f.key, f.label, !!v);
    if (f.type === "sliders") return S.lib.templates[cur.base].fields.map((t) => `<div class="sl" data-key="${t.key}"><span>${esc(t.label)}</span>
      <span class="sl__track" role="slider" tabindex="0" aria-label="${esc(t.label)}" data-min="${t.min}" data-max="${t.max}" data-step="${t.step}" data-val="${cur.params[t.key]}"><i class="sl__fill"></i><i class="sl__thumb"></i></span>
      <span class="sl__val">${fmt(cur.params[t.key])}</span></div>`).join("");
    if (f.type === "images") {
      return `<div class="param"><span class="param__label">${esc(f.label)}</span><span class="param__hint">每个朝向一张透明底 PNG。点格子选图、把图拖进来，或停在格子上按 ${KB}。${Object.keys(S.lib.rig.mirror).join("、")}不用画，由镜像自动得到。</span>
        <div class="vgrid">${optionsFor(f).map(([x]) => x).map((x) => { const has = cur.views?.includes(x); return `<div class="vcell checker" data-view="${esc(x)}" data-part="${cur.id}" tabindex="0" role="button" aria-label="${esc(x)}：${has ? "已有图，点一下换一张" : "还没有图，点一下选图"}">
          ${has ? `<img src="${imgURL(cur.id, x)}" alt="">` : svg("i-image")}<span class="vcell__name">${esc(x)}</span>${has ? `<button class="x" type="button" data-act="unimg" aria-label="去掉${esc(x)}的图">${svg("i-close")}</button>` : ""}</div>`; }).join("")}</div></div>`;
    }
    if (f.type === "defaults") return `<div class="param"><span class="param__label">${esc(f.label)}</span><span class="param__hint">打开这个工具时，参数一开始就是这些值。</span><div class="defaults">${cur.params.map(paramHTML).join("")}</div></div>`;
    return "";
  }).join("");
}

// 底下的按钮：没改过时「保存」是灰的。内置的不能删；工具改过的可以「恢复默认」
const actionsHTML = (col, cur) => `<div class="btns"><button class="btn btn--primary" type="submit"${dirty(cur.id) ? "" : " disabled"}>${svg("i-check")}保存</button>${dirty(cur.id) ? `<button class="btn" type="button" data-act="revert">放弃修改</button>` : ""}
  ${!cur.builtin ? `<button class="btn btn--danger" type="button" data-act="del">删除</button>`
    : col.new === null ? (cur.overridden || dirty(cur.id) ? `<button class="btn" type="button" data-act="reset">恢复默认</button>` : `<span class="hint">还没改过，现在用的是代码里的默认设置。</span>`)
    : `<span class="hint">内置的${esc(col.item)}不能删，可以改名、调参数。</span>`}</div>
  <p class="status" id="status" role="status"></p>`;

// ---- 列表式的类（动作库、工具设置）：左边列表，右边「预览 + 表单」。预览只在有滑杆的类里出现 ----
function previewHTML() {
  return `<div class="preview"><canvas class="stage" id="stage" width="${W}" height="${H}"></canvas>
    <div class="chips-bar" role="group" aria-label="朝向">${DIRS.map(([n, d]) => `<button class="cbopt" type="button" data-dir="${d}" aria-pressed="${d === S.dir}">${n}</button>`).join("")}</div>
    <div class="preview__bar"><label class="param param--switch"><span><span class="param__label">显示骨架</span></span><span class="switch"><input type="checkbox" id="bones"${S.bones ? " checked" : ""}><span class="switch__track"></span></span></label>
      <button class="btn" type="button" data-act="play">${svg(S.playing ? "i-pause" : "i-play")}${S.playing ? "暂停" : "播放"}</button></div></div>`;
}
function listHTML() {
  const col = S.lib.collections[S.kind], cur = current(), live = col.fields.some((f) => f.type === "sliders"), t = S.lib.templates;
  const row = (m) => { const d = S.draft[m.id]; return `<button class="row${d ? " is-dirty" : ""}" type="button" role="option" aria-selected="${m.id === cur?.id}" data-act="pick" data-id="${m.id}">
    <span class="row__name">${esc(d?.name ?? m.name)}</span>${m.hidden ? '<span class="chip">已隐藏</span>' : ""}<span class="chip">${m.builtin ? "内置" : "你的"}</span>
    <span class="row__meta">${live ? `${esc(t[d?.base ?? m.base].name)} · ${fmt(d?.params?.dur ?? m.params.dur)} 秒` : `${m.params.length} 个参数`}</span></button>`; };
  return `<div class="lib__head"><h1>${esc(col.label)}</h1><p>${esc(col.hint)}</p></div>
    <div class="split split--motions"><div class="rows" role="listbox" aria-label="${esc(col.label)}列表">${items().map(row).join("")}
      ${col.new === "copy" ? `<button class="row row--add" type="button" data-act="copy"${cur ? "" : " disabled"}>${svg("i-plus")}复制「${esc(cur?.name ?? "")}」做新动作</button>` : ""}</div>
      ${cur ? `${live ? `<div class="editor">${previewHTML()}` : ""}<form class="form panel" id="form"><h2>${esc(col.item)}：${esc(cur.name)}</h2>${fieldsHTML(col, cur)}${actionsHTML(col, cur)}</form>${live ? "</div>" : ""}`
      : `<p class="placeholder">点左边一项来看和改。</p>`}</div>`;
}

// ---- 零件库：左边缩略图墙（按零件位筛），右边改选中的那一件 ----
function partsHTML() {
  const col = S.lib.collections.parts, rig = S.lib.rig, cur = current();
  const slotName = (id) => rig.slots.find((s) => s.id === id)?.name ?? id;
  const tile = (p) => { const d = S.draft[p.id], v = p.views.includes("右") ? "右" : p.views[0]; // 缩略图优先用朝右的图
    return `<button class="ptile${d ? " is-dirty" : ""}" type="button" aria-pressed="${p.id === cur?.id}" data-act="pick" data-id="${p.id}">
    <span class="ptile__img checker">${v ? `<img src="${imgURL(p.id, v)}" alt="">` : svg("i-image", "icon icon--xl")}</span><span class="ptile__name">${esc(d?.name ?? p.name)}</span>
    <span class="ptile__tag">${esc(slotName(d?.slot ?? p.slot))} · ${p.views.length ? `${p.views.length} 个朝向有图` : "还没有图"}</span></button>`; };
  return `<div class="lib__head"><h1>${esc(col.label)}</h1><p>${esc(col.hint)}</p></div>
    <div class="chips-bar" role="group" aria-label="按零件位筛选"><button class="cbopt" type="button" data-slot="all" aria-pressed="${S.slot === "all"}">全部</button>${rig.slots.map((s) => `<button class="cbopt" type="button" data-slot="${s.id}" aria-pressed="${S.slot === s.id}">${esc(s.name)}</button>`).join("")}</div>
    <div class="split split--parts"><div class="ptiles">${items().filter((p) => S.slot === "all" || p.slot === S.slot).map(tile).join("")}
      <button class="ptile ptile--add" type="button" data-act="add">${svg("i-plus", "icon icon--xl")}<span>加一件</span></button></div>
      ${cur ? `<form class="form panel" id="form"><h2>${esc(col.item)}：${esc(cur.name)}</h2>${fieldsHTML(col, cur)}${actionsHTML(col, cur)}</form>`
      : `<p class="placeholder">点一件来改名、改零件位、换图；或者点「加一件」。</p>`}</div>`;
}

// ---- 骨架模板：只看不改 ----
function rigHTML() {
  const rig = S.lib.rig, col = S.lib.collections[S.kind], mirror = Object.entries(rig.mirror).map(([a, b]) => `${a}（照着「${b}」翻转）`).join("、");
  return `<div class="lib__head"><h1>${esc(col.label)}</h1><p>${esc(col.hint)}</p></div>
    <div class="panel"><h2>${esc(rig.name)}</h2><p class="hint">${rig.joints.length} 个关节 · ${rig.slots.length} 个零件位 · ${rig.views.length} 个朝向各一套零件图；${mirror}。</p>
    <div class="rigdirs">${rig.views.map((v) => `<figure><canvas class="stage stage--sm" width="${W}" height="${H}" data-rig="${DIRS.find(([n]) => n === v)?.[1] ?? 0}"></canvas><figcaption>${esc(v)}</figcaption></figure>`).join("")}</div>
    <span class="param__label">零件位</span><div class="chips-bar" style="margin-top:8px">${rig.slots.map((s) => `<span class="chip" style="padding:0 10px;font-size:13px;line-height:24px">${esc(s.name)}</span>`).join("")}</div></div>`;
}

function render() {
  if (!S.lib) return;
  if (S.sel[S.kind] && !saved(S.sel[S.kind])) S.sel[S.kind] = null; // 选中的那项被删了
  const cols = S.lib.collections;
  $("#nav").innerHTML = Object.entries(cols).map(([k, c]) => `<button type="button" data-kind="${k}" aria-current="${k === S.kind}">${esc(c.label)}<span class="cnt">${S.lib.items[k].length}</span></button>`).join("")
    + `<p>这里的内容，toonflow 里的节点和工具箱网页打开时来读。加东西、改设置都不用改插件。</p>`;
  const col = cols[S.kind]; // 三种版式，按字段清单挑：只看的 / 有图的（缩略图墙）/ 其余（列表 + 表单）
  $("#main").innerHTML = col.readonly ? rigHTML() : col.fields.some((f) => f.type === "images") ? partsHTML() : listHTML();
  for (const tr of document.querySelectorAll(".sl__track")) paintSlider(tr, +tr.dataset.val);
  for (const c of document.querySelectorAll("[data-rig]")) draw(c.getContext("2d"), { base: "idle", params: { amp: 1, dur: 2.8 } }, 0, +c.dataset.rig, { bones: true });
}
// ---- 存、加、删、传图（都先发到后端，成功了才改页面上的数据）----
async function create(item) {
  try { const { item: it } = await api("/save", { collection: S.kind, item }); items().push(it); S.sel[S.kind] = it.id; showError(""); render(); }
  catch (e) { showError(e.message, "没加上"); }
}
async function saveItem() {
  const cur = current(); if (!cur) return;
  try {
    const { item } = await api("/save", { collection: S.kind, item: { id: cur.id, name: cur.name, base: cur.base, params: cur.params, slot: cur.slot, desc: cur.desc, hidden: cur.hidden, defaults: cur.defaults } });
    const list = items(), i = list.findIndex((x) => x.id === item.id);
    i < 0 ? list.push(item) : (list[i] = item);
    delete S.draft[item.id]; S.sel[S.kind] = item.id; showError(""); render(); status("已保存，toonflow 里的节点和工具箱网页马上用新内容");
  } catch (e) { showError(e.message, "没保存上"); }
}
async function reload() { // 重新读一遍整份（「恢复默认」之后用）
  S.lib = await (await fetch("/api/library")).json(); showError(""); render();
}
async function removeItem() {
  const id = S.sel[S.kind];
  try { await api("/delete", { collection: S.kind, id }); S.lib.items[S.kind] = items().filter((x) => x.id !== id); delete S.draft[id]; S.sel[S.kind] = items()[0]?.id ?? null; showError(""); render(); }
  catch (e) { showError(e.message, "没删掉"); }
}
async function upload(id, view, file) {
  const fd = new FormData(); fd.append("file", file); fd.append("view", view);
  try { saved(id).views = (await api(`/parts/${id}/image`, fd)).views; showError(""); render(); status("图已存进素材库"); }
  catch (e) { showError(e.message, "图没传上"); }
}

// ---- 事件：全部委托在 document 上，重画列表和表单后不用逐个挂 ----
const fp = $("#fpick");
const openPick = (cell) => { fp.dataset.part = cell.dataset.part; fp.dataset.view = cell.dataset.view; fp.value = ""; fp.click(); };
fp.onchange = () => { const f = fp.files[0]; if (f) upload(fp.dataset.part, fp.dataset.view, f); };
const selectedEl = () => document.querySelector('.row[aria-selected="true"], .ptile[aria-pressed="true"]');

mountDropdowns(() => {}); // 站点通用的自绘下拉。先注册它，下面这条才排在他后面、拿得到新选的值
document.addEventListener("click", (e) => {
  const opt = e.target.closest(".csel [role='option']");
  if (!opt) return;
  const input = opt.closest(".csel").querySelector("input"), id = S.sel[S.kind];
  const part = input.dataset.p ? { defaults: { [input.dataset.p]: input.value } } : { [input.dataset.f]: input.value }; // data-p = 改的是工具参数的默认值
  if (input.dataset.f === "base") part.params = Object.fromEntries(S.lib.templates[input.value].fields.map((f) => [f.key, f.default])); // 换了动作类型：参数换成新类型的默认值（旧类型的数值不一定在新范围内）
  patch(id, part); render(); // 滑杆清单、「保存」按钮的状态都可能跟着变，所以整块重画
});

document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-kind]");
  if (t) { S.kind = t.dataset.kind; showError(""); render(); return; }
  const d = e.target.closest("[data-dir]");
  if (d) { S.dir = +d.dataset.dir; document.querySelectorAll("[data-dir]").forEach((x) => x.setAttribute("aria-pressed", String(x === d))); return; }
  const sb = e.target.closest("[data-slot]");
  if (sb) { S.slot = sb.dataset.slot; render(); return; }
  const act = e.target.closest("[data-act]");
  if (!act) { const cell = e.target.closest(".vcell"); if (cell) openPick(cell); return; }
  const cur = current();
  if (act.dataset.act === "pick") { S.sel[S.kind] = act.dataset.id; showError(""); render(); }
  else if (act.dataset.act === "copy" && cur) await create({ name: `${cur.name} 副本`.slice(0, 30), base: cur.base, params: { ...cur.params } });
  else if (act.dataset.act === "add") { const id = S.slot === "all" ? S.lib.rig.slots[0].id : S.slot; await create({ name: S.slot === "all" ? "新零件" : `新${S.lib.rig.slots.find((s) => s.id === id).name}`, slot: id }); }
  else if (act.dataset.act === "revert") { delete S.draft[cur.id]; render(); }
  else if (act.dataset.act === "del") { if (act.dataset.armed) await removeItem(); else { act.dataset.armed = "1"; act.textContent = "再点一次，确定删除"; } } // 删除要点两下，防手滑
  else if (act.dataset.act === "reset") { // 工具「恢复默认」= 让后端丢掉这个工具的修改
    try { await api("/delete", { collection: S.kind, id: cur.id }); delete S.draft[cur.id]; await reload(); status("已恢复成代码里的默认设置"); }
    catch (err) { showError(err.message, "没恢复成"); }
  }
  else if (act.dataset.act === "play") { S.playing = !S.playing; S.t0 = performance.now(); act.innerHTML = `${svg(S.playing ? "i-pause" : "i-play")}${S.playing ? "暂停" : "播放"}`; }
  else if (act.dataset.act === "unimg") {
    try { saved(cur.id).views = (await api(`/parts/${cur.id}/image/remove`, { view: act.closest(".vcell").dataset.view })).views; render(); }
    catch (err) { showError(err.message, "没去掉"); }
  }
});

document.addEventListener("input", (e) => { // 打字：只记修改、更新列表里的名字，不重画（不然输入框会失焦）
  const el = e.target.closest("input.field[data-f], input.field[data-p]"); if (!el) return;
  const v = el.type === "number" ? (el.value === "" ? "" : +el.value) : el.value; // 数字框转成数；空着先记空串，保存时由后端报错
  patch(S.sel[S.kind], el.dataset.p ? { defaults: { [el.dataset.p]: v } } : { [el.dataset.f]: el.value }); selectedEl()?.classList.add("is-dirty");
  if (el.dataset.f === "name") { const n = selectedEl()?.querySelector(".row__name, .ptile__name"); if (n) n.textContent = el.value; }
});
document.addEventListener("change", (e) => { // 改完（离开输入框、拨了开关）：重画，「保存」「放弃修改」等按钮跟着变
  if (e.target.matches("input.field[data-f], input.field[data-p]")) render();
  const sw = e.target.closest("input[type='checkbox'][data-f], input[type='checkbox'][data-p]");
  if (sw) { patch(S.sel[S.kind], sw.dataset.p ? { defaults: { [sw.dataset.p]: sw.checked } } : { [sw.dataset.f]: sw.checked }); selectedEl()?.classList.add("is-dirty"); render(); }
  if (e.target.id === "bones") S.bones = e.target.checked;
});
document.addEventListener("submit", (e) => { if (e.target.id === "form") { e.preventDefault(); saveItem(); } });
document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("vcell")) { e.preventDefault(); openPick(e.target); } });

// ---- 滑杆：自己画的。鼠标拖着走，或用键盘（左右箭头、Home、End）----
function paintSlider(tr, v) {
  const k = (v - tr.dataset.min) / (tr.dataset.max - tr.dataset.min);
  tr.querySelector(".sl__fill").style.width = `${k * 100}%`; tr.querySelector(".sl__thumb").style.left = `${k * 100}%`;
  tr.closest(".sl").querySelector(".sl__val").textContent = fmt(v);
}
function mountSliders() {
  const set = (tr, v) => { // 先吸到步长上，再写回画面和修改记录
    const min = +tr.dataset.min, max = +tr.dataset.max, st = +tr.dataset.step;
    v = Math.round((Math.min(max, Math.max(min, v)) - min) / st) * st + min; v = Math.round(v * 1000) / 1000;
    tr.dataset.val = v; tr.setAttribute("aria-valuenow", v); paintSlider(tr, v);
    const params = {};
    tr.closest("form").querySelectorAll(".sl").forEach((s) => { params[s.dataset.key] = +s.querySelector(".sl__track").dataset.val; });
    patch(S.sel[S.kind], { params }); selectedEl()?.classList.add("is-dirty");
  };
  document.addEventListener("pointerdown", (e) => {
    const tr = e.target.closest(".sl__track"); if (!tr) return;
    e.preventDefault(); tr.setPointerCapture(e.pointerId); tr.focus();
    const at = (ev) => { const r = tr.getBoundingClientRect(); set(tr, +tr.dataset.min + (+tr.dataset.max - +tr.dataset.min) * clamp01((ev.clientX - r.left) / r.width)); };
    const mv = (ev) => at(ev), up = () => { tr.removeEventListener("pointermove", mv); tr.removeEventListener("pointerup", up); tr.removeEventListener("pointercancel", up); render(); }; // 松手后重画，「放弃修改」按钮跟着出现
    at(e); tr.addEventListener("pointermove", mv); tr.addEventListener("pointerup", up); tr.addEventListener("pointercancel", up);
  });
  document.addEventListener("keydown", (e) => {
    const tr = e.target.closest?.(".sl__track"); if (!tr) return;
    const st = +tr.dataset.step, v = +tr.dataset.val;
    const next = { ArrowRight: v + st, ArrowUp: v + st, ArrowLeft: v - st, ArrowDown: v - st, Home: +tr.dataset.min, End: +tr.dataset.max }[e.key];
    if (next === undefined) return;
    e.preventDefault(); set(tr, next);
  });
}

// ---- 零件图：拖到哪个格子就放哪格；鼠标停在哪个格子上，⌘V 就进哪格 ----
let over = null;
document.addEventListener("dragover", (e) => { const c = e.target.closest?.(".vcell"); if (!c) return; e.preventDefault(); over?.classList.remove("is-over"); over = c; c.classList.add("is-over"); });
document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) { over?.classList.remove("is-over"); over = null; } });
document.addEventListener("drop", (e) => {
  const c = e.target.closest?.(".vcell"); if (!c) return;
  e.preventDefault(); over = null;
  const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/"));
  f ? upload(c.dataset.part, c.dataset.view, f) : showError("拖进来的不是图片", "图没传上");
});
mountPaste((imgs) => { const c = document.querySelector(".vcell:hover"); if (imgs.length && c) upload(c.dataset.part, c.dataset.view, imgs[0]); });

function loop(now) { // 动作预览：一直循环播；暂停时停在第一帧
  const c = $("#stage"), cur = current();
  if (c && cur) draw(c.getContext("2d"), cur, S.playing ? ((now - S.t0) / 1000 / cur.params.dur) % 1 : 0, S.dir, { bones: S.bones });
  requestAnimationFrame(loop);
}

mountSliders();
(async () => {
  try { S.lib = await (await fetch("/api/library")).json(); }
  catch { showError("请先打开素材工具箱：在 sui-toolbox 的 server 目录运行 python3 main.py", "连不上工具箱后端"); return; }
  S.sel.motions = items()[0]?.id ?? null;
  render(); requestAnimationFrame(loop);
})();