<template>
  <nodeSkeleton
    v-bind="nodeProps"
    v-model:top-visible="node.selected"
    :download-url="downloadUrl"
    :download-name="downloadName"
    @fullscreen="fs = true">
    <div
      ref="rootEl"
      class="sui nodrag nopan nowheel"
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @keydown.stop
      @dragover="onDragOver"
      @drop="onDrop">
      <Stage>
        <!-- 接了图以后（包括上游还没输出的时候）：角上三个小按钮 = 再选几张图、粘贴剪贴板里的图片、全屏（什么都没接时，画面中间有大按钮） -->
        <button
          v-if="hasInput"
          class="suiIb suiIb--corner suiIb--line suiIb--pick"
          type="button"
          title="再加几张图（可多选）"
          aria-label="再加几张图"
          @click.stop="pick()">
          <svg viewBox="0 0 12 12"><path d="M6 2.3H2.7a1.1 1.1 0 0 0-1.1 1.1v5.2a1.1 1.1 0 0 0 1.1 1.1h5.2a1.1 1.1 0 0 0 1.1-1.1V5.4M9.4 1.3v4M7.4 3.3h4" /></svg>
        </button>
        <button
          v-if="hasInput"
          class="suiIb suiIb--corner suiIb--line suiIb--paste"
          type="button"
          title="粘贴：把剪贴板里的图片加进来"
          aria-label="粘贴剪贴板里的图片"
          @click.stop="paste()">
          <svg viewBox="0 0 12 12"><path d="M4.2 1.4h3.6v1.8H4.2zM3.6 2.3H2.8a1 1 0 0 0-1 1v6.4a1 1 0 0 0 1 1h6.4a1 1 0 0 0 1-1V3.3a1 1 0 0 0-1-1h-.8M3.6 5.4h4.8M3.6 7.2h3" /></svg>
        </button>
        <button class="suiIb suiIb--corner" type="button" title="全屏预览" aria-label="全屏预览" @click.stop="fs = true">
          <svg viewBox="0 0 12 12"><path d="M1.5 1.5h3.6V3H3v2.1H1.5zM6.9 1.5h3.6v3.6H9V3H6.9zM1.5 6.9H3V9h2.1v1.5H1.5zM9 6.9h1.5v3.6H6.9V9H9z" /></svg>
        </button>
      </Stage>
      <Controls />
      <input ref="fileInput" type="file" accept="image/*" multiple hidden @change="onPicked" />
    </div>
  </nodeSkeleton>

  <Teleport to="body">
    <div
      v-if="fs"
      ref="fsEl"
      class="suiFs nodrag nopan nowheel"
      tabindex="-1"
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @keydown.stop
      @keydown.esc="fs = false"
      @dragover="onDragOver"
      @drop="onDrop"
      @click.self="fs = false">
      <div class="suiFs__box">
        <div class="suiFs__top">
          <b>全屏预览</b>
          <span class="suiFs__sub">{{ node.data.label }}</span>
          <button class="suiIb" type="button" title="关闭" aria-label="关闭" @click="fs = false">
            <svg viewBox="0 0 12 12"><path d="M2.2 1.5 6 5.3l3.8-3.8 1 1L7 6l3.8 3.8-1 1L6 7l-3.8 3.8-1-1L5 6 1.2 2.5z" /></svg>
          </button>
        </div>
        <Stage />
        <Controls full />
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, shallowRef, watch, watchEffect } from "vue";
import { nodeSkeleton, useNode, useNodeInputs, z } from "@toonflow/nodes-scaffold/runtime";
import type { NodeHandle, NodeMediaValue } from "@toonflow/nodes-scaffold/runtime";
import { Clock, DEFAULTS, buildFrames, drawStage, gridPlace, loadCanvas, view } from "./engine";
import type { Built, Cell, Ctx, PreviewState, Source } from "./engine";
import { exportDemo as exportFile } from "./export";
import { ElMessage } from "element-plus";
import { IconMovie } from "@tabler/icons-vue";
import Stage from "./Stage.vue";
import Controls from "./Controls.vue";
import { canvas, lendHandles } from "./canvas";

