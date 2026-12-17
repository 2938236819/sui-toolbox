"""素材工具箱 · 后端（FastAPI）
网页给 wfm 手动用，同一套 REST 接口给 AI 调（/docs 看接口、/openapi.json 机器可读）。
用法：cd server && python main.py → 浏览器开 http://127.0.0.1:8898
"""
import io
import sys
import time
import zipfile
from pathlib import Path

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent / "tools"))
import align_frames  # noqa: E402
from align_frames import align_images  # noqa: E402
import sheet_cut  # noqa: E402
import ui_cut  # noqa: E402

ROOT = Path(__file__).parent.parent
UPLOADS = ROOT / "uploads"
OUTPUT = ROOT / "output"
UPLOADS.mkdir(exist_ok=True)
OUTPUT.mkdir(exist_ok=True)

app = FastAPI(title="素材工具箱", description="游戏素材处理工具集：帧对齐/切帧抠图/UI切分，网页与 AI 共用")

TOOLS = [
    {"id": "align-frames", "name": "帧对齐", "desc": "透明帧统一画布+锚点对齐（bottom-center 角色帧 / center 图标），可指定基准帧统一身高比例", "multi": True},
    {"id": "sheet-cut", "name": "切帧抠图", "desc": "sprite sheet 网格切帧 + 自动抠底色（白/黑/洋红底自适应）", "multi": False},
    {"id": "ui-cut", "name": "UI 一图切分", "desc": "一图多元素的 UI 素材按连通域自动切分（自动清噪）", "multi": False},
]


def job_id() -> str:
    return time.strftime("%H%M%S") + str(int(time.time() * 1000) % 10000)


def save_uploads(files: list[UploadFile], jid: str) -> list[Path]:
    d = UPLOADS / jid
    d.mkdir(parents=True, exist_ok=True)
    out = []
    for f in files:
        p = d / Path(f.filename).name
        p.write_bytes(f.file.read())
        out.append(p)
    return out


def save_out(jid: str, name: str, img: Image.Image | None = None, raw: bytes | None = None) -> Path:
    d = OUTPUT / jid
    d.mkdir(parents=True, exist_ok=True)
    p = d / name
    if img is not None:
        img.save(p)
    else:
        p.write_bytes(raw)
    return p


def zip_response(jid: str) -> StreamingResponse:
    d = OUTPUT / jid
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(d.glob("*.png")):
            z.write(f, f.name)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/zip",
                             headers={"Content-Disposition": f"attachment; filename={jid}.zip"})


def unify_canvas(frames: list[Image.Image]) -> list[Image.Image]:
    cw = max(f.size[0] for f in frames)
    ch = max(f.size[1] for f in frames)
    out = []
    for f in frames:
        canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        canvas.alpha_composite(f, ((cw - f.size[0]) // 2, ch - f.size[1]))
        out.append(canvas)
    return out


@app.get("/api/tools")
def tools():
    """工具清单（AI 发现用）"""
    return {"tools": TOOLS}


@app.post("/api/align-frames")
async def api_align(files: list[UploadFile] = File(...), anchor: str = Form("bottom-center")):
    """帧对齐：多帧统一画布锚点对齐（文件名含 __ref_ 前缀的作为身高基准帧）"""
    jid = job_id()
    paths = save_uploads(files, jid)
    ref_path = next((str(p) for p in paths if p.name.startswith("__ref_")), None)
    body = [str(p) for p in paths if not p.name.startswith("__ref_")]
    out = align_frames.align(body, anchor, ref_path)
    names = []
    for src, img in zip(body, out):
        name = Path(src).stem + "_aligned.png"
        save_out(jid, name, img=img)
        names.append(name)
    return {"job": jid, "count": len(names), "files": names, "download": f"/output/{jid}.zip"}


@app.post("/api/sheet-cut")
async def api_sheet_cut(file: UploadFile = File(...), cols: int = Form(...), rows: int = Form(...),
                        inset: int = Form(4), out_prefix: str = Form("frame"), center: bool = Form(False)):
    """切帧抠图：网格切格 → 抠底色 → 统一画布（center=true 时每格内容上下左右居中）"""
    jid = job_id()
    paths = save_uploads([file], jid)
    img = Image.open(paths[0]).convert("RGBA")
    frames = []
    for row in range(rows):
        for col in range(cols):
            frames.append(sheet_cut.matte_background(sheet_cut.cut_frame(img, col, row, cols, rows, inset)))
    unified = align_images(frames, "center") if center else unify_canvas(frames)
    names = []
    for n, f in enumerate(unified):
        name = f"{out_prefix}_{n}.png"
        save_out(jid, name, img=f)
        names.append(name)
    return {"job": jid, "count": len(names), "files": names, "download": f"/output/{jid}.zip"}


@app.post("/api/ui-cut")
async def api_ui_cut(file: UploadFile = File(...), rows: int = Form(2)):
    """UI 一图切分：连通域找元素 → 清噪 → 紧凑裁剪（元素自动编号 el_N）"""
    jid = job_id()
    paths = save_uploads([file], jid)
    img = Image.open(paths[0]).convert("RGBA")
    out = ui_cut.split_elements(img, rows, [f"el_{i+1}" for i in range(64)])
    names = []
    for name, crop in out.items():
        save_out(jid, f"{name}.png", img=crop)
        names.append(name)
    return {"job": jid, "count": len(names), "files": names, "download": f"/output/{jid}.zip"}


@app.get("/output/{jid}.zip")
def download_zip(jid: str):
    d = OUTPUT / jid
    if not d.exists():
        return JSONResponse({"error": "job 不存在"}, status_code=404)
    return zip_response(jid)


@app.get("/output/{jid}/{name}")
def download_one(jid: str, name: str):
    p = OUTPUT / jid / name
    if not p.exists():
        return JSONResponse({"error": "文件不存在"}, status_code=404)
    return FileResponse(p)


app.mount("/", StaticFiles(directory=Path(__file__).parent / "static", html=True), name="static")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8898)
