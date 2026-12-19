// 骨架预览引擎的自检：验「动作数据 → 关节点位置」这段纯计算，再用一个假画布把画图代码每个分支都跑一遍。
// 运行：node server/test/rig-engine.check.mjs
import { pose, joints, draw, W, H, DIRS } from "../static/js/rig-engine.js";

const BASES = {
  walk: { amp: 30, lift: 52, arm: 22, lean: 6, dur: 0.9 },
  idle: { amp: 1, dur: 2.8 }, attack: { amp: 1, dur: 1.1 }, cast: { amp: 1, dur: 1.4 }, hurt: { amp: 1, dur: 0.9 },
};
const pts = (J) => Object.values(J).filter((p) => p && typeof p.x === "number");
const fail = (msg) => { throw new Error(msg); };

// 1) 每种动作 × 8 个朝向 × 24 帧：所有关节点都是有限的数（没有 NaN / Infinity）
let frames = 0;
for (const [base, params] of Object.entries(BASES)) for (const [, dir] of DIRS) for (let i = 0; i < 24; i++) {
  const J = joints(pose({ base, params }, i / 24), dir);
  if (!pts(J).every((p) => [p.x, p.y, p.z].every(Number.isFinite))) fail(`${base} 朝向 ${dir} 第 ${i} 帧算出了 NaN`);
  frames++;
}

// 2) 站着不动：8 个朝向脚都踩在地面上（地面在 y=101），头在脖子上面、脖子在腰上面
for (const [, dir] of DIRS) {
  const J = joints(pose({ base: "idle", params: { amp: 1 } }, 0), dir);
  for (const an of [J.anN, J.anF]) if (!(an.y > 93 && an.y < 99)) fail(`朝向 ${dir} 站姿的脚不在地面上：y=${an.y.toFixed(1)}`);
  if (!(J.headC.y < J.neck.y && J.neck.y < J.hip.y)) fail(`朝向 ${dir} 头、脖子、腰的上下关系不对`);
}

// 3) 走路：两条腿错开（一条往前时另一条往后），左右手同侧的腿反着摆
const w = pose({ base: "walk", params: BASES.walk }, 0.25);
if (!(w.nThigh > 20 && w.fThigh < -20 && w.nArm < w.fArm)) fail("走路姿势不对：腿没有一前一后，或手没有和腿反着摆");

// 4) 画图代码每个分支都跑到：假画布只记事不画，画一帧必须做一次「像素硬边」处理
const calls = { getImageData: 0 };
const ctx = new Proxy({}, {
  get: (_, k) => (k === "getImageData" ? () => { calls.getImageData++; return { data: new Uint8ClampedArray(W * H * 4) }; } : () => {}),
  set: () => true,
});
let draws = 0;
for (const [base, params] of Object.entries(BASES)) for (const [, dir] of DIRS) for (const u of [0, 0.2, 0.38, 0.44, 0.6, 0.9]) {
  const J = draw(ctx, { base, params }, u, dir, { bones: true });
  if (pts(J).length !== 17) fail(`draw 应该返回 17 个关节点，实际 ${pts(J).length}`);
  draws++;
}
if (calls.getImageData !== draws) fail(`画了 ${draws} 帧，像素硬边处理只做了 ${calls.getImageData} 次`);

// 5) 滑杆拉到两头也不崩（管理端允许的最小、最大值）
for (const params of [{ amp: 10, lift: 10, arm: 0, lean: -5, dur: 1.6 }, { amp: 50, lift: 80, arm: 45, lean: 20, dur: 0.4 }]) {
  for (const [, dir] of DIRS) draw(ctx, { base: "walk", params }, 0.5, dir);
}
// 6) 肩膀和头长在身子上（朝右看最清楚）：不管身子怎么前倾、后仰，肩膀到脖子、头心到脖子的距离始终等于站姿时的
{
  const rest = joints(pose({ base: "idle", params: { amp: 1 } }, 0), 0);
  const dist = (J, a, b) => Math.hypot(J[a].x - J[b].x, J[a].y - J[b].y);
  for (const [base, params] of Object.entries(BASES)) for (let i = 0; i < 12; i++) {
    const J = joints(pose({ base, params }, i / 12), 0);
    for (const [a, b] of [["neck", "shN"], ["neck", "shF"], ["neck", "headC"]]) {
      if (Math.abs(dist(J, a, b) - dist(rest, a, b)) > 1e-6) fail(`${base} 第 ${i} 帧：${b} 离开了 ${a}（肩膀、头要跟着身子走）`);
    }
  }
}
console.log(`骨骼预览引擎自检通过：${frames} 帧关节计算，${draws} 帧画图，${W}×${H}，${DIRS.length} 个朝向`);
