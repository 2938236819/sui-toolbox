// API 层：所有与后端的交互收在这里（AI 调的接口和人用的网页共用同一套 REST）
export async function listTools() {
  const r = await fetch("/api/tools");
  if (!r.ok) throw new Error(`读不到工具清单（HTTP ${r.status}），服务是不是没启动？`);
  return r.json();
}

// picked = { slotId: File[] }；按 slots 顺序展开成 files[]。声明了 prefix 的格子（如帧对齐的基准图）上传时给文件名加前缀
export async function runTool(tool, picked, params) {
  const fd = new FormData();
  for (const s of tool.slots) for (const f of picked[s.id] || []) fd.append("files", f, (s.prefix || "") + f.name);
  fd.append("params", JSON.stringify(params));
  const r = await fetch(`/api/run/${tool.id}`, { method: "POST", body: fd });
  if (!r.ok && r.status !== 500) throw new Error(`服务出错（HTTP ${r.status}）`);
  const j = await r.json();
  if (j.error) throw new Error(String(j.error).replace(/^\w*Error: /, "")); // 去掉 "ZeroDivisionError:" 这类前缀，只留人话
  return j;
}
