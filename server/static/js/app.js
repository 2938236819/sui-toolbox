// 入口装配：选工具 → 填上传格 → 调参 → 开始处理 → 看结果（网络走 api.js，渲染走 ui.js）
import { listTools, runTool } from "./api.js";
import { KB, $, collectParams, filePickProblem, hoveredSlot, mountDrop, mountFilePickers, mountPaste, mountPicker, mountPipette, mountSlots, renderPicker, renderParams,
         renderResult, renderRunHint, renderSlots, renderTool, revoke, setBusy, showError } from "./ui.js";

let tools = [];    // /api/tools 拿到的工具清单
let cur = null;    // 当前工具定义
let picked = {};   // slotId → File[]，和 cur.slots 一一对应
let last = null;   // 当前工具最近一次成功的结果 { job, files, seconds }
let running = 0;   // 还没返回的请求数（切工具期间旧请求没回来时，按钮要继续灰着）
let fresh = new Set();   // 刚放进去的文件：重画时闪一下，让人看见落在了哪格
let pasteNo = 0;         // 粘贴进来的图的编号
let noteTimer = 0;       // 临时提示几秒后恢复成「还差什么」

// 切到某个工具。URL 的 #工具id 就是当前工具：刷新、发链接都能回到同一个工具
function show(id) {
  cur = tools.find((t) => t.id === id) || tools[0];
  Object.values(picked).flat().forEach(revoke);
  picked = {}; last = null; fresh.clear();
  history.replaceState(null, "", `#${cur.id}`);
  renderPicker(tools, cur.id);
  renderTool(cur);
  renderParams(cur);
  showError("");
  renderResult({ state: "empty", outputs: cur.outputs });
  refresh();
}

// 还差什么：没备齐的格子（单格要 1 张，多图格至少 min 张，没写 min 就是 1 张）+ 文件挑选一张都没留
const missing = () => [
  ...cur.slots.filter((s) => !s.optional && (picked[s.id] || []).length < (s.min ?? 1))
    .map((s) => (s.multi && (s.min ?? 1) > 1 ? `${s.label}（至少 ${s.min} 张）` : s.label)),
  ...(filePickProblem(cur) ? [filePickProblem(cur)] : []),
];

// 上传格有变化：重画格子，更新「还差什么」和按钮
function refresh(ignored = 0) {
  renderSlots(cur, picked, fresh); // 先重画格子：文件挑选的「留了几张」存在格子重画时更新的隐藏输入框里，missing() 要读它
  fresh.clear();
  const miss = missing();
  $("#card-input").classList.toggle("card--ready", !miss.length);
  $("#go").disabled = !!miss.length || running > 0;
  renderRunHint({ missing: miss, ignored });
}

// 临时提示（比如剪贴板里没有图），几秒后自动恢复成「还差什么」
function note(opts) {
  clearTimeout(noteTimer);
  renderRunHint(opts);
  noteTimer = setTimeout(() => renderRunHint({ missing: missing() }), 4000);
}

// 放文件：放在哪格就先填哪格；多出来的按格子顺序往后找空位，能装多张的格子兜底
function assign(slotId, list, paste = false) {
  if (!list.length) return;
  const put = (s, fl) => {
    const old = picked[s.id] || [];
    old.forEach((f) => { if (!fl.includes(f)) revoke(f); });
    fl.forEach((f) => { if (!old.includes(f)) fresh.add(f); });
    picked[s.id] = fl;
  };
  // 没指定格子（鼠标没停在格子上时的粘贴 / 拖到空白处）：只有一个格子的工具就直接进那格，已有图 = 换掉
  const first = cur.slots.find((s) => s.id === slotId) ?? (cur.slots.length === 1 ? cur.slots[0] : null);
  if (first?.multi) { put(first, [...(picked[first.id] || []), ...list]); return refresh(); }
  let rest = list;
  if (first) { put(first, [rest[0]]); rest = rest.slice(1); }
  for (const s of cur.slots) {
    if (!rest.length) break;
    if (s.multi) { put(s, [...(picked[s.id] || []), ...rest]); rest = []; }
    else if (!(picked[s.id] || []).length) { put(s, [rest[0]]); rest = rest.slice(1); }
  }
  if (rest.length && paste) { refresh(); return note({ full: cur.slots.map((s) => s.label) }); } // 粘贴时格子都满了：不偷偷覆盖
  refresh(rest.length);
}

// ⌘V 进来的图浏览器一律取名 image.png：统一改名，免得几张互相覆盖
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
// 鼠标停在哪格上就进哪格；没停在格子上 = 按默认顺序（没指定格子的规则见 assign）
function paste(imgs) {
  if (!imgs.length) return note({ note: `剪贴板里没有图片：截图或在图片上「复制图片」后再按 ${KB}；图片文件请直接拖进格子` });
  return assign(hoveredSlot(), imgs.map((f) => new File([f], `pasted_${++pasteNo}.${EXT[f.type] ?? "png"}`, { type: f.type })), true);
}

function remove(slotId, i) {
  const [f] = picked[slotId].splice(i, 1);
  revoke(f);
  refresh();
}

// 顺序有意义的多图格（如关键帧）：把第 i 张往前 / 往后挪一位
function move(slotId, i, d) {
  const fl = picked[slotId], j = i + d;
  if (j < 0 || j >= fl.length) return;
  [fl[i], fl[j]] = [fl[j], fl[i]];
  refresh();
}

$("#go").onclick = async () => {
  const tool = cur;
  let params;
  try { params = collectParams(tool); } catch (ex) { showError(ex.message, "参数填得不对"); return; }
  running++; setBusy(true); showError("");
  renderResult({ state: "busy", outputs: tool.outputs });
  const t0 = performance.now();
  try {
    const r = await runTool(tool, picked, params);
    if (tool === cur) { // 跑的过程中切走了工具，结果就不再往新工具的页面上贴
      const secs = (performance.now() - t0) / 1000;
      // anim = 输出是一串帧、要在结果区播放；loop = 几帧一组（工具声明的那个参数，如切帧的列数）
      // sheet = 结果照精灵图排成几列、带格子编号（只有切帧）
      last = { job: r.job, files: r.files, seconds: secs >= 0.1 ? secs.toFixed(1) : "", anim: !!tool.anim,
               loop: tool.anim?.loop ? Math.round(Number(params[tool.anim.loop])) || 0 : 0, // 太快就不显示用时
               sheet: tool.id === "sheet-cut" ? Math.round(Number(params.cols)) || 0 : 0 };
      renderResult({ state: "done", ...last });
      $("#result").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
    }
  } catch (ex) {
    if (tool === cur) { // 失败：旧结果（如果有）留着，错误显示在结果区上方
      showError(ex.message || String(ex));
      renderResult(last ? { state: "done", ...last } : { state: "empty", outputs: tool.outputs });
    }
  } finally { running--; setBusy(running > 0); refresh(); }
};

(async () => {
  try {
    ({ tools } = await listTools());
  } catch (ex) {
    $("#t-name").textContent = "连不上服务";
    $("#t-desc").textContent = ex.message;
    return;
  }
  mountPicker(tools, (id) => { location.hash = id; });
  mountSlots({ onAssign: assign, onRemove: remove, onMove: move });
  mountPipette();
  mountFilePickers(() => cur, () => picked, refresh);
  mountDrop(assign);
  mountPaste(paste);
  addEventListener("hashchange", () => show(location.hash.slice(1)));
  show(location.hash.slice(1));
})();
