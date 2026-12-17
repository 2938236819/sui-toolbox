// UI 层：渲染（工具列表 / 参数表单 / 拖拽上传 / 结果区），不碰网络
export const $ = (sel) => document.querySelector(sel);

export function renderToolList(tools, onPick) {
  const box = $("#tools");
  box.innerHTML = "";
  tools.forEach((t, i) => {
    const d = document.createElement("div");
    d.className = "tool-card" + (i === 0 ? " tool-card--on" : "");
    d.innerHTML = `<div class="tool-card__nm">${t.name}</div><div class="tool-card__ds">${t.desc}</div>`;
    d.onclick = () => {
      document.querySelectorAll(".tool-card").forEach((x) => x.classList.remove("tool-card--on"));
      d.classList.add("tool-card--on");
      onPick(t);
    };
    box.appendChild(d);
    if (i === 0) onPick(t);
  });
}

export function renderToolHeader(t) {
  $("#t-name").textContent = t.name;
  $("#t-desc").textContent = t.desc;
}

export function renderParams(t) {
  const p = $("#params");
  p.innerHTML = "";
  for (const prm of t.params || []) {
    const label = document.createElement("label");
    label.className = prm.type === "checkbox" ? "param__label param__label--inline" : "param__label";
    let ctrl;
    if (prm.type === "select") {
      ctrl = document.createElement("select");
      ctrl.className = "param__input";
      for (const [v, txt] of prm.options) {
        const o = document.createElement("option");
        o.value = v; o.textContent = txt;
        ctrl.appendChild(o);
      }
    } else if (prm.type === "checkbox") {
      ctrl = document.createElement("input");
      ctrl.type = "checkbox";
      ctrl.className = "param__input param__checkbox";
    } else {
      ctrl = document.createElement("input");
      ctrl.type = prm.type === "number" ? "number" : "text";
      ctrl.className = "param__input";
    }
    ctrl.id = `p-${prm.id}`;
    if (prm.default !== undefined) {
      if (prm.type === "checkbox") ctrl.checked = prm.default;
      else ctrl.value = prm.default;
    }
    label.appendChild(ctrl);
    if (prm.type === "checkbox") {
      const txt = document.createElement("span");
      txt.textContent = prm.label;
      label.appendChild(txt);
    } else {
      label.insertBefore(document.createTextNode(prm.label), ctrl);
    }
    p.appendChild(label);
  }
}

// 按 schema 收集参数值（number/checkbox 自动转型）
export function collectParams(t) {
  const out = {};
  for (const prm of t.params || []) {
    const el = document.getElementById(`p-${prm.id}`);
    if (!el) continue;
    if (prm.type === "checkbox") out[prm.id] = el.checked;
    else if (prm.type === "number") out[prm.id] = Number(el.value);
    else out[prm.id] = el.value;
  }
  return out;
}

/* ---- 拖拽上传组件：点击选择 + 拖入文件，chips 展示已选、可移除 ---- */
export function mountDropzone(el, { multi, onFiles }) {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = multi;
  input.style.display = "none";
  el.appendChild(input);
  let picked = [];

  el.onclick = (e) => { if (e.target === el || e.target.closest(".dropzone__text")) input.click(); };
  el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("dropzone--over"); });
  el.addEventListener("dragleave", () => el.classList.remove("dropzone--over"));
  el.addEventListener("drop", (e) => {
    e.preventDefault();
    el.classList.remove("dropzone--over");
    addFiles([...e.dataTransfer.files]);
  });
  input.onchange = () => addFiles([...input.files]);

  function addFiles(list) {
    picked = multi ? [...picked, ...list] : list.slice(0, 1);
    renderChips();
    onFiles(picked);
  }
  function removeAt(i) {
    picked.splice(i, 1);
    renderChips();
    onFiles(picked);
  }
  function renderChips() {
    const chips = el.querySelector(".file-chips");
    chips.innerHTML = "";
    picked.forEach((f, i) => {
      const c = document.createElement("span");
      c.className = "file-chip" + (f.name.startsWith("__ref_") ? " file-chip--ref" : "");
      c.innerHTML = `${f.name} <span class="file-chip__x" title="移除">✕</span>`;
      c.querySelector(".file-chip__x").onclick = (e) => { e.stopPropagation(); removeAt(i); };
      chips.appendChild(c);
    });
  }
}

export function renderResult(job, files) {
  const r = $("#result");
  r.style.display = "block";
  $("#zip-link").href = `/output/${job}.zip`;
  const list = $("#file-list");
  list.innerHTML = "";
  files.forEach((f) => {
    const a = document.createElement("a");
    a.className = "file-list__item";
    a.href = `/output/${job}/${f}`;
    a.textContent = f;
    a.download = f;
    list.appendChild(a);
  });
}

export function showError(msg) {
  $("#error").textContent = msg ? "处理失败：" + msg : "";
}

export function setBusy(on) {
  $("#go").disabled = on;
}
