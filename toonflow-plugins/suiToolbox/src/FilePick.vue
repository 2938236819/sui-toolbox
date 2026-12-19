<template>
  <div class="fpk">
    <div class="fpk__head">
      <span class="fpk__title" :title="hint || label">{{ label }}</span>
      <span class="fpk__count" :class="{ 'is-warn': !kept.length && items.length }">
        {{ items.length ? `留下 ${kept.length} / ${items.length} 张` : "" }}
      </span>
    </div>
    <div class="fpk__bar">
      <button class="fpk__btn" type="button" @click="set(all)">全留</button>
      <button class="fpk__btn" type="button" @click="set([])">全不留</button>
      <button class="fpk__btn" type="button" @click="set([...kept].reverse())">倒序</button>
      <button class="fpk__btn" type="button" title="全部留下，按上一步原来的顺序" @click="set(null)">原顺序</button>
    </div>
    <div
      v-if="items.length"
      ref="gridEl"
      class="fpk__grid nowheel"
      :style="cols ? { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } : undefined"
      @pointermove="track"
      @pointerleave="hover = null"
      @scroll="hover = null"
      @focusin="hover = Number(($event.target as HTMLElement).closest('.fpk__tile')?.dataset.i)"
      @focusout="hover = null">
      <div
        v-for="(m, i) in items"
        :key="`${i}:${m.url}`"
        class="fpk__tile"
        :data-i="i"
        :class="{ 'is-on': pos(i) >= 0 }"
        role="checkbox"
        :aria-checked="pos(i) >= 0"
        :aria-label="`第 ${i + 1} 张：${m.name}${pos(i) >= 0 ? `，排在第 ${pos(i) + 1}` : '，没留'}`"
        tabindex="0"
        @click="toggle(i)"
        @keydown.enter.prevent="toggle(i)"
        @keydown.space.prevent="toggle(i)">
        <PickImg :media="m" />
        <span class="fpk__no">{{ i + 1 }}</span>
        <span v-if="pos(i) >= 0" class="fpk__ord">{{ pos(i) + 1 }}</span>
        <span v-else class="fpk__off" aria-hidden="true" />
        <template v-if="pos(i) >= 0">
          <span class="fpk__mv">
            <button class="fpk__mvBtn" type="button" :disabled="pos(i) === 0" title="往前挪一位" aria-label="往前挪一位" @click.stop="move(i, -1)">‹</button>
            <button
              class="fpk__mvBtn"
              type="button"
              :disabled="pos(i) === kept.length - 1"
              title="往后挪一位"
              aria-label="往后挪一位"
              @click.stop="move(i, 1)">›</button>
          </span>
        </template>
      </div>
    </div>
    <p v-else class="fpk__empty">上一步还没有文件：接好上游并运行后，这里才能挑</p>
    <p v-if="items.length" class="fpk__hint">点一下切换留不留（没留的变灰）；留着的用 ‹ › 挪顺序，新留的排最后；鼠标停上去放大看</p>

    <!-- 鼠标停在哪一格，旁边就放大看哪一格：格子小，不放大看不清内容 -->
    <Teleport to="body">
      <div v-if="zoomSrc" class="fpkZoom" :style="{ left: `${zoomAt.x}px`, top: `${zoomAt.y}px` }" aria-hidden="true">
        <img :src="zoomSrc" alt="" draggable="false" />
        <span>{{ zoomText }}</span>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useNodeFiles, type NodeMediaValue } from "@toonflow/nodes-scaffold/runtime";
import { normalizeOrder, validOrder } from "./pick";
import type { Order } from "./pick";
import PickImg from "./PickImg.vue";

// 文件挑选（工具里 type = files 的参数）：从上一步的文件里挑出要留的、排好顺序。值 = 留下的序号列表；没设置 = 全部按原顺序
const props = defineProps<{ modelValue?: Order; items: NodeMediaValue[]; cols?: number; label?: string; hint?: string }>(); // cols = 照上一步精灵图的列数排格子（编号就和格子一一对应）；不给 = 有多宽排多少
const emit = defineEmits<{ "update:modelValue": [value: number[] | null] }>();

const kept = computed(() => validOrder(props.modelValue, props.items.length)); // 留下的序号，按排好的顺序
const all = computed(() => Array.from({ length: props.items.length }, (_, i) => i));
const pos = (i: number) => kept.value.indexOf(i); // 第 i 个文件排在第几位；没留 = -1

// ---- 悬停放大 ----
const hover = ref<number | null>(null);
const gridEl = ref<HTMLDivElement>();
const zoomAt = ref({ x: 0, y: 0 });
const ZOOM = 236; // 放大框的边长（和 .fpkZoom 的宽高一致）
function track(e: PointerEvent) {
  const tile = document.elementFromPoint(e.clientX, e.clientY)?.closest(".fpk__tile");
  if (!tile || !gridEl.value) {
    hover.value = null; // 鼠标挪到格子之间的缝里、或者格子被别的东西盖住了
    return;
  }
  hover.value = Number(tile.dataset.i);
  // 放大框停在格子区的旁边、高度跟着鼠标走：不挡着正在比的这些格子；右边放不下就放到左边
  const g = gridEl.value.getBoundingClientRect();
  zoomAt.value = {
    x: g.right + 12 + ZOOM > window.innerWidth ? Math.max(4, g.left - 12 - ZOOM) : g.right + 12,
    y: Math.max(4, Math.min(e.clientY - ZOOM / 2, window.innerHeight - ZOOM - 30)),
  };
}
const hovered = computed(() => (hover.value === null ? undefined : props.items[hover.value]));
const zoomSrc = useNodeFiles().useFileUrl(() => hovered.value, () => {});
const zoomText = computed(() => {
  const i = hover.value;
  if (i === null) return "";
  const p = pos(i);
  return `第 ${i + 1} 张${props.items[i].name ? ` · ${props.items[i].name}` : ""}${p >= 0 ? ` · 留下，排第 ${p + 1}` : " · 没留"}`;
});

