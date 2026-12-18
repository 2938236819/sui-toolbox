"""公共设施：job 管理、文件存取、画布工具。所有工具定义（tool_defs）复用这里的能力。"""
import io
import time
import zipfile
from pathlib import Path

from fastapi.responses import StreamingResponse
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent  # resolve：从别的目录直接运行工具文件时，也不会把 uploads/ output/ 建到别处
UPLOADS = ROOT / "uploads"
OUTPUT = ROOT / "output"
UPLOADS.mkdir(exist_ok=True)
OUTPUT.mkdir(exist_ok=True)


def job_id() -> str:
    return time.strftime("%H%M%S") + str(int(time.time() * 1000) % 10000)


def save_uploads(files: list, jid: str) -> list:
    """上传文件落盘到 uploads/<job>/，返回路径列表。同名文件自动改名（a.png、a_2.png…），互不覆盖"""
    d = UPLOADS / jid
    d.mkdir(parents=True, exist_ok=True)
    out, used = [], set()
    for f in files:
        src = Path(f.filename)
        name, n = src.name, 1
        while name in used:  # 连续粘贴的截图浏览器都取名 image.png
            n += 1
            name = f"{src.stem}_{n}{src.suffix}"
        used.add(name)
        p = d / name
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


if __name__ == "__main__":  # python core.py → 自检：同名上传不互相覆盖
    class _Up:
        def __init__(self, name: str, data: bytes):
            self.filename, self.file = name, io.BytesIO(data)

    _jid = "selfcheck_" + job_id()
    try:
        a, b, r = save_uploads([_Up("image.png", b"one"), _Up("image.png", b"two"), _Up("__ref_image.png", b"ref")], _jid)
        assert [p.name for p in (a, b, r)] == ["image.png", "image_2.png", "__ref_image.png"], "同名应改成 _2，且保住 __ref_ 前缀"
        assert (a.read_bytes(), b.read_bytes()) == (b"one", b"two"), "内容不能被覆盖"
    finally:
        import shutil
        shutil.rmtree(UPLOADS / _jid, ignore_errors=True)
    print("selfcheck OK")
