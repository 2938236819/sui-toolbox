<template>
  <div class="suiBar">
    <button class="suiIb" type="button" title="第一帧" aria-label="第一帧" @click="ctx.first()">
      <svg viewBox="0 0 12 12"><path d="M2 1.5h1.6v9H2zM10.4 1.6v8.8L4.4 6z" /></svg>
    </button>
    <button class="suiIb" type="button" title="上一帧" aria-label="上一帧" @click="ctx.prev()">
      <svg viewBox="0 0 12 12"><path d="M9 1.4v9.2L2.6 6z" /></svg>
    </button>
    <button
      class="suiIb suiIb--play"
      type="button"
      :title="ctx.playing.value ? '暂停' : '播放'"
      :aria-label="ctx.playing.value ? '暂停' : '播放'"
      @click="ctx.toggle()">
      <svg v-if="ctx.playing.value" viewBox="0 0 12 12"><path d="M2.4 1.5h2.6v9H2.4zM7 1.5h2.6v9H7z" /></svg>
      <svg v-else viewBox="0 0 12 12"><path d="M2.8 1.3v9.4L10.4 6z" /></svg>
    </button>
    <button class="suiIb" type="button" title="下一帧" aria-label="下一帧" @click="ctx.next()">
      <svg viewBox="0 0 12 12"><path d="M3 1.4v9.2L9.4 6z" /></svg>
    </button>
    <el-select v-model="ctx.s.fps" size="small" class="suiFps" title="每秒播几帧">
      <el-option v-for="v in FPS" :key="v" :label="`${v} 帧/秒`" :value="v" />
    </el-select>
    <span class="suiIdx">{{ ctx.count.value ? `${ctx.idx.value + 1} / ${ctx.count.value}` : "没有帧" }}</span>
  </div>

  <div v-if="ctx.count.value" class="suiStrip nowheel">
    <Thumb v-for="n in ctx.count.value" :key="n - 1" :i="n - 1" :on="n - 1 === ctx.idx.value" @click="ctx.jump(n - 1)" />
  </div>

  <!-- 全屏：各项设置排成一行；卡片里：紧凑排两行 -->
  <div v-if="full" class="suiSets">
    <button
      v-if="ctx.single.value"
      class="suiChip"
      :class="{ 'is-on': ctx.s.whole }"
      type="button"
      title="只接了一张图时：整张当成一帧原样看，不按网格切（看普通照片用这个）"
      @click="ctx.s.whole = !ctx.s.whole">整张一帧</button>
    <span v-if="ctx.isSheet.value" class="suiGroup">
      <span class="suiLb">网格</span>
      <el-input-number v-model="ctx.s.cols" class="suiNum" size="small" :min="1" :max="64" :controls="false" title="列数" />
      <span>×</span>
      <el-input-number v-model="ctx.s.rows" class="suiNum" size="small" :min="1" :max="64" :controls="false" title="行数" />
    </span>
    <span v-if="ctx.isSheet.value" class="suiGroup">
      <span class="suiLb">播放</span>
      <el-select v-model="ctx.s.range" class="suiMid" size="small" title="播放哪一段" @change="onRange">
        <el-option value="all" :label="`全部（${total} 帧）`" />
        <el-option v-for="(n, r) in ctx.rowsInfo.value" :key="r" :value="r" :label="`第 ${r + 1} 行（${n} 帧）`" />
        <el-option v-for="(n, c) in ctx.colsInfo.value" :key="`c${c}`" :value="`c${c}`" :label="`第 ${c + 1} 列（${n} 帧）`" />
        <el-option value="custom" :label="customLabel" />
      </el-select>
    </span>
    <span v-if="ctx.isSheet.value" class="suiGroup">
      <span class="suiLb">方向</span>
      <el-select v-model="ctx.s.direction" class="suiMid" size="small" title="选中的范围按哪个方向排着播：一行是一个动作选左→右；一列是一个动作选上→下">
        <el-option v-for="[v, l] in DIRECTIONS" :key="v" :label="l" :value="v" />
      </el-select>
    </span>
    <span v-else class="suiGroup">{{ ctx.sourceNote.value }}</span>
    <span class="suiGroup">
      <span class="suiLb">循环</span>
      <el-select v-model="ctx.s.loop" class="suiMid" size="small" title="循环方式">
        <el-option value="loop" label="循环" /><el-option value="pingpong" label="往返" /><el-option value="once" label="只播一次" />
      </el-select>
    </span>
    <span class="suiGroup">
      <span class="suiLb">背景</span>
      <el-select v-model="ctx.s.bg" class="suiMid" size="small" title="背景">
        <el-option value="checker" label="棋盘底" /><el-option value="white" label="白底" /><el-option value="black" label="黑底" />
      </el-select>
    </span>
    <span class="suiGroup">
      <span class="suiLb">缩放</span>
      <el-select v-model="ctx.s.zoom" class="suiMid" size="small" title="缩放">
        <el-option value="fit" label="适应" /><el-option :value="1" label="1 倍" /><el-option :value="2" label="2 倍" /><el-option :value="4" label="4 倍" />
      </el-select>
    </span>
    <span class="suiGroup">
      <span class="suiLb">导出</span>
      <el-select v-model="ctx.s.exportFormat" class="suiMid" size="small" title="导出格式。做游戏素材用前两个（透明底）：精灵图 PNG = 所有帧排在一张透明图里，每帧一格；PNG 序列 = 每帧一张透明 PNG，打包成 zip。只是看效果用后三个：GIF / WebP 动图（画面是棋盘底时也是透明的）；MP4 不支持透明，会带深灰底">
        <el-option value="sheet" label="精灵图 PNG" /><el-option value="png" label="PNG 序列" /><el-option value="gif" label="GIF" /><el-option value="webp" label="WebP" /><el-option value="mp4" label="MP4" />
      </el-select>
      <el-select v-model="ctx.s.exportScale" class="suiMid" size="small" title="导出尺寸：原大的几倍（像素风放大，不糊）">
        <el-option :value="1" label="原大" /><el-option :value="2" label="2 倍" /><el-option :value="4" label="4 倍" />
      </el-select>
      <button class="suiChip suiChip--act" type="button" :disabled="ctx.exporting.value" title="把现在播放的这一段导出（跟着现在的范围、去底色、底边对齐设置）" @click="ctx.exportDemo()">导出</button>
    </span>
  </div>
  <template v-if="!full">
    <div v-if="ctx.isSheet.value" class="suiRow">
      <label>列<el-input-number v-model="ctx.s.cols" class="suiNum" size="small" :min="1" :max="64" :controls="false" title="列数" /></label>
      <label>行<el-input-number v-model="ctx.s.rows" class="suiNum" size="small" :min="1" :max="64" :controls="false" title="行数" /></label>
      <el-select v-model="ctx.s.direction" class="suiGrow" size="small" title="选中的范围按哪个方向排着播：一行是一个动作选左→右；一列是一个动作选上→下">
        <el-option v-for="[v, l] in DIRECTIONS" :key="v" :label="l" :value="v" />
      </el-select>
    </div>
    <!-- 只接了一张图：按网格切（精灵图）/ 整张当成一帧（普通照片）之间切 -->
    <div v-if="ctx.single.value" class="suiRow">
      <button
        class="suiChip"
        :class="{ 'is-on': ctx.s.whole }"
        type="button"
        title="整张当成一帧原样看，不按网格切（看普通照片用这个）"
        @click="ctx.s.whole = !ctx.s.whole">整张一帧</button>
      <el-select v-if="ctx.isSheet.value" v-model="ctx.s.range" class="suiGrow" size="small" title="播放哪一段" @change="onRange">
        <el-option value="all" :label="`全部（${total} 帧）`" />
        <el-option v-for="(n, r) in ctx.rowsInfo.value" :key="r" :value="r" :label="`第 ${r + 1} 行（${n} 帧）`" />
        <el-option v-for="(n, c) in ctx.colsInfo.value" :key="`c${c}`" :value="`c${c}`" :label="`第 ${c + 1} 列（${n} 帧）`" />
        <el-option value="custom" :label="customLabel" />
      </el-select>
      <span v-else class="suiNote">{{ ctx.sourceNote.value }}</span>
    </div>
    <div v-else-if="ctx.count.value" class="suiRow suiNote">{{ ctx.sourceNote.value }}</div>
  </template>

  <!-- 自选一段：起点、终点各填第几行第几列；也可以在「切分线」画面上点两下 -->
  <div
    v-if="ctx.isSheet.value && ctx.s.range === 'custom'"
    class="suiPick"
    title="起点终点在同一行：沿这一行；在同一列：沿这一列；否则按从左到右、从上到下，取两个格子中间的这些。选中的范围按「方向」排着播。也可以打开「切分线」，在画面上点两下：先起点、后终点">
    <span class="suiLb">起点</span>
    <el-input-number v-model="ctx.fromRow" class="suiNum" size="small" :min="1" :max="ctx.gridRows.value" :controls="false" title="起点：第几行" />行
    <el-input-number v-model="ctx.fromCol" class="suiNum" size="small" :min="1" :max="ctx.gridCols.value" :controls="false" title="起点：第几列" />列
    <span class="suiLb">终点</span>
    <el-input-number v-model="ctx.toRow" class="suiNum" size="small" :min="1" :max="ctx.gridRows.value" :controls="false" title="终点：第几行" />行
    <el-input-number v-model="ctx.toCol" class="suiNum" size="small" :min="1" :max="ctx.gridCols.value" :controls="false" title="终点：第几列" />列
  </div>

  <template v-if="!full">
    <div class="suiRow">
      <el-select v-model="ctx.s.loop" class="suiGrow" size="small" title="循环方式">
        <el-option value="loop" label="循环" /><el-option value="pingpong" label="往返" /><el-option value="once" label="只播一次" />
      </el-select>
      <el-select v-model="ctx.s.bg" class="suiGrow" size="small" title="背景">
        <el-option value="checker" label="棋盘底" /><el-option value="white" label="白底" /><el-option value="black" label="黑底" />
      </el-select>
      <el-select v-model="ctx.s.zoom" class="suiGrow" size="small" title="缩放">
        <el-option value="fit" label="适应" /><el-option :value="1" label="1 倍" /><el-option :value="2" label="2 倍" /><el-option :value="4" label="4 倍" />
      </el-select>
    </div>
    <div v-if="ctx.count.value" class="suiRow">
      <button class="suiChip suiChip--act" type="button" :disabled="ctx.exporting.value" title="把现在播放的这一段导出（跟着现在的范围、去底色、底边对齐设置）" @click="ctx.exportDemo()">导出</button>
      <el-select v-model="ctx.s.exportFormat" class="suiGrow" size="small" title="导出格式。做游戏素材用前两个（透明底）：精灵图 PNG = 所有帧排在一张透明图里，每帧一格；PNG 序列 = 每帧一张透明 PNG，打包成 zip。只是看效果用后三个：GIF / WebP 动图（画面是棋盘底时也是透明的）；MP4 不支持透明，会带深灰底">
        <el-option value="sheet" label="精灵图 PNG" /><el-option value="png" label="PNG 序列" /><el-option value="gif" label="GIF" /><el-option value="webp" label="WebP" /><el-option value="mp4" label="MP4" />
      </el-select>
      <el-select v-model="ctx.s.exportScale" class="suiGrow" size="small" title="导出尺寸：原大的几倍（像素风放大，不糊）">
        <el-option :value="1" label="原大" /><el-option :value="2" label="2 倍" /><el-option :value="4" label="4 倍" />
      </el-select>
    </div>
  </template>

  <!-- 试看开关：只在画面上模拟，不生成文件 -->
  <div v-if="ctx.count.value" class="suiRow suiChips">
    <button
      v-if="ctx.isSheet.value && ctx.hasBg.value"
      class="suiChip"
      :class="{ 'is-on': ctx.s.key }"
      type="button"
      title="试看：把底色变透明（不生成文件）"
      @click="ctx.s.key = !ctx.s.key">去底色</button>
    <button
      class="suiChip"
      :class="{ 'is-on': ctx.s.align }"
      type="button"
      title="试看：每帧内容摆到格子底部正中（不生成文件）"
      @click="ctx.s.align = !ctx.s.align">底边对齐</button>
    <button
      v-if="ctx.isSheet.value"
      class="suiChip"
      :class="{ 'is-on': ctx.s.grid }"
      type="button"
      title="看整张图和切分位置对不对"
      @click="ctx.s.grid = !ctx.s.grid">切分线</button>
    <button
      v-if="ctx.localCount.value"
      class="suiChip is-on"
      type="button"
      title="移除本机选的图"
      @click="ctx.clearLocal()">本机 {{ ctx.localCount.value }} 张 ×</button>
  </div>
