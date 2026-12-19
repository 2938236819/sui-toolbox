// 同步检查：插件里的引擎副本要和管理端那份（唯一真源）算出一样的结果。
// 运行：node toonflow-plugins/suiMotion/test/sync.check.mjs
import { readFileSync } from "node:fs";
const web = await import("../../../server/static/js/rig-engine.js");
const node = await import("../src/rig-engine.ts");
const motions = {
  walk: { base: "walk", params: { amp: 30, lift: 52, arm: 22, lean: 6, dur: 0.9 } },
  attack: { base: "attack", params: { amp: 1, dur: 1.1 } },
  cast: { base: "cast", params: { amp: 1.2, dur: 1.4 } },
};
let checked = 0;
for (const m of Object.values(motions)) for (let dir = 0; dir < 360; dir += 45) for (let i = 0; i < 6; i++) {
  const u = i / 6;
  const a = JSON.stringify([web.pose(m, u), web.joints(web.pose(m, u), dir)]);
  const b = JSON.stringify([node.pose(m, u), node.joints(node.pose(m, u), dir)]);
  if (a !== b) { console.error(`不同步: ${m.base} dir=${dir} u=${u}`); process.exit(1); }
  checked++;
}
console.log(`引擎副本同步检查通过：${checked} 组 pose/joints 完全一致`);
