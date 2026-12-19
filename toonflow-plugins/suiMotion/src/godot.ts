// Godot 场景生成：把「一套零件图 + 一段动作」写成一个 Godot 4 场景（Node2D 关节骨架 + Sprite2D 零件 + AnimationPlayer）。
// 导入 Godot 后就能直接播放、随时换零件图。零件是刚性贴图，用普通 Node2D 关节就够。
// 坐标约定（和预览引擎 rigged.ts 同一套）：零件图竖着画、朝右；关节节点的 +y 轴 = 这根骨头的方向（静止时）；
// 骨头的「世界角度」a：0 = 朝下，正 = 朝前；节点绝对旋转 = −a，动画轨道给的是相对父关节的角度。
import { pose, joints, PAL, O, outline, dot, seg, shoe, sword, head } from "./rig-engine.ts"; // 写全 .ts 后缀：自检脚本用 node 直接读得进来
import { partSize, type Img, type Slot } from "./rigged.ts";

type Motion = { base: string; params: Record<string, number> };
type P = Record<string, number>;
type Pt = { x: number; y: number };

const D2R = Math.PI / 180;
// 每根骨头：父骨头（骨头多长、长在哪，都照预览引擎的站姿算，见 skeletonText）
const BONES = [
  { id: "spine", parent: "hip" }, { id: "head", parent: "spine" },
  { id: "arm_n_u", parent: "spine" }, { id: "arm_n_f", parent: "arm_n_u" },
  { id: "arm_f_u", parent: "spine" }, { id: "arm_f_f", parent: "arm_f_u" },
  { id: "leg_n_t", parent: "hip" }, { id: "leg_n_s", parent: "leg_n_t" },
  { id: "leg_f_t", parent: "hip" }, { id: "leg_f_s", parent: "leg_f_t" },
];
const bone = (id: string) => BONES.find((b) => b.id === id)!;
const ang = (a: Pt) => Math.atan2(a.y, a.x);
const dir = (a: Pt, b: Pt): Pt => { const v = { x: b.x - a.x, y: b.y - a.y }; const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };
const num = (n: number) => n.toFixed(4).replace(/\.?0+$/, "") || "0";
const vec = (p: Pt) => `Vector2(${num(p.x)}, ${num(p.y)})`;
// 把一个「世界坐标」里的向量换到某个关节节点的局部坐标（节点绝对旋转 = −a）
const toLocal = (a: number, v: Pt): Pt => { const c = Math.cos(a * D2R), s = Math.sin(a * D2R); return { x: v.x * c - v.y * s, y: v.x * s + v.y * c }; };

// 某一帧里每根骨头的世界角度（取法和预览引擎一致）
function boneAngles(P: P): Record<string, number> {
  return {
    hip: 0, spine: 180 - P.lean, head: 180 - P.lean * 0.4 - P.head,
    arm_n_u: P.nArm, arm_n_f: P.nArm + P.nElbow, arm_f_u: P.fArm, arm_f_f: P.fArm + P.fElbow,
    leg_n_t: P.nThigh, leg_n_s: P.nThigh - P.nFlex, leg_f_t: P.fThigh, leg_f_s: P.fThigh - P.fFlex,
  };
}
// 静止姿势（站直、双手自然下垂）下每根骨头的世界角度
const REST = () => boneAngles(pose({ base: "idle", params: {} }, 0));
const nodePath: Record<string, string> = (() => {
  const p: Record<string, string> = { hip: "Skeleton/hip" };
  for (const b of BONES) p[b.id] = `${p[b.parent]}/${b.id}`;
  return p;
})();

