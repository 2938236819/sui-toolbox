<template>
  <canvas ref="el" class="suiThumb" :class="{ 'is-on': on }" :title="`第 ${i + 1} 帧`" @click="$emit('click')" />
</template>

<script setup lang="ts">
import { inject, onMounted, ref, watch } from "vue";
import type { Ctx } from "./engine";

// 时间轴上的一格缩略图：试看开关变了会跟着重画
const props = defineProps<{ i: number; on: boolean }>();
defineEmits<{ click: [] }>();
const ctx = inject<Ctx>("suiPreview")!;
const el = ref<HTMLCanvasElement>();

function draw() {
  const img = ctx.frame(props.i);
  const c = el.value;
  if (!c || !img) return;
  if (c.width !== img.width || c.height !== img.height) {
    c.width = img.width;
    c.height = img.height;
  }
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0);
}
onMounted(draw);
watch(() => ctx.version.value, draw);
</script>

<style scoped>
.suiThumb {
  flex: none;
  width: 34px;
  height: 34px;
  border: 1px solid var(--el-border-color);
  border-radius: 5px;
  background: #141416;
  image-rendering: pixelated;
  cursor: pointer;
}
.suiThumb:hover {
  border-color: var(--el-border-color-light);
}
.suiThumb.is-on {
  border-color: var(--el-color-primary);
  box-shadow: 0 0 0 1px var(--el-color-primary);
}
</style>
