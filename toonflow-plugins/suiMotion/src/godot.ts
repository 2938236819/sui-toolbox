// Godot 骨骼场景生成：把「一套零件图 + 一段动作」写成一个 Godot 4 场景（Node2D 关节骨架 + Sprite2D 零件 + AnimationPlayer）。
// 导入 Godot 后就能直接播放、随时换零件图。零件是刚性贴图，用普通 Node2D 关节就够（Skeleton2D/Bone2D 的旋转在无界面验证里不稳定，Node2D 百分百可靠）。
// 第一版只导出朝右（dir=0）的零件朝向；八个朝向的零件图等「角色拆件」做好后再接入。
import { pose, PAL, O, outline, dot, seg, shoe, sword, head } from "./rig-engine";

type Motion = { base: string; params: Record<string, number> };
type P = Record<string, number>;

const D2R = Math.PI / 180;
// 每根骨头：父骨头、静止时的世界角度（0 = 朝下，正 = 朝前）、长度。角度全部照「朝右」算
const BONES = [
  { id: "spine", parent: "hip", rest: 177, len: 22 },
  { id: "head", parent: "spine", rest: 178.8, len: 8.5 },
  { id: "arm_n_u", parent: "spine", rest: 8, len: 11 },
  { id: "arm_n_f", parent: "arm_n_u", rest: 22, len: 10 },
  { id: "arm_f_u", parent: "spine", rest: -6, len: 11 },
  { id: "arm_f_f", parent: "arm_f_u", rest: 8, len: 10 },
  { id: "leg_n_t", parent: "hip", rest: 3, len: 18 },
  { id: "leg_n_s", parent: "leg_n_t", rest: -1, len: 17 },
  { id: "leg_f_t", parent: "hip", rest: -5, len: 18 },
  { id: "leg_f_s", parent: "leg_f_t", rest: -11, len: 17 },
];
const HIP = { x: 48, y: 62 }; // 骨架根（腰）的静止位置，和预览引擎一致
const dirOf = (a: number) => ({ x: Math.sin(a * D2R), y: Math.cos(a * D2R) }); // 世界角度 → 单位向量（y 向下）
const thetaOf = (a: number) => Math.PI / 2 - a * D2R; // 世界角度 → Godot 朝向角（从 +x 起算，顺时针为正）
const bone = (id: string) => BONES.find((b) => b.id === id)!;

// 动画某一帧里每根骨头的「世界角度」，取法和预览引擎一致
function boneAngles(P: P): Record<string, number> {
  return {
    spine: 180 - P.lean, head: 180 - P.lean * 0.4 - P.head,
    arm_n_u: P.nArm, arm_n_f: P.nArm + P.nElbow, arm_f_u: P.fArm, arm_f_f: P.fArm + P.fElbow,
    leg_n_t: P.nThigh, leg_n_s: P.nThigh - P.nFlex, leg_f_t: P.fThigh, leg_f_s: P.fThigh - P.fFlex,
  };
}

// ---- 零件图：照预览引擎的画法，把每个零件单独画成一张朝右的透明 PNG（中轴线是 y = h/2，骨头从 x = 2 处伸出）----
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
const FAR_TINT = "Color(0.72, 0.72, 0.78, 1)";

export function partCanvas(name: string): HTMLCanvasElement {
  const part = PARTS.find((p) => p.name === name)!;
  const canvas = document.createElement("canvas");
  canvas.width = part.w; canvas.height = part.h;
  const c = canvas.getContext("2d")!;
  c.translate(0, part.h / 2);
  part.draw(c);
  return canvas;
}