// 动画：每根骨头一条旋转轨道（相对父关节的角度）；腰另加一条位置轨道——走路、呼吸时身子的上下起伏。
// 腰的旋转恒为 0 也留一条轨道：没被动画碰过的关节，Godot 会把它整枝重置回静止
function animText(motion: Motion, frames: number): string {
  const times: string[] = [], keys: Record<string, string[]> = {};
  for (let i = 0; i <= frames; i++) {
    const P = pose(motion, (i % frames) / frames), A = boneAngles(P);
    times.push(String(Math.round((i / frames) * motion.params.dur * 1000) / 1000));
    (keys.hip ??= []).push("0.0000"); // 关键帧一律写成小数：第一个值是整数的话，Godot 会把整条轨道当整数、后面的小数全取整
    for (const b of BONES) (keys[b.id] ??= []).push((-(A[b.id] - A[b.parent]) * D2R).toFixed(4));
    (keys["hip:position"] ??= []).push(vec(joints(P, 0).hip));
  }
  const track = (key: string, i: number) => {
    const [id, prop = "rotation"] = key.split(":");
    return [
      `tracks/${i}/type = "value"`, `tracks/${i}/imported = false`, `tracks/${i}/enabled = true`,
      `tracks/${i}/path = NodePath("${nodePath[id]}:${prop}")`, `tracks/${i}/interp = 1`, `tracks/${i}/loop_wrap = true`,
      `tracks/${i}/keys = {`, `"times": PackedFloat32Array(${times.join(", ")}),`, `"transitions": PackedFloat32Array(${times.map(() => "1").join(", ")}),`,
      '"update": 0,', `"values": [${keys[key].join(", ")}]`, "}",
    ].join("\n");
  };
  return [
    '[sub_resource type="Animation" id="Animation_1"]', 'resource_name = "motion"', `length = ${motion.params.dur}`, "loop_mode = 1",
    ...Object.keys(keys).map(track), "",
    '[sub_resource type="AnimationLibrary" id="AnimationLibrary_1"]', "_data = {", '&"motion": SubResource("Animation_1")', "}",
  ].join("\n");
}

// 骨架：每根骨头的原点（肩膀比脖子低一点、两条腿各偏一点）照预览引擎的静止姿势算，再换算到父关节的局部坐标——
// 父节点的 +y 轴就是它的骨头方向。每个关节自带静止角度（和动画第一帧同一个式子）：场景一打开就是站好的，不用先点播放
const ORIGIN: Record<string, keyof ReturnType<typeof joints>> = { hip: "hip", spine: "hip", head: "neck", arm_n_u: "shN", arm_n_f: "elN", arm_f_u: "shF", arm_f_f: "elF", leg_n_t: "hipN", leg_n_s: "knN", leg_f_t: "hipF", leg_f_s: "knF" };
function skeletonText(): string {
  const A = REST(), R = joints(pose({ base: "idle", params: {} }, 0), 0);
  return [
    '[node name="Rig" type="Node2D"]', "", '[node name="Skeleton" type="Node2D" parent="."]', "",
    '[node name="hip" type="Node2D" parent="Skeleton"]', `position = ${vec(R.hip)}`, // 腰的静止位置：整套骨架靠它摆在画布上
    ...BONES.map((b) => {
      const o = R[ORIGIN[b.id]], q = R[ORIGIN[b.parent]], pos = toLocal(A[b.parent], { x: o.x - q.x, y: o.y - q.y });
      return ["", `[node name="${b.id}" type="Node2D" parent="${nodePath[b.parent]}"]`,
        `position = Vector2(${num(pos.x)}, ${num(pos.y)})`, `rotation = ${num(-(A[b.id] - A[b.parent]) * D2R)}`].join("\n");
    }),
  ].join("\n");
}
const PLAYER = ['[node name="AnimationPlayer" type="AnimationPlayer" parent="."]', "libraries = {", '&"": SubResource("AnimationLibrary_1")', "}"];
export const frameCount = (motion: Motion, fps: number) => Math.max(2, Math.min(96, Math.round(motion.params.dur * fps)));

// ---- 示例小人的零件图：照预览引擎的画法，每个零件单独画成一张沿 +x 方向的透明 PNG（中轴线是 y = h/2，骨头从 x = 2 处伸出）----
type Part = { name: string; w: number; h: number; on: string; at: [number, number]; z: number; draw: (c: CanvasRenderingContext2D) => void };
const PARTS: Part[] = [
  { name: "leg_t", w: 24, h: 10, on: "leg_n_t", at: [-2, -5], z: 10, draw: (c) => seg(c, { x: 2, y: 0 }, { x: 20, y: 0 }, 5.4, 4.4, PAL.pants) },
  { name: "leg_s", w: 28, h: 10, on: "leg_n_s", at: [-2, -5], z: 12, draw: (c) => { seg(c, { x: 2, y: 0 }, { x: 19, y: 0 }, 4.4, 3.4, PAL.pants); shoe(c, { x: 19, y: 0 }, { x: 24.5, y: 1 }, PAL.shoe); } },
  { name: "body", w: 28, h: 16, on: "spine", at: [-2, -8], z: 50, draw: (c) => {
    seg(c, { x: 2, y: 0 }, { x: 24, y: 0 }, 9, 11, O.main);
    c.fillStyle = O.trim; c.fillRect(2, -1, 3, 2); outline(c); c.strokeRect(2, -1, 3, 2);
  } },
  { name: "head", w: 20, h: 24, on: "head", at: [-2, -12], z: 60, draw: (c) => head(c, { Fx: 1, Fz: 0, Lx: 0, Lz: 1 }, 9, 0) },
  { name: "arm_u", w: 17, h: 10, on: "arm_n_u", at: [-2, -5], z: 70, draw: (c) => seg(c, { x: 2, y: 0 }, { x: 13, y: 0 }, 5, 4.2, O.main) },
  { name: "arm_f", w: 18, h: 10, on: "arm_n_f", at: [-2, -5], z: 75, draw: (c) => { seg(c, { x: 2, y: 0 }, { x: 12, y: 0 }, 3.8, 3, PAL.skin); dot(c, 12, 0, 2.2, PAL.skin); } },
  { name: "weapon", w: 29, h: 12, on: "arm_n_f", at: [4, -6], z: 80, draw: (c) => { c.save(); c.translate(4, 6); c.rotate(Math.PI / 2); sword(c, { x: 0, y: 0 }, 0, -1); c.restore(); } },
];
const FAR = ["arm_u", "arm_f", "leg_t", "leg_s"]; // 远侧那半边：同一批图再贴一遍，压暗、垫在底下
const FAR_ON: Record<string, string> = { arm_u: "arm_f_u", arm_f: "arm_f_f", leg_t: "leg_f_t", leg_s: "leg_f_s" };
const TINT = "Color(0.7, 0.7, 0.74, 1)";

