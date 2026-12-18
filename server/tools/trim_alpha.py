#!/usr/bin/env python3
"""裁透明边：去掉透明图片四周的透明留白，只留下有内容的部分（内容的位置、像素都不动）。

自检：python server/tools/trim_alpha.py
"""
import sys

from PIL import Image


def trim_alpha(img: Image.Image, padding: int = 0) -> Image.Image:
    """按不透明范围裁掉四边的透明留白；padding = 内容四周再留几像素。整张全透明就原样返回。"""
    bbox = img.convert("RGBA").getchannel("A").getbbox()  # 只看透明度：透明但带颜色的像素不算内容
    if not bbox:
        return img
    x0, y0, x1, y1 = bbox
    pad = max(0, padding)
    return img.crop((max(0, x0 - pad), max(0, y0 - pad), min(img.width, x1 + pad), min(img.height, y1 + pad)))


if __name__ == "__main__":
    img = Image.new("RGBA", (100, 80), (0, 0, 0, 0))
    img.paste(Image.new("RGBA", (20, 10), (200, 40, 40, 255)), (30, 50))
    # 透明但带颜色的像素不算内容
    px = img.load()
    px[3, 3] = (255, 0, 255, 0)
    assert trim_alpha(img).size == (20, 10), f"应裁到内容大小 (20, 10)，实际 {trim_alpha(img).size}"
    assert trim_alpha(img, 5).size == (30, 20), f"四周留 5 像素后应是 (30, 20)，实际 {trim_alpha(img, 5).size}"
    assert trim_alpha(Image.new("RGBA", (40, 30), (0, 0, 0, 0))).size == (40, 30), "整张透明应原样返回"
    if "--selfcheck" in sys.argv:
        print("selfcheck OK")
