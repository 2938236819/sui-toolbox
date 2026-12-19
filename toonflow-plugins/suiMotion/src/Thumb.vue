<template>
  <div class="suiThumb" :class="{ 'suiThumb--fill': fill }" :title="name || media.url">
    <img v-if="src" :src="src" alt="" draggable="false" />
    <span v-else class="suiThumb__ph" />
    <button
      v-if="removable"
      class="suiThumb__x nodrag nopan"
      type="button"
      title="移除"
      aria-label="移除"
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @click.stop="$emit('remove')">
      <IconX :size="10" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { IconX } from "@tabler/icons-vue";
import { useNodeFiles, type NodeMediaValue } from "@toonflow/nodes-scaffold/runtime";

// 一张结果的缩略图：图片地址是工作区相对路径，要用宿主的 useFileUrl 换成能显示的地址
const props = defineProps<{ media: NodeMediaValue; name?: string; removable?: boolean; fill?: boolean }>(); // fill = 撑满外面的格子（按精灵图列数排的时候用）
defineEmits<{ remove: [] }>();
const { useFileUrl } = useNodeFiles();
const src = useFileUrl(() => props.media, () => {});
</script>

<style scoped>
.suiThumb {
  position: relative;
  width: 36px;
  height: 36px;
  flex: none;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background:
    linear-gradient(45deg, var(--el-fill-color) 25%, transparent 25%, transparent 75%, var(--el-fill-color) 75%),
    linear-gradient(45deg, var(--el-fill-color) 25%, transparent 25%, transparent 75%, var(--el-fill-color) 75%);
  background-position: 0 0, 5px 5px;
  background-size: 10px 10px;
}
.suiThumb--fill {
  width: 100%;
  height: auto;
  aspect-ratio: 1;
}
.suiThumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}
.suiThumb__x {
  position: absolute;
  top: 0;
  right: 0;
  display: flex;
  padding: 1px;
  border: 0;
  border-radius: 0 0 0 6px;
  background: var(--el-mask-color);
  color: var(--el-text-color-primary);
  cursor: pointer;
  opacity: 0;
}
.suiThumb:hover .suiThumb__x {
  opacity: 1;
}
</style>