</template>

<script setup lang="ts">
import { computed, inject } from "vue";
import { ElInputNumber, ElOption, ElSelect } from "element-plus";
import { DIRECTIONS, FPS, type Ctx } from "./engine";
import Thumb from "./Thumb.vue";

// 操作区：卡片里（紧凑）和全屏里（设置排一行）共用这一份。
// 拖动、平移、滚轮缩放画布的拦截，以及按键不传给画布，都由节点最外层的 nodrag / nopan / nowheel 和事件拦截负责。
defineProps<{ full?: boolean }>();
const ctx = inject<Ctx>("suiPreview")!;
const total = computed(() => ctx.rowsInfo.value.reduce((a, b) => a + b, 0));
const customLabel = computed(() => (ctx.s.range === "custom" ? `自选一段（${ctx.count.value} 帧）` : "自选一段…"));
const onRange = (value: string | number) => {
  if (value === "custom") ctx.startCustom(); // 先框住现在在播的这些帧，再去改起点终点
};
</script>

<style scoped>
.suiBar,
.suiRow,
.suiSets,
.suiGroup {
  display: flex;
  align-items: center;
  gap: 6px;
}
.suiRow,
.suiSets {
  flex-wrap: wrap;
  color: var(--el-text-color-regular);
}
.suiRow label {
  display: flex;
  align-items: center;
  gap: 4px;
}
.suiLb {
  flex: none;
  color: var(--el-text-color-secondary);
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
.suiIb--play {
  background: var(--el-color-primary);
  color: #0b1220;
}
.suiIdx {
  margin-left: auto;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.suiStrip {
  display: flex;
  gap: 3px;
  overflow-x: auto;
  scrollbar-width: thin;
}
.suiNum {
  flex: none;
  width: 50px;
}
.suiNum :deep(.el-input__wrapper) {
  padding: 1px 4px;
}
.suiNum :deep(.el-input__inner) {
  padding: 0;
  text-align: center;
}
.suiFps {
  flex: none;
  width: 92px;
}
.suiMid {
  width: 150px;
}
.suiGrow {
  flex: 1;
  min-width: 0;
}
.suiChips {
  flex-wrap: nowrap;
  overflow: hidden;
}
.suiChip {
  flex: none;
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 999px;
  background: none;
  color: var(--el-text-color-regular);
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.suiChip:hover {
  border-color: var(--el-text-color-secondary);
}
.suiChip.is-on {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
.suiNote {
  color: var(--el-text-color-secondary);
}
.suiPick {
  display: grid;
  grid-template-columns: 28px 50px auto 50px auto;
  gap: 4px;
  align-items: center;
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.suiChip--act {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
  font-weight: 600;
}
.suiChip--act:hover:not(:disabled) {
  background: var(--el-color-primary-light-9);
}
.suiChip:disabled {
  opacity: 0.55;
  cursor: default;
}
</style>
