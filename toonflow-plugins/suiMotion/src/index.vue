<template>
  <nodeSkeleton
    v-bind="nodeProps"
    v-model:top-visible="node.selected"
    :processing="processing"
    :download-url="downloadUrl"
    :download-name="downloadName">
    <div class="sui nopan nowheel" @dblclick.stop @keydown.stop>
      <!-- 卡片正文能拖着挪节点；带 nodrag 的才是控件（和素材工具箱节点同一套规矩） -->
      <div class="sui__conn nodrag" :data-k="conn.kind" :title="connTitle">
        <i class="sui__dot" />
        <span class="sui__connText">{{ conn.kind === "ok" ? `工具箱已连接 · ${motions.length} 个动作` : conn.text }}</span>
        <button v-if="conn.kind !== 'ok'" class="sui__link nodrag" type="button" @click="connect">重试</button>
      </div>

      <div class="sui__row sui__rig" :data-k="rigState">
        <span class="sui__label">角色</span>
        <span class="sui__rigText">{{ rigText }}</span>
      </div>

      <template v-if="motions.length">
        <div class="sui__row">
          <span class="sui__label">动作</span>
          <el-select v-model="motionId" size="small" class="sui__ctl nodrag" placeholder="选一个动作">
            <el-option v-for="m in motions" :key="m.id" :label="m.name" :value="m.id" />
          </el-select>
        </div>
        <div class="sui__row">
          <span class="sui__label">朝向</span>
          <el-select v-model="dir" size="small" class="sui__ctl nodrag">
            <el-option v-for="[n, d] in DIRS" :key="d" :label="n" :value="d" />
          </el-select>
        </div>
        <label class="sui__row sui__check nodrag">
          <span class="sui__label">显示骨架</span>
          <el-switch v-model="bones" size="small" />
        </label>

        <canvas ref="stage" class="sui__stage nodrag" width="96" height="112"></canvas>
        <div class="sui__meta nodrag">{{ motion ? `${motion.name} · ${motion.params.dur} 秒 · 导出 ${frameCount} 帧` : "选一个动作" }}{{ rig && !hasView(dir) ? " · 这个朝向还没有零件图，导不出" : "" }}</div>

        <div class="sui__btns nodrag">
          <el-button class="sui__export" type="primary" size="small" :loading="running === 'png'" @click="exportSeq().catch(() => {})">PNG 序列</el-button>
          <el-button class="sui__export" size="small" :loading="running === 'sheet'" @click="exportSheet().catch(() => {})">精灵图</el-button>
          <el-button class="sui__export" size="small" :loading="running === 'godot'" @click="exportGodot().catch(() => {})">Godot 场景</el-button>
        </div>

        <template v-if="results.length">
          <div class="sui__meta nodrag">{{ results.length }} 张 · {{ lastRun }}</div>
          <div class="sui__thumbs nodrag">
            <Thumb v-for="m in results" :key="m.url" :media="m" :name="m.name" />
          </div>
        </template>
      </template>
    </div>
  </nodeSkeleton>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { ElButton, ElMessage, ElOption, ElSelect, ElSwitch } from "element-plus";
import { IconBone } from "@tabler/icons-vue";
import { nodeSkeleton, useNode, useNodeInputs, z } from "@toonflow/nodes-scaffold/runtime";
import Thumb from "./Thumb.vue";
import { canvas, lendHandles } from "./canvas";
import { DIRS, draw, crisp, ground } from "./rig-engine";
import { buildScene, partCanvas, sceneRigged } from "./godot";
import { type Rig, type Slot, type Img, drawRigged, loadImg, viewFor } from "./rigged";

/**
 * toonflow 节点：骨骼动作。动作、参数从工具箱素材库（/api/library）读出来——管理端改了动作，这里马上用新的。
 * 选动作、选朝向，卡片里直接预览；导出透明 PNG 序列（可接挑选帧）/ 精灵图 / Godot 骨骼场景。
 * 第一版用内置的示例小人（代码画的零件）；「角色拆件 / 骨骼绑定」做好后，这里接它们的产出就能换自己的角色。
 */
