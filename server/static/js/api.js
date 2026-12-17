// API 层：所有与后端的交互收在这里（AI 调的接口和人用的网页共用同一套 REST）
export async function listTools() {
  return (await fetch("/api/tools")).json();
}

export async function runTool(id, files, params) {
  const fd = new FormData();
  for (const f of files) fd.append("files", f, f.name);
  fd.append("params", JSON.stringify(params));
  const r = await fetch(`/api/run/${id}`, { method: "POST", body: fd });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j;
}
