<template>
  <nodeSkeleton v-bind="nodeProps" v-model:top-visible="node.selected" :processing="processing">
    <div class="sui nopan nowheel" @dblclick.stop @keydown.stop>
      <!-- 卡片正文（文字、空白处）可以拖着挪节点；带 nodrag 的是控件 -->
      <div class="sui__conn nodrag" :data-k="conn" :title="connTitle">
        <i class="sui__dot" />
        <span class="sui__connText">{{ conn === "ok" ? "工具箱已连接" : conn === "checking" ? "正在连接工具箱…" : connText }}</span>
        <button v-if="conn === 'error'" class="sui__link nodrag" type="button" @click="connect">重试</button>
      </div>

      <template v-if="conn === 'ok'">
        <div class="sui__row" :title="HOW">
          <span class="sui__label">拆件图</span>
          <span class="sui__src nodrag" :class="{ ok: srcUrl }">{{ srcUrl ? "已接 1 张" : "没接图" }}</span>
          <el-button class="sui__add nodrag" size="small" text :icon="IconPlus" title="从本机选图" aria-label="从本机选图" @click="fileInput?.click()" />
        </div>
        <div class="sui__row"><span class="sui__label">列数</span><el-input-number v-model="cols" :min="1" :max="16" size="small" class="sui__ctl nodrag" controls-position="right" /></div>
        <div class="sui__row"><span class="sui__label">行数</span><el-input-number v-model="rows" :min="1" :max="16" size="small" class="sui__ctl nodrag" controls-position="right" /></div>
        <div class="sui__row" title="这张拆件图里的零件是朝哪边画的。左边三个朝向不用做，由右边翻转得到">
          <span class="sui__label">朝向</span>
          <el-select v-model="view" size="small" class="sui__ctl nodrag"><el-option v-for="v in VIEW_NAMES" :key="v" :label="v" :value="v" /></el-select>
        </div>
        <div class="sui__row" title="拆件图不是透明底时，去掉底色用的容差。浅色角色被吃掉就调小（25 到 40）；透明底的图不用管">
          <span class="sui__label">去底容差</span><el-input-number v-model="tolerance" :min="1" :max="200" size="small" class="sui__ctl nodrag" controls-position="right" />
        </div>
        <el-button type="primary" size="small" class="sui__run nodrag" :loading="running" :disabled="!srcUrl" @click="cut().catch(() => {})">切出零件</el-button>

        <template v-if="tiles.length">
          <div class="sui__bar">
            <span class="sui__meta">{{ tiles.length }} 个零件 · 认出 {{ used.length }} 个</span>
            <button class="sui__mini nodrag" type="button" :title="ORDER_HINT" @click="autoAssign">按顺序重认</button>
          </div>
          <div class="sui__tiles nodrag">
            <div v-for="(t, i) in tiles" :key="t.url" class="sui__tile">
              <Thumb :media="t" :name="t.name" />
              <el-select v-model="assign[i]" size="small" class="sui__tileSel" placeholder="不用" clearable>
                <el-option v-for="[s, n] in SLOTS" :key="s" :label="n" :value="s" />
              </el-select>
            </div>
          </div>
          <p class="sui__hint">{{ used.length ? "认对了就接「骨骼绑定」；认错的点下面的名字改。" : "每个格子是哪个零件，点下面的名字选。" }}</p>
        </template>
      </template>
      <input ref="fileInput" type="file" accept="image/*" hidden @change="onPicked" />
    </div>
  </nodeSkeleton>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { ElButton, ElInputNumber, ElMessage, ElOption, ElSelect } from "element-plus";
import { IconPlus, IconScissors } from "@tabler/icons-vue";
import { nodeSkeleton, useNode, useNodeInputs, z } from "@toonflow/nodes-scaffold/runtime";
import Thumb from "./Thumb.vue";
import { canvas, lendHandles } from "./canvas";
type Slot = "head" | "hair" | "body" | "arm" | "leg" | "hem" | "weapon";
const SLOTS: [Slot, string][] = [["head", "头"], ["hair", "头饰"], ["body", "身体"], ["arm", "手臂"], ["leg", "腿"], ["hem", "下摆"], ["weapon", "武器"]];
const VIEW_NAMES = ["右", "右下", "下", "右上", "上"]; // 要画的朝向；左边的三个由右边翻转得到

/**
 * toonflow 节点：角色拆件。把一张「拆件图」（一张图里分开画着头、身体、手臂…）切成零件、认出每个是哪个部位，
 * 输出「零件包」给「骨骼绑定」。切和去底用的是工具箱里现成的「切帧」「抠背景」。
 */
type Media = { url: string; mimeType: string; name?: string };
type Job = { job: string; files: string[] };
const ORDER: Slot[] = ["head", "hair", "body", "arm", "leg", "hem", "weapon"];
const ORDER_HINT = "按「头、头饰、身体、手臂、腿、下摆、武器」的顺序、从左到右从上到下重新认一遍";
const HOW = "拆件图 = 一张图里把零件分开画好：从左到右、从上到下依次是头、头饰、身体、手臂、腿、下摆、武器；每个零件竖着画、朝右";

