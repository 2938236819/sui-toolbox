<template>
  <nodeSkeleton v-bind="nodeProps" v-model:top-visible="node.selected">
    <div class="sui nopan nowheel" @dblclick.stop @keydown.stop>
      <!-- 卡片正文（文字、空白处）可以拖着挪节点；带 nodrag 的是控件 -->
      <div class="sui__row" :class="{ 'sui__row--ok': views.length }">
        <span class="sui__label">零件包</span>
        <span class="sui__src">{{ views.length ? `已接 ${views.length} 个朝向 · ${views.join("、")}` : "没接：接「角色拆件」的「零件包」" }}</span>
      </div>
      <label class="sui__row sui__check nodrag"><span class="sui__label">显示骨架</span><el-switch v-model="bones" size="small" /></label>

      <template v-if="state === 'ready'">
        <div v-for="v in views" :key="v" class="sui__view">
          <div class="sui__stageBox nodrag">
            <canvas :ref="(el) => setCanvas(v, el)" class="sui__stage" width="96" height="112"></canvas>
            <span class="sui__viewName">{{ v }}</span>
          </div>
          <div class="sui__slots">
            <div v-for="slot in slotsOf(v)" :key="slot" class="sui__slot">
              <Thumb :media="rig!.views[v]![slot]!" />
              <div class="sui__slotCtl">
                <span class="sui__slotName">{{ name(slot) }}</span>
                <span class="sui__slLabel">大小</span>
                <el-slider v-model="tune[v]![slot]!.scale" :min="0.4" :max="2" :step="0.05" size="small" class="sui__sl nodrag" />
                <span class="sui__slLabel">位置</span>
                <el-slider v-model="tune[v]![slot]!.shift" :min="-10" :max="10" :step="0.5" size="small" class="sui__sl nodrag" />
              </div>
            </div>
          </div>
        </div>
        <p class="sui__hint">大小：零件放大缩小；位置：沿着它的骨头前后挪（头饰往下挪就盖到头上）。调好了，右侧「角色」接给「骨骼动作」。</p>
      </template>
      <p v-else-if="state === 'loading'" class="sui__hint">正在读零件图…</p>
      <p v-else-if="state === 'error'" class="sui__hint sui__hint--err">{{ error }}</p>
      <p v-else class="sui__hint">{{ state === "empty" ? "零件包里一个零件都没认出来：回到「角色拆件」给每个格子选部位" : "「角色拆件」里认好零件，接过来这里就把它们装到骨架上" }}</p>
    </div>
  </nodeSkeleton>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { ElMessage, ElSlider, ElSwitch } from "element-plus";
import { IconTransform } from "@tabler/icons-vue";
import { nodeSkeleton, useNode, useNodeInputs } from "@toonflow/nodes-scaffold/runtime";
import Thumb from "./Thumb.vue";
import { canvas, lendHandles } from "./canvas";
import { crisp, ground } from "./rig-engine";
import { type Rig, type Slot, type Img, SLOTS, dirOfView, drawRigged, loadImg } from "./rigged";

/**
 * toonflow 节点：骨骼绑定。把「角色拆件」认出来的零件装到标准骨架上，每个零件能调大小和位置，
 * 输出「角色」给「骨骼动作」。只读工作区里的文件，不需要开着工具箱。
 */
type Tune = { scale: number; shift: number };
type Parts = Record<string, { url: string; mimeType: string; scale: number; shift: number }>;
const IDLE = { base: "idle", params: { amp: 1, dur: 2.8 } };
const name = (slot: Slot) => SLOTS.find(([k]) => k === slot)?.[1] ?? slot;

defineOptions({
  inheritAttrs: false,
  icon: IconTransform,
  handles: [
    { id: "in", type: "target", dataType: ["FILE"], label: "零件包" }, // 可以接多份：一个朝向一份
    { id: "out", type: "source", dataType: ["FILE"], label: "角色" },
  ],
});

const { id, node, nodeProps, outputs, files } = useNode({ label: "骨骼绑定" });
const { getTargetValues } = useNodeInputs();
const flow = canvas();
lendHandles(flow);
if (!node.style?.width) node.style = { ...node.style, width: "300px" };

// ---- 节点自己的状态（随画布保存）：每个朝向、每个零件的大小和位置 ----
const saved = (node.data as { sui?: any }).sui;
const tune = ref<Record<string, Record<string, Tune>>>(saved?.tune ?? {});
const bones = ref(!!saved?.bones);
const manifest = ref(saved?.manifest ?? "");
watch([tune, bones, manifest], () => {
  (node.data as { sui?: any }).sui = JSON.parse(JSON.stringify({ tune: tune.value, bones: bones.value, manifest: manifest.value }));
}, { deep: true });

const ws = () => files.getWorkspaceFiles();
const state = ref<"none" | "loading" | "ready" | "error" | "empty">("none");
const error = ref("");
const rig = ref<Rig | null>(null);
const views = computed(() => Object.keys(rig.value?.views ?? {}));
const slotsOf = (v: string) => Object.keys(rig.value?.views[v] ?? {}) as Slot[];
const imgs = new Map<string, Img>();

