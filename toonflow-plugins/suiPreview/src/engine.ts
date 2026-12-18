/** 「精灵预览」节点的画面逻辑：切格、选范围、试看处理、播放时钟。画面上的处理都不生成文件（导出演示见 export.ts）。 */
import type { Ref } from "vue";
import type { NodeMediaValue, WorkspaceFiles } from "@toonflow/nodes-scaffold/runtime";

export type Loop = "loop" | "pingpong" | "once";
export type Zoom = "fit" | 1 | 2 | 4;
export type ExportFormat = "sheet" | "png" | "gif" | "webp" | "mp4"; // 精灵图 PNG / PNG 序列（zip）/ GIF 动图 / WebP 动图 / MP4 视频
export type Cell = [number, number]; // 精灵图上的第几行、第几列（从 0 数）
export type Direction = "lr" | "rl" | "tb" | "bt"; // 播放方向：左→右、右→左、上→下、下→上
export const DIRECTIONS: [Direction, string][] = [["lr", "左→右"], ["rl", "右→左"], ["tb", "上→下"], ["bt", "下→上"]];
export type Range = number | "all" | "custom" | `c${number}`; // 播放范围：全部 / 某一行（行号）/ 某一列（"c" + 列号）/ 自选一段
export type PreviewState = {
  cols: number; rows: number;
  range: Range; from: Cell; to: Cell; direction: Direction; // 播放范围（自选一段 = 起点格 → 终点格）和播放方向
  whole: boolean; // 只接了一张图时：整张当成一帧看（普通照片），不按网格切
  fps: number; loop: Loop;
  bg: "checker" | "white" | "black"; zoom: Zoom; key: boolean; align: boolean; grid: boolean;
  exportFormat: ExportFormat; exportScale: 1 | 2 | 4;
};
export const DEFAULTS: PreviewState = {
  cols: 8, rows: 3, range: "all", from: [0, 0], to: [0, 0], direction: "lr", whole: false, fps: 8, loop: "loop",
  bg: "checker", zoom: "fit", key: true, align: false, grid: false, exportFormat: "sheet", exportScale: 2,
};
export const FPS = [3, 6, 8, 10, 12, 15, 20, 24, 30];

type Frame = { raw: HTMLCanvasElement; r: number; c: number; cache: Record<string, HTMLCanvasElement> };
export type Source = { kind: "sheet"; img: HTMLCanvasElement } | { kind: "frames"; imgs: HTMLCanvasElement[] };
export type Built = {
  frames: Frame[]; unit: number; sheet: HTMLCanvasElement | null;
  rowsInfo: number[]; colsInfo: number[]; hasBg: boolean; key: number[] | null;
  grid: { cols: number; rows: number } | null; // 精灵图几列几行（点选范围要用）；不是精灵图时为 null
};

/** 节点界面各部分共用的上下文（index.vue 提供，Stage / Thumb / Controls 取用） */
export interface Ctx {
  s: PreviewState;
  playing: Ref<boolean>;
  idx: Ref<number>;
  count: Ref<number>;
  rowsInfo: Ref<number[]>;
  colsInfo: Ref<number[]>;
  isSheet: Ref<boolean>;
  hasBg: Ref<boolean>;
  loading: Ref<boolean>;
  error: Ref<string>;
  version: Ref<number>;
  stages: Set<HTMLCanvasElement>;
  redraw: () => void;
  first: () => void;
  prev: () => void;
  next: () => void;
  toggle: () => void;
  jump: (n: number) => void;
  pick: () => void;
  paste: () => void; // 把剪贴板里的图片加进来
  frame: (i: number) => HTMLCanvasElement | null;
  localCount: Readonly<Ref<number>>;
  clearLocal: () => void;
  single: Readonly<Ref<boolean>>; // 来源正好是一张图（才有「整张一帧」可切）
  waitingUpstream: Readonly<Ref<string[]>>; // 接了上游、但还没输出的上游节点名
  sourceNote: Readonly<Ref<string>>; // 不是按网格切的时候，画面上这一串帧是哪来的，如「本机 3 张 · 3 帧」
  // 选范围
  waiting: Ref<boolean>; // 已经点了起点、正等终点
  gridRows: Readonly<Ref<number>>;
  gridCols: Readonly<Ref<number>>;
  cellAt: (stage: HTMLCanvasElement, x: number, y: number) => Cell | null; // 画面上的位置 → 第几行第几列
  moveHover: (cell: Cell | null) => void;
  pickCell: (cell: Cell) => void;
  startCustom: () => void;
  fromRow: number; fromCol: number; toRow: number; toCol: number; // 起点、终点的行列（从 1 数，给输入框用；改了会写回设置）
  // 导出演示
  exporting: Ref<boolean>;
  exportNote: Ref<string>;
  exportDemo: () => void;
}