/**
 * toonflow 节点：精灵预览（样稿里选的「样式 A」：卡片里直接播，角上能全屏）。
 * 接一张精灵图就按列数行数切开直接播（不用先处理），接「全部结果」就播整串帧；一张普通照片可以切成「整张一帧」原样看；
 * 本机的图可以选进来、粘贴进来、拖进来，几张都行（几张就按顺序当几帧）。
 * 「去底色」「底边对齐」只是试看，不生成文件。节点是透明的：右边两个出口把接进来的原样递给下游，可以串在线上。
 */
const STORE = "sui-preview"; // 记住上次用的设置，下一个新节点直接沿用
const EMPTY: Built = { frames: [], unit: 96, sheet: null, rowsInfo: [], colsInfo: [], hasBg: false, key: null, grid: null };

defineOptions({
  inheritAttrs: false,
  icon: IconMovie, // 「添加节点」菜单里的图标
  handles: [
    { id: "in", type: "target", dataType: ["IMAGE", "FILE"], label: "图片 / 全部结果" },
    { id: "out", type: "source", dataType: "IMAGE", label: "原样图片" },
    { id: "frames", type: "source", dataType: "FILE", label: "原样清单" },
  ] satisfies NodeHandle[],
});

const { id, node, nodeProps, outputs, nodeTools, nodeEvent, files, ffmpeg, previewReady } = useNode({ label: "精灵预览" });
const { getTargetValues } = useNodeInputs();
const flow = canvas();
lendHandles(flow); // toonflow 的拖线菜单认不出任何插件（它自己的毛病），这里替它补上
if (!node.style?.width) node.style = { ...node.style, width: "300px" };
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^\w*Error: /, "");
const mimeOf = (name: string) => (/\.jpe?g$/i.test(name) ? "image/jpeg" : /\.webp$/i.test(name) ? "image/webp" : "image/png");

// ---- 设置：随画布保存；上次用的设置记在浏览器里，新节点沿用 ----
type Saved = { s: Partial<PreviewState>; local: NodeMediaValue[] };
const memory = () => {
  try { return JSON.parse(localStorage.getItem(STORE) || "{}") as Partial<PreviewState>; } catch { return {}; }
};
const saved = (node.data as { preview?: Saved }).preview;
const s = reactive<PreviewState>({ ...DEFAULTS, ...memory(), ...(saved?.s ?? {}) });
const local = ref<NodeMediaValue[]>(saved?.local ?? []);
watch([s, local], () => {
  (node.data as { preview?: Saved }).preview = { s: JSON.parse(JSON.stringify(s)), local: local.value.map(m => ({ ...m })) };
  const { range: _range, from: _from, to: _to, whole: _whole, ...keep } = s; // 播放范围是针对那一张精灵图的、「整张一帧」是针对某一张图的，都不记
  localStorage.setItem(STORE, JSON.stringify(keep));
}, { deep: true, immediate: true });

// ---- 输入：上游接进来的（按连线顺序）+ 本机的 ----
type Upstream = { dataType: string; value?: unknown; source?: string };
const ups = computed(() => {
  try { return getTargetValues(id, "in") as Upstream[]; } catch { return []; }
});
const imgs = shallowRef<HTMLCanvasElement[]>([]); // 读进来的全部图片：上游的在前，本机的在后
let lists = 0; // 上游里有几份清单（素材工具箱的「全部结果」）
let upsImages = 0; // 上游直接接进来的图有几张
const single = computed(() => imgs.value.length === 1 && !lists); // 正好一张图：才能在「按网格切」和「整张一帧」之间切
const waitingUpstream = computed(() =>
  [...new Set(ups.value.filter(u => !u.value).map(u => String(flow?.findNode(String(u.source))?.data?.label ?? "上游")))]);
