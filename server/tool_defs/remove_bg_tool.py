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
    "desc": "单图去底：不填颜色=四角自动识别；填 hex 色值（如 #ffffff）则去除指定颜色，容差控制范围",
    "multi": False,
    "params": [
        {"id": "key_color", "label": "要去掉的底色（hex，留空=自动识别四角）", "type": "text", "default": ""},
        {"id": "tolerance", "label": "容差（越大去得越多，默认 110）", "type": "number", "default": 110},
    ],
    "run": run,
})