export const mk = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

/** 把工作区里的图片（或外链图片）读成画布，后面的切格、取色都在这张画布上做 */
export async function loadCanvas(ws: WorkspaceFiles, media: NodeMediaValue): Promise<HTMLCanvasElement> {
  const blob = /^https?:/i.test(media.url)
    ? await (await fetch(media.url)).blob()
    : new Blob([await ws.read(media.url)], { type: media.mimeType });
  try {
    const bitmap = await createImageBitmap(blob);
    const c = mk(bitmap.width, bitmap.height);
    c.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    return c;
  } catch {
    // 个别格式 createImageBitmap 不认：退回 <img>
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((ok, no) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = () => no(new Error("这张图读不出来"));
        i.src = url;
      });
      const c = mk(img.naturalWidth, img.naturalHeight);
      c.getContext("2d")!.drawImage(img, 0, 0);
      return c;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

const dist = (d: Uint8ClampedArray, i: number, k: number[]) =>
  Math.hypot(d[i] - k[0], d[i + 1] - k[1], d[i + 2] - k[2]);

/** 四角颜色：四个角一样才算纯色底，返回这个颜色；否则 null（不去底色） */
function cornerKey(img: HTMLCanvasElement): number[] | null {
  const ctx = img.getContext("2d", { willReadFrequently: true })!;
  const w = img.width, h = img.height;
  const p = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data];
  const corners = [p(0, 0), p(w - 1, 0), p(0, h - 1), p(w - 1, h - 1)];
  const same = corners.every(c => Math.hypot(c[0] - corners[0][0], c[1] - corners[0][1], c[2] - corners[0][2]) < 24);
  return same ? corners[0] : null;
}

const isBg = (d: Uint8ClampedArray, i: number, key: number[] | null) =>
  d[i + 3] < 24 || (!!key && key[3] > 0 && dist(d, i, key) < 90);

/** 去底色：接近底色的变透明，边缘留一点过渡 */
function chroma(cv: HTMLCanvasElement, key: number[]): HTMLCanvasElement {
  const img = cv.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, cv.width, cv.height);
  const d = img.data;
  const spill = [0, 1, 2].filter(c => key[c] > 128), keep = [0, 1, 2].filter(c => key[c] <= 128);
  for (let i = 0; i < d.length; i += 4) {
    const t = (dist(d, i, key) - 70) / 50;
    if (t <= 0) d[i + 3] = 0;
    else if (t < 1) {
      d[i + 3] *= t;
      // 半透明的边缘像素会带着一圈底色：把底色里偏高的通道压到和其它通道一样高（白底、黑底没有这种通道，不用管）
      if (spill.length && spill.length < 3) {
        const m = Math.max(...keep.map(c => d[i + c]));
        for (const c of spill) d[i + c] = Math.min(d[i + c], m);
      }
    }
  }
  const out = mk(cv.width, cv.height);
  out.getContext("2d")!.putImageData(img, 0, 0);
  return out;
}

/** 底边对齐：按不透明范围，把内容摆到格子底部正中 */
function alignBottom(cv: HTMLCanvasElement): HTMLCanvasElement {
  const w = cv.width, h = cv.height;
  const d = cv.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 24) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
  }
  if (x1 < 0) return cv;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, out = mk(w, h);
  out.getContext("2d")!.drawImage(cv, x0, y0, bw, bh, (w - bw) / 2, h - 3 - bh, bw, bh);
  return out;
}

/** 精灵图 → 一格一格的帧（空白格自动跳过）；或者一组现成的帧原样排好 */
export function buildFrames(source: Source, s: PreviewState): Built {
  if (source.kind === "frames") {
    return {
      frames: source.imgs.map((raw, n) => ({ raw, r: 0, c: n, cache: {} })),
      unit: Math.max(1, ...source.imgs.map(i => Math.max(i.width, i.height))),
      sheet: null, rowsInfo: [], colsInfo: [], hasBg: false, key: null, grid: null,
    };
  }
  const img = source.img;
  const cols = Math.max(1, Math.round(s.cols) || 1), rows = Math.max(1, Math.round(s.rows) || 1);
  const cw = Math.max(1, Math.floor(img.width / cols)), ch = Math.max(1, Math.floor(img.height / rows));
  const key = cornerKey(img);
  const all: Frame[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = mk(cw, ch);
      cell.getContext("2d", { willReadFrequently: true })!.drawImage(img, c * cw, r * ch, cw, ch, 0, 0, cw, ch);
      const d = cell.getContext("2d")!.getImageData(0, 0, cw, ch).data;
      let n = 0;
      for (let i = 0; i < d.length && n < 12; i += 4) if (!isBg(d, i, key)) n++;
      if (n >= 12) all.push({ raw: cell, r, c, cache: {} });
    }
  }
  const rowsInfo = Array.from({ length: rows }, (_, r) => all.filter(f => f.r === r).length);
  const colsInfo = Array.from({ length: cols }, (_, c) => all.filter(f => f.c === c).length);
  return {
    frames: sortFrames(all.filter(f => inRange(s, f.r, f.c, cols)), s.direction),
    unit: Math.max(cw, ch), sheet: img, rowsInfo, colsInfo, hasBg: !!key && key[3] > 0, key,
    grid: { cols, rows },
  };
}