defineOptions({
  inheritAttrs: false,
  icon: IconScissors,
  handles: [
    { id: "in", type: "target", dataType: ["IMAGE"], label: "拆件图" },
    { id: "out", type: "source", dataType: "FILE", label: "零件包" },
  ],
});

const { id, node, nodeProps, outputs, nodeTools, files, config } = useNode({ label: "角色拆件" });
const { getTargetValues } = useNodeInputs();
const flow = canvas();
lendHandles(flow);
if (!node.style?.width) node.style = { ...node.style, width: "264px" };

// ---- 节点自己的状态（随画布保存）----
const saved = (node.data as { sui?: any }).sui;
const cols = ref(saved?.cols ?? 4), rows = ref(saved?.rows ?? 2), view = ref(saved?.view ?? "右"), tolerance = ref(saved?.tolerance ?? 40);
const tiles = ref<Media[]>(saved?.tiles ?? []);
const assign = ref<Record<number, Slot | undefined>>(saved?.assign ?? {});
const picked = ref<Media | null>(saved?.picked ?? null);
const manifest = ref(saved?.manifest ?? "");
watch([cols, rows, view, tolerance, tiles, assign, picked, manifest], () => {
  (node.data as { sui?: any }).sui = JSON.parse(JSON.stringify({ cols: cols.value, rows: rows.value, view: view.value, tolerance: tolerance.value, tiles: tiles.value, assign: assign.value, picked: picked.value, manifest: manifest.value }));
}, { deep: true });

const ws = () => files.getWorkspaceFiles();
const srcUrl = computed(() => {
  try { return String(getTargetValues(id, "in")[0]?.value?.url ?? picked.value?.url ?? ""); } catch { return picked.value?.url ?? ""; }
});
const used = computed(() => Object.values(assign.value).filter(Boolean).map((s) => SLOTS.find(([k]) => k === s)?.[1] ?? ""));

// ---- 连接工具箱（切、去底要靠它）----
const conn = ref<"checking" | "ok" | "error">("checking");
const connText = ref("");
const api = computed(() => {
  let text = String(config?.value?.api ?? "").trim() || "http://127.0.0.1:8898";
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) text = `http://${text}`;
  return text.replace(/\/+$/, "");
});
async function connect() {
  conn.value = "checking";
  try {
    const r = await fetch(`${api.value}/api/tools`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    conn.value = "ok";
  } catch (error) {
    conn.value = "error";
    const text = String((error as Error)?.message ?? error);
    connText.value = `连不上工具箱：${/timed? ?out/i.test(text) ? "5 秒内没有应答" : /fetch|network/i.test(text) ? "那个地址上没有工具箱在运行" : text}。请先打开 sui-toolbox`;
  }
}
watch(api, connect);
const connTitle = computed(() => (conn.value === "ok" ? `工具箱地址：${api.value}（在 toonflow 的 设置 → 插件 → 角色拆件 → 配置 里改）` : connText.value));
const reason = (error: unknown) => String((error as Error)?.message ?? error).replace(/^\w*Error: /, "");
async function call(path: string, form: FormData): Promise<Job> {
  const r = await fetch(`${api.value}${path}`, { method: "POST", body: form });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.error) throw new Error(String(data.error ?? `工具箱回了个错误（HTTP ${r.status}）`).replace(/^\w*Error: /, ""));
  return data as Job;
}

// ---- 切出零件：切帧 →（不是透明底时）抠背景 → 存进这个节点自己的文件夹 ----
const running = ref(false);
const processing = computed(() => (running.value ? { text: "切出零件…" } : false));
async function hasAlpha(buf: ArrayBuffer): Promise<boolean> {
  const bmp = await createImageBitmap(new Blob([buf]));
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const x = c.getContext("2d")!;
  x.drawImage(bmp, 0, 0, 32, 32);
  const d = x.getImageData(0, 0, 32, 32).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 200) return true; // 有透明像素 = 本来就是透明底
  return false;
}
async function cut() {
  const src = srcUrl.value;
  if (!src) throw new Error("先接一张拆件图（或点 + 从本机选）");
  if (conn.value !== "ok") throw new Error("工具箱没连上");
  running.value = true;
  try {
    const buf = await ws().read(src);
    const form = new FormData();
    form.append("files", new File([buf], "parts.png", { type: "image/png" }));
    form.append("params", JSON.stringify({ cols: cols.value, rows: rows.value, inset: 0, out_prefix: "part" }));
    let data = await call("/api/run/sheet-cut", form);
    if (!(await hasAlpha(buf))) { // 不是透明底：接一遍「抠背景」
      const f2 = new FormData();
      for (const name of data.files) f2.append("files", await (await fetch(`${api.value}/output/${data.job}/${encodeURIComponent(name)}`)).blob(), name);
      f2.append("params", JSON.stringify({ tolerance: tolerance.value }));
      data = await call("/api/run/remove-bg", f2);
    }
    const list: Media[] = [];
    for (const d of ["assets", `assets/${id}`]) await ws().mkdir(d).catch(() => {});
    for (const name of data.files) {
      const res = await fetch(`${api.value}/output/${data.job}/${encodeURIComponent(name)}`);
      if (!res.ok) throw new Error(`取结果失败：${name}（HTTP ${res.status}）`);
      const url = `assets/${id}/${data.job}_${name}`;
      await ws().write(url, await res.arrayBuffer());
      list.push({ url, mimeType: "image/png", name });
    }
    tiles.value = list;
    autoAssign(); // 先按默认顺序认一遍，不对的在下面的下拉里改
    ElMessage.success(`切出 ${list.length} 个零件，已按「${ORDER.map((s) => SLOTS.find(([k]) => k === s)?.[1]).join("、")}」的顺序先认了一遍`);
  } catch (error) {
    ElMessage.error(reason(error));
    throw error;
  } finally { running.value = false; }
}
function autoAssign() {
  assign.value = Object.fromEntries(tiles.value.map((_, i) => [i, ORDER[i]])); // 多出来的格子不认（undefined）
}

