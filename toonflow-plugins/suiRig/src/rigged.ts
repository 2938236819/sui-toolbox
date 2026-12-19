// 用真实零件图画角色：每张零件图跟着自己那根骨头转。
// 零件图的要求：透明底、竖着画、朝右（手臂和腿伸直、头在上）。读进来时自动裁掉透明边，画的时候按骨头长度自动缩放，
// 所以 AI 生成的零件图不用管分辨率和留白。手臂、腿各是一张整图，画的时候在肘、膝处切成上下两段，关节照常能弯。
// 一套九个零件（九宫格拆件图的顺序）：头、后发、头饰、身体、手臂、腿、裙摆、腰带、武器，哪一张都可以没有。
// 每个零件画多大见 partSize；长短不合适，在「骨骼绑定」里用「大小」滑杆调。
import { pose, joints, drawBones } from "./rig-engine.ts"; // 写全 .ts 后缀：自检脚本用 node 直接读得进来

type Motion = { base: string; params: Record<string, number> };
type Pt = { x: number; y: number; z?: number };
export type Slot = "head" | "backhair" | "hair" | "body" | "arm" | "leg" | "hem" | "belt" | "weapon";
export type RigPart = { url: string; scale?: number; shift?: number };
export type Rig = { views: Record<string, Partial<Record<Slot, RigPart>>> }; // 每个朝向一套零件（只填有的朝向）
export type Img = { bmp: ImageBitmap; w: number; h: number; bx: number; by: number; ow: number; oh: number; k: number };
// w、h = 缩小后的大小；bx、by = 裁掉透明边后，内容在原图里的左上角；ow、oh = 内容在原图里的大小；k = 缩小比例

// 零件位。顺序 = 九宫格拆件图里从左到右、从上到下的顺序，也是「角色拆件」默认认零件的顺序（suiParts 里手抄了一份，要一致）
export const SLOTS: [Slot, string][] = [["head", "头"], ["backhair", "后发"], ["hair", "头饰"], ["body", "身体"], ["arm", "手臂"], ["leg", "腿"], ["hem", "裙摆"], ["belt", "腰带"], ["weapon", "武器"]];
export const VIEW_NAMES = ["右", "右下", "下", "右上", "上"]; // 要画的朝向；左边的三个由右边翻转得到
const VIEW_DIR: Record<string, number> = { 右: 0, 右下: 45, 下: 90, 右上: 315, 上: 270 };
export const dirOfView = (view: string) => VIEW_DIR[view] ?? 0;

// 朝向角度 → 用哪个朝向的零件图、要不要左右翻转
export function viewFor(dir: number): { view: string; flip: boolean } {
  const m: Record<number, [string, boolean]> = { 0: ["右", false], 45: ["右下", false], 90: ["下", false], 135: ["右下", true], 180: ["右", true], 225: ["右上", true], 270: ["上", false], 315: ["右上", false] };
  const [view, flip] = m[dir] ?? m[0];
  return { view, flip };
}

const sub = (a: Pt, b: Pt): Pt => ({ x: b.x - a.x, y: b.y - a.y });
const unit = (a: Pt): Pt => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };
const dirOf = (a: Pt, b: Pt) => unit(sub(a, b));
const ang = (a: Pt) => Math.atan2(a.y, a.x);