/** 这一格在不在播放范围里：全部 / 某一行 / 某一列 / 自选一段（起点格 → 终点格） */
export function inRange(s: PreviewState, r: number, c: number, cols: number): boolean {
  if (s.range === "custom") return cellPath(s.from, s.to, cols)(r, c);
  if (s.range === "all") return true;
  if (typeof s.range === "string" && s.range.startsWith("c")) return c === Number(s.range.slice(1)); // "c2" = 第 3 列
  return r === +s.range;
}

/**
 * 按播放方向排这些帧（原地排）。精灵图常常一行是一个动作、或者一列是一个动作：
 * 左→右 / 右→左 = 一行一行地走（从上往下换行），行内按箭头；
 * 上→下 / 下→上 = 一列一列地走（从左往右换列），列内按箭头。
 */
export function sortFrames(frames: Frame[], direction: Direction): Frame[] {
  const key = (f: Frame): [number, number] =>
    direction === "lr" ? [f.r, f.c] : direction === "rl" ? [f.r, -f.c] : direction === "tb" ? [f.c, f.r] : [f.c, -f.r];
  return frames.sort((a, b) => {
    const ka = key(a), kb = key(b);
    return ka[0] - kb[0] || ka[1] - kb[1];
  });
}

/**
 * 从起点格到终点格包含哪些格：在同一行就沿这一行，在同一列就沿这一列，
 * 否则按从左到右、从上到下的顺序，取两个格子中间的这些。
 */
export function cellPath(from: Cell, to: Cell, cols: number): (r: number, c: number) => boolean {
  const [r1, c1] = from, [r2, c2] = to;
  if (r1 === r2) {
    const a = Math.min(c1, c2), b = Math.max(c1, c2);
    return (r, c) => r === r1 && c >= a && c <= b;
  }
  if (c1 === c2) {
    const a = Math.min(r1, r2), b = Math.max(r1, r2);
    return (r, c) => c === c1 && r >= a && r <= b;
  }
  const a = Math.min(r1 * cols + c1, r2 * cols + c2), b = Math.max(r1 * cols + c1, r2 * cols + c2);
  return (r, c) => {
    const i = r * cols + c;
    return i >= a && i <= b;
  };
}

/** 试看处理后的帧（按开关缓存） */
export function view(f: Frame, s: PreviewState, b: Built): HTMLCanvasElement {
  const name = (s.key && b.hasBg ? "K" : "") + (s.align ? "A" : "");
  if (!f.cache[name]) {
    let cv = f.raw;
    if (name.includes("K")) cv = chroma(cv, b.key!);
    if (name.includes("A")) cv = alignBottom(cv);
    f.cache[name] = cv;
  }
  return f.cache[name];
}

export function paintBg(ctx: CanvasRenderingContext2D, W: number, H: number, bg: PreviewState["bg"]) {
  ctx.fillStyle = bg === "white" ? "#f4f4f4" : bg === "black" ? "#000" : "#3b3b3f";
  ctx.fillRect(0, 0, W, H);
  if (bg === "checker") {
    ctx.fillStyle = "#313135";
    for (let y = 0, j = 0; y < H; y += 10, j++) {
      for (let x = j % 2 ? 10 : 0; x < W; x += 20) ctx.fillRect(x, y, 10, 10);
    }
  }
}

/** 切分线画面上，整张图摆在画面的什么位置、每格多大（点选格子要靠它把鼠标位置换算成第几行第几列） */
export function gridPlace(b: Built, W: number, H: number) {
  const img = b.sheet!, cols = b.grid!.cols, rows = b.grid!.rows;
  const sc = Math.min(W / img.width, H / img.height) * 0.96;
  return {
    sc, ox: (W - img.width * sc) / 2, oy: (H - img.height * sc) / 2,
    cw: (img.width / cols) * sc, ch: (img.height / rows) * sc,
  };
}

/** 正在点选范围时的临时状态：waiting = 已点起点、等终点；hover = 鼠标停在哪一格（等终点时范围跟着它预览） */
export type Picking = { waiting: boolean; hover: Cell | null };

