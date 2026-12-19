// Godot 导出的回归检查（第一步和第三步）：用插件里真正的导出代码写出几个场景，等 Godot 加载、量出每个关节的位置和朝向，
// 再和预览引擎算出来的比。第二步是 Godot 自己跑 check.gd。三步串在 run.sh 里。
// 单独运行：node make.mjs（写场景）→ Godot --headless --path . --import，再 --script res://check.gd → node make.mjs --check
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
const engine = await import("../../../toonflow-plugins/suiMotion/src/rig-engine.ts");
const { buildScene, sceneRigged, frameCount } = await import("../../../toonflow-plugins/suiMotion/src/godot.ts");
const here = new URL("./", import.meta.url);

// 动作参数 = 管理端动作库的默认值。走路验身子的起伏，下劈验往前倾，受伤验往后仰
const MOTIONS = {
  walk: { base: "walk", params: { amp: 30, lift: 52, arm: 22, lean: 6, dur: 0.9 } },
  attack: { base: "attack", params: { amp: 1, dur: 1.1 } },
  hurt: { base: "hurt", params: { amp: 1, dur: 0.9 } },
};
const IDLE = { base: "idle", params: { amp: 1 } };
// 假的零件图：导出只用到尺寸（缩小后 w × h、缩小比例 k、内容在原图里的位置 bx / by），不看画面
const im = (w, h, big = 2, bx = 0, by = 0) => ({ w, h, k: 1 / big, bx, by, ow: w * big, oh: h * big }); // big = 原图是缩小后的几倍
const PARTS = {
  head: { url: "", scale: 1.6, im: im(14, 16) }, hair: { url: "", im: im(10, 12, 1, 3, 2) }, body: { url: "", im: im(12, 30) },
  arm: { url: "", im: im(5, 44, 2, 2) }, leg: { url: "", im: im(6, 70) }, hem: { url: "", im: im(20, 24, 1) }, belt: { url: "", im: im(14, 22, 1, 0, 3) }, weapon: { url: "", im: im(5, 40) },
  backhair: { url: "", im: im(16, 30, 2, 1, 2) },
};

