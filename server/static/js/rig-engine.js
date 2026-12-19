// 纸片人骨骼预览引擎：一份「动作数据」+ 一个朝向 → 画出一帧像素小人。
// 管理端的动作预览用它；toonflow 的骨骼节点用同一份逻辑的拷贝（改了这里要同步过去，检查：node server/test/rig-engine.check.mjs）。
// 约定：角度 0 = 肢体垂直向下，正数 = 往身体前方摆；朝向 0 = 朝右，90 = 朝镜头（下），180 = 朝左，270 = 背对镜头（上）。
// 这里只管骨架和代码画的示意小人；贴真实零件图的画法在 toonflow 插件的 rigged.ts 里，用的也是这里的关节点。
export const W = 96, H = 112;
export const DIRS = [["右", 0], ["右下", 45], ["下", 90], ["左下", 135], ["左", 180], ["左上", 225], ["上", 270], ["右上", 315]];

const DEG = Math.PI / 180, TAU = Math.PI * 2;
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const ease = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const lerp = (a, b, k) => a + (b - a) * k;
// 站着不动的角度；「幅度」滑杆 = 各关节偏离站姿的程度
const REST = { lean: 3, head: 0, nThigh: 3, fThigh: -5, nArm: 8, fArm: -6, nElbow: 14, fElbow: 14, tint: 0 };

// 某个时刻各关节的角度。u 从 0 走到 1 = 动作播完一遍；n/f = 近侧、远侧（离镜头近的那半边、远的那半边）
// 动作类型 base 决定用哪段程序，p 是动作库里的参数（管理端的滑杆）
export function pose({ base, params: p }, u) {
  const P = { ...REST, hipY: 62, nFlex: 4, fFlex: 6, sway: 0, fx: 0, wrist: 75 };
  const b = Math.sin(u * TAU);
  if (base === "walk") {
    const ph = u * TAU, s = Math.sin(ph), c = Math.cos(ph);
    P.hipY = 62 - 1.2 * (0.5 + 0.5 * Math.cos(2 * ph)) * (p.amp / 30); P.lean = p.lean;
    P.nThigh = p.amp * s; P.fThigh = -P.nThigh;                        // 两条腿一前一后
    P.nFlex = p.lift * Math.max(0, c); P.fFlex = p.lift * Math.max(0, -c); // 往前甩的那条腿膝盖弯
    P.nArm = -p.arm * s + 6; P.fArm = p.arm * s - 6;                   // 手臂和同侧的腿反着摆
    P.nElbow = 20 + 12 * Math.max(0, -s); P.fElbow = 20 + 12 * Math.max(0, s);
    P.sway = 3 * s; P.head = 1.5 * Math.sin(2 * ph);
    return P;
  }
  if (base === "idle") { // 呼吸：身子微微起伏，手臂轻轻晃
    P.hipY = 62 + 0.35 * b; P.head = 1.2 * b; P.nArm = 6 + 2.5 * b; P.fArm = -6 - 2.5 * b; P.sway = b;
  } else if (base === "attack") { // 举剑过头 → 下劈 → 收
    let arm;
    if (u < 0.32) { const k = ease(u / 0.32); arm = lerp(14, 215, k); P.lean = lerp(3, -8, k); P.wrist = lerp(75, 10, k); P.nElbow = lerp(14, 40, k); }
    else if (u < 0.46) { const k = ease((u - 0.32) / 0.14); arm = lerp(215, 95, k); P.lean = lerp(-8, 14, k); P.fx = Math.sin(k * Math.PI); P.wrist = lerp(10, 60, k); P.nElbow = lerp(40, 8, k); }
    else { const k = ease((u - 0.46) / 0.54); arm = lerp(95, 14, k); P.lean = lerp(14, 3, k); P.wrist = lerp(60, 75, k); P.nElbow = lerp(8, 14, k); }
    P.nArm = arm; P.fArm = -arm * 0.25 - 5; P.fElbow = 22; P.head = -P.lean * 0.3;
    P.hipY = 62.5; P.nThigh = 14; P.nFlex = 10; P.fThigh = -16; P.fFlex = 12;
  } else if (base === "cast") { // 双手抬起，掌心发亮
    const r = u < 0.25 ? ease(u / 0.25) : u < 0.7 ? 1 : 1 - ease((u - 0.7) / 0.3);
    P.nArm = lerp(8, 92, r); P.nElbow = lerp(14, 6, r); P.fArm = lerp(-6, 88, r); P.fElbow = lerp(14, 10, r);
    P.lean = lerp(3, 5, r); P.fx = r * (0.6 + 0.4 * Math.sin(u * 40)); P.hipY = 62 - 0.5 * r; P.wrist = lerp(75, 20, r);
  } else if (base === "hurt") { // 往后仰，泛红
    const k = u < 0.18 ? ease(u / 0.18) : u < 0.55 ? 1 : 1 - ease((u - 0.55) / 0.45);
    P.lean = 3 - 24 * k; P.head = -10 * k; P.nArm = 8 - 35 * k; P.fArm = -6 - 40 * k;
    P.nElbow = 20; P.fElbow = 20; P.nThigh = 3 + 10 * k; P.fThigh = -5 - 12 * k; P.tint = 0.45 * k; P.hipY = 62 + k;
  }
  for (const key in REST) P[key] = REST[key] + (P[key] - REST[key]) * (p.amp ?? 1);
  return P;
}

