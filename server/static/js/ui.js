// UI 层：渲染（工具下拉 / 上传格 / 参数表单 / 结果区）和纯界面事件，不碰网络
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

/* ---- 参数表单：按 schema 自动渲染（下拉 / number / text / 开关） ---- */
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
    if (m.type === "checkbox") {
      return `<label class="param param--switch"><span><span class="param__label">${esc(m.label)}</span>${hint}</span>
        <span class="switch"><input type="checkbox" id="${id}"${m.default ? " checked" : ""}><span class="switch__track"></span></span></label>`;
    }
    const num = ["min", "max", "step"].filter((k) => m[k] !== undefined).map((k) => ` ${k}="${m[k]}"`).join("");
    return `<label class="param"><span class="param__label">${esc(m.label)}</span>
      <input class="field" id="${id}" type="${m.type === "number" ? "number" : "text"}"${m.default !== undefined ? ` value="${esc(m.default)}"` : ""}${m.placeholder ? ` placeholder="${esc(m.placeholder)}"` : ""}${num}>${hint}</label>`;
  }).join("") || `<p class="params__none">这个工具没有需要设置的参数</p>`;
}

// 按 schema 收集参数值（number/checkbox 自动转型）；数字超出 min/max 就地报错
export function collectParams(t) {
  const out = {};
  for (const m of t.params || []) {
    const el = document.getElementById(`p-${m.id}`);
    if (!el) continue;
    if (m.type === "checkbox") out[m.id] = el.checked;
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
export function renderResult({ state, outputs = "", job, files = [], seconds }) {
  const done = state === "done", busy = state === "busy";
  const card = $("#result");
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
  g.className = "gallery" + (files.length === 1 ? " gallery--one" : "");
  g.innerHTML = files.map((f) => `
    <a class="shot" href="/output/${job}/${encodeURIComponent(f)}" download="${esc(f)}" title="点击下载">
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
