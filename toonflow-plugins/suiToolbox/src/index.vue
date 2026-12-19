<template>
  <nodeSkeleton
    v-bind="nodeProps"
    v-model:top-visible="node.selected"
    :processing="processing"
    :download-url="downloadUrl"
    :download-name="downloadName">
    <div class="sui nopan nowheel" @dblclick.stop @keydown.stop>
      <!-- 正文（文字、空白处）可以拖着挪节点，和 toonflow 自带的节点一样；带 nodrag 的是控件，点它们不拖 -->
      <!-- 和工具箱的连接状态 -->
      <div class="sui__conn" :data-k="conn.kind" :title="connTitle">
        <i class="sui__dot" />
        <span class="sui__connText">{{ conn.kind === "ok" ? `工具箱已连接 · ${tools.length} 个工具` : conn.text }}</span>
        <button v-if="conn.kind !== 'ok'" class="sui__link nodrag" type="button" @click="connect">重试</button>
      </div>

      <template v-if="tools.length">
        <div class="sui__row">
          <span class="sui__label">工具</span>
          <el-select v-model="toolId" size="small" class="sui__ctl nodrag" placeholder="选一个工具" @visible-change="(open) => open && refreshTools()">
            <el-option v-for="t in tools" :key="t.id" :label="t.name" :value="t.id" />
          </el-select>
        </div>

        <template v-if="tool">
          <!-- 每个上传格 = 左侧一个入口；没连线的格子可以自己选图 -->
          <div v-for="s in tool.slots" :key="s.id" class="sui__slot">
            <div class="sui__slotHead">
              <span class="sui__label" :title="s.hint || s.label">{{ s.label }}</span>
              <span class="sui__count" :class="{ 'is-warn': counts[s.id].warn }">{{ counts[s.id].text }}</span>
              <el-button class="sui__add nodrag" size="small" text :icon="IconPlus" title="从本机选图" aria-label="从本机选图" @click="pickFiles(s.id)" />
            </div>
            <div v-if="picked[s.id]?.length" class="sui__thumbs nodrag">
              <Thumb
                v-for="(m, i) in picked[s.id]"
                :key="m.url"
                :media="m"
                :name="m.name"
                removable
                @remove="picked[s.id]?.splice(i, 1)" />
            </div>
          </div>

          <!-- 参数表单：按工具箱给的 schema 自动生成；type = files 的参数是「文件挑选」，独占一块 -->
          <template v-for="p in tool.params" :key="p.id">
          <div v-if="p.type === 'files'" class="sui__pick nodrag"><FilePick v-model="params[p.id]" :items="inputList" :cols="pickCols" :label="p.label" :hint="p.hint" /></div>
          <div v-else class="sui__row" :title="p.hint || p.label">
            <span class="sui__label">{{ p.label }}</span>
            <el-select v-if="p.type === 'select'" v-model="params[p.id]" size="small" class="sui__ctl nodrag">
              <el-option v-for="[v, l] in p.options" :key="v" :label="l" :value="v" />
            </el-select>
            <el-input-number
              v-else-if="p.type === 'number'"
              v-model="params[p.id]"
              size="small"
              class="sui__ctl nodrag"
              :min="p.min"
              :max="p.max"
              :step="p.step || 1"
              controls-position="right" />
            <div v-else-if="p.type === 'checkbox'" class="sui__ctl sui__check nodrag">
              <el-switch v-model="params[p.id]" size="small" />
            </div>
            <el-input
              v-else
              v-model="params[p.id]"
              size="small"
              class="sui__ctl nodrag"
              :placeholder="p.type === 'color' ? p.auto || '自动' : p.placeholder || ''" />
          </div>
          </template>

          <el-button class="sui__run nodrag" type="primary" size="small" :loading="running" :disabled="!!need" @click="run().catch(() => {})">
            {{ need || "运行" }}
          </el-button>

          <template v-if="results.length">
            <div class="sui__meta">{{ results.length }} 张结果{{ seconds ? ` · 用了 ${seconds} 秒` : "" }}</div>
            <!-- 切帧的结果按精灵图的列数排、每张标格子编号：和 toonflow「分格切图」的预览一样，第 1 列就是 1、6、11、16 -->
            <div class="sui__thumbs nodrag" :class="{ 'sui__thumbs--sheet': sheetCols }" :style="sheetCols ? { gridTemplateColumns: `repeat(${sheetCols}, minmax(0, 1fr))` } : undefined">
              <div v-for="(m, i) in results" :key="m.url" class="sui__cell">
                <Thumb :media="m" :name="m.name" :fill="!!sheetCols" />
                <span v-if="sheetCols" class="sui__no">{{ i + 1 }}</span>
              </div>
            </div>
          </template>
        </template>
      </template>

      <input ref="fileInput" type="file" accept="image/*" multiple hidden @change="onPicked" />
    </div>
  </nodeSkeleton>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from "vue";
