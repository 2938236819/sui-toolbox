<template>
  <img v-if="src" :src="src" alt="" draggable="false" />
  <span v-else class="pickImg__ph" />
</template>

<script setup lang="ts">
import { useNodeFiles, type NodeMediaValue } from "@toonflow/nodes-scaffold/runtime";

// 挑选格子里的缩略图：图片地址是工作区相对路径，要用宿主的 useFileUrl 换成能显示的地址
const props = defineProps<{ media: NodeMediaValue }>();
const { useFileUrl } = useNodeFiles();
const src = useFileUrl(() => props.media, () => {});
</script>

<style scoped>
.pickImg img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}
</style>