type Stick = { sy?: number; sh?: number; bottom?: boolean; flip?: boolean; dark?: boolean; scale?: number; shift?: number };
// 把一张零件图（或它竖着的一段）贴到骨头上：
// at = 枢轴落在屏幕上的位置；r = 静止时这段骨头的方向；d = 现在的方向；fit = 整张图对应的长度（屏幕像素）
// 图是竖着画的：bottom = 枢轴在图片底边（头、身体、武器：图往上长）；否则枢轴在图片顶边（手臂、腿、下摆：图往下长）
export function stick(ctx: CanvasRenderingContext2D, im: Img, at: Pt, r: Pt, d: Pt, fit: number, o: Stick) {
  const sy = o.sy ?? 0, sh = o.sh ?? im.h, s = (fit / im.h) * (o.scale ?? 1), k = o.shift ?? 0;
  ctx.save();
  if (o.dark) ctx.filter = "brightness(0.7) saturate(0.85)"; // 远的那半边压暗
  ctx.translate(at.x + r.x * k, at.y + r.y * k);
  ctx.rotate(ang(d) - ang(r)); // 骨头现在相对静止转了多少
  ctx.rotate(ang(r) - (o.bottom ? -Math.PI / 2 : Math.PI / 2)); // 静止时把图片的「上」或「下」对齐到骨头方向
  ctx.scale(o.flip ? -s : s, s);
  const py = o.bottom ? sy + sh : sy; // 枢轴在图里的纵坐标
  ctx.translate(-im.w / 2, -py);
  ctx.drawImage(im.bmp, 0, sy, im.w, sh, 0, sy, im.w, sh);
  ctx.restore();
}

// 每个零件整张图在画布上画多长（像素；按高度定，宽度跟着图的比例）。手臂、腿在 limb 里按骨头长度给，不经过这里。
// 导出 Godot 场景用的是同一个函数（godot.ts），所以 Godot 里的大小和预览一样。
// AI 拆件图里每个零件都会撑满自己的格子，图上的像素大小彼此不成比例，所以各按各的规矩定：
// 头、身体、武器按骨头长度；竖长的图 = 长的（长裙画到脚踝上方、长发垂到腰下、长飘带），横宽的图 = 短的（短裙摆、短发、小发饰）；
// 腰带的宽度接着身体的腰。
export function partSize(slot: Slot, im: Img): number {
  const tall = im.h > 1.5 * im.w;
  return { head: 13, body: 22, weapon: 22,
    backhair: tall ? 28 : 12, hair: tall ? 16 : 9, hem: im.h > im.w ? 33 : 7 }[slot];
}

