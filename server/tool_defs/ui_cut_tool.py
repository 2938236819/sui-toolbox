"""UI 一图切分工具定义：连通域找元素 → 清噪 → 紧凑裁剪"""
import ui_cut
from tools_registry import register

def run(files: list, params: dict) -> list:
    from PIL import Image
    img = Image.open(files[0]).convert("RGBA")
    out = ui_cut.split_elements(img, int(params.get("rows", 2)), [f"el_{i+1}" for i in range(64)])
    return [(f"{name}.png", crop) for name, crop in out.items()]


register({
    "id": "ui-cut",
    "name": "UI 一图切分",
    "desc": "一图多元素的 UI 素材按连通域自动切分（自动清噪，元素自动编号 el_N）",
    "multi": False,
    "params": [
        {"id": "rows", "label": "元素按几行排列", "type": "number", "default": 2},
    ],
    "run": run,
})