// 关节点位置：按「左右、上下、前后」记，再按朝向投到屏幕上。z = 离镜头的远近（正 = 近），用来排前后、压暗远的那半边
export function joints(P, dir) {
  const phi = dir * DEG, Fx = Math.cos(phi), Fz = Math.sin(phi), Lx = -Math.sin(phi), Lz = Math.cos(phi);
  const as = Math.abs(Fz), ac = Math.abs(Fx), w = (a, b) => a * as + b * ac; // 从这个朝向能看到的身体宽度
  const at = (l, y, f) => ({ x: 48 + l * Lx + f * Fx, y, z: l * Lz + f * Fz });
  // 肢体：往前摆 a 度、往外张 spread 度
  const go = (o, a, spread, len) => {
    const c = Math.cos(spread * DEG), l = Math.sin(spread * DEG) * len, f = Math.sin(a * DEG) * c * len;
    return { x: o.x + l * Lx + f * Fx, y: o.y + Math.cos(a * DEG) * c * len, z: o.z + l * Lz + f * Fz };
  };
  const hip = at(0, P.hipY, 0), lr = P.lean * DEG, neck = at(0, hip.y - 22 * Math.cos(lr), 22 * Math.sin(lr));
  const hr = P.lean * 0.4 * DEG + P.head * DEG, headC = at(0, neck.y - 8.5 * Math.cos(hr), 22 * Math.sin(lr) + 8.5 * Math.sin(hr)); // 头长在脖子上
  const wN = w(11, 8), wH = w(9, 7), sh = wN / 2 - 0.6, hw = wH / 2 - 1.6;
  // 肩膀长在身子上：身子比站姿多倾多少，肩膀就绕腰跟着转多少（只挪位置，不改变「近侧 / 远侧」的判断）
  const t = lr - REST.lean * DEG, up = 22 * Math.cos(REST.lean * DEG), shoulder = (lat, d) => ({ ...at(lat, hip.y - (up - d) * Math.cos(t), (up - d) * Math.sin(t)), z: lat * Lz });
  const shN = shoulder(sh, 3), shF = shoulder(-sh, 3.3), hipN = at(hw, hip.y + 1, 0), hipF = at(-hw, hip.y + 1.3, 0);
  const elN = go(shN, P.nArm, 9, 11), elF = go(shF, P.fArm, -9, 11), knN = go(hipN, P.nThigh, 2, 18), knF = go(hipF, P.fThigh, -2, 18);
  const anN = go(knN, P.nThigh - P.nFlex, 2, 17), anF = go(knF, P.fThigh - P.fFlex, -2, 17);
  return { Fx, Fz, Lx, Lz, w, wN, wH, hip, hipN, hipF, neck, headC, shN, shF, elN, elF, knN, knF, anN, anF,
    haN: go(elN, P.nArm + P.nElbow, 9, 10), haF: go(elF, P.fArm + P.fElbow, -9, 10),
    toeN: go(anN, 72 - (P.nThigh - P.nFlex) * 0.5, 2, 5.2), toeF: go(anF, 72 - (P.fThigh - P.fFlex) * 0.5, -2, 5.2) };
}
// ---- 画图小工具：一律带 1 像素深色描边 ----
export const PAL = {
  line: "#1b1622", skin: "#f2c9a0", skinD: "#cfa27a", hair: "#2b2633", mouth: "#b5766a",
  pants: "#34466f", pantsD: "#27365a", shoe: "#7a4a2c", shoeD: "#56331e",
  steel: "#e2e8f0", steelHi: "#ffffff", gold: "#cfa24a", grip: "#5d3123",
};
export const O = { main: "#3fa66a", dark: "#2b7d4d", hem: "#348f5a", trim: "#e8c55a", long: false }; // 青衫