// 画一帧。img = 按地址取已读进来的零件图。返回 false = 这个朝向没有零件图（或图还没读进来），调用方自己处理
// 叠的顺序（从后往前）：远侧的腿 → 身后的手臂 → 后发 → 近侧的腿 → 裙摆 → 身体 → 腰带 → 头 → 头饰 → 身前的手臂 → 武器
export function drawRigged(ctx: CanvasRenderingContext2D, motion: Motion, u: number, dir: number, rig: Rig, img: (url: string) => Img | undefined, opt: { bones?: boolean } = {}): boolean {
  const { view, flip } = viewFor(dir);
  const parts = rig.views[view];
  if (!parts || Object.values(parts).some((p) => !img(p.url))) return false;
  const ims = Object.fromEntries(Object.entries(parts).map(([s, p]) => [s, img((p as RigPart).url)])) as Partial<Record<Slot, Img>>;
  const J = joints(pose(motion, u), dir), R = joints(pose({ base: "idle", params: {} }, 0), dir); // R = 静止姿势
  const dark = (z = 0) => (z < -0.6 ? { dark: true } : {});
  const tune = (s: Slot): Stick => ({ ...(parts[s]?.scale !== undefined ? { scale: parts[s]?.scale } : {}), ...(parts[s]?.shift !== undefined ? { shift: parts[s]?.shift } : {}) });
  const size = (s: Slot) => partSize(s, ims[s]!);
  const beltH = (im: Img) => (im.h * 1.25 * (ims.body ? (ims.body.w * 22) / ims.body.h : 9)) / im.w; // 腰带：宽度接着身体的腰（略宽一点）
  // 一条肢体 = 一张图切两段：上半段跟着大臂 / 大腿，下半段跟着小臂 / 小腿
  const limb = (s: Slot, ratio: number, t: Pt[], fit: number) => {
    const im = ims[s]; if (!im) return;
    const k = Math.round(im.h * ratio);
    stick(ctx, im, t[0], dirOf(t[3], t[4]), dirOf(t[0], t[1]), fit, { sh: k, flip, ...dark(t[0].z), ...tune(s) });
    stick(ctx, im, t[1], dirOf(t[4], t[5]), dirOf(t[1], t[2]), fit, { sy: k, sh: im.h - k, flip, ...dark(t[1].z), ...tune(s) });
  };
  const legs = [[J.hipF, J.knF, J.anF, R.hipF, R.knF, R.anF], [J.hipN, J.knN, J.anN, R.hipN, R.knN, R.anN]].sort((a, b) => a[0].z - b[0].z); // 远的排前面
  const arms = [[J.shF, J.elF, J.haF, R.shF, R.elF, R.haF], [J.shN, J.elN, J.haN, R.shN, R.elN, R.haN]].sort((a, b) => a[0].z - b[0].z);
  limb("leg", 18 / 38.5, legs[0], 38.5);
  for (const a of arms) if (a[0].z < 0) limb("arm", 11 / 21, a, 21); // 身后的手臂
  if (ims.backhair) { // 后发：头顶和头对齐，垂在身体后面（长头发画在这里；「头」那张只画到下巴）
    stick(ctx, ims.backhair, J.neck, dirOf(R.neck, R.headC), dirOf(J.neck, J.headC), size("backhair"), { bottom: true, flip, shift: 13 - size("backhair"), ...tune("backhair") });
  }
  limb("leg", 18 / 38.5, legs[1], 38.5);
  if (ims.hem) stick(ctx, ims.hem, J.hip, { x: 0, y: 1 }, dirOf(J.neck, J.hip), size("hem"), { flip, ...tune("hem") }); // 裙摆：挂在腰上往下垂
  if (ims.body) stick(ctx, ims.body, J.hip, dirOf(R.hip, R.neck), dirOf(J.hip, J.neck), size("body"), { bottom: true, flip, ...tune("body") });
  if (ims.belt) stick(ctx, ims.belt, J.hip, { x: 0, y: 1 }, dirOf(J.neck, J.hip), beltH(ims.belt), { flip, ...tune("belt") }); // 腰带：压在腰线上，飘带垂在裙摆前面
  if (ims.head) stick(ctx, ims.head, J.neck, dirOf(R.neck, R.headC), dirOf(J.neck, J.headC), size("head"), { bottom: true, flip, ...tune("head") });
  if (ims.hair) stick(ctx, ims.hair, J.neck, dirOf(R.neck, R.headC), dirOf(J.neck, J.headC), size("hair"), { bottom: true, flip, shift: 13 - size("hair"), ...tune("hair") }); // 头饰：头顶对齐，默认坐在头顶上（可以用「位置」往下挪）
  for (const a of arms) if (a[0].z >= 0) limb("arm", 11 / 21, a, 21); // 身前的手臂
  if (ims.weapon) { const a = arms[arms.length - 1]; stick(ctx, ims.weapon, a[2], dirOf(a[3], a[4]), dirOf(a[0], a[1]), size("weapon"), { bottom: true, flip, shift: -3, ...tune("weapon") }); } // 武器握在身前那只手里
  if (opt.bones) drawBones(ctx, J);
  return true;
}

// 读一张工作区里的零件图：裁掉透明边，缩到最高 96 像素（画布一共 112 高，够了）
export async function loadImg(read: (url: string) => Promise<ArrayBuffer>, url: string): Promise<Img> {
  const bmp = await createImageBitmap(new Blob([await read(url)]));
  const c = document.createElement("canvas");
  c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext("2d")!;
  x.drawImage(bmp, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let xx = 0; xx < c.width; xx++) {
    if (d[(y * c.width + xx) * 4 + 3] > 24) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) { x0 = 0; y0 = 0; x1 = c.width - 1; y1 = c.height - 1; } // 整张都不透明：不裁
  const ow = x1 - x0 + 1, oh = y1 - y0 + 1, k = Math.min(1, 96 / oh);
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(ow * k)); out.height = Math.max(1, Math.round(oh * k));
  out.getContext("2d")!.drawImage(c, x0, y0, ow, oh, 0, 0, out.width, out.height);
  return { bmp: await createImageBitmap(out), w: out.width, h: out.height, bx: x0, by: y0, ow, oh, k: out.height / oh };
}
