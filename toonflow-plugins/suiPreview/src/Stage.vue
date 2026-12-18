<template>
  <div
    class="suiStage"
    :class="{ 'is-busy': ctx.loading.value || ctx.exporting.value, 'is-picking': picking }"
    @pointermove="onMove"
    @pointerleave="ctx.moveHover(null)">
    <canvas ref="el" />
    <div v-if="ctx.loading.value" class="suiStage__msg">读取中…</div>
    <div v-else-if="ctx.exporting.value" class="suiStage__msg">{{ ctx.exportNote.value }}</div>
    <div v-else-if="ctx.error.value" class="suiStage__msg is-error" :title="ctx.error.value">{{ ctx.error.value }}</div>
    <!-- 没有画面时分三种：上游接了但还没输出 / 精灵图按网格切不出东西 / 什么都没接。三种都能直接放自己的图进来 -->
    <div v-else-if="!ctx.count.value" class="suiStage__empty">
      <span>{{ emptyTitle }}</span>
      <span class="suiStage__btns">
          <button
            class="suiStage__pick nodrag nopan"
            type="button"
            title="可以一次选多张"
            @pointerdown.stop
            @mousedown.stop
            @dblclick.stop
            @click.stop="ctx.pick()">选图片（可多选）</button>
          <button
            class="suiStage__pick nodrag nopan"
            type="button"
            title="把剪贴板里的图片加进来"
            @pointerdown.stop
            @mousedown.stop
            @dblclick.stop
            @click.stop="ctx.paste()">粘贴</button>
        </span>
      <span class="suiStage__sub">{{ emptyHint }}</span>
    </div>
    <div v-else-if="picking" class="suiStage__hint">{{ ctx.waiting.value ? "再点一下终点；按 Esc 取消" : "点两下选范围：先起点、后终点" }}</div>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref } from "vue";
import type { Ctx } from "./engine";

// 一个播放画面：卡片里一个、全屏里一个，都登记到节点上，由节点统一重画
const ctx = inject<Ctx>("suiPreview")!;
const el = ref<HTMLCanvasElement>();
let observer: ResizeObserver | undefined;

// 没有画面时的两行字：上游接了但还没输出 / 精灵图按网格切不出东西 / 什么都没接
const waiting = computed(() => ctx.waitingUpstream.value.length > 0);
const emptyTitle = computed(() =>
  waiting.value ? `上游「${ctx.waitingUpstream.value.join("」「")}」还没有输出`
  : ctx.isSheet.value ? `按 ${ctx.s.cols} × ${ctx.s.rows} 切不出有内容的格子`
  : "一张精灵图按网格切；几张图按顺序当帧播");
const emptyHint = computed(() =>
  waiting.value ? "它运行之后这里会自动播放；等它的时候，也可以先看自己的图"
  : ctx.isSheet.value ? "改一下列数行数，或者换一张图；普通照片不用切，打开「整张一帧」"
  : "也可以把图片直接拖进来");

// 精灵图 + 打开「切分线」时，可以在整张图上点两下选范围（先起点、后终点）
const picking = computed(() => ctx.isSheet.value && ctx.s.grid && ctx.count.value > 0);
function cell(e: PointerEvent) {
  const c = el.value;
  if (!c) return null;
  const r = c.getBoundingClientRect();
  return ctx.cellAt(c, e.clientX - r.left, e.clientY - r.top);
}
function onMove(e: PointerEvent) {
  if (picking.value) ctx.moveHover(cell(e));
}
function onClick(e: MouseEvent) {
  if (!picking.value) return;
  const c = cell(e as PointerEvent);
  if (c) ctx.pickCell(c);
}

onMounted(() => {
  if (!el.value) return;
  ctx.stages.add(el.value);
  el.value.addEventListener("click", onClick);
  observer = new ResizeObserver(() => ctx.redraw());
  observer.observe(el.value);
  ctx.redraw();
});
onBeforeUnmount(() => {
  observer?.disconnect();
  if (el.value) {
    ctx.stages.delete(el.value);
    el.value.removeEventListener("click", onClick);
  }
});
</script>

<style scoped>
.suiStage {
  position: relative;
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: #2a2a2d;
}
.suiStage canvas {
  display: block;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
}
.suiStage.is-picking canvas {
  cursor: crosshair;
}
.suiStage__msg,
.suiStage__empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-align: center;
  pointer-events: none;
}
.suiStage__msg.is-error {
  color: var(--el-color-danger);
  word-break: break-all;
}
.suiStage__empty {
  pointer-events: auto;
}
.suiStage__btns {
  display: flex;
  gap: 6px;
}
.suiStage__sub {
  color: var(--el-text-color-placeholder);
  font-size: 11px;
  line-height: 15px;
}
.suiStage__hint {
  position: absolute;
  left: 6px;
  bottom: 6px;
  max-width: calc(100% - 12px);
  padding: 1px 7px;
  border-radius: 6px;
  background: rgba(20, 20, 22, 0.78);
  color: #fff;
  font-size: 11px;
  line-height: 17px;
  pointer-events: none;
}
.suiStage__pick {
  height: 26px;
  padding: 0 12px;
  border: 1px solid var(--el-color-primary);
  border-radius: 999px;
  background: none;
  color: var(--el-color-primary);
  font: inherit;
  cursor: pointer;
}
.suiStage__pick:hover {
  background: var(--el-color-primary-light-9);
}
</style>
