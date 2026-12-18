/** 导出：把当前播放的这一段画成透明底的 PNG 帧，再按所选格式交货。做游戏素材用「精灵图 PNG」「PNG 序列」；只是看效果用 GIF / WebP / MP4。 */
import { mk, view } from "./engine";
import type { Built, ExportFormat, PreviewState } from "./engine";
import { zip } from "./zip";

type Files = {
  mkdir(path: string): Promise<void>;
  write(path: string, content: string | Blob | ArrayBuffer): Promise<void>;
  remove(path: string, recursive?: boolean): Promise<void>;
};
type Command = {
  inputFPS(fps: number): Command;
  videoCodec(codec: string): Command;
  videoFilter(filter: string): Command;
  complexFilter(filter: string): Command;
  outputOptions(...options: string[]): Command;
  on(event: string, listener: (...args: unknown[]) => void): Command;
  save(path: string): void;
};
export type ExportDeps = {
  dir: string; // 节点自己的文件夹（assets/<节点ID>）
  fps: number;
  files: Files; // 宿主的工作区文件接口
  ffmpeg: (signal?: AbortSignal) => Promise<(input: string) => Command>; // 宿主的视频引擎
  onProgress?: (done: number, total: number) => void;
};

const MIME = { sheet: "image/png", png: "application/zip", gif: "image/gif", webp: "image/webp", mp4: "video/mp4" } as const;
const EXT = { sheet: "png", png: "zip", gif: "gif", webp: "webp", mp4: "mp4" } as const;
const SHEET_MAX_WIDTH = 4096; // 精灵图一行最宽多少像素，再宽就折成多行（网页引擎的贴图常见上限）
const errCode = (error: unknown) =>
  (error as { response?: { data?: { data?: { code?: string } } } })?.response?.data?.data?.code;

/** 导出的文件叫什么后缀（png = 打包成 zip） */
export const extOf = (format: ExportFormat) => EXT[format];

const toPng = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) =>
  canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("画面存不成 PNG"))), "image/png"));

/**
 * 导出的就是画面上正在播的这一段（范围、去底色、底边对齐、帧率都跟着当前设置），底色也跟着画面的背景：
 * 棋盘底 = 透明（MP4 不支持透明，只能换成深灰实色）；白底 / 黑底照原样铺。
 * - 精灵图 PNG：所有帧排在一张透明图里，每帧占同样大的格子；做游戏素材用
 * - PNG 序列：每帧一张透明 PNG，打包成一个 zip；做游戏素材用
 * - GIF、WebP 动图会一直循环；MP4 不会循环，所以连播 3 遍
 */
export async function exportDemo(b: Built, s: PreviewState, deps: ExportDeps, signal?: AbortSignal) {
  const format = s.exportFormat, frames = b.frames, n = frames.length;
  const stamp = Date.now();
  const dir = `${deps.dir}/demo_${stamp}_frames`;
  const out = `${deps.dir}/demo_${stamp}.${EXT[format]}`;
  const size = b.unit * s.exportScale;
  const solid = s.bg === "white" ? "#f4f4f4" : s.bg === "black" ? "#000000" : format === "mp4" ? "#2a2a2e" : "";
  // 把第 i 帧画到 (x, y) 处，占 size × size 的一格：像素风放大不糊；内容摆在格子的正中，和画面上一样
  const draw = (ctx: CanvasRenderingContext2D, i: number, x = 0, y = 0) => {
    if (solid) {
      ctx.fillStyle = solid;
      ctx.fillRect(x, y, size, size);
    }
    ctx.imageSmoothingEnabled = false;
    const img = view(frames[i], s, b), w = img.width * s.exportScale, h = img.height * s.exportScale;
    ctx.drawImage(img, x + (size - w) / 2, y + (size - h) / 2, w, h);
  };
  const name = (i: number) => `frame_${String(i + 1).padStart(3, "0")}.png`;

  await deps.files.mkdir(deps.dir).catch((error: unknown) => {
    if (errCode(error) !== "EEXIST") throw error;
  });
  try {
    if (format === "sheet") {
      const cols = Math.max(1, Math.min(n, Math.floor(SHEET_MAX_WIDTH / size))), rows = Math.ceil(n / cols);
      const sheet = mk(cols * size, rows * size), ctx = sheet.getContext("2d")!;
      for (let i = 0; i < n; i++) {
        signal?.throwIfAborted();
        draw(ctx, i, (i % cols) * size, Math.floor(i / cols) * size);
      }
      await deps.files.write(out, await toPng(sheet));
    } else {
      await deps.files.mkdir(dir);
      const pngs: Blob[] = [];
      for (let i = 0; i < n; i++) {
        signal?.throwIfAborted();
        const canvas = mk(size, size);
        draw(canvas.getContext("2d")!, i);
        pngs.push(await toPng(canvas));
        deps.onProgress?.(i + 1, n + 1);
      }
      if (format === "png") {
        const bytes: Uint8Array[] = []; // zip 里只存不压缩
        for (const png of pngs) bytes.push(new Uint8Array(await png.arrayBuffer()));
        await deps.files.write(out, new Blob([zip(pngs.map((_, i) => ({ name: name(i), data: bytes[i] })))], { type: MIME.png }));
      } else {
        // 动图 / 视频要交给视频引擎，所以把帧先落盘
        for (let i = 0; i < n; i++) await deps.files.write(`${dir}/${name(i)}`, pngs[i]);
        const ffmpeg = await deps.ffmpeg(signal);
        const cmd = ffmpeg(`${dir}/frame_%03d.png`).inputFPS(deps.fps);
        if (format === "gif") {
          // 先给整段算一张统一的调色板，各帧共用，播放时颜色不闪；留一个色号给透明——GIF 只有全透 / 不透两档，透明度不到一半的像素算透明
          cmd.complexFilter("[0:v]split[s0][s1];[s0]palettegen=stats_mode=full:reserve_transparent=1[p];[s1][p]paletteuse=dither=sierra2_4a:alpha_threshold=128")
            .outputOptions("-loop", "0");
        } else if (format === "webp") {
          cmd.videoCodec("libwebp")
            .outputOptions("-loop", "0", "-lossless", "0", "-q:v", "90", "-pix_fmt", "yuva420p", "-compression_level", "5");
        } else {
          // MP4：连播 3 遍；宽高补成双数（H.264 的要求）
          cmd.videoFilter(`loop=loop=2:size=${n},fps=${deps.fps},scale=trunc(iw/2)*2:trunc(ih/2)*2`)
            .videoCodec("libx264")
            .outputOptions("-pix_fmt", "yuv420p", "-crf", "16", "-movflags", "+faststart");
        }
        await new Promise<void>((resolve, reject) =>
          cmd.on("end", () => resolve())
            .on("error", (error: Error) => reject(error instanceof Error ? error : new Error(String(error))))
            .save(out));
      }
    }
    deps.onProgress?.(n + 1, n + 1);
    return { path: out, mime: MIME[format], frames: n };
  } finally {
    await deps.files.remove(dir, true).catch(() => {}); // 中间帧用完就删，只留导出的文件
  }
}
