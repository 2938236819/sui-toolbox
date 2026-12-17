#!/usr/bin/env python3
"""UI 素材图切分：一图多元素 → 连通域找元素 → 清噪 → 紧凑裁剪 → 命名入库。

usage: ui_cut.py SHEET.png OUT_DIR 名1 名2 ... [--rows 2] [--selfcheck]
元素按画面位置排序（--rows 行聚类，行内按 x），依次命名为 名1, 名2, ...
连通域检测对元素大小不一/位置不匀的 AI 生成图比固定网格稳。
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).parent))
from toonflow_import import clean_islands


def split_elements(img: Image.Image, rows: int, names: list[str]) -> dict[str, Image.Image]:
    a = np.array(clean_islands(img.convert("RGBA")))
    op = a[..., 3] > 10
    # 膨胀把同一元素的碎装饰连起来（按钮描边、开关拨杆等），再按连通域分块
    joined = ndimage.binary_dilation(op, iterations=12)
    lab, cnt = ndimage.label(joined)
    sizes = ndimage.sum(joined, lab, range(1, cnt + 1))
    order = np.argsort(sizes)[::-1][:len(names)]
    boxes = []
    for i in order:
        m = (lab == i + 1) & op  # 分组用膨胀域，bbox 用元素真实像素
        ys, xs = np.where(m)
        boxes.append((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    # 行聚类：按中心 y 排序后均分 rows 行，行内按中心 x 排
    boxes.sort(key=lambda b: (b[1] + b[3]) / 2)
    per = -(-len(boxes) // rows) if rows else 0  # 上取整，避免末行元素被丢
    rows_list = [boxes[i * per:(i + 1) * per] for i in range(rows)] if per else [boxes]
    out = {}
    idx = 0
    for row in rows_list:
        row = sorted(row, key=lambda b: (b[0] + b[2]) / 2)
        for b in row:
            if idx >= len(names):
                break
            out[names[idx]] = img.crop(b)
            idx += 1
    return out


def main() -> None:
    if "--selfcheck" in sys.argv:
        img = Image.new("RGBA", (400, 200), (0, 0, 0, 0))
        px = img.load()
        for x in range(20, 120):  # 元素1 左上
            for y in range(20, 80):
                px[x, y] = (200, 120, 60, 255)
        for x in range(220, 320):  # 元素2 右上
            for y in range(30, 90):
                px[x, y] = (60, 120, 200, 255)
        for x in range(120, 220):  # 元素3 底部中间（跨行下沿）
            for y in range(140, 180):
                px[x, y] = (60, 160, 90, 255)
        out = split_elements(img, 2, ["a", "b", "c"])
        assert set(out) == {"a", "b", "c"}, f"应切出3个元素: {set(out)}"
        assert out["a"].size == (100, 60), f"元素1应紧凑裁剪 (100,60): {out['a'].size}"
        assert out["b"].size == (100, 60)
        assert out["c"].size == (100, 40)
        arr = np.array(out["a"])
        assert arr[0, 0][3] == 255, "元素内容应保留"
        print("selfcheck OK")
        return

    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(1)
    sheet, out_dir, names = sys.argv[1], Path(sys.argv[2]), sys.argv[3:]
    rows = 2
    if "--rows" in sys.argv:
        rows = int(sys.argv[sys.argv.index("--rows") + 1])
    out_dir.mkdir(parents=True, exist_ok=True)
    img = Image.open(sheet)
    for name, crop in split_elements(img, rows, names).items():
        crop.save(out_dir / f"{name}.png")
        print(f"{name}.png {crop.size}")


if __name__ == "__main__":
    main()