import { ElButton, ElInput, ElInputNumber, ElMessage, ElOption, ElSelect, ElSwitch } from "element-plus";
import { IconPlus, IconTool } from "@tabler/icons-vue";
import { nodeSkeleton, useNode, useNodeInputs, z } from "@toonflow/nodes-scaffold/runtime";
import type { NodeHandle } from "@toonflow/nodes-scaffold/runtime";
import Thumb from "./Thumb.vue";
import FilePick from "./FilePick.vue";
import { canvas, lendHandles } from "./canvas";
import { validOrder } from "./pick";

/**
 * toonflow 节点：素材工具箱。
 * 工具、上传格、参数都从工具箱接口（/api/tools）读出来——工具箱加了新工具，这里自动出现，不用改插件。
 * 右侧两个出口：「第一张」是普通图片口，能接 toonflow 自己的图片节点；「全部结果」是整串结果的清单文件，给下游的素材工具箱 / 预览节点用。
 */
const DEFAULT_API = "http://127.0.0.1:8898"; // 配置里没填（或者这个版本的 toonflow 还不给插件读配置）时的地址
const DEFAULT_LABEL = "素材工具箱";

type Slot = { id: string; label: string; hint?: string; multi?: boolean; min?: number; optional?: boolean; prefix?: string };
type Param = {
  id: string; label: string; type: "select" | "number" | "checkbox" | "text" | "color" | "files"; default?: unknown;
  min?: number; max?: number; step?: number; hint?: string; options?: [string, string][]; auto?: string; placeholder?: string;
};
type Tool = { id: string; name: string; desc: string; slots: Slot[]; params: Param[] };
type Media = { url: string; mimeType: string; name?: string };
type Input = { name: string; mimeType: string; load: () => Promise<Blob> };
type Manifest = { kind: string; tool: string; items: Media[]; cols?: number };
type Saved = { tool: string; params: Record<string, unknown>; picked: Record<string, Media[]>; results: Media[]; seconds: number; cols?: number };

// 上游可以是图片节点的图，也可以是另一个素材工具箱节点的「全部结果」
const ANY_IN: NodeHandle["dataType"] = ["IMAGE", "FILE"];

defineOptions({
  inheritAttrs: false,
  icon: IconTool, // 「添加节点」菜单里的图标
  handles: [
    // 默认入口：拖着线松手时，菜单靠它才知道「素材工具箱」能接；选好工具后会挪到第一个上传格（见 applyHandles）
    { id: "in", type: "target", dataType: ["IMAGE", "FILE"], label: "输入" },
    { id: "out", type: "source", dataType: "IMAGE", label: "第一张" },
    { id: "frames", type: "source", dataType: "FILE", label: "全部结果" },
  ] satisfies NodeHandle[],
});

const { id, node, nodeProps, handles, outputs, nodeTools, nodeEvent, files, config } = useNode({ label: DEFAULT_LABEL });
const SOURCES: NodeHandle[] = handles.value.filter(h => h.type === "source").map(h => ({ ...h })); // 上面声明的两个出口，换工具时原样保留
const { getTargetValues } = useNodeInputs();
const flow = canvas();
lendHandles(flow); // toonflow 的拖线菜单认不出任何插件（它自己的毛病），这里替它补上
if (!node.style?.width) node.style = { ...node.style, width: "264px" }; // 表单比默认卡片宽一点

// 上游的值；上游输出不合法时不让整个节点崩掉
const upstream = (slotId: string) => {
  try { return getTargetValues(id, slotId); } catch { return []; }
};