// ---- 场景文本。rest 用恒等旋转（godot-spike 验证过的写法），静止姿势放在每根骨头的 rotation 属性里，动画关键帧直接给相对角度 ----
export function buildScene(motion: Motion, fps = 12): { text: string; frames: number } {
  const frames = Math.max(2, Math.min(96, Math.round(motion.params.dur * fps)));
  const rest = boneAngles(pose(motion, 0));
  // 相对父骨头的静止位置 = 沿「父骨头方向」伸出「父骨头长度」（子骨头的原点在父骨头的末端）
  const restPos: Record<string, [number, number]> = {};
  for (const b of BONES) {
    const p = b.parent === "hip" ? { rest: 0, len: 0 } : bone(b.parent);
    const d = dirOf(p.len ? p.rest : rest[b.parent === "hip" ? "spine" : b.parent]); // hip 的子骨头沿自己的方向伸出
    const len = b.parent === "hip" ? 0 : p.len;
    const w = { x: d.x * (b.parent === "hip" ? 0 : len), y: d.y * (b.parent === "hip" ? 0 : len) };
    const t = thetaOf(b.parent === "hip" ? 0 : rest[b.parent]); // 父骨头的世界朝向：把世界偏移转进父骨头的局部坐标
    restPos[b.id] = [w.x * Math.cos(-t) - w.y * Math.sin(-t) + (b.parent === "hip" ? 0 : 0), w.x * Math.sin(-t) + w.y * Math.cos(-t)];
  }
  // 动画关键帧：每根骨头相对父骨头的角度（同一帧里取，父骨头动了孩子跟着转）
  const times: number[] = [];
  const keys: Record<string, number[]> = {};
  for (let i = 0; i <= frames; i++) {
    const A = boneAngles(pose(motion, (i % frames) / frames));
    times.push(Math.round((i / frames) * motion.params.dur * 1000) / 1000);
    // 腰也放一条轨道（数值恒 0）：Godot 会把没被动画碰过的骨头子树重置回 rest，腰动了腿才跟着动
    // 关键帧值一律按小数字符串存：第一个值要是整数（如 0），Godot 会把整条轨道当整数、把后面的小数全取整
    (keys.hip ??= []).push("0.0000");
    for (const b of BONES) (keys[b.id] ??= []).push((-(A[b.id] - (b.parent === "hip" ? 0 : A[b.parent])) * D2R).toFixed(4));
  }
  const track = (i: number, id: string) => [
    `tracks/${i}/type = "value"`, `tracks/${i}/imported = false`, `tracks/${i}/enabled = true`,
    `tracks/${i}/path = NodePath("${nodePath[id]}:rotation")`, `tracks/${i}/interp = 1`, `tracks/${i}/loop_wrap = true`,
    `tracks/${i}/keys = {`,
    `"times": PackedFloat32Array(${times.join(", ")}),`,
    `"transitions": PackedFloat32Array(${times.map(() => "1").join(", ")}),`,
    '"update": 0,',
    `"values": [${keys[id].join(", ")}]`, "}",
  ].join("\n");
  // 每个关节在场景里的完整路径：hip 的孩子在 Skeleton/hip 下，更深的一层层接下去
  const nodePath: Record<string, string> = { hip: "Skeleton/hip" };
  for (const b of BONES) nodePath[b.id] = `${nodePath[b.parent]}/${b.id}`;
  const ext = PARTS.map((p) => `[ext_resource type="Texture2D" path="res://part_${p.name}.png" id="1_${p.name}"]`).join("\n");
  const sprites = PARTS.flatMap((p) => [
    { ...p, tex: p.name, tint: "" },
    ...(FAR.includes(p.name) ? [{ ...p, name: p.name + "_far", tex: p.name, tint: FAR_TINT, z: p.z - 40 }] : []),
  ]).sort((a, b) => a.z - b.z).map((p) => [
    `[node name="sp_${p.name}" type="Sprite2D" parent="${nodePath[p.on]}"]`,
    `position = Vector2(${p.at[0]}, ${p.at[1]})`,
    `texture = ExtResource("1_${p.tex}")`,
    "centered = false",
    `z_index = ${p.z}`,
    ...(p.tint ? [`self_modulate = ${p.tint}`] : []), "",
  ].join("\n")).join("\n");
  const boneNodes = BONES.map((b) => {
    const parentPath = nodePath[b.parent];
    return [
      "", `[node name="${b.id}" type="Node2D" parent="${parentPath}"]`,
      `position = Vector2(${restPos[b.id].map((v) => v.toFixed(3)).join(", ")})`,
    ].join("\n");
  }).join("\n");
  const text = [
    `[gd_scene load_steps=${PARTS.length + 3} format=3]`, "", ext, "",
    '[sub_resource type="Animation" id="Animation_1"]', 'resource_name = "motion"',
    `length = ${motion.params.dur}`, "loop_mode = 1",
    ...[{ id: "hip", parent: "" }, ...BONES].map((b, i) => track(i, b.id)), "",
    '[sub_resource type="AnimationLibrary" id="AnimationLibrary_1"]', "_data = {", '&"motion": SubResource("Animation_1")', "}", "",
    '[node name="Rig" type="Node2D"]', "", '[node name="Skeleton" type="Node2D" parent="."]', "",
    '[node name="hip" type="Node2D" parent="Skeleton"]',
    `position = Vector2(${HIP.x}, ${HIP.y})`,
    boneNodes, "",
    sprites,
    '[node name="AnimationPlayer" type="AnimationPlayer" parent="."]', "libraries = {", '&"": SubResource("AnimationLibrary_1")', "}",
  ].join("\n") + "\n";
  return { text, frames };
}