const source = shallowRef<Source | null>(null);
const built = shallowRef<Built>(EMPTY);
const loading = ref(false);
const error = ref("");
const version = ref(0); // 帧或试看开关变了就 +1，缩略图靠它知道要重画
const idx = ref(0);
const count = ref(0);
const rowsInfo = ref<number[]>([]);
const colsInfo = ref<number[]>([]);
const isSheet = ref(false);
const hasBg = ref(false);
const playing = ref(!matchMedia("(prefers-reduced-motion: reduce)").matches);
const firstMedia = ref<NodeMediaValue | undefined>();
const stages = new Set<HTMLCanvasElement>();
const clock = new Clock();
clock.setPlaying(playing.value);
// 选范围时的临时状态：waiting = 已经点了起点、正等终点；hover = 鼠标停在切分线画面的哪一格
const hover = ref<Cell | null>(null);
const waiting = ref(false);
const pickingUI = { get waiting() { return waiting.value; }, get hover() { return hover.value; } };
const redraw = () => { for (const st of stages) drawStage(st, built.value, s, clock.i, pickingUI); };
clock.onTick = () => { idx.value = clock.i; playing.value = clock.isPlaying; redraw(); };

function apply() {
  const b = built.value;
  count.value = b.frames.length;
  clock.count = count.value;
  if (clock.i >= count.value) clock.i = 0;
  idx.value = clock.i;
  rowsInfo.value = b.rowsInfo;
  colsInfo.value = b.colsInfo;
  isSheet.value = !!b.sheet;
  hasBg.value = b.hasBg;
  version.value++;
  redraw();
}
function makeSource(): Source | null {
  const list = imgs.value;
  if (!list.length) return null;
  // 正好一张图（且上游不是清单）= 精灵图，按网格切（除非开了「整张一帧」）；其余情况 = 一串现成的帧，一张是一帧
  return list.length === 1 && !lists && !s.whole ? { kind: "sheet", img: list[0] } : { kind: "frames", imgs: list };
}
function rebuild() {
  source.value = makeSource();
  if (source.value?.kind === "sheet") { // 列数行数改小以后，起点终点还得落在图里（值没变就不重新赋值，免得来回触发）
    const rows = Math.max(1, Math.round(s.rows) || 1), cols = Math.max(1, Math.round(s.cols) || 1);
    const clamp = (cell: Cell): Cell => [Math.min(rows - 1, Math.max(0, Math.round(cell[0]) || 0)), Math.min(cols - 1, Math.max(0, Math.round(cell[1]) || 0))];
    const from = clamp(s.from), to = clamp(s.to);
    if (from[0] !== s.from[0] || from[1] !== s.from[1]) s.from = from;
    if (to[0] !== s.to[0] || to[1] !== s.to[1]) s.to = to;
  }
  built.value = source.value ? buildFrames(source.value, s) : EMPTY;
  apply();
}

let loadToken = 0;
async function load() {
  const token = ++loadToken;
  const ws = files.getWorkspaceFiles();
  loading.value = true;
  error.value = "";
  try {
    const items: NodeMediaValue[] = [];
    let listCount = 0, imageCount = 0;
    for (const u of ups.value) {
      const v = u.value as NodeMediaValue | undefined;
      if (!v) continue;
      if (u.dataType === "FILE") { // 上游是素材工具箱节点的「全部结果」
        const manifest = await ws.readJson<{ kind?: string; items?: NodeMediaValue[] }>(v.url);
        if (manifest.kind !== "sui/frames") throw new Error("接进来的不是素材工具箱的结果清单");
        items.push(...manifest.items.map(m => ({ url: m.url, mimeType: m.mimeType })));
        listCount++;
      } else {
        items.push({ url: v.url, mimeType: v.mimeType });
        imageCount++;
      }
    }
    const list: HTMLCanvasElement[] = [];
    for (const m of [...items, ...local.value]) list.push(await loadCanvas(ws, m));
    if (token !== loadToken) return; // 期间输入又变了：这一批作废
    imgs.value = list;
    lists = listCount;
    upsImages = imageCount;
    firstMedia.value = items[0] ?? local.value[0];
    clock.i = 0;
    if (!single.value) s.whole = false; // 「整张一帧」只对「正好一张图」有意义：图变多了就关掉，免得以后又只剩一张时莫名其妙不切
    rebuild();
  } catch (e) {
    if (token !== loadToken) return;
    imgs.value = [];
    lists = 0;
    upsImages = 0;
    source.value = null;
    built.value = EMPTY;
    error.value = message(e);
  } finally {
    if (token === loadToken) { loading.value = false; apply(); }
  }
}
watch(ups, load, { deep: true });
watch(() => [s.cols, s.rows, s.range, s.direction, s.whole, s.from[0], s.from[1], s.to[0], s.to[1], s.key, s.align], rebuild);
watch(() => [s.grid, s.bg, s.zoom], redraw);
watch(() => [s.fps, s.loop], () => { clock.fps = s.fps; clock.loop = s.loop; }, { immediate: true });