// ---- 节点自己的状态（随画布保存）----
const saved = (node.data as { sui?: Partial<Saved> }).sui;
const toolId = ref(saved?.tool ?? "");
const params = reactive<Record<string, unknown>>({ ...(saved?.params ?? {}) });
const picked = reactive<Record<string, Media[]>>(JSON.parse(JSON.stringify(saved?.picked ?? {})));
const results = ref<Media[]>(saved?.results ?? []);
const seconds = ref(saved?.seconds ?? 0);
const resultCols = ref(saved?.cols ?? 0); // 这一轮结果按几列排（= 精灵图的列数，只有切帧有）；0 = 不按格子排
watch([toolId, params, picked, results, seconds, resultCols], () => {
  (node.data as { sui?: Saved }).sui = JSON.parse(
    JSON.stringify({ tool: toolId.value, params, picked, results: results.value, seconds: seconds.value, cols: resultCols.value }),
  );
}, { deep: true });

// ---- 连接工具箱 ----
const tools = ref<Tool[]>([]);
const conn = reactive({ kind: "checking" as "checking" | "ok" | "error", text: "正在连接工具箱…" });
const tool = computed(() => tools.value.find(t => t.id === toolId.value));
const message = (error: unknown) => {
  const e = error as { response?: { status?: number; data?: { message?: string; data?: { message?: string } } }; message?: string };
  // toonflow 自己的文件接口出错时只有一句英文，补上状态码方便看懂
  const text = e.response?.data?.message || e.response?.data?.data?.message
    || (e.response?.status ? `toonflow 文件接口出错（HTTP ${e.response.status}${e.response.status === 404 ? "，找不到文件或文件夹" : ""}）` : "")
    || e.message || String(error);
  return text.replace(/^\w*Error: /, "");
};

// ---- 工具箱地址：在 toonflow「设置 → 插件 → 素材工具箱 → 配置」里改。所有素材工具箱节点共用这一份，保存后立刻生效 ----
const api = computed(() => {
  let text = String(config?.value?.api ?? "").trim() || DEFAULT_API;
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) text = `http://${text}`; // 少写了 http:// 也认
  return text.replace(/\/+$/, "");
});
const apiProblem = computed(() => {
  try {
    const url = new URL(api.value);
    return /^https?:$/.test(url.protocol) && url.hostname ? "" : "地址要以 http:// 或 https:// 开头";
  } catch {
    return "这个地址看不懂";
  }
});
const WHERE = "所有素材工具箱节点共用这个地址，在 toonflow 的「设置 → 插件 → 素材工具箱 → 配置」里改";
// 连不上时浏览器只给一句英文，换成人话
const reason = (error: unknown) => {
  const text = String((error as { message?: unknown })?.message ?? error);
  return /timed? ?out/i.test(text) ? "5 秒内没有应答" : /fetch|network|load failed/i.test(text) ? "那个地址上没有工具箱在运行" : message(error);
};

