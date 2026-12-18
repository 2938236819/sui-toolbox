/** 导出演示：把当前播放的这一段画成 PNG 序列，交给 toonflow 自带的视频引擎合成 GIF / WebP / MP4。 */
import { mk, view } from "./engine";
import type { Built, PreviewState } from "./engine";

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

const MIME = { gif: "image/gif", webp: "image/webp", mp4: "video/mp4" } as const;
const errCode = (error: unknown) =>
  (error as { response?: { data?: { data?: { code?: string } } } })?.response?.data?.data?.code;

/**
 * 导出的就是画面上正在播的这一段（范围、去底色、底边对齐、帧率都跟着当前设置）。
 * GIF、WebP 会一直循环；WebP 在棋盘底下导出成透明底；MP4 不会循环，所以连播 3 遍。
 */
export async function exportDemo(b: Built, s: PreviewState, deps: ExportDeps, signal?: AbortSignal) {
  const format = s.exportFormat, frames = b.frames, n = frames.length;
  const stamp = Date.now();
  const dir = `${deps.dir}/demo_${stamp}_frames`;
  const out = `${deps.dir}/demo_${stamp}.${format}`;
  const size = b.unit * s.exportScale;
  // 导出用的底色：WebP 在棋盘底下保留透明；其余格式不支持半透明，棋盘底换成深灰实色
  const solid = s.bg === "white" ? "#f4f4f4" : s.bg === "black" ? "#000000" : format === "webp" ? "" : "#2a2a2e";

  await deps.files.mkdir(deps.dir).catch((error: unknown) => {
    if (errCode(error) !== "EEXIST") throw error;
  });
  await deps.files.mkdir(dir);
  try {
    for (let i = 0; i < n; i++) {
      signal?.throwIfAborted();
      const img = view(frames[i], s, b);
      const canvas = mk(size, size);
      const ctx = canvas.getContext("2d")!;
      if (solid) {
        ctx.fillStyle = solid;
        ctx.fillRect(0, 0, size, size);
      }
      ctx.imageSmoothingEnabled = false; // 像素风：放大不糊
      const w = img.width * s.exportScale, h = img.height * s.exportScale;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h); // 和画面上一样：每帧摆在大格子的正中
      const png = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("画面存不成 PNG"))), "image/png"));
      await deps.files.write(`${dir}/frame_${String(i + 1).padStart(3, "0")}.png`, png);
      deps.onProgress?.(i + 1, n + 1);
    }

    const ffmpeg = await deps.ffmpeg(signal);
    const cmd = ffmpeg(`${dir}/frame_%03d.png`).inputFPS(deps.fps);
    if (format === "gif") {
      // 先给整段算一张统一的调色板，各帧共用，播放时颜色不闪
      cmd.complexFilter("[0:v]split[s0][s1];[s0]palettegen=stats_mode=full[p];[s1][p]paletteuse=dither=sierra2_4a")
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
    deps.onProgress?.(n + 1, n + 1);
    return { path: out, mime: MIME[format], frames: n };
  } finally {
    await deps.files.remove(dir, true).catch(() => {}); // 中间帧用完就删，只留演示文件
  }
}