if (!process.argv.includes("--check")) {
  for (const [id, m] of Object.entries(MOTIONS)) writeFileSync(new URL(`m_${id}.tscn`, here), sceneRigged(m, PARTS).text);
  writeFileSync(new URL("m_dummy.tscn", here), buildScene(MOTIONS.walk).text);
  console.log(`场景写好了：${Object.keys(MOTIONS).map((id) => `m_${id}.tscn`).join("、")}、m_dummy.tscn`);
} else {
  // 关节名 → 骨头两头的关节点（预览引擎里的名字）；hip 是根，骨头方向恒为朝下
  const BONES = {
    hip: ["hip", null], spine: ["hip", "neck"], head: ["neck", "headC"],
    arm_n_u: ["shN", "elN"], arm_n_f: ["elN", "haN"], arm_f_u: ["shF", "elF"], arm_f_f: ["elF", "haF"],
    leg_n_t: ["hipN", "knN"], leg_n_s: ["knN", "anN"], leg_f_t: ["hipF", "knF"], leg_f_s: ["knF", "anF"],
  };
  // 零件在站姿下该是什么样（照预览 rigged.ts 的摆法）：枢轴 p、画出来多宽 w、底边中点 b
  const tall = ({ h, w }) => h > 1.5 * w;
  // 整张图在画布上画多长：竖长的图 = 长的（长裙到脚踝上方、长发到腰下、长飘带），横宽的图 = 短的；腰带按宽度算（见 shapeOf）
  const FIT = { leg: 38.5, arm: 21, body: 22, head: 13, weapon: 22,
    backhair: tall(PARTS.backhair.im) ? 28 : 12, hair: tall(PARTS.hair.im) ? 16 : 9, hem: PARTS.hem.im.h > PARTS.hem.im.w ? 33 : 7, belt: 0 };
  const CUT = { leg: 18 / 38.5, arm: 11 / 21 }, JOINTS = { leg: { near: ["hipN", "knN", "anN"], far: ["hipF", "knF", "anF"] }, arm: { near: ["shN", "elN", "haN"], far: ["shF", "elF", "haF"] } };
  const unit = (a, b) => { const x = b.x - a.x, y = b.y - a.y, l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
  const rest = engine.joints(engine.pose(IDLE, 0), 0), along = (p, q, len) => { const d = unit(p, q); return { x: p.x + d.x * len, y: p.y + d.y * len }; };
  const shapeOf = (name) => {
    const [slot, side, piece] = name.split("_"), { w, h } = PARTS[slot].im;
    // 腰带：宽度接着身体的腰（比身体的腰宽一点），高度跟着图的比例
    if (slot === "belt") FIT.belt = h * 1.25 * (PARTS.body.im.w * 22 / PARTS.body.im.h) / w;
    const width = w * FIT[slot] / h * (PARTS[slot].scale ?? 1);
    if (side) { // 手臂、腿：一张图切两段，上半段从 [0] 长到 [1]（切点），下半段从 [1] 长到 [2]；枢轴在各自那段的顶边
      const [a, b, c] = JOINTS[slot][side].map((j) => rest[j]), cut = Math.round(h * CUT[slot]) * FIT[slot] / h;
      const [p, q, len] = piece === "up" ? [a, b, cut] : [b, c, FIT[slot] - cut];
      return { p, w: width, b: along(p, q, len) };
    }
    // 裙摆、腰带：枢轴在腰、沿着身子往下长，底边在枢轴下方。头、身体枢轴在脖子 / 腰、图往上长；
    // 头饰、后发和头一个比例、头顶对齐（后发垂在身后）；武器握在离手 3 像素处
    const p = { hem: rest.hip, belt: rest.hip, body: rest.hip, head: rest.neck, hair: along(rest.neck, rest.headC, 13 - FIT.hair),
      backhair: along(rest.neck, rest.headC, 13 - FIT.backhair), weapon: along(rest.haN, rest.elN, 3) }[name];
    const up = unit(rest.hip, rest.neck), len = name === "hem" || name === "belt" ? FIT[slot] : 0;
    return { p, w: width, b: { x: p.x - up.x * len, y: p.y - up.y * len } };
  };
  const lines = readFileSync(new URL("out.txt", import.meta.url), "utf8").split("\n");
  const bad = [], seen = new Set(), keys = {}; let worst = 0, n = 0; // keys[场景] = 已经量到第几个关键帧
  for (const l of lines) {
    let m = l.match(/^J (m_\w+) (\S+) (\S+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)$/), err;
    if (m) {
      const [, f, tag, name, gx, gy, dx, dy] = m; seen.add(f);
      const mo = MOTIONS[f.slice(2)] ?? MOTIONS.walk, frames = frameCount(mo, 12), i = tag === "rest" ? 0 : name === "hip" ? (keys[f] = (keys[f] ?? -1) + 1) : keys[f]; // 一个时刻量 11 个关节，数到 hip（每份的头一个）才换下一个关键帧
      const J = engine.joints(engine.pose(tag === "rest" ? IDLE : mo, tag === "rest" ? 0 : (i % frames) / frames), 0);
      const [from, to] = BONES[name], d = to ? unit(J[from], J[to]) : { x: 0, y: 1 };
      err = Math.max(Math.abs(gx - J[from].x), Math.abs(gy - J[from].y), Math.abs(dx - d.x) * 20, Math.abs(dy - d.y) * 20); // 朝向差折成 20 像素长的骨头末端偏了多少
    } else {
      m = l.match(/^S (m_\w+) (\S+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)$/);
      if (!m || m[1] === "m_dummy") continue; // 示例小人的零件图枢轴本来就不在关节上，不比
      const s = shapeOf(m[2]);
      if (!s?.p) { console.error(`不认识的零件：${m[2]}`); process.exit(1); }
      err = Math.max(...[s.p.x, s.p.y, s.w, s.b.x, s.b.y].map((v, i) => Math.abs(m[i + 3] - v)));
    }
    n++; worst = Math.max(worst, err);
    if (err > 0.05) bad.push(`${l}    ← 和预览引擎差 ${err.toFixed(2)}`);
  }
  const missing = readdirSync(here).filter((f) => f.endsWith(".tscn") && !seen.has(f.slice(0, -5)));
  if (missing.length) bad.push(...missing.map((f) => `Godot 没有量到 ${f} 里的关节`));
  console.log(bad.length ? [...bad, `Godot 导出检查没通过：${bad.length} 处对不上（量了 ${n} 行）`].join("\n") : `Godot 导出检查通过：${seen.size} 个场景、${n} 行，Godot 里的关节、零件的位置大小和预览引擎最大只差 ${worst.toFixed(3)} 像素`);
  process.exit(bad.length ? 1 : 0);
}
