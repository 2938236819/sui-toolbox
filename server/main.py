"""素材工具箱 · 后端（FastAPI）
网页给 wfm 手动用，同一套 REST 接口给 AI 调（/docs 接口文档、/openapi.json 机器可读）。
架构：工具定义放 tool_defs/（自动注册），main.py 只做应用装配——加新工具零路由代码。
用法：cd server && python main.py → 浏览器开 http://127.0.0.1:8898
"""
import json
import sys
from pathlib import Path

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

sys.path.insert(0, str(Path(__file__).parent))
sys.path.insert(0, str(Path(__file__).parent / "tools"))  # tool_defs 里 import 具体工具模块用
from core import job_id, save_uploads, zip_response  # noqa: E402
from tools_registry import REGISTRY  # noqa: E402
from library import router as library_router  # noqa: E402  # 素材库：动作库 / 零件库 / 骨架模板
import tool_defs  # noqa: F401,E402  # import 触发注册

ROOT = Path(__file__).parent.parent
app = FastAPI(title="素材工具箱",
              description="游戏素材处理工具集，网页与 AI 共用。统一入口 POST /api/run/<工具id>（multipart: files[] + params JSON）；"
                          "素材库 GET /api/library（动作库、零件库、骨架模板，toonflow 节点从这里读）")
app.include_router(library_router)


# 跨页面放行：只允许本机的其它页面（如 toonflow 里装的「素材工具箱」节点）直接调这套接口
app.add_middleware(CORSMiddleware, allow_origin_regex=r"https?://(127\.0\.0\.1|localhost)(:\d+)?",
                   allow_methods=["GET", "POST"], allow_headers=["*"])


@app.get("/api/tools")
def tools():
    """工具清单（网页渲染表单 + AI 发现用），含上传格 slots、输出说明 outputs、参数 schema 和 anim（输出是否是一串帧）"""
    return {"tools": [
        {**{k: t[k] for k in ("id", "name", "desc", "slots", "outputs", "params")},
         "anim": t.get("anim"),
         "multi": any(s.get("multi") for s in t["slots"])}  # 旧字段保留：是否有收多张的格子
        for t in REGISTRY
    ]}


def _make_route(tool: dict):
    async def route(files: list[UploadFile] = File(...), params: str = Form("{}")):
        jid = job_id()
        paths = save_uploads(files, jid)
        try:
            results = tool["run"](paths, json.loads(params))
        except Exception as e:  # 工具内部错误统一回包
            return JSONResponse({"error": f"{type(e).__name__}: {e}"}, status_code=500)
        from core import save_out
        names = []
        for name, img in results:
            if isinstance(img, bytes):  # 工具可以直接给文件内容（比如「挑选帧」原样复制），不必经过图片编解码
                save_out(jid, name, raw=img)
            else:
                save_out(jid, name, img=img)
            names.append(name)
        return {"job": jid, "count": len(names), "files": names, "download": f"/output/{jid}.zip"}
    route.__name__ = f"run_{tool['id'].replace('-', '_')}"
    return route


for _t in REGISTRY:
    app.add_api_route(f"/api/run/{_t['id']}", _make_route(_t), methods=["POST"],
                      summary=f"{_t['name']}：{_t['desc']}")


@app.get("/output/{jid}.zip")
def download_zip(jid: str):
    from core import OUTPUT
    d = OUTPUT / jid
    if not d.exists():
        return JSONResponse({"error": "job 不存在"}, status_code=404)
    return zip_response(jid)


@app.get("/output/{jid}/{name}")
def download_one(jid: str, name: str):
    from core import OUTPUT
    p = OUTPUT / jid / name
    if not p.exists():
        return JSONResponse({"error": "文件不存在"}, status_code=404)
    from fastapi.responses import FileResponse
    return FileResponse(p)


app.mount("/", StaticFiles(directory=Path(__file__).parent / "static", html=True), name="static")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8898)