/** 往一个画面上画当前帧（卡片里的小画面和全屏的大画面共用这一段） */
export function drawStage(st: HTMLCanvasElement, b: Built, s: PreviewState, i: number, picking?: Picking) {
  const W = st.clientWidth, H = st.clientHeight;
  if (!W || !H) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (st.width !== Math.round(W * dpr) || st.height !== Math.round(H * dpr)) {
    st.width = Math.round(W * dpr);
    st.height = Math.round(H * dpr);
  }
  const ctx = st.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintBg(ctx, W, H, s.bg);
  ctx.imageSmoothingEnabled = false;
  const f = b.frames[i];

  if (s.grid && b.sheet && b.grid) { // 切分线：整张图 + 格子线，高亮当前帧；自选了一段就把这一段铺上颜色
    const img = b.sheet, { sc, ox, oy, cw, ch } = gridPlace(b, W, H);
    const { cols, rows } = b.grid;
    ctx.drawImage(img, ox, oy, img.width * sc, img.height * sc);
    if (s.range === "custom") {
      // 等终点时，范围先按鼠标所在的格子预览
      const inSel = cellPath(s.from, picking?.waiting && picking.hover ? picking.hover : s.to, cols);
      ctx.fillStyle = "rgba(91,156,247,.26)";
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) if (inSel(r, c)) ctx.fillRect(ox + c * cw, oy + r * ch, cw, ch);
      }
      ctx.strokeStyle = "#5b9cf7"; // 画布不认 CSS 变量，颜色只能写死
      ctx.lineWidth = 2;
      const [fr, fc] = s.from;
      ctx.strokeRect(ox + fc * cw + 1, oy + fr * ch + 1, cw - 2, ch - 2); // 起点：实线框
      const [tr, tc] = s.to;
      if (tr !== fr || tc !== fc) {
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(ox + tc * cw + 1, oy + tr * ch + 1, cw - 2, ch - 2); // 终点：虚线框
        ctx.setLineDash([]);
      }
    }
    ctx.strokeStyle = "rgba(255,255,255,.6)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 1; c < cols; c++) { ctx.moveTo(ox + c * cw, oy); ctx.lineTo(ox + c * cw, oy + rows * ch); }
    for (let r = 1; r < rows; r++) { ctx.moveTo(ox, oy + r * ch); ctx.lineTo(ox + cols * cw, oy + r * ch); }
    ctx.stroke();
    if (f) { // 当前帧：白色框（蓝色留给范围）
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.strokeRect(ox + f.c * cw, oy + f.r * ch, cw, ch);
    }
    return;
  }
  if (!f) return;

  const u = b.unit;
  const sc = s.zoom === "fit" ? (Math.min(W, H) / u) * 0.92 : s.zoom;
  const ox = (W - u * sc) / 2, oy = (H - u * sc) / 2;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(sc, sc);
  if (s.align) { // 对齐后脚踩的那条线
    ctx.strokeStyle = "rgba(91,156,247,.75)";
    ctx.lineWidth = 1 / sc;
    ctx.setLineDash([3 / sc, 3 / sc]);
    ctx.beginPath();
    ctx.moveTo(-ox / sc, u - 2.5);
    ctx.lineTo(u + ox / sc, u - 2.5);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.drawImage(view(f, s, b), 0, 0);
  ctx.restore();
}

/** 播放时钟：按「每帧多久」累加推进，不按真实时间乱跳 */
export class Clock {
  i = 0;
  count = 0;
  fps = 8;
  loop: Loop = "loop";
  active = true;
  onTick: () => void = () => {};
  private playing = true;
  private acc = 0;
  private dir = 1;
  private raf = 0;
  private last = 0;
  get isPlaying() { return this.playing; }
  setPlaying(v: boolean) { this.playing = v; this.acc = 0; }
  start() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.step); } }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  private step = (t: number) => {
    this.raf = requestAnimationFrame(this.step);
    const dt = Math.min((t - this.last) / 1000, 0.1);
    this.last = t;
    if (!this.active || !this.playing || !this.count) return;
    this.acc += dt;
    const span = 1 / this.fps;
    let moved = false;
    while (this.acc >= span) { this.acc -= span; this.next(); moved = true; }
    if (moved) this.onTick();
  };
  next() {
    const n = this.count, last = n - 1;
    if (this.loop === "once") { if (this.i >= last) this.setPlaying(false); else this.i++; }
    else if (this.loop === "pingpong") {
      let j = this.i + this.dir;
      if (j > last || j < 0) { this.dir *= -1; j = this.i + this.dir; }
      this.i = j;
    } else this.i = (this.i + 1) % n;
  }
  prev() {
    const n = this.count;
    if (!n) return;
    this.i = this.loop === "pingpong" ? Math.max(0, this.i - 1) : (this.i - 1 + n) % n;
  }
}
