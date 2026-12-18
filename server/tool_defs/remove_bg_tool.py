"""抠背景工具定义：单图去底，可指定要去除的颜色（不指定则四角自动识别）"""
import numpy as np
from PIL import Image

import sheet_cut
from tools_registry import register


def _hex_to_rgb(hex_color: str) -> np.ndarray:
    h = hex_color.strip().lstrip("#")
    return np.array([int(h[i:i+2], 16) for i in (0, 2, 4)], dtype=np.float32)


def run(files: list, params: dict) -> list:
    img = Image.open(files[0]).convert("RGBA")
    key_hex = (params.get("key_color") or "").strip()
    flood = float(params.get("tolerance", 110))
    key = _hex_to_rgb(key_hex) if key_hex else None  # 空 = 四角自动识别
    out = sheet_cut.matte_background(img, flood=flood, key=key)
    return [("bg_removed.png", out)]


register({
    "id": "remove-bg",
    "name": "抠背景",
    "desc": "去掉单张图片的纯色背景：不填颜色就自动识别四角底色，也可以指定颜色和容差",
    "slots": [
        {"id": "image", "label": "要去底的图片", "hint": "底色比较干净的单张图片，PNG / JPG 都行"},
    ],
    "outputs": "1 张去掉背景的透明 PNG",
    "params": [
        {"id": "key_color", "label": "要去掉的底色", "type": "text", "default": "", "placeholder": "留空 = 自动识别四角",
         "hint": "自动识别不准时，手填色值，如 #ffffff"},
        {"id": "tolerance", "label": "容差", "type": "number", "default": 110, "min": 1,
         "hint": "越大去得越多，也越容易误伤主体边缘"},
    ],
    "run": run,
})
