"""公共设施：job 管理、文件存取、画布工具。所有工具定义（tool_defs）复用这里的能力。"""
import io
import time
import zipfile
from pathlib import Path

from fastapi.responses import StreamingResponse
from PIL import Image

ROOT = Path(__file__).parent.parent
UPLOADS = ROOT / "uploads"
OUTPUT = ROOT / "output"
UPLOADS.mkdir(exist_ok=True)
OUTPUT.mkdir(exist_ok=True)


def job_id() -> str:
    return time.strftime("%H%M%S") + str(int(time.time() * 1000) % 10000)


def save_uploads(files: list, jid: str) -> list:
    """上传文件落盘到 uploads/<job>/，返回路径列表"""
    d = UPLOADS / jid
    d.mkdir(parents=True, exist_ok=True)
    out = []
    for f in files:
        p = d / Path(f.filename).name
        p.write_bytes(f.file.read())
        out.append(p)
    return out


def save_out(jid: str, name: str, img: Image.Image | None = None, raw: bytes | None = None) -> Path:
    """处理结果落盘到 output/<job>/"""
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


def unify_canvas(frames: list) -> list:
    """帧统一画布：底部中心对齐（角色帧默认）"""
    cw = max(f.size[0] for f in frames)
    ch = max(f.size[1] for f in frames)
    out = []
    for f in frames:
        canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        canvas.alpha_composite(f, ((cw - f.size[0]) // 2, ch - f.size[1]))
        out.append(canvas)
    return out
