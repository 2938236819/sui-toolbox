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
    "desc": "把网格排列的精灵图切成单帧，自动抠掉底色（白 / 黑 / 洋红底或透明底都行）",
    "slots": [
        {"id": "sheet", "label": "精灵图", "hint": "一张按网格排好的大图，每格一个动作；白底 / 黑底 / 洋红底 / 透明底都行"},
    ],
    "outputs": "列数 × 行数 张透明 PNG，按从左到右、从上到下的顺序编号（如 7×5 = 35 张）",
    "params": [
        {"id": "cols", "label": "列数", "type": "number", "default": 7, "min": 1, "max": 64},
        {"id": "rows", "label": "行数", "type": "number", "default": 5, "min": 1, "max": 64},
        {"id": "inset", "label": "格内缩", "type": "number", "default": 4, "min": 0,
         "hint": "每格四边往里收的像素数，用来避开网格线"},
        {"id": "out_prefix", "label": "文件名前缀", "type": "text", "default": "frame"},
        {"id": "center", "label": "每格内容居中", "type": "checkbox", "default": False,
         "hint": "透明底素材适用；不勾选则每格底边对齐（脚贴地）"},
    ],
    "run": run,
})