async function fetchTools(): Promise<boolean> {
  if (apiProblem.value) { // 地址本身写错了：不用去连，直接说清楚去哪儿改
    conn.kind = "error";
    conn.text = `工具箱地址「${api.value}」${apiProblem.value}。到 设置 → 插件 → 素材工具箱 → 配置 里改`;
    return false;
  }
  try {
    const r = await fetch(`${api.value}/api/tools`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    tools.value = (await r.json()).tools;
    conn.kind = "ok";
    return true;
  } catch (error) {
    conn.kind = "error";
    conn.text = `连不上工具箱 ${api.value}：${reason(error)}。请先打开 sui-toolbox`;
    return false;
  }
}

async function connect() {
  conn.kind = "checking";
  conn.text = "正在连接工具箱…";
  if (!(await fetchTools())) return;
  if (tool.value) { applyHandles(); followRename(); }
  else toolId.value = tools.value[0]?.id ?? ""; // 新节点：默认选第一个工具，收尾在下面的 watch 里
}
watch(api, () => { void connect(); }); // 在 toonflow 设置里改了地址：这个节点（以及所有素材工具箱节点）马上按新地址重连
const connTitle = computed(() => (conn.kind === "ok" ? `工具箱地址：${api.value}\n${WHERE}` : conn.text)); // 出错时文字里已经说了去哪儿改

// 工具改过名的记录：节点名还是旧名时，跟着改成现在的名字
const FORMER_NAMES: Record<string, string[]> = { "sheet-cut": ["切帧抠图"] };
function followRename(before?: string) {
  const label = node.data.label, name = tool.value?.name;
  if (!name || label === name) return;
  if (label === before || (FORMER_NAMES[toolId.value] ?? []).includes(label)) node.data.label = name;
}

// 工具箱重启、加减工具或改了名之后，节点里记着的还是旧清单：打开「工具」下拉和运行前重新读一遍，不用刷新画布
async function refreshTools() {
  const before = tool.value?.name;
  if (!(await fetchTools())) return;
  if (!tool.value) { // 当前工具被删了：换回第一个
    if (tools.value.length) toolId.value = tools.value[0].id;
    return;
  }
  applyHandles();
  for (const p of tool.value.params) if (!(p.id in params)) params[p.id] = defaultValue(p); // 工具新加的参数补上默认值
  for (const k of Object.keys(picked)) if (!tool.value.slots.some(s => s.id === k)) delete picked[k];
  followRename(before); // 工具改了名，节点名跟着改
}

// 换工具 = 换入口、重置参数、清掉上一轮的结果
const defaultValue = (p: Param) => p.type === "files" ? null // 文件挑选：没设置 = 全部按原顺序
  : p.type === "checkbox" ? !!p.default
  : p.type === "select" ? p.default ?? p.options?.[0]?.[0]
  : p.type === "number" ? p.default ?? p.min ?? 1
  : p.default ?? "";
let applied = saved?.tool ?? ""; // 记住「上一次应用的是哪个工具」：重新打开画布后第一次换工具，节点名才知道该不该跟着改
function setTool(next: string) {
  const prevName = applied ? tools.value.find(t => t.id === applied)?.name : "";
  applied = next;
  toolId.value = next;
  // 节点名还是默认名或上一个工具名时，跟着改成当前工具名，画布上一眼能看出每个节点在做什么；自己起的名字不动
  const label = node.data.label;
  if (!label || label === DEFAULT_LABEL || (prevName && label === prevName)) node.data.label = tool.value?.name ?? DEFAULT_LABEL;
  for (const k of Object.keys(params)) delete params[k];
  for (const p of tool.value?.params ?? []) params[p.id] = defaultValue(p);
  for (const k of Object.keys(picked)) if (!tool.value?.slots.some(s => s.id === k)) delete picked[k];
  clearResults();
  applyHandles();
}
watch(toolId, () => { if (applied !== toolId.value) setTool(toolId.value); });

function applyHandles() {
  const slots = tool.value?.slots ?? [];
  const next: NodeHandle[] = [...slots.map(s => ({ id: s.id, type: "target" as const, dataType: ANY_IN, label: s.label })), ...SOURCES];
  // 先挪线、再换入口：入口一消失，toonflow 就会把接在它上面的线删掉。
  // 新工具里还有原来的入口就不动；没有了（或者还接在默认入口 in 上）就挪到第一个还有空位的入口
  if (flow && slots.length) {
    const ids = new Set(slots.map(s => s.id)); // 只看入口：出口里也有叫 frames 的，不能混进来
    const mine = flow.getEdges.value.filter(e => e.target === id);
    const used = new Map<string, number>();
    for (const e of mine) if (ids.has(e.targetHandle ?? "")) used.set(e.targetHandle!, (used.get(e.targetHandle!) ?? 0) + 1);
    for (const e of mine) {
      if (ids.has(e.targetHandle ?? "")) continue;
      const to = slots.find(s => s.multi || (used.get(s.id) ?? 0) < 1) ?? slots[0];
      e.targetHandle = to.id;
      used.set(to.id, (used.get(to.id) ?? 0) + 1);
    }
  }
  handles.value = next;
  nextTick(() => flow?.updateNodeInternals?.([id])); // 入口位置变了，让画布重新量一遍（节点大小没变时它不会自己量）
}

function clearResults() {
  results.value = [];
  seconds.value = 0;
  outputs.value.out = undefined;
  outputs.value.frames = undefined;
  resultCols.value = 0;
}

// ---- 这个节点的全部输入文件（「文件挑选」要列出来让人勾）：上游的图、上游「全部结果」清单里的文件、本机选的图，按格子和连线的顺序 ----
type ManifestCache = { items: Media[]; cols?: number; error?: string };
const manifests = reactive<Record<string, ManifestCache>>({}); // 清单文件地址 → 里面的文件（上游换了清单，地址变了会自动重读）
const fileUpstreams = computed(() => {
  const out: { url: string; label: string }[] = [];
  for (const sl of tool.value?.slots ?? []) {
    for (const u of upstream(sl.id)) {
      const value = u.value as Media | undefined;
      if (value && u.dataType === "FILE") out.push({ url: value.url, label: sl.label });
    }
  }
  return out;
});
async function loadManifests() {
  const ws = files.getWorkspaceFiles();
  for (const { url, label } of fileUpstreams.value) {
    if (manifests[url]) continue;
    try {
      const manifest = await ws.readJson<Manifest>(url);
      if (manifest.kind !== "sui/frames") throw new Error(`「${label}」接的不是素材工具箱的结果清单`);
      manifests[url] = { items: manifest.items, cols: manifest.cols };
    } catch (error) {
      manifests[url] = { items: [], error: message(error) };
    }
  }
}
watch(fileUpstreams, () => { void loadManifests(); }, { immediate: true });

// 按格子和连线的顺序走一遍所有输入；上游是清单时，交给 expand 换成一个个文件
function walkSlots(visit: (m: Media, sl: Slot) => void, expand: (m: Media, sl: Slot) => Media[]) {
  for (const sl of tool.value?.slots ?? []) {
    for (const u of upstream(sl.id)) {
      const value = u.value as Media | undefined;
      if (value) for (const m of u.dataType === "FILE" ? expand(value, sl) : [value]) visit(m, sl);
    }
    for (const m of picked[sl.id] ?? []) visit(m, sl);
  }
}
// 结果缩略图按几列排：列数太多时每格太小，不如不排
const sheetCols = computed(() => (resultCols.value >= 1 && resultCols.value <= 12 ? resultCols.value : 0));
// 挑帧的格子按几列排：上一步是切帧（结果清单里记着列数），而且这里的文件全部来自这种清单时，才照精灵图的列数排
const pickCols = computed(() => {
  const ups = fileUpstreams.value;
  const cs = new Set(ups.map(f => manifests[f.url]?.cols).filter(Boolean));
  if (!ups.length || cs.size !== 1) return 0;
  const onlyLists = (tool.value?.slots ?? []).every(sl => !picked[sl.id]?.length && upstream(sl.id).every(u => u.dataType === "FILE"));
  return onlyLists ? Number([...cs][0]) : 0;
});
const inputList = computed(() => {
  const out: Media[] = [];
  walkSlots((m, sl) => out.push({ url: m.url, mimeType: m.mimeType, name: m.name ?? base(m.url) }), (m) => manifests[m.url]?.items ?? []);
  return out;
});

// ---- 每个上传格现在有几张 ----
const counts = computed(() => {
  const out: Record<string, { text: string; warn: boolean }> = {};
  for (const s of tool.value?.slots ?? []) {
    const ups = upstream(s.id);
    const pending = ups.filter(u => !u.value).length;
    const lists = ups.filter(u => u.value && u.dataType === "FILE").length;
    const images = ups.filter(u => u.value && u.dataType !== "FILE").length + (picked[s.id]?.length ?? 0);
    if (pending) out[s.id] = { text: `上游 ${pending} 条还没输出`, warn: true };
    else if (lists) out[s.id] = { text: `已接 ${lists} 份结果清单`, warn: false };
    else if (!images && s.optional) out[s.id] = { text: "可选 · 没接", warn: false };
    else if (images < (s.multi ? s.min ?? 1 : 1)) out[s.id] = { text: `缺图（至少 ${s.multi ? s.min ?? 1 : 1} 张）`, warn: true };
    else out[s.id] = { text: `已接 ${images} 张`, warn: false };
  }
  return out;
});
const need = computed(() => {
  if (!tool.value) return "先选工具";
  if (conn.kind !== "ok") return "工具箱没连上";
  const slotProblem = Object.values(counts.value).find(c => c.warn)?.text;
  if (slotProblem) return slotProblem;
  const picker = tool.value.params.find(p => p.type === "files");
  if (picker && Array.isArray(params[picker.id]) && !validOrder(params[picker.id], inputList.value.length).length) return "一张都没留";
  return "";
});

// 一条线只能接进一个单张格子；多张格子最多接 40 条
nodeEvent.on("canConnect", (connection, { edges }) => {
  const slot = tool.value?.slots.find(s => s.id === connection.targetHandle);
  if (!slot) return true;
  const used = edges.filter(e => e.target === connection.target && e.targetHandle === connection.targetHandle).length;
  return used < (slot.multi ? 40 : 1);
});

// ---- 本机选图 ----
const fileInput = ref<HTMLInputElement>();
let pickSlot = "";
function pickFiles(slotId: string) {
  pickSlot = slotId;
  fileInput.value?.click();
}
async function onPicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const slotId = pickSlot;
  const list = Array.from(input.files ?? []);
  input.value = "";
  if (!list.length) return;
  if (!tool.value?.slots.find(s => s.id === slotId)?.multi) picked[slotId] = []; // 单张格子：新选的替换旧的
  const target = picked[slotId] ?? (picked[slotId] = []);
  for (const f of list) {
    if (!f.type.startsWith("image/")) continue;
    target.push({ url: await files.uploadFile(f), mimeType: f.type, name: f.name });
  }
}