export function outline(ctx) { ctx.lineWidth = 1; ctx.strokeStyle = PAL.line; ctx.stroke(); }
export function dot(ctx, x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = fill; ctx.fill(); outline(ctx); }
// 在两个关节点之间画一段肢体（两头粗细不同），起点补一个圆盖住接缝
export function seg(ctx, a, b, w0, w1, fill) {
  const ang = Math.atan2(b.x - a.x, b.y - a.y), len = Math.hypot(b.x - a.x, b.y - a.y);
  ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(-ang);
  ctx.beginPath(); ctx.moveTo(-w0 / 2, 0); ctx.lineTo(w0 / 2, 0); ctx.lineTo(w1 / 2, len); ctx.lineTo(-w1 / 2, len); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill(); outline(ctx); dot(ctx, 0, 0, w0 / 2, fill); ctx.restore();
}
export function shoe(ctx, an, toe, fill) { // 脚尖冲着镜头时（投影很短）缩成一小块
  const dx = toe.x - an.x, dy = toe.y - an.y, half = 2.6 + 3.2 * Math.min(1, Math.hypot(dx, dy) / 5.2);
  ctx.save(); ctx.translate(an.x, an.y); ctx.rotate(Math.atan2(dy, dx));
  ctx.beginPath(); ctx.moveTo(-half, -0.6); ctx.lineTo(half, -0.6); ctx.quadraticCurveTo(half + 0.6, -0.3, half + 0.6, 1.2);
  ctx.quadraticCurveTo(half + 0.6, 3, half - 1, 3); ctx.lineTo(-half, 3); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill(); outline(ctx); ctx.restore();
}
export function sword(ctx, hand, vx, vy) { // vx、vy = 剑尖在屏幕上的朝向；剑图本身按「剑尖朝上」画
  ctx.save(); ctx.translate(hand.x, hand.y); ctx.rotate(Math.atan2(vx, -vy));
  ctx.lineWidth = 1; ctx.strokeStyle = PAL.line; ctx.fillStyle = PAL.grip; ctx.fillRect(-1, -5.2, 2, 5.2); ctx.strokeRect(-1, -5.2, 2, 5.2);
  ctx.fillStyle = PAL.steel; ctx.beginPath(); ctx.moveTo(-1.1, -6.6); ctx.lineTo(1.1, -6.6); ctx.lineTo(1, -21); ctx.lineTo(0, -23.2); ctx.lineTo(-1, -21); ctx.closePath(); ctx.fill(); outline(ctx);
  ctx.beginPath(); ctx.moveTo(0.3, -7.8); ctx.lineTo(0.3, -20.5); ctx.lineWidth = 0.7; ctx.strokeStyle = PAL.steelHi; ctx.stroke();
  ctx.fillStyle = PAL.gold; ctx.fillRect(-2.8, -6.6, 5.6, 1.5); ctx.lineWidth = 1; ctx.strokeStyle = PAL.line; ctx.strokeRect(-2.8, -6.6, 5.6, 1.5);
  ctx.restore();
}
// 头按朝向画：头发先盖住整头，再把「脸」挖出来；五官按它们长在头上的位置算，转到背面自然被挡住
export function head(ctx, J, hx, hy) {
  const Fx = J.Fx, Fz = J.Fz, as = Math.abs(Fz), rx = 6.5 * (0.84 + 0.16 * as), ry = 6.6;
  const ell = (cx, cy, a, b, fill) => { ctx.beginPath(); ctx.ellipse(cx, cy, a, b, 0, 0, TAU); ctx.fillStyle = fill; ctx.fill(); };
  ell(hx, hy, rx, ry, PAL.skin); outline(ctx);
  ell(hx - Fx * 0.4, hy - 0.3, rx + 0.6, ry + 0.6, PAL.hair);
  if (Fz > -0.95) { // 背对镜头看不到脸；侧后方只露一小条脸
    const small = Fz < -0.1, wx = hx + Fx * (small ? 5.4 : 3.6), wy = hy + (small ? 1.6 : 2.1), r = small ? 3 : 6.7;
    ctx.save(); ctx.beginPath(); ctx.arc(wx, wy, r, 0, TAU); ctx.clip(); ell(hx, hy, rx, ry, PAL.skin); ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.ellipse(hx, hy, rx - 0.3, ry - 0.3, 0, 0, TAU); ctx.clip(); ctx.beginPath(); ctx.arc(wx, wy, r, 0, TAU); outline(ctx); ctx.restore();
  }
  ctx.beginPath(); ctx.ellipse(hx, hy, rx, ry, 0, 0, TAU); outline(ctx);
  const al = 40 * DEG;
  for (const sg of [1, -1]) { // 两只眼睛
    const l = sg * 4 * Math.sin(al), f = 4 * Math.cos(al);
    if (f * Fz + l * J.Lz > 0.25) {
      const ex = hx + l * J.Lx + f * Fx, ey = hy - 0.4;
      ctx.fillStyle = PAL.hair; ctx.fillRect(ex - 0.6, ey - 1, 1.2, 2); ctx.fillRect(ex - 0.7, ey - 3, 1.6 * Math.max(as, 0.6), 0.8);
    }
  }
  if (Fz > -0.1) { // 嘴
    const mx = hx + 4 * Fx, k = 0.5 + 0.9 * as;
    ctx.beginPath(); ctx.moveTo(mx - k, hy + 3.4); ctx.lineTo(mx + k, hy + 3.4); ctx.lineWidth = 0.8; ctx.strokeStyle = PAL.mouth; ctx.stroke();
  }
  const bx = hx - Fx, px = J.Lx + Fx * 0.75, pl = Math.hypot(px, 0.25) || 1; // 发髻 + 发簪
  dot(ctx, bx, hy - 9, 3, PAL.hair);
  ctx.beginPath(); ctx.moveTo(bx - (px / pl) * 4.8, hy - 10.2); ctx.lineTo(bx + (px / pl) * 4.8, hy - 7.8); ctx.lineWidth = 0.9; ctx.strokeStyle = PAL.gold; ctx.stroke();
}
// 零件从后往前叠：腿 → 身后的手臂 → 下摆 → 身体 → 头 → 身前的手臂 → 武器；离镜头远的那半边自动压暗
function drawCharacter(ctx, P, J) {
  const far = (z) => z < -0.6, zOf = (...pts) => pts.reduce((s, p) => s + p.z, 0) / pts.length;
  const arm = (sh, el, ha) => { const c = far(zOf(sh, sh, el, ha)); return () => {
    seg(ctx, sh, el, 5, 4.2, c ? O.dark : O.main); seg(ctx, el, ha, 3.8, 3, c ? PAL.skinD : PAL.skin); dot(ctx, ha.x, ha.y, 2.2, c ? PAL.skinD : PAL.skin); }; };
  const leg = (hp, kn, an, toe) => { const c = far(zOf(hp, hp, kn, an)); return () => {
    seg(ctx, hp, kn, 5.4, 4.4, c ? PAL.pantsD : PAL.pants); seg(ctx, kn, an, 4.4, 3.4, c ? PAL.pantsD : PAL.pants); shoe(ctx, an, toe, c ? PAL.shoeD : PAL.shoe); }; };
  const legs = [leg(J.hipN, J.knN, J.anN, J.toeN), leg(J.hipF, J.knF, J.anF, J.toeF)];
  const arms = [[arm(J.shN, J.elN, J.haN), zOf(J.shN, J.shN, J.elN, J.haN)], [arm(J.shF, J.elF, J.haF), zOf(J.shF, J.shF, J.elF, J.haF)]].sort((a, b) => a[1] - b[1]);
  for (const l of legs) l();
  for (const [a, z] of arms) if (z < 0) a();
  const { hip, neck, wH, wN, Fx } = J, swayX = (P.lean * 0.3 + P.sway) * 0.12 * Fx;
  seg(ctx, { x: hip.x - Fx * (wH / 2 - 1), y: hip.y + 1.5 }, { x: hip.x - Fx * (wH / 2 - 1.2) + swayX, y: hip.y + 8 }, 1.8, 1.2, O.trim); // 腰带飘带
  const hemW = J.w(13, 9), hemLen = 6;
  ctx.beginPath(); ctx.moveTo(hip.x - wH / 2 - 0.5, hip.y); ctx.lineTo(hip.x + wH / 2 + 0.5, hip.y);
  ctx.lineTo(hip.x + swayX * 5 + hemW / 2, hip.y + hemLen); ctx.lineTo(hip.x + swayX * 5 - hemW / 2, hip.y + hemLen); ctx.closePath();
  ctx.fillStyle = O.hem; ctx.fill(); outline(ctx);
  seg(ctx, hip, neck, wH, wN, O.main);
  ctx.fillStyle = O.trim; ctx.fillRect(hip.x - wH / 2 - 0.2, hip.y + 0.1, wH + 0.4, 1.9); // 腰带
  ctx.lineWidth = 1; ctx.strokeStyle = PAL.line; ctx.strokeRect(hip.x - wH / 2 - 0.2, hip.y + 0.1, wH + 0.4, 1.9);
  if (J.Fz > -0.2) { // 领口：背对镜头时看不见
    const cx = neck.x + Fx * (wN / 2 - 1.2) * Math.abs(Fx), s = 1.1 + 1.6 * Math.abs(J.Fz) * (J.Fz > 0 ? 1 : 0.6);
    ctx.beginPath(); ctx.moveTo(cx - s, neck.y + 0.2); ctx.lineTo(cx + s, neck.y + 0.2); ctx.lineTo(cx, neck.y + 0.2 + s * 1.9); ctx.closePath(); ctx.fillStyle = PAL.skin; ctx.fill();
  }
  head(ctx, J, J.headC.x, J.headC.y);
  for (const [a, z] of arms) if (z >= 0) a();
  const A = (P.nArm + P.nElbow + P.wrist - 45 * Math.abs(J.Fz)) * DEG; // 正面、背面时剑竖一点，不然冲着镜头只剩一个点
  sword(ctx, J.haN, Math.sin(A) * Fx, Math.cos(A));
  if (P.tint > 0) { ctx.globalCompositeOperation = "source-atop"; ctx.fillStyle = `rgba(255,70,70,${P.tint.toFixed(2)})`; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = "source-over"; }
}
function fx(ctx, P, J, u, base) { // 特效画在像素化之后，所以可以半透明
  if (P.fx <= 0) return;
  if (base === "attack") {
    if (Math.abs(J.Fx) < 0.5) return;
    ctx.save(); ctx.translate(J.shN.x, J.shN.y); ctx.scale(J.Fx, 1); ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(0, 0, 22, -0.85 * Math.PI, 0.1 * Math.PI); ctx.lineWidth = 2.4; ctx.strokeStyle = `rgba(150,215,255,${(0.8 * P.fx).toFixed(2)})`; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 19, -0.7 * Math.PI, 0.05 * Math.PI); ctx.lineWidth = 1; ctx.strokeStyle = `rgba(235,250,255,${P.fx.toFixed(2)})`; ctx.stroke();
    ctx.restore(); return;
  }
  for (const h of [J.haN, J.haF]) { // 施法：掌心的光
    ctx.beginPath(); ctx.arc(h.x, h.y, 5.5, 0, TAU); ctx.fillStyle = `rgba(127,215,255,${(0.25 * P.fx).toFixed(2)})`; ctx.fill();
    ctx.beginPath(); ctx.arc(h.x, h.y, 3.2, 0, TAU); ctx.fillStyle = `rgba(160,230,255,${(0.6 * P.fx).toFixed(2)})`; ctx.fill();
    ctx.beginPath(); ctx.arc(h.x, h.y, 1.6, 0, TAU); ctx.fillStyle = "#eaffff"; ctx.fill();
    ctx.fillStyle = `rgba(200,240,255,${(0.9 * P.fx).toFixed(2)})`;
    for (let i = 0; i < 3; i++) { const a = u * TAU * 3 + (i * TAU) / 3; ctx.fillRect(h.x + Math.cos(a) * 7 - 0.5, h.y + Math.sin(a) * 7 - 0.5, 1, 1); }
  }
}
export function crisp(ctx) { // 半透明的边角一律归成「有 / 没有」，才是像素画的硬边
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  for (let i = 3; i < d.length; i += 4) d[i] = d[i] < 128 ? 0 : 255;
  ctx.putImageData(img, 0, 0);
}
export function ground(ctx, shift) { // 地面和几个小石子；走路时石子往后退
  ctx.fillStyle = "#2b2b34"; ctx.fillRect(14, 101, 68, 1);
  ctx.fillStyle = "#45454f";
  for (let i = 0; i < 6; i++) { const x = 14 + (((i * 13 + shift) % 68) + 68) % 68; ctx.fillRect(Math.round(x), 103, 2, 1); }
}
const BONES = [["hip", "neck"], ["neck", "headC"], ["shN", "elN"], ["elN", "haN"], ["shF", "elF"], ["elF", "haF"], ["hip", "knN"], ["knN", "anN"], ["hip", "knF"], ["knF", "anF"]];
export function drawBones(ctx, J) { // 把骨架叠画上去：黄线是骨头，红点是关节
  ctx.save(); ctx.lineWidth = 1; ctx.lineCap = "round"; ctx.strokeStyle = "#ffd23f";
  for (const [a, b] of BONES) { ctx.beginPath(); ctx.moveTo(J[a].x, J[a].y); ctx.lineTo(J[b].x, J[b].y); ctx.stroke(); }
  ctx.fillStyle = "#ff6b6b";
  for (const [a] of BONES.concat([[BONES.at(-1)[1]]])) { ctx.beginPath(); ctx.arc(J[a].x, J[a].y, 1.4, 0, TAU); ctx.fill(); }
  ctx.restore();
}
// 画一帧：u 是动作播到哪了（0 到 1），dir 是朝向角度（见 DIRS）。画布必须是 96 × 112，再放大显示
export function draw(ctx, motion, u, dir, { bones = false } = {}) {
  const P = pose(motion, u), J = joints(P, dir);
  ctx.clearRect(0, 0, W, H);
  ground(ctx, motion.base === "walk" ? u * 40 : 0);
  drawCharacter(ctx, P, J);
  crisp(ctx);
  ctx.beginPath(); ctx.ellipse(48, 100.5, 9, 1.6, 0, 0, TAU); ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.fill();
  fx(ctx, P, J, u, motion.base);
  if (bones) drawBones(ctx, J);
  return J;
}