function set(order: Order) {
  const next = order ? validOrder(order, props.items.length) : null;
  emit("update:modelValue", next ? normalizeOrder(next, props.items.length) : null);
}
function toggle(i: number) {
  const p = pos(i);
  set(p >= 0 ? kept.value.filter(x => x !== i) : [...kept.value, i]);
}
function move(i: number, step: number) {
  const p = pos(i), j = p + step;
  if (p < 0 || j < 0 || j >= kept.value.length) return;
  const next = [...kept.value];
  [next[p], next[j]] = [next[j], next[p]];
  set(next);
}
</script>

<style scoped>
.fpk {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
}
.fpk__head,
.fpk__bar {
  display: flex;
  align-items: center;
  gap: 4px;
}
.fpk__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-regular);
}
.fpk__count {
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}
.fpk__count.is-warn {
  color: var(--el-color-warning);
}
.fpk__btn {
  flex: 1;
  height: 22px;
  padding: 0;
  border: 1px solid var(--el-border-color-light);
  border-radius: 999px;
  background: none;
  color: var(--el-text-color-regular);
  font: inherit;
  cursor: pointer;
}
.fpk__btn:hover {
  border-color: var(--el-text-color-secondary);
  color: var(--el-text-color-primary);
}
.fpk__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(60px, 1fr));
  gap: 5px;
  max-height: 232px;
  overflow: auto;
}
.fpk__tile {
  position: relative;
  aspect-ratio: 1;
  overflow: hidden;
  border: 2px solid var(--el-border-color);
  border-radius: 6px;
  cursor: pointer;
  background:
    linear-gradient(45deg, var(--el-fill-color) 25%, transparent 25%, transparent 75%, var(--el-fill-color) 75%),
    linear-gradient(45deg, var(--el-fill-color) 25%, transparent 25%, transparent 75%, var(--el-fill-color) 75%);
  background-position: 0 0, 5px 5px;
  background-size: 10px 10px;
}
/* 没留的：图片照样看得清，只是变灰、蒙一层（不整格变淡——那样内容就看不出是什么了） */
.fpk__tile:not(.is-on) :deep(img) {
  filter: grayscale(1);
}
.fpk__off {
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--el-mask-color) 42%, transparent);
  pointer-events: none;
}
.fpk__tile.is-on {
  border-color: var(--el-color-primary);
}
.fpk__tile:hover {
  border-color: var(--el-color-primary-light-3);
}
.fpkZoom {
  position: fixed;
  z-index: 1800; /* 压住画布，留在下拉菜单（2000 起）下面 */
  width: 236px;
  padding: 6px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
  background: var(--el-bg-color-overlay);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 18px;
  pointer-events: none; /* 不挡鼠标：放大框跟着鼠标走，挡住的话会一直悬停在它上面 */
}
.fpkZoom img {
  display: block;
  width: 222px;
  height: 222px;
  object-fit: contain;
  border-radius: 6px;
  background:
    linear-gradient(45deg, var(--el-fill-color) 25%, transparent 25%, transparent 75%, var(--el-fill-color) 75%),
    linear-gradient(45deg, var(--el-fill-color) 25%, transparent 25%, transparent 75%, var(--el-fill-color) 75%);
  background-position: 0 0, 5px 5px;
  background-size: 10px 10px;
}
.fpkZoom span {
  display: block;
  padding-top: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fpk__tile:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}
.fpk__no,
.fpk__ord {
  position: absolute;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 15px;
  pointer-events: none;
}
.fpk__no {
  left: 2px;
  bottom: 2px;
  background: var(--el-mask-color);
  color: var(--el-text-color-regular);
}
.fpk__ord {
  left: 2px;
  top: 2px;
  background: var(--el-color-primary);
  color: var(--el-color-white);
  font-weight: 700;
}
.fpk__mv {
  position: absolute;
  right: 2px;
  bottom: 2px;
  display: flex;
  gap: 1px;
  opacity: 0;
  pointer-events: none; /* 没显示出来时不挡着格子：点格子中间 = 切换留不留 */
}
.fpk__tile:hover .fpk__mv,
.fpk__tile:focus-within .fpk__mv {
  opacity: 1;
  pointer-events: auto;
}
.fpk__mvBtn {
  display: grid;
  place-items: center;
  width: 15px;
  height: 15px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: var(--el-mask-color);
  color: var(--el-text-color-primary);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.fpk__mvBtn:disabled {
  opacity: 0.35;
  cursor: default;
}
.fpk__empty,
.fpk__hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 16px;
}
</style>