// ---- 运行：收图 → 调工具箱 → 把结果存回 toonflow ----
const running = ref(false);
let controller: AbortController | undefined;
const processing = computed(() => (running.value ? { text: "处理中…", cancel: () => controller?.abort() } : false));
const base = (p: string) => p.split("/").pop() ?? p;
const mimeOf = (name: string) => (/\.jpe?g$/i.test(name) ? "image/jpeg" : /\.webp$/i.test(name) ? "image/webp" : "image/png");
const errCode = (error: unknown) => (error as { response?: { data?: { data?: { code?: string } } } })?.response?.data?.data?.code;
const asInput = (m: Media): Input => /^https?:/i.test(m.url)
  ? { name: m.name ?? base(m.url), mimeType: m.mimeType, load: async () => (await fetch(m.url)).blob() } // 外链图片
  : {
    name: m.name ?? base(m.url), mimeType: m.mimeType,
    load: async () => new Blob([await files.getWorkspaceFiles().read(m.url)], { type: m.mimeType }),
  };

async function collect(): Promise<Input[]> {
  await loadManifests(); // 和上面挑选清单走的同一条路线：顺序一模一样，挑选时看到的第几张就是上传的第几张
  const out: Input[] = [];
  walkSlots((m, sl) => {
    const input = asInput(m);
    if (sl.prefix) input.name = sl.prefix + input.name; // 工具靠文件名前缀认出这份输入（如帧对齐的「大小基准」）
    out.push(input);
  }, (m, sl) => {
    const cached = manifests[m.url];
    if (cached?.error) throw new Error(cached.error);
    return cached?.items ?? [];
  });
  return out;
}