export function partCanvas(name: string): HTMLCanvasElement {
  const part = PARTS.find((p) => p.name === name)!;
  const canvas = document.createElement("canvas");
  canvas.width = part.w; canvas.height = part.h;
  const c = canvas.getContext("2d")!;
  c.translate(0, part.h / 2);
  part.draw(c);
  return canvas;
}

// 用示例小人的零件导出
export function buildScene(motion: Motion, fps = 12): { text: string; frames: number } {
  const frames = frameCount(motion, fps);
  const sprites = PARTS.flatMap((p) => [{ ...p, tint: "" }, ...(FAR.includes(p.name) ? [{ ...p, name: p.name + "_far", on: FAR_ON[p.name], tint: TINT, z: p.z - 40 }] : [])])
    .sort((a, b) => a.z - b.z)
    .map((p) => ["", `[node name="sp_${p.name}" type="Sprite2D" parent="${nodePath[p.on]}"]`,
      // 零件图沿 +x 画，关节的骨头方向是它的 +y：转 90° 对上；at 是相对关节的偏移（沿骨头、垂直骨头）
      "rotation = 1.5708", `offset = Vector2(${p.at[0]}, ${p.at[1]})`, `texture = ExtResource("1_${p.name.replace("_far", "")}")`,
      "centered = false", `z_index = ${p.z}`, ...(p.tint ? [`self_modulate = ${p.tint}`] : []), ""].join("\n")).join("\n");
  const text = [
    `[gd_scene load_steps=${PARTS.length + 3} format=3]`, "",
    ...PARTS.map((p) => `[ext_resource type="Texture2D" path="res://part_${p.name}.png" id="1_${p.name}"]`), "",
    animText(motion, frames), "", skeletonText(), "", sprites, "", ...PLAYER,
  ].join("\n") + "\n";
  return { text, frames };
}

