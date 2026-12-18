"""抠背景工具定义：去掉图片的纯色背景。一张或多张都行（比如「切帧」切出来的几十帧）。

只抠不裁：图的大小和内容位置都不变——要裁掉透明边接「裁透明边」，要对齐接「帧对齐」。

自检：python server/tool_defs/remove_bg_tool.py
"""
import sys
from pathlib import Path

if __name__ == "__main__":  # 直接运行本文件做自检时，要能找到上一级的 tools_registry 和 tools/
    sys.path[:0] = [str(Path(__file__).resolve().parent.parent), str(Path(__file__).resolve().parent.parent / "tools")]

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

import sheet_cut  # noqa: E402
from tools_registry import register  # noqa: E402



def _hex_to_rgb(hex_color: str) -> np.ndarray:
    h = hex_color.strip().lstrip("#")
    return np.array([int(h[i:i+2], 16) for i in (0, 2, 4)], dtype=np.float32)


def matte(img: Image.Image, key_hex: str = "", tolerance: float = 110) -> Image.Image:
    """去掉一张图的纯色背景。key_hex 为空 = 读四角自动识别底色；不裁、不改大小。"""
    key = _hex_to_rgb(key_hex) if key_hex.strip() else None
    return sheet_cut.matte_background(img.convert("RGBA"), flood=tolerance, key=key, trim=False)


def run(files: list, params: dict) -> list:
    key_hex = (params.get("key_color") or "").strip()
    tolerance = float(params.get("tolerance", 110))
    out = []
    for path in files:
        out.append((f"{Path(path).stem}_nobg.png", matte(Image.open(path), key_hex, tolerance)))
    return out


def selfcheck() -> None:
    """底色变透明、内容保留、画布大小和位置都不变；一张和多张结果一致；指定底色也行"""
    img = Image.new("RGB", (80, 60), (255, 255, 255))
    img.paste(Image.new("RGB", (20, 20), (200, 40, 40)), (10, 30))  # 红块偏左下，位置要保住
    one = matte(img)
    assert one.size == (80, 60), f"只抠不裁：大小应不变 (80, 60)，实际 {one.size}"
    assert one.getpixel((0, 0))[3] == 0, "白色底色应变透明"
    assert one.getpixel((15, 35)) == (200, 40, 40, 255), f"红色块内容应原样保留，实际 {one.getpixel((15, 35))}"
    # 批量：两张输入 → 两张输出，各叫各的名字，内容和单张处理一样
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        img.save(Path(d) / "frame_0.png")
        img.save(Path(d) / "frame_1.png")
        results = run([str(Path(d) / "frame_0.png"), str(Path(d) / "frame_1.png")], {"key_color": "", "tolerance": 110})
    assert [name for name, _ in results] == ["frame_0_nobg.png", "frame_1_nobg.png"], "输出应一张对一张、文件名加 _nobg"
    assert all(np.array(f).shape == (60, 80, 4) for _, f in results), "批量处理后每张大小都不变"
    # 指定底色：四角被别的颜色占着（比如角落有大块装饰）时，自动识别会认错，这时手动指定才抠得对
    # （自动识别读的是四角 24×24 小块的中位色，所以装饰要够大才会认错）
    odd = Image.new("RGB", (80, 60), (255, 255, 255))
    for x, y in [(0, 0), (60, 0), (0, 40), (60, 40)]:
        odd.paste(Image.new("RGB", (20, 20), (0, 0, 0)), (x, y))
    assert matte(odd).getpixel((40, 30))[3] == 255, "自动模式把角落的黑色当成了底色，白色没被抠掉"
    keyed = matte(odd, "#ffffff")
    assert keyed.getpixel((40, 30))[3] == 0, "指定白色为底色后，白色应被抠掉"
    assert keyed.getpixel((2, 2))[3] == 255, "角落的黑色装饰应保留"
    print("selfcheck OK")


register({
    "id": "remove-bg",
    "name": "抠背景",
    "desc": "去掉图片的纯色背景，一张或多张都行（比如「切帧」切出来的一组帧）。只抠不裁，图的大小和内容位置都不变",
    "slots": [
        {"id": "image", "label": "要去底的图片", "hint": "一张或一组底色比较干净的图片；可以直接接「切帧」的全部结果",
         "multi": True, "min": 1},
    ],
    "outputs": "每张输入对应一张透明 PNG，文件名加 _nobg；大小、位置和原图一致（要裁掉透明边用「裁透明边」）",
    "anim": {},  # 一次处理多张时，结果区直接播放
    "params": [
        {"id": "key_color", "label": "要去掉的底色", "type": "color", "default": "", "auto": "自动（识别四角底色）", "pick_from": "image",
         "hint": "不选就自动识别每张图四角的底色；识别不准时，用吸管在图上点一下要去掉的颜色"},
        {"id": "tolerance", "label": "容差", "type": "number", "default": 110, "min": 1,
         "hint": "越大去得越多，也越容易误伤主体边缘"},
    ],
    "run": run,
})


if __name__ == "__main__":
    selfcheck()