async function run(): Promise<{ tool: string; count: number; files: string[]; frames: string }> {
  const t = tool.value;
  if (!t) throw new Error("这个节点还没选工具");
  if (running.value) throw new Error("这个节点正在处理中");
  const problem = need.value;
  if (problem) throw new Error(problem);
  controller = new AbortController();
  const { signal } = controller;
  const started = performance.now();
  running.value = true;
  try {
    const ws = files.getWorkspaceFiles();
    const inputs = await collect();
    // 带「文件挑选」的工具（挑选帧）：节点里已经勾好、排好了，只上传留下的这些，顺序就是这里的顺序（不用把没留的也传一遍）
    const picker = t.params.find(p => p.type === "files");
    const chosen = picker ? validOrder(params[picker.id], inputs.length).map(i => inputs[i]) : inputs;
    if (!chosen.length) throw new Error("一张都没留：至少留一张");
    const form = new FormData();
    for (const m of chosen) form.append("files", new File([await m.load()], m.name, { type: m.mimeType }), m.name);
    form.append("params", JSON.stringify(Object.fromEntries(t.params.map(p => [p.id, p.type === "files" ? null : params[p.id]]))));

    const r = await fetch(`${api.value}/api/run/${t.id}`, { method: "POST", body: form, signal });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || data.error) throw new Error(String(data.error ?? `工具箱回了个错误（HTTP ${r.status}）`).replace(/^\w*Error: /, ""));

    // 结果逐张取回来，存进这个节点自己的文件夹（文件名带任务号，重复运行不会互相覆盖）
    const dir = `assets/${id}`;
    await ws.mkdir("assets").catch(() => {}); // 新项目还没有 assets 文件夹时先建；已存在会报错，忽略
    await ws.mkdir(dir).catch((error: unknown) => { if (errCode(error) !== "EEXIST") throw error; });
    const savedFiles: Media[] = [];
    for (const name of data.files as string[]) {
      const res = await fetch(`${api.value}/output/${data.job}/${encodeURIComponent(name)}`, { signal });
      if (!res.ok) throw new Error(`取结果失败：${name}（HTTP ${res.status}）`);
      const url = `${dir}/${data.job}_${name}`;
      await ws.write(url, await res.arrayBuffer());
      savedFiles.push({ url, mimeType: mimeOf(name), name });
    }
    // 切帧的结果带着「几列」：下游挑帧的格子照这个列数排，编号就和精灵图的格子一一对应
    resultCols.value = t.id === "sheet-cut" ? Math.round(Number(params.cols)) || 0 : 0;
    const framesUrl = `${dir}/${data.job}_frames.json`;
    await ws.write(framesUrl, JSON.stringify({ kind: "sui/frames", tool: t.id, job: data.job, items: savedFiles, cols: resultCols.value || undefined }));

    results.value = savedFiles;
    seconds.value = Math.round((performance.now() - started) / 100) / 10;
    outputs.value.out = savedFiles[0] ? { dataType: "IMAGE", value: { url: savedFiles[0].url, mimeType: savedFiles[0].mimeType } } : undefined;
    outputs.value.frames = { dataType: "FILE", value: { url: framesUrl, mimeType: "application/json" } };
    ElMessage.success(`${t.name}：得到 ${savedFiles.length} 张`);
    return { tool: t.id, count: savedFiles.length, files: savedFiles.map(m => m.url), frames: framesUrl };
  } catch (error) {
    if (signal.aborted) ElMessage.info("已取消");
    else {
      conn.kind = "error";
      conn.text = `连不上工具箱：${message(error)}`;
      ElMessage.error(message(error));
    }
    throw error;
  } finally {
    running.value = false;
  }
}