// ---- 用自己的零件图导出（第一版只用「朝右」这一套；朝左在 Godot 里把根节点 Rig 的 x 轴缩放取负即可）----
// 摆放规则和预览（rigged.ts 的 stick）完全一样：枢轴、静止方向对齐、按骨头长度缩放；这里的尺寸都换算回原图像素
type RigImgs = Partial<Record<Slot, { url: string; scale?: number; shift?: number; im: Img }>>;
export function sceneRigged(motion: Motion, parts: RigImgs, fps = 12): { text: string; frames: number } {
  const frames = frameCount(motion, fps), A = REST(), R = joints(pose({ base: "idle", params: {} }, 0), 0);
  const used = (Object.keys(parts) as Slot[]).filter((s) => parts[s]);
  const sprites: { z: number; text: string }[] = [];
  const put = (name: string, on: string, slot: Slot, r: Pt, fit: number, bottom: boolean, z: number, o: { dark?: boolean; ratio?: number; piece?: 0 | 1; pos?: Pt; shift?: number } = {}) => {
    const p = parts[slot]; if (!p) return;
    const im = p.im, s = fit * (p.scale ?? 1) / im.oh, k = o.ratio === undefined ? 0 : Math.round(im.h * o.ratio) / im.k, cut = o.ratio !== undefined;
    const pos = toLocal(A[on], { x: r.x * (o.shift ?? 0) + (o.pos?.x ?? 0), y: r.y * (o.shift ?? 0) + (o.pos?.y ?? 0) });
    sprites.push({ z, text: ["", `[node name="${name}" type="Sprite2D" parent="${nodePath[on]}"]`,
      `position = Vector2(${num(pos.x)}, ${num(pos.y)})`,
      `rotation = ${num(ang(r) - (bottom ? -Math.PI / 2 : Math.PI / 2) + A[on] * D2R)}`, // 世界里的对齐角换到关节的局部坐标
      `scale = Vector2(${num(s)}, ${num(s)})`, `offset = Vector2(${-im.ow / 2}, ${bottom ? -im.oh : 0})`,
      `texture = ExtResource("1_${slot}")`, "centered = false",
      // 只画裁掉透明边以后的那块内容（预览用的也是这块），位置才对得上；手臂、腿的下半段从切点往下画
      "region_enabled = true", `region_rect = Rect2(${im.bx}, ${num(im.by + (cut && o.piece ? k : 0))}, ${im.ow}, ${num(cut ? (o.piece ? im.oh - k : k) : im.oh)})`,
      ...(o.dark ? [`self_modulate = ${TINT}`] : []), `z_index = ${z}`, ""].join("\n") });
  };
  // 一条肢体 = 一张图切两段：上半段跟着大臂 / 大腿，下半段跟着小臂 / 小腿
  const limb = (slot: Slot, t: [Pt, Pt, Pt], on: [string, string], fit: number, ratio: number, z: number, dark: boolean) => {
    put(`${slot}_${dark ? "far" : "near"}_up`, on[0], slot, dir(t[0], t[1]), fit, false, z, { ratio, piece: 0, dark });
    put(`${slot}_${dark ? "far" : "near"}_lo`, on[1], slot, dir(t[1], t[2]), fit, false, z + 1, { ratio, piece: 1, dark });
  };
  // 叠放顺序和预览（rigged.ts 的 drawRigged）一样，所以 z_index 从小到大就是预览里从后往前的顺序
  const down = dir(R.neck, R.hip), up = dir(R.neck, R.headC);
  const size = (s: Slot) => partSize(s, parts[s]!.im), beltH = (im: Img) => (im.oh * 1.25 * (parts.body ? (parts.body.im.ow * 22) / parts.body.im.oh : 9)) / im.ow; // 腰带的宽度接着身体的腰
  limb("leg", [R.hipF, R.knF, R.anF], ["leg_f_t", "leg_f_s"], 38.5, 18 / 38.5, 8, true);
  limb("arm", [R.shF, R.elF, R.haF], ["arm_f_u", "arm_f_f"], 21, 11 / 21, 10, true);
  if (parts.backhair) put("backhair", "head", "backhair", up, size("backhair"), true, 12, { shift: 13 - size("backhair") });
  limb("leg", [R.hipN, R.knN, R.anN], ["leg_n_t", "leg_n_s"], 38.5, 18 / 38.5, 13, false);
  if (parts.hem) put("hem", "spine", "hem", down, size("hem"), false, 20); // 裙摆在腰上，跟着身子一起倾（和预览一样），不是笔直垂下
  put("body", "spine", "body", dir(R.hip, R.neck), size("body"), true, 50);
  if (parts.belt) put("belt", "spine", "belt", down, beltH(parts.belt.im), false, 52);
  put("head", "head", "head", up, size("head"), true, 60);
  if (parts.hair) put("hair", "head", "hair", up, size("hair"), true, 65, { shift: 13 - size("hair") }); // 默认坐在头顶上
  limb("arm", [R.shN, R.elN, R.haN], ["arm_n_u", "arm_n_f"], 21, 11 / 21, 70, false);
  if (parts.weapon) put("weapon", "arm_n_f", "weapon", dir(R.elN, R.haN), size("weapon"), true, 80, { pos: { x: R.haN.x - R.elN.x, y: R.haN.y - R.elN.y }, shift: -3 }); // 握在身前那只手里
  const text = [
    `[gd_scene load_steps=${used.length + 3} format=3]`, "",
    ...used.map((s) => `[ext_resource type="Texture2D" path="res://part_${s}.png" id="1_${s}"]`), "",
    animText(motion, frames), "", skeletonText(), "", ...sprites.sort((a, b) => a.z - b.z).map((s) => s.text), "", ...PLAYER,
  ].join("\n") + "\n";
  return { text, frames };
}
export type { Motion };