// 节点是透明的：接进来的图片和清单原样递给下游（本机选的图也递），所以能串在线上
watch([ups, local], ([list]) => {
  const media = (type: string) => {
    const u = list.find(x => x.value && x.dataType === type);
    return u ? (u.value as NodeMediaValue) : undefined;
  };
  const image = media("IMAGE") ?? local.value[0], file = media("FILE");
  outputs.value.out = image ? { dataType: "IMAGE", value: { url: image.url, mimeType: image.mimeType } } : undefined;
  outputs.value.frames = file ? { dataType: "FILE", value: { url: file.url, mimeType: file.mimeType } } : undefined;
}, { deep: true, immediate: true });

// ---- 选范围：在切分线画面上点两下（先起点、后终点）；也可以在面板里填起点终点的行列 ----
const gridRows = computed(() => built.value.grid?.rows ?? 1);
const gridCols = computed(() => built.value.grid?.cols ?? 1);
let pickBackup: { range: PreviewState["range"]; from: Cell; to: Cell } | null = null;
const sameCell = (a: Cell | null, b: Cell | null) => a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1]);

function cellAt(stage: HTMLCanvasElement, x: number, y: number): Cell | null {
  const b = built.value;
  if (!b.sheet || !b.grid) return null;
  const g = gridPlace(b, stage.clientWidth, stage.clientHeight);
  const c = Math.floor((x - g.ox) / g.cw), r = Math.floor((y - g.oy) / g.ch);
  return r < 0 || c < 0 || r >= b.grid.rows || c >= b.grid.cols ? null : [r, c];
}
function moveHover(cell: Cell | null) {
  if (sameCell(hover.value, cell)) return;
  hover.value = cell;
  if (waiting.value) redraw(); // 等终点时，范围跟着鼠标预览
}
function pickCell(cell: Cell) {
  if (waiting.value) { // 第二下 = 终点
    s.to = cell;
    waiting.value = false;
    pickBackup = null;
  } else { // 第一下 = 起点（先记住原来的范围，按 Esc 可以还原）
    pickBackup = { range: s.range, from: [...s.from] as Cell, to: [...s.to] as Cell };
    s.range = "custom";
    s.from = cell;
    s.to = cell;
    waiting.value = true;
  }
  clock.i = 0;
  rebuild();
}
function onPickKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || !waiting.value) return;
  e.preventDefault();
  e.stopPropagation();
  cancelPick();
}
function cancelPick() {
  waiting.value = false;
  hover.value = null;
  if (pickBackup) {
    const backup = pickBackup;
    pickBackup = null;
    s.range = backup.range;
    s.from = backup.from;
    s.to = backup.to;
  }
  rebuild();
}
watch(waiting, (on, _previous, onCleanup) => {
  if (!on) return;
  document.addEventListener("keydown", onPickKey, true); // 画布自己也会响应 Esc，所以在外层先接住
  onCleanup(() => document.removeEventListener("keydown", onPickKey, true));
});
function startCustom() { // 从下拉里选「自选一段」：先把现在在播的这些帧框起来，再去改起点终点
  const fr = built.value.frames;
  if (!fr.length) return;
  s.from = [fr[0].r, fr[0].c];
  s.to = [fr[fr.length - 1].r, fr[fr.length - 1].c];
}
// 面板里的「起点 / 终点 第几行第几列」输入框：对外的值从 1 数。直接给数字（不包成带值的盒子），输入框拿到就能用
function setCell(end: "from" | "to", part: 0 | 1, value: number, limit: number) {
  const n = Math.min(limit, Math.max(1, Math.round(Number(value)) || 1)) - 1;
  if (n === s[end][part]) return;
  s[end] = part ? [s[end][0], n] : [n, s[end][1]];
}
const cellProps = {
  fromRow: { get: () => s.from[0] + 1, set: (value: number) => setCell("from", 0, value, gridRows.value), enumerable: true },
  fromCol: { get: () => s.from[1] + 1, set: (value: number) => setCell("from", 1, value, gridCols.value), enumerable: true },
  toRow: { get: () => s.to[0] + 1, set: (value: number) => setCell("to", 0, value, gridRows.value), enumerable: true },
  toCol: { get: () => s.to[1] + 1, set: (value: number) => setCell("to", 1, value, gridCols.value), enumerable: true },
};