// ---- 零件包：认了哪些零件、这张图是哪个朝向，写成一个清单给「骨骼绑定」----
watch([tiles, assign, view], async () => {
  const parts = tiles.value.filter((_, i) => assign.value[i]).map((t, i) => ({ slot: assign.value[i], url: t.url, name: t.name }));
  if (!parts.length) return;
  try {
    const url = `assets/${id}/parts.json`;
    for (const d of ["assets", `assets/${id}`]) await ws().mkdir(d).catch(() => {});
    await ws().write(url, JSON.stringify({ kind: "sui/parts", view: view.value, parts }));
    manifest.value = url;
    outputs.value.out = { dataType: "FILE", value: { url, mimeType: "application/json" } };
  } catch (error) { ElMessage.error(`零件包没写出来：${reason(error)}`); }
}, { deep: true, immediate: true });

// ---- 本机选图 ----
const fileInput = ref<HTMLInputElement>();
async function onPicked(e: Event) {
  const input = e.target as HTMLInputElement, f = input.files?.[0];
  input.value = "";
  if (!f) return;
  try {
    for (const d of ["assets", `assets/${id}`]) await ws().mkdir(d).catch(() => {});
    const url = `assets/${id}/sheet_${Date.now().toString(36)}.png`;
    await ws().write(url, await f.arrayBuffer());
    picked.value = { url, mimeType: f.type || "image/png", name: f.name };
  } catch (error) { ElMessage.error(reason(error)); }
}

nodeTools.register({
  name: "status",
  description: "返回工具箱连接状态、拆件图来源、切出的零件和每个认成了什么部位、零件包路径",
  parameters: z.object({}),
  execute: () => ({ api: api.value, connected: conn.value === "ok", source: srcUrl.value, cols: cols.value, rows: rows.value, view: view.value,
    tiles: tiles.value.map((t, i) => ({ url: t.url, slot: assign.value[i] ?? null })), manifest: manifest.value }),
});

onMounted(connect);
</script>

<style scoped>
.sui { display: flex; flex-direction: column; gap: 6px; font-size: 12px; line-height: 18px; color: var(--el-text-color-primary); }
.sui__conn { display: flex; align-items: center; gap: 5px; padding: 5px 7px; border-radius: 7px; background: var(--el-fill-color-light); }
.sui__conn[data-k="ok"] { color: var(--el-color-success); }
.sui__conn[data-k="error"] { color: var(--el-color-danger); }
.sui__conn[data-k="checking"] { color: var(--el-text-color-secondary); }
.sui__dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: currentColor; }
.sui__connText { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sui__link { cursor: pointer; color: inherit; font-weight: 600; }
.sui__row { display: flex; align-items: center; gap: 6px; }
.sui__label { flex: none; width: 52px; color: var(--el-text-color-secondary); }
.sui__ctl { flex: 1; min-width: 0; }
.sui__src { flex: 1; min-width: 0; color: var(--el-text-color-secondary); }
.sui__src.ok { color: var(--el-text-color-regular); }
.sui__add { margin: 0 -4px 0 0; padding: 2px; }
.sui__run { width: 100%; }
.sui__bar { display: flex; align-items: center; gap: 6px; }
.sui__meta { flex: 1; min-width: 0; color: var(--el-text-color-secondary); }
.sui__mini { height: 20px; padding: 0 8px; border: 1px solid var(--el-border-color-light); border-radius: 999px; background: none; color: var(--el-text-color-regular); font: inherit; cursor: pointer; }
.sui__tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; max-height: 300px; overflow: auto; }
.sui__tile { display: flex; flex-direction: column; align-items: center; gap: 3px; min-width: 0; }
.sui__tileSel { width: 100%; }
.sui__hint { margin: 0; color: var(--el-text-color-secondary); font-size: 11px; line-height: 16px; }
</style>
