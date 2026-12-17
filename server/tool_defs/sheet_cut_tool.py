"""切帧抠图工具定义：网格切格 → 抠底色 → 统一画布（可选每格内容居中）"""
from PIL import Image

import sheet_cut
from align_frames import align_images
from core import unify_canvas
from tools_registry import register

def run(files: list, params: dict) -> list:
    img = Image.open(files[0]).convert("RGBA")
    cols, rows = int(params["cols"]), int(params["rows"])
    inset = int(params.get("inset", 4))
    frames = []
    for row in range(rows):
        for col in range(cols):
            frames.append(sheet_cut.matte_background(sheet_cut.cut_frame(img, col, row, cols, rows, inset)))
    unified = align_images(frames, "center") if params.get("center") else unify_canvas(frames)
    prefix = params.get("out_prefix", "frame")
    return [(f"{prefix}_{n}.png", f) for n, f in enumerate(unified)]


register({
    "id": "sheet-cut",
    "name": "切帧抠图",
    "desc": "sprite sheet 网格切帧 + 自动抠底色（白/黑/洋红自适应）；透明底 sheet 可勾选每格内容居中",
    "multi": False,
    "params": [
        {"id": "cols", "label": "列数", "type": "number", "default": 7},
        {"id": "rows", "label": "行数", "type": "number", "default": 5},
        {"id": "inset", "label": "格内缩（避开网格线，像素）", "type": "number", "default": 4},
        {"id": "out_prefix", "label": "输出文件名前缀", "type": "text", "default": "frame"},
        {"id": "center", "label": "每格内容上下左右居中（透明底素材适用）", "type": "checkbox", "default": False},
    ],
    "run": run,
})