// ---- 播放控制 ----
function setPlaying(v: boolean) { playing.value = v; clock.setPlaying(v); }
const first = () => { setPlaying(false); clock.i = 0; idx.value = 0; redraw(); };
const prev = () => { setPlaying(false); clock.prev(); idx.value = clock.i; redraw(); };
const next = () => { setPlaying(false); if (count.value) clock.i = (clock.i + 1) % count.value; idx.value = clock.i; redraw(); };
const toggle = () => setPlaying(!playing.value);
const jump = (n: number) => { setPlaying(false); clock.i = n; idx.value = n; redraw(); };

// ---- 本机的图：选图、粘贴、把文件拖进节点，都是「加进来」（想换一批，先点「本机 N 张 ×」）；几张就按顺序当几帧 ----
const fileInput = ref<HTMLInputElement>();
const pick = () => fileInput.value?.click();
const imageFiles = (list: ArrayLike<File> | undefined) => Array.from(list ?? []).filter(f => f.type.startsWith("image/"));
async function addLocal(list: File[]) {
  const added: NodeMediaValue[] = [];
  for (const f of list) if (f.type.startsWith("image/")) added.push({ url: await files.uploadFile(f), mimeType: f.type || "image/png" });
  if (!added.length) return;
  local.value = [...local.value, ...added];
  await load();
}
async function onPicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const list = Array.from(input.files ?? []);
  input.value = "";
  await addLocal(list);
}
const clearLocal = () => { local.value = []; void load(); };

// 粘贴按钮：把剪贴板里的图片加进来。toonflow 桌面版把 ⌘V 自己用了（会把图片贴成一个图片节点），所以这里做成按钮。
// 桌面版走 toonflow 的本机接口读剪贴板，浏览器里用浏览器自己的接口——和 toonflow 自己粘贴图片用的是同一套
const DESKTOP = new URLSearchParams(location.search).get("desktop") === "1";
async function clipboardImages(): Promise<File[]> {
  if (DESKTOP) {
    const r = await (await fetch("/api/desktop/clipboard/read", {
      method: "POST", headers: { "x-toonflow-desktop": "1", "Content-Type": "application/json" }, body: JSON.stringify({ format: "files" }),
    })).json() as { code?: number; message?: string; data?: { files?: { mimeType: string; data: string; name?: string }[] } };
    if (r.code !== 200) throw new Error(r.message || "读取剪贴板失败");
    return (r.data?.files ?? []).map(f => new File([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], f.name || "pasted.png", { type: f.mimeType }));
  }
  if (!navigator.clipboard?.read) throw new Error("当前环境读不了剪贴板");
  const out: File[] = [];
  for (const item of await navigator.clipboard.read()) {
    for (const type of item.types.filter(t => t.startsWith("image/"))) {
      out.push(new File([await item.getType(type)], `pasted-${out.length + 1}.${type.split("/")[1]}`, { type }));
    }
  }
  return out;
}
const pasting = ref(false);
async function paste() {
  if (pasting.value) return;
  pasting.value = true;
  try {
    const list = await clipboardImages();
    if (!imageFiles(list).length) ElMessage.info("剪贴板里没有图片");
    else await addLocal(list);
  } catch (error) {
    ElMessage.error(`粘贴失败：${message(error)}`);
  } finally {
    pasting.value = false;
  }
}