// 标题栏上方的「下载」给第一张结果
const firstUrl = files.useFileUrl(() => results.value[0], () => {});
const downloadUrl = computed(() => firstUrl.value);
const downloadName = computed(() => results.value[0]?.name ?? "");

// ---- 给 AI 用的函数（画布工具里的 node:xxx）----
nodeTools.register({
  name: "status",
  description: "返回工具箱连接状态、可用工具、本节点当前的工具/参数/本机选图/结果",
  parameters: z.object({}),
  execute: () => ({
    api: api.value, // 现在用的工具箱地址（在 toonflow 设置 → 插件 → 素材工具箱 → 配置 里改）
    connected: conn.kind === "ok",
    error: conn.kind === "error" ? conn.text : "",
    tools: tools.value.map(t => ({ id: t.id, name: t.name, slots: t.slots.map(s => s.id) })),
    tool: toolId.value,
    params: JSON.parse(JSON.stringify(params)),
    slots: Object.fromEntries(Object.entries(counts.value).map(([k, v]) => [k, v.text])),
    inputs: inputList.value.map(m => m.name ?? m.url), // 这个节点现在能拿到的全部输入文件（按顺序）；文件挑选的序号就是指这里的第几张
    local: JSON.parse(JSON.stringify(picked)),
    results: results.value.map(m => m.url),
  }),
});
nodeTools.register({
  name: "run",
  description: "用当前选好的工具和参数运行这个节点；可传 tool 换工具（id 见 status 返回的 tools）。返回结果张数和文件路径。",
  parameters: z.object({ tool: z.string().min(1).optional() }),
  async execute({ tool: next }, { signal }) {
    await refreshTools();
    if (next && next !== toolId.value) {
      if (!tools.value.some(t => t.id === next)) throw new Error(`工具箱里没有这个工具：${next}`);
      setTool(next);
    }
    signal?.addEventListener("abort", () => controller?.abort(), { once: true });
    return run();
  },
});
nodeTools.register({
  name: "setInputs",
  description: "设置这个节点的工具和参数，并把工作区里的图片放进某个上传格。带「文件挑选」的工具（如挑选帧）用 params 里的 order（序号列表，从 0 数，按留下的顺序）指定留下哪些；null = 全部。files 是工作区相对路径（如 assets/xxx.png）；slot 省略时用第一个上传格；mode=append 只在多张格子里追加，否则替换。",
  parameters: z.object({
    tool: z.string().min(1).optional(),
    params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.number())])).optional(), // null = 恢复成「没设置」（如文件挑选的全部留下）
    files: z.array(z.string().min(1)).optional(),
    slot: z.string().min(1).optional(),
    mode: z.enum(["replace", "append"]).optional(),
  }),
  execute({ tool: next, params: patch, files, slot, mode }) {
    if (next && next !== toolId.value) {
      if (!tools.value.some(t => t.id === next)) throw new Error(`工具箱里没有这个工具：${next}`);
      setTool(next);
    }
    for (const [key, value] of Object.entries(patch ?? {})) {
      if (!tool.value?.params.some(p => p.id === key)) throw new Error(`${tool.value?.name ?? ""}没有这个参数：${key}`);
      params[key] = value;
    }
    if (files?.length) {
      const target = tool.value?.slots.find(s => s.id === (slot ?? tool.value?.slots[0]?.id));
      if (!target) throw new Error(`${tool.value?.name ?? ""}没有这个上传格：${slot}`);
      const add = files.map(url => ({ url, mimeType: mimeOf(url), name: base(url) }));
      picked[target.id] = mode === "append" && target.multi ? [...(picked[target.id] ?? []), ...add] : add;
    }
    return { tool: toolId.value, params: JSON.parse(JSON.stringify(params)), picked: JSON.parse(JSON.stringify(picked)) };
  },
});

