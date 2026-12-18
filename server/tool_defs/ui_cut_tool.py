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
    "desc": "一张图里画了多个按钮、图标时，自动逐个切出来，输出透明 PNG",
    "slots": [
        {"id": "sheet", "label": "UI 素材大图", "hint": "透明底 PNG：一张图里画多个按钮、图标等元素，元素之间留出空隙"},
    ],
    "outputs": "每个元素一张透明 PNG，按位置依次命名为 el_1、el_2…（最多 64 个）",
    "params": [
        {"id": "rows", "label": "元素排几行", "type": "number", "default": 2, "min": 1, "max": 32,
         "hint": "按图里的排列行数填，决定 el_1、el_2… 的编号顺序"},
    ],
    "run": run,
})