const DEFAULT_API = "http://127.0.0.1:8898";
type Motion = { id: string; name: string; base: string; params: Record<string, number> };
type Media = { url: string; mimeType: string; name?: string };

defineOptions({
  inheritAttrs: false,
  icon: IconBone,
  handles: [
    { id: "in", type: "target", dataType: ["FILE"], label: "角色" }, // 接「骨骼绑定」的产出：用自己的角色；不接 = 内置示例小人
    { id: "out", type: "source", dataType: "IMAGE", label: "第一帧" },
    { id: "frames", type: "source", dataType: "FILE", label: "序列清单" },
  ],
});

const { id, node, nodeProps, outputs, nodeTools, files, config } = useNode({ label: "骨骼动作" });
const flow = canvas();
lendHandles(flow);
if (!node.style?.width) node.style = { ...node.style, width: "264px" };

// ---- 节点自己的状态（随画布保存）----
const saved = (node.data as { sui?: any }).sui;
const motionId = ref(saved?.motion ?? "");
const dir = ref(saved?.dir ?? 0);
const bones = ref(!!saved?.bones);
const results = ref<Media[]>(saved?.results ?? []);
const lastRun = ref(saved?.lastRun ?? "");
watch([motionId, dir, bones, results, lastRun], () => {
  (node.data as { sui?: any }).sui = JSON.parse(JSON.stringify({ motion: motionId.value, dir: dir.value, bones: bones.value, results: results.value, lastRun: lastRun.value }));
}, { deep: true });