onMounted(connect);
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
}
.sui__conn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
}
.sui__conn[data-k="ok"] {
  color: var(--el-color-success);
}
.sui__conn[data-k="error"] {
  color: var(--el-color-danger);
}
.sui__connText {
  flex: 1;
  min-width: 0;
}
.sui__dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.sui__link {
  flex: none;
  padding: 0;
  border: 0;
  background: none;
  color: var(--el-color-primary);
  font: inherit;
  cursor: pointer;
}
.sui__row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.sui__label {
  flex: none;
  width: 76px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-regular);
}
.sui__ctl {
  flex: 1;
  min-width: 0;
}
.sui__check {
  display: flex;
  align-items: center;
  min-height: 24px;
}
.sui__slot {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
}
.sui__slotHead {
  display: flex;
  align-items: center;
  gap: 6px;
}
.sui__slotHead .sui__label {
  flex: 1;
  width: auto;
}
.sui__count {
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}
.sui__count.is-warn {
  color: var(--el-color-warning);
}
.sui__add {
  height: 20px;
  margin: 0 -4px 0 0;
  padding: 2px;
}
.sui__thumbs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-height: 84px;
  overflow: auto;
}
.sui__run {
  width: 100%;
}
/* 切帧的结果按精灵图的列数排成格子，每张左上角是格子编号 */
.sui__thumbs--sheet {
  display: grid;
  gap: 3px;
  max-height: 280px;
}
.sui__cell {
  position: relative;
  min-width: 0;
}
.sui__no {
  position: absolute;
  top: 1px;
  left: 1px;
  padding: 0 3px;
  border-radius: 4px;
  background: var(--el-mask-color);
  color: var(--el-color-primary);
  font-size: 10px;
  font-weight: 700;
  line-height: 13px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.sui__meta {
  color: var(--el-text-color-secondary);
  text-align: center;
}
</style>
