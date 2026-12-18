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
    "desc": "把一组透明帧统一画布并对齐：角色帧脚底贴地、图标居中；多组 AI 图大小不一时，可加一张基准图统一身高",
    "slots": [
        {"id": "frames", "label": "要对齐的帧", "hint": "透明底 PNG，可一次选多张；不同动作的帧可以一起放进来", "multi": True},
        {"id": "ref", "label": "大小基准", "hint": "可选。所有帧会缩放到和它一样高，比如放一张行走第 0 帧",
         "optional": True, "prefix": "__ref_"},
    ],
    "outputs": "每张输入帧对应一张同尺寸的透明 PNG，文件名带 _aligned",
    "anim": {},
    "params": [
        {"id": "anchor", "label": "锚点", "type": "select", "default": "bottom-center",
         "hint": "所有帧按这个点摆到同一位置",
         "options": [["bottom-center", "底部中心（角色帧：脚贴地）"], ["center", "内容中心（图标/框类）"]]},
    ],
    "run": run,
})