// 拖文件进节点：只接图片文件（画布里拖节点、拖素材不算），别的不拦，照常交给画布
function onDragOver(e: DragEvent) {
  if (!e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault(); // 不拦下 dragover，浏览器不让 drop
  e.stopPropagation();
}
function onDrop(e: DragEvent) {
  const list = imageFiles(e.dataTransfer?.files);
  if (!list.length) return;
  e.preventDefault();
  e.stopPropagation();
  void addLocal(list);
}

// 不是按网格切的时候，画面上这一串帧是哪来的
const hasInput = computed(() => count.value > 0 || isSheet.value || waitingUpstream.value.length > 0); // 已经有图（或接了上游在等）：角上给「再加几张图 / 粘贴」
const sourceNote = computed(() => {
  const parts: string[] = [];
  if (lists) parts.push(`全部结果 ${imgs.value.length - local.value.length - upsImages} 张`);
  if (upsImages) parts.push(`上游 ${upsImages} 张`);
  if (local.value.length) parts.push(`本机 ${local.value.length} 张`);
  return `来源：${parts.join(" + ")} · ${count.value} 帧`;
});

// ---- 导出：把现在播放的这一段按所选格式存进节点的文件夹（精灵图 PNG / PNG 序列 / GIF / WebP / MP4），并马上开始下载 ----
const exporting = ref(false);
const exportNote = ref("");
const lastExport = ref<NodeMediaValue | undefined>();
let exportCtl: AbortController | undefined;
async function runExport(outer?: AbortSignal) {
  if (exporting.value) throw new Error("正在导出中，等它做完再试");
  if (!built.value.frames.length) throw new Error("还没有可导出的帧");
  exporting.value = true;
  exportNote.value = "准备中…";
  const { signal } = exportCtl = new AbortController();
  try {
    const result = await exportFile(built.value, s, {
      dir: `assets/${id}`, fps: s.fps, files: files.getWorkspaceFiles(), ffmpeg,
      onProgress: (done, total) => { exportNote.value = `导出中 ${done} / ${total}`; },
    }, outer ? AbortSignal.any([outer, signal]) : signal);
    lastExport.value = { url: result.path, mimeType: result.mime };
    ElMessage.success(`已导出 ${result.frames} 帧：${result.path.split("/").pop()}`);
    return result;
  } catch (error) {
    if (!signal.aborted) ElMessage.error(`导出失败：${message(error)}`);
    throw error;
  } finally {
    exporting.value = false;
    exportNote.value = "";
  }
}
async function exportDemo() {
  // 动图 / 视频是拿来看效果的；做游戏素材要用透明的 PNG。导出时提醒一句，免得拿着 GIF 去当素材
  if (s.exportFormat !== "sheet" && s.exportFormat !== "png") {
    ElMessage.info(`${s.exportFormat === "mp4" && s.bg === "checker" ? "MP4 不支持透明，导出的是深灰底。" : ""}做游戏素材请把导出格式换成「精灵图 PNG」或「PNG 序列」（透明底）`);
  }
  try {
    const result = await runExport();
    if (result) await download(result.path, result.mime, `${node.data.label ?? "精灵预览"}.${result.path.split(".").pop()}`);
  } catch { /* 失败已经提示过了 */ }
}
async function download(path: string, mime: string, name: string) {
  const blob = new Blob([await files.getWorkspaceFiles().read(path)], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name.replace(/[\\/:*?"<>|]/g, " ") });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---- 全屏预览 ----
const fs = ref(false);
const fsEl = ref<HTMLElement>();
function onFsKey(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  fs.value = false;
}
watch(fs, async (open, _previous, onCleanup) => {
  if (!open) return;
  // 下拉菜单会拦掉它自己的 Esc，所以全屏的 Esc 在最外层监听
  document.addEventListener("keydown", onFsKey, true);
  onCleanup(() => document.removeEventListener("keydown", onFsKey, true));
  await nextTick();
  fsEl.value?.focus();
  redraw();
});

// ---- 不在视线里就不走时钟，省电；标题栏上方的「下载」给接进来的第一张图 ----
const rootEl = ref<HTMLElement>();
const visible = ref(true);
let observer: IntersectionObserver | undefined;
onMounted(() => {
  clock.start();
  if (rootEl.value && "IntersectionObserver" in window) {
    observer = new IntersectionObserver(([entry]) => { visible.value = !!entry?.isIntersecting; }, { rootMargin: "240px" });
    observer.observe(rootEl.value);
  }
  void load();
});
watchEffect(() => {
  clock.active = fs.value || (previewReady.value && visible.value);
  if (clock.active) redraw();
});
onBeforeUnmount(() => { clock.stop(); observer?.disconnect(); loadToken++; exportCtl?.abort(); });
const srcUrl = files.useFileUrl(firstMedia, () => {});
const demoUrl = files.useFileUrl(lastExport, () => {});
const downloadUrl = computed(() => demoUrl.value || srcUrl.value); // 导出过就给演示文件，否则给接进来的第一张图
const downloadName = computed(() => (lastExport.value?.url ?? firstMedia.value?.url ?? "").split("/").pop());

// 一个入口可以接多条线
nodeEvent.on("canConnect", (connection, { edges }) =>
  edges.filter(e => e.target === connection.target && e.targetHandle === connection.targetHandle).length < 40);

// 四个输入框的取值 / 写回用属性直接挂在这个对象上（不能展开进去：展开会把当时的值抄成固定数字）
provide<Ctx>("suiPreview", Object.defineProperties({
  s, playing, idx, count, rowsInfo, colsInfo, isSheet, hasBg, loading, error, version, stages,
  redraw, first, prev, next, toggle, jump, pick, paste,
  frame: i => (built.value.frames[i] ? view(built.value.frames[i], s, built.value) : null),
  localCount: computed(() => local.value.length),
  clearLocal,
  single, waitingUpstream, sourceNote,
  waiting, gridRows, gridCols, cellAt, moveHover, pickCell, startCustom,
  exporting, exportNote, exportDemo,
}, cellProps) as Ctx);

// ---- 给 AI 用的函数（画布工具里的 node:xxx）----
nodeTools.register({
  name: "status",
  description: "返回预览节点的来源（是不是精灵图、帧从哪来）、帧数、每行 / 每列几帧、每一帧在精灵图的第几行第几列（按播放顺序）和当前设置",
  parameters: z.object({}),
  execute: () => ({
    sheet: isSheet.value, whole: s.whole, source: sourceNote.value.replace(/^来源：/, ""), waitingUpstream: waitingUpstream.value,
    frames: count.value, rowsInfo: rowsInfo.value, colsInfo: colsInfo.value, loading: loading.value, error: error.value,
    cells: built.value.frames.map(f => `${f.r},${f.c}`), // 现在播放的每一帧在精灵图的第几行、第几列（从 0 数），按播放顺序
    settings: JSON.parse(JSON.stringify(s)), local: local.value.map(m => m.url),
    from: s.from, to: s.to, exporting: exporting.value,
  }),
});
nodeTools.register({
  name: "set",
  description: "改预览设置，或指定工作区里的图片作为要预览的图（几张就按顺序当几帧）。settings 可填 cols 列数、rows 行数、range（'all'、行号、'c列号' 如 'c1' 表示第 2 列，或 'custom' 自选一段，配合 from / to：[行, 列]，从 0 数）、direction（lr 左→右 / rl 右→左 / tb 上→下 / bt 下→上）、whole（true = 只有一张图时整张当成一帧、不按网格切）、fps、loop（loop/pingpong/once）、bg（checker/white/black）、zoom（'fit'/1/2/4）、key 去底色、align 底边对齐、grid 切分线；files 是工作区相对路径，会替换本机选的图。",
  parameters: z.object({
    settings: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.number())])).optional(),
    files: z.array(z.string().min(1)).optional(),
  }),
  async execute({ settings, files: paths }) {
    for (const [key, value] of Object.entries(settings ?? {})) {
      if (!(key in DEFAULTS)) throw new Error(`预览节点没有这个设置：${key}`);
      (s as unknown as Record<string, unknown>)[key] = value;
    }
    if (paths) {
      local.value = paths.map(url => ({ url, mimeType: mimeOf(url) }));
      await load();
    }
    rebuild();
    // cells = 现在播放的每一帧在精灵图的第几行、第几列（从 0 数），按播放顺序——设完直接能看到结果对不对
    return {
      frames: count.value, rowsInfo: rowsInfo.value, colsInfo: colsInfo.value, from: s.from, to: s.to,
      cells: built.value.frames.map(f => `${f.r},${f.c}`), settings: JSON.parse(JSON.stringify(s)),
    };
  },
});
nodeTools.register({
  name: "export",
  description: "把现在播放的这一段导出，存进这个节点的文件夹并返回路径（看路径最后的后缀就知道是哪种）。format：sheet = 精灵图 PNG（所有帧排在一张透明图里，每帧一格，做游戏素材用）、png = PNG 序列（每帧一张透明 PNG，打包成 zip，做游戏素材用）、gif / webp = 动图、mp4 = 视频（不支持透明）。画面背景是棋盘底时导出透明底，白底 / 黑底照原样铺。",
  parameters: z.object({ format: z.enum(["sheet", "png", "gif", "webp", "mp4"]).optional() }),
  async execute({ format }, { signal }) {
    if (format) s.exportFormat = format;
    return runExport(signal);
  },
});
</script>

<style scoped>
.sui {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-text-color-primary);
  user-select: none;
  container-type: inline-size;
}
/* 画面高度跟着卡片宽度走：把卡片拉宽，画面跟着变大 */
.sui .suiStage {
  height: clamp(150px, 62cqw, 420px);
}
.suiIb {
  flex: none;
  display: grid;
  place-items: center;
  width: 26px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: var(--el-fill-color-dark);
  color: var(--el-text-color-primary);
  cursor: pointer;
}
.suiIb:hover {
  background: var(--el-border-color);
}
.suiIb svg {
  width: 12px;
  height: 12px;
  fill: currentColor;
}
.suiIb--corner {
  position: absolute;
  top: 6px;
  right: 6px;
  background: rgba(20, 20, 22, 0.72);
}
.suiIb--corner:hover {
  background: rgba(60, 60, 66, 0.9);
}
.suiIb--paste {
  right: 38px;
}
.suiIb--pick {
  right: 70px;
}
.suiIb--line svg {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.1;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.suiFs {
  position: fixed;
  inset: 0;
  z-index: 1900; /* 压住画布，但留在下拉菜单（2000 起）下面 */
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(8, 8, 10, 0.93);
  outline: none;
}
.suiFs__box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(980px, 100%);
  padding: 14px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 16px;
  background: var(--el-bg-color-overlay);
  font-size: 13px;
  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.6);
}
.suiFs__top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.suiFs__sub {
  flex: 1;
  color: var(--el-text-color-secondary);
  font-weight: 400;
}
.suiFs .suiStage {
  height: min(62vh, 560px);
}
</style>
