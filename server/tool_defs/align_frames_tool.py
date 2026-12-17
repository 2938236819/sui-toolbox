"""帧对齐工具定义"""
from pathlib import Path

import align_frames

from tools_registry import register

def run(files: list, params: dict) -> list:
    ref_path = next((p for p in files if p.name.startswith("__ref_")), None)
    body = [p for p in files if not p.name.startswith("__ref_")]
    out = align_frames.align([str(p) for p in body], params.get("anchor", "bottom-center"),
                             str(ref_path) if ref_path else None)
    return [(Path(src).stem + "_aligned.png", img) for src, img in zip(body, out)]


register({
    "id": "align-frames",
    "name": "帧对齐",
    "desc": "透明帧统一画布+锚点对齐（bottom-center 角色帧 / center 图标）；__ref_ 前缀文件作为大小比例基准",
    "multi": True,
    "params": [
        {"id": "anchor", "label": "锚点", "type": "select", "default": "bottom-center",
         "options": [["bottom-center", "底部中心（角色帧：脚贴地）"], ["center", "内容中心（图标/框类）"]]},
    ],
    "run": run,
})