const urls = computed(() => {
  try { return getTargetValues(id, "in").map((u) => String(u?.value?.url ?? "")).filter(Boolean); } catch { return []; }
});
watch(urls, async (list) => {
  imgs.clear(); rig.value = null; error.value = "";
  if (!list.length) { state.value = "none"; return; }
  state.value = "loading";
  try {
    const merged: Rig["views"] = {};
    for (const url of list) {
      const pack = await ws().readJson<{ view?: string; parts?: { slot: Slot; url: string }[] }>(url);
      if (pack?.view && pack.parts?.length) merged[pack.view] = Object.fromEntries(pack.parts.map((p) => [p.slot, { url: p.url, mimeType: "image/png" }]));
    }
    if (!Object.keys(merged).length) { state.value = "empty"; return; }
    for (const parts of Object.values(merged)) for (const p of Object.values(parts)) if (!imgs.has(p.url)) imgs.set(p.url, await loadImg((u) => ws().read(u) as Promise<ArrayBuffer>, p.url));
    rig.value = { views: merged };
    for (const v of Object.keys(merged)) {
      tune.value[v] ??= {};
      for (const s of Object.keys(merged[v])) tune.value[v][s] ??= { scale: 1, shift: 0 };
    }
    state.value = "ready";
  } catch (e) {
    state.value = "error"; error.value = `零件包读不出来：${String((e as Error)?.message ?? e).replace(/^\w*Error: /, "")}`;
  }
}, { immediate: true });

// ---- 角色 = 零件 + 每个零件的大小位置。上游或调整一变就重写一份；下游「骨骼动作」只认「地址变了」，所以每份换个文件名 ----
let seq = 0;
watch([state, tune], async () => {
  if (state.value !== "ready" || !rig.value) return;
  const mine = ++seq;
  await new Promise((resolve) => setTimeout(resolve, 250)); // 拖滑杆时攒一下，别每动一格写一份
  if (mine !== seq || state.value !== "ready" || !rig.value) return;
  try {
    const out: Rig["views"] = {};
    for (const [v, parts] of Object.entries(rig.value.views)) {
      out[v] = {};
      for (const [slot, p] of Object.entries(parts) as [Slot, { url: string; mimeType: string }][]) {
        const t = tune.value[v]?.[slot] ?? { scale: 1, shift: 0 };
        out[v][slot] = { url: p.url, scale: t.scale, shift: t.shift || undefined };
      }
    }
    const url = `assets/${id}/rig_${Date.now().toString(36)}.json`;
    for (const d of ["assets", `assets/${id}`]) await ws().mkdir(d).catch(() => {});
    await ws().write(url, JSON.stringify({ kind: "sui/rig", views: out }));
    manifest.value = url;
    outputs.value.out = { dataType: "FILE", value: { url, mimeType: "application/json" } };
  } catch (e) { ElMessage.error(`角色没写出来：${String((e as Error)?.message ?? e).replace(/^\w*Error: /, "")}`); }
}, { deep: true });

// ---- 预览：每个朝向一块小画布，角色站着轻轻呼吸 ----
const canvases = new Map<string, HTMLCanvasElement>();
function setCanvas(v: string, el: unknown) { if (el) canvases.set(v, el as HTMLCanvasElement); }
const t0 = performance.now();
let raf = 0;
function loop(now: number) {
  if (rig.value) for (const v of views.value) {
    const c = canvases.get(v); if (!c) continue;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, 96, 112);
    ground(ctx, 0);
    if (drawRigged(ctx, IDLE, ((now - t0) / 2800) % 1, dirOfView(v), rig.value, (u) => imgs.get(u), { bones: bones.value })) crisp(ctx);
  }
  raf = requestAnimationFrame(loop);
}
raf = requestAnimationFrame(loop);
onBeforeUnmount(() => cancelAnimationFrame(raf));
</script>

<style scoped>
.sui { display: flex; flex-direction: column; gap: 6px; font-size: 12px; line-height: 18px; color: var(--el-text-color-primary); }
.sui__row { display: flex; align-items: center; gap: 6px; }
.sui__label { flex: none; width: 48px; color: var(--el-text-color-secondary); }
.sui__src { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--el-text-color-secondary); }
.sui__row--ok .sui__src { color: var(--el-color-success); }
.sui__check { cursor: pointer; }
.sui__view { display: flex; gap: 8px; align-items: flex-start; padding: 6px; border: 1px dashed var(--el-border-color); border-radius: 8px; }
.sui__stageBox { position: relative; flex: none; }
.sui__stage { display: block; width: 144px; height: 168px; image-rendering: pixelated; border-radius: 8px; background: var(--el-fill-color-dark); }
.sui__viewName { position: absolute; left: 5px; top: 3px; padding: 0 5px; border-radius: 999px; background: var(--el-mask-color); font-size: 10px; }
.sui__slots { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; max-height: 190px; overflow: auto; }
.sui__slot { display: flex; gap: 5px; align-items: center; }
.sui__slotCtl { flex: 1; min-width: 0; display: grid; grid-template-columns: 26px 1fr; align-items: center; column-gap: 4px; }
.sui__slotName { grid-column: 1 / -1; color: var(--el-text-color-secondary); font-size: 11px; line-height: 14px; }
.sui__slLabel { color: var(--el-text-color-placeholder); font-size: 10px; }
.sui__sl { padding: 0 6px; }
.sui__sl :deep(.el-slider__runway) { height: 4px; }
.sui__hint { margin: 0; color: var(--el-text-color-secondary); font-size: 11px; line-height: 16px; }
.sui__hint--err { color: var(--el-color-danger); }
</style>