// ---- 连接工具箱，读素材库 ----
const motions = ref<Motion[]>([]);
const conn = ref({ kind: "checking" as "checking" | "ok" | "error", text: "正在连接工具箱…" });
const api = computed(() => {
  let text = String(config?.value?.api ?? "").trim() || DEFAULT_API;
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) text = `http://${text}`;
  return text.replace(/\/+$/, "");
});
const reason = (error: unknown) => {
  const text = String((error as { message?: unknown })?.message ?? error);
  return /timed? ?out/i.test(text) ? "5 秒内没有应答" : /fetch|network|load failed/i.test(text) ? "那个地址上没有工具箱在运行" : text.replace(/^\w*Error: /, "");
};
async function connect() {
  conn.value = { kind: "checking", text: "正在连接工具箱…" };
  try {
    const r = await fetch(`${api.value}/api/library`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    motions.value = (await r.json()).items.motions;
    conn.value = { kind: "ok", text: "" };
    if (!motionId.value) motionId.value = motions.value[0]?.id ?? "";
    else if (!motions.value.some(m => m.id === motionId.value)) motionId.value = motions.value[0]?.id ?? "";
  } catch (error) {
    conn.value = { kind: "error", text: `连不上工具箱 ${api.value}：${reason(error)}。请先打开 sui-toolbox` };
  }
}
watch(api, () => connect());
const connTitle = computed(() => (conn.value.kind === "ok" ? `工具箱地址：${api.value}（在 toonflow 的 设置 → 插件 → 骨骼动作 → 配置 里改）` : conn.value.text));
const motion = computed(() => motions.value.find(m => m.id === motionId.value));

// ---- 角色：接了「骨骼绑定」就用绑定好的角色（真实零件图），没接用内置示例小人 ----
const { getTargetValues } = useNodeInputs();
const rig = ref<Rig | null>(null);
const rigState = ref<"none" | "loading" | "ready" | "error">("none");
const rigError = ref("");
const imgs = new Map<string, Img>();
const read = (url: string) => files.getWorkspaceFiles().read(url) as Promise<ArrayBuffer>;
const rigUrl = computed(() => { try { return String(getTargetValues(id, "in")[0]?.value?.url ?? ""); } catch { return ""; } });
watch(rigUrl, async (url) => {
  imgs.clear(); rig.value = null; rigError.value = "";
  if (!url) { rigState.value = "none"; return; }
  rigState.value = "loading";
  try {
    const data = await files.getWorkspaceFiles().readJson<Rig>(url);
    if (!data?.views) throw new Error("接过来的不是角色（要接「骨骼绑定」的「角色」出口）");
    for (const parts of Object.values(data.views)) for (const p of Object.values(parts ?? {})) if (p && !imgs.has(p.url)) imgs.set(p.url, await loadImg(read, p.url));
    rig.value = data; rigState.value = "ready";
  } catch (error) {
    rigState.value = "error"; rigError.value = String((error as Error).message ?? error).replace(/^\w*Error: /, "");
  }
}, { immediate: true });
const rigText = computed(() => ({ none: "内置示例小人 · 接上「骨骼绑定」就能用自己的角色", loading: "正在读零件图…", error: `角色读不出来：${rigError.value}`, ready: `自己的角色 · ${Object.keys(rig.value?.views ?? {}).join("、")}` }[rigState.value]));
const dirName = (d: number) => DIRS.find(([, x]) => x === d)?.[0] ?? "";
const hasView = (d: number) => !rig.value || !!rig.value.views[viewFor(d).view];
const FPS = 12;
const frameCount = computed(() => (motion.value ? Math.max(2, Math.min(96, Math.round(motion.value.params.dur * FPS))) : 0));

// ---- 预览：一直循环播 ----
const stage = ref<HTMLCanvasElement>();
const t0 = performance.now();
// 画一帧：有自己的角色用零件图画，没有就用示例小人。返回 false = 这个朝向没有零件图（hint = 要不要在画面上写提示）
function paint(ctx: CanvasRenderingContext2D, m: Motion, u: number, hint = true): boolean {
  ctx.clearRect(0, 0, 96, 112);
  ground(ctx, 0);
  if (rig.value) {
    if (!drawRigged(ctx, m, u, dir.value, rig.value, (url) => imgs.get(url), { bones: bones.value })) {
      if (hint) { ctx.fillStyle = "#e4e6ee"; ctx.font = "9px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillText(`「${dirName(dir.value)}」还没有零件图`, 48, 56); }
      return false;
    }
    crisp(ctx);
  } else draw(ctx, m, u, dir.value, { bones: bones.value });
  return true;
}
function loop(now: number) {
  const c = stage.value, m = motion.value;
  if (c && m) paint(c.getContext("2d")!, m, ((now - t0) / 1000 / m.params.dur) % 1);
  requestAnimationFrame(loop);
}

// ---- 导出：把每一帧画到画布上，存进这个节点自己的文件夹 ----
const running = ref<"" | "png" | "sheet" | "godot">("");
const processing = computed(() => (running.value ? { text: "导出中…" } : false));
const frameCanvas = (m: Motion, u: number) => {
  const c = document.createElement("canvas");
  c.width = 96; c.height = 112;
  if (!paint(c.getContext("2d")!, m, u, false)) throw new Error(`「${dirName(dir.value)}」还没有零件图：到「角色拆件」里切一份这个朝向的`);
  return c;
};
const ws = () => files.getWorkspaceFiles();
async function save(c: HTMLCanvasElement, url: string) {
  const blob: Blob = await new Promise((resolve, reject) => c.toBlob(b => b ? resolve(b) : reject(new Error("画不出这一帧")), "image/png"));
  await ws().write(url, await blob.arrayBuffer());
}
async function exportSeq() {
  const m = motion.value;
  if (!m) throw new Error("先选一个动作");
  if (conn.value.kind !== "ok") throw new Error("工具箱没连上");
  running.value = "png";
  try {
    const n = frameCount.value, job = Date.now().toString(36);
    const dirRoot = `assets/${id}`;
    for (const d of ["assets", dirRoot]) await ws().mkdir(d).catch(() => {}); // 已存在就忽略：下面写文件失败了自然会报错
    const items: Media[] = [];
    for (let i = 0; i < n; i++) {
      const name = `${job}_${String(i + 1).padStart(2, "0")}.png`, url = `${dirRoot}/${name}`;
      await save(frameCanvas(m, i / n), url);
      items.push({ url, mimeType: "image/png", name });
    }
    const manifestUrl = `${dirRoot}/${job}_frames.json`;
    await ws().write(manifestUrl, JSON.stringify({ kind: "sui/frames", tool: "suiMotion", motion: m.id, dir: dir.value, fps: FPS, items }));
    results.value = items;
    lastRun.value = `PNG 序列 · ${n} 帧 · 12 帧/秒`;
    outputs.value.out = items[0] ? { dataType: "IMAGE", value: { url: items[0].url, mimeType: "image/png" } } : undefined;
    outputs.value.frames = { dataType: "FILE", value: { url: manifestUrl, mimeType: "application/json" } };
    ElMessage.success(`导出 ${n} 帧，可接「挑选帧」继续挑`);
  } catch (error) {
    ElMessage.error(String((error as Error).message ?? error).replace(/^\w*Error: /, ""));
    throw error;
  } finally { running.value = ""; }
}
async function exportSheet() {
  const m = motion.value;
  if (!m) throw new Error("先选一个动作");
  if (conn.value.kind !== "ok") throw new Error("工具箱没连上");
  running.value = "sheet";
  try {
    const n = frameCount.value, job = Date.now().toString(36);
    const c = document.createElement("canvas");
    c.width = 96 * n; c.height = 112;
    const ctx = c.getContext("2d")!;
    for (let i = 0; i < n; i++) ctx.drawImage(frameCanvas(m, i / n), 96 * i, 0);
    const url = `assets/${id}/${job}_sheet.png`;
    for (const d of ["assets", `assets/${id}`]) await ws().mkdir(d).catch(() => {});
    await save(c, url);
    const item = { url, mimeType: "image/png", name: `${job}_sheet.png` };
    results.value = [item];
    lastRun.value = `精灵图 · ${n} 帧一行`;
    outputs.value.out = { dataType: "IMAGE", value: { url, mimeType: "image/png" } };
    ElMessage.success("精灵图已导出");
  } catch (error) {
    ElMessage.error(String((error as Error).message ?? error).replace(/^\w*Error: /, ""));
    throw error;
  } finally { running.value = ""; }
}
async function exportGodot() {
  const m = motion.value;
  if (!m) throw new Error("先选一个动作");
  if (conn.value.kind !== "ok") throw new Error("工具箱没连上");
  running.value = "godot";
  try {
    const root = `assets/${id}/godot`;
    let folder = "", text = "";
    if (rig.value) { // 自己的角色：第一版只用「朝右」这一套零件图
      const parts = rig.value.views["右"];
      if (!parts) throw new Error("Godot 场景第一版只用朝右的零件图：到「角色拆件」里切一份朝右的");
      folder = `${root}/rig_${m.id}`;
      const used: Parameters<typeof sceneRigged>[1] = {};
      for (const [slot, p] of Object.entries(parts) as [Slot, { url: string; scale?: number; shift?: number }][]) {
        const im = imgs.get(p.url); if (!im) throw new Error("零件图还没读进来，等一下再导出");
        used[slot] = { ...p, im };
      }
      for (const d of ["assets", `assets/${id}`, root, folder]) await ws().mkdir(d).catch(() => {});
      for (const [slot, p] of Object.entries(parts)) await ws().write(`${folder}/part_${slot}.png`, await read(p.url));
      text = sceneRigged(m, used, FPS).text;
    } else { // 内置示例小人
      folder = `${root}/motion_${m.id}`;
      text = buildScene(m, FPS).text;
      for (const d of ["assets", `assets/${id}`, root, folder]) await ws().mkdir(d).catch(() => {});
      for (const p of ["body", "head", "arm_u", "arm_f", "leg_t", "leg_s", "weapon"]) {
        const blob: Blob = await new Promise((resolve, reject) => partCanvas(p).toBlob(b => b ? resolve(b) : reject(new Error("画不出这张零件图")), "image/png"));
        await ws().write(`${folder}/part_${p}.png`, await blob.arrayBuffer());
      }
    }
    const sceneUrl = `${folder}/character.tscn`;
    await ws().write(sceneUrl, text);
    lastRun.value = `Godot 场景 · ${folder}`;
    ElMessage.success(`Godot 场景已导出到 ${folder}（character.tscn + 零件图），整个 assets/${id}/godot 文件夹拷进 Godot 工程就能用`);
  } catch (error) {
    ElMessage.error(String((error as Error).message ?? error).replace(/^\w*Error: /, ""));
    throw error;
  } finally { running.value = ""; }
}

// ---- 给 AI 用的函数 ----
nodeTools.register({
  name: "status",
  description: "返回工具箱连接状态、动作清单、当前选的动作和朝向",
  parameters: z.object({}),
  execute: () => ({
    api: api.value, connected: conn.value.kind === "ok", error: conn.value.kind === "error" ? conn.value.text : "",
    motions: motions.value.map(m => ({ id: m.id, name: m.name, dur: m.params.dur })),
    motion: motionId.value, dir: dir.value, results: results.value.map(m => m.url),
    rig: rigState.value === "ready" ? Object.keys(rig.value?.views ?? {}) : rigState.value,
  }),
});
nodeTools.register({
  name: "export",
  description: "导出当前动作：format = png（透明 PNG 序列，返回清单路径）/ sheet（精灵图 PNG）/ godot（Godot 骨骼场景，返回文件夹）。可选 motion（动作 id）和 dir（0 右 45 右下 90 下 135 左下 180 左 225 左上 270 上 315 右上）",
  parameters: z.object({ format: z.enum(["png", "sheet", "godot"]), motion: z.string().optional(), dir: z.number().optional() }),
  async execute({ format, motion: next, dir: nextDir }) {
    await connect();
    if (next && motions.value.some(m => m.id === next)) motionId.value = next;
    if (typeof nextDir === "number") dir.value = nextDir;
    if (format === "sheet") await exportSheet();
    else if (format === "godot") await exportGodot();
    else await exportSeq();
    return { results: results.value.map(m => m.url), lastRun: lastRun.value };
  },
});

const first = files.useFileUrl(() => results.value[0], () => {});
const downloadUrl = computed(() => first.value);
const downloadName = computed(() => results.value[0]?.name ?? "");

onMounted(() => { connect(); requestAnimationFrame(loop); });
</script>

<style scoped>
.sui {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-text-color-primary);
}
.sui__conn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 7px;
  border-radius: 7px;
  background: var(--el-fill-color-light);
}
.sui__conn[data-k="ok"] { color: var(--el-color-success); }
.sui__conn[data-k="error"] { color: var(--el-color-danger); }
.sui__conn[data-k="checking"] { color: var(--el-text-color-secondary); }
.sui__dot {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
  background: currentColor;
}
.sui__connText {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sui__link { cursor: pointer; color: inherit; font-weight: 600; }
.sui__row { display: flex; align-items: center; gap: 6px; }
.sui__label { flex: none; width: 50px; white-space: nowrap; color: var(--el-text-color-secondary); } /* 「显示骨架」四个字不折行 */
.sui__rigText { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--el-text-color-secondary); }
.sui__rig[data-k="ready"] .sui__rigText { color: var(--el-color-success); }
.sui__rig[data-k="error"] .sui__rigText { color: var(--el-color-danger); }
.sui__ctl { flex: 1; min-width: 0; }
.sui__check { cursor: pointer; }
.sui__stage {
  width: 100%;
  image-rendering: pixelated;
  border-radius: 8px;
  background: var(--el-fill-color-dark);
}
.sui__meta { color: var(--el-text-color-secondary); text-align: center; }
.sui__btns { display: flex; gap: 4px; }
.sui__export { flex: 1; padding: 0 6px; }
.sui__thumbs { display: flex; flex-wrap: wrap; gap: 4px; max-height: 84px; overflow: auto; }
</style>
