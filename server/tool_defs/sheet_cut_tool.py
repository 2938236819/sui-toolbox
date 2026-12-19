"""切帧工具定义：把网格排列的精灵图按列数 / 行数切成单帧。

只切不抠、不对齐——每个工具只做一件事：要透明底接「抠背景」，要对齐接「帧对齐」，要裁掉透明边接「裁透明边」。

自检：python server/tool_defs/sheet_cut_tool.py
"""
import sys
from pathlib import Path

if __name__ == "__main__":  # 直接运行本文件做自检时，要能找到上一级的 tools_registry 和 tools/
    sys.path[:0] = [str(Path(__file__).resolve().parent.parent), str(Path(__file__).resolve().parent.parent / "tools")]

from PIL import Image  # noqa: E402

import sheet_cut  # noqa: E402
from tools_registry import register  # noqa: E402



def run(files: list, params: dict) -> list:
    img = Image.open(files[0])
    if img.mode not in ("RGB", "RGBA"):  # 调色板等其它格式：有透明信息的转 RGBA，其余转 RGB，像素内容不变
        img = img.convert("RGBA" if "transparency" in img.info or "A" in img.getbands() else "RGB")
    frames = sheet_cut.cut_sheet(img, int(params["cols"]), int(params["rows"]), int(params.get("inset", 4)))
    prefix = params.get("out_prefix", "frame")
    # 从 1 编号并补零，和 toonflow「分格切图」的格子编号一一对应（5 列 4 行时第 1 列就是 01、06、11、16）。
    # 补零是为了让「按文件名排序」也等于格子顺序：打包下载的 zip、访达、文件选择框都是按名字排的，不补会排成 0、1、10、11…
    digits = max(2, len(str(len(frames))))
    return [(f"{prefix}_{n + 1:0{digits}d}.png", f) for n, f in enumerate(frames)]


def selfcheck() -> None:
    """只切不抠：每帧和格子一样大，底色原样保留，顺序是从左到右、从上到下"""
    sheet = Image.new("RGB", (120, 80), (255, 255, 255))
    sheet.paste(Image.new("RGB", (20, 20), (200, 40, 40)), (10, 10))   # 左上：红
    sheet.paste(Image.new("RGB", (20, 20), (40, 40, 200)), (70, 50))   # 右下：蓝
    frames = sheet_cut.cut_sheet(sheet, 2, 2, 0)
    assert len(frames) == 4, f"2×2 应切出 4 帧，实际 {len(frames)}"
    assert all(f.size == (60, 40) for f in frames), f"每帧应和格子一样大 (60, 40)，实际 {[f.size for f in frames]}"
    assert frames[0].getpixel((15, 15)) == (200, 40, 40), "第 1 帧应是红色块"
    assert frames[3].getpixel((15, 15)) == (40, 40, 200), "第 4 帧应是蓝色块（行优先顺序）"
    assert frames[1].getpixel((5, 5)) == (255, 255, 255), "空白格的底色应原样保留（不抠图）"
    small = sheet_cut.cut_sheet(sheet, 2, 2, 999)  # 内缩比格子还大：不能切出空帧
    assert all(f.size[0] > 0 and f.size[1] > 0 for f in small), "内缩过大时帧不能是空的"
    # 文件名：从 1 编号、补零；按名字排序的顺序 = 格子顺序
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "s.png"
        Image.new("RGB", (30, 20)).save(p)
        named = run([str(p)], {"cols": 3, "rows": 2, "inset": 0, "out_prefix": "frame"})
        assert [n for n, _ in named] == [f"frame_0{i}.png" for i in range(1, 7)], [n for n, _ in named]
        q = Path(d) / "big.png"
        Image.new("RGB", (120, 30)).save(q)
        named = run([str(q)], {"cols": 12, "rows": 3, "inset": 0})
        names = [n for n, _ in named]
        assert names[1] == "frame_02.png" and names[-1] == "frame_36.png" and sorted(names) == names, "按文件名排序要等于格子顺序"
    print("selfcheck OK")


register({
    "id": "sheet-cut",
    "name": "切帧",
    "desc": "把网格排列的精灵图按列数、行数切成单帧。只切不抠，底色原样保留——要透明底再接「抠背景」",
    "slots": [
        {"id": "sheet", "label": "精灵图", "hint": "一张按网格排好的大图，每格一帧"},
    ],
    "outputs": "列数 × 行数 张图，按从左到右、一行切完再下一行，从 01 开始编号（和 toonflow 分格切图的格子编号一样，5 列 4 行时第 1 列是 01、06、11、16）；每张和格子一样大，底色不变",
    "anim": {"loop": "cols"},  # 结果区直接播放；一行是一个动作，所以按列数分组循环
    "params": [
        {"id": "cols", "label": "列数", "type": "number", "default": 7, "min": 1, "max": 64},
        {"id": "rows", "label": "行数", "type": "number", "default": 5, "min": 1, "max": 64},
        {"id": "inset", "label": "格内缩", "type": "number", "default": 4, "min": 0,
         "hint": "每格四边往里收的像素数，用来避开网格线"},
        {"id": "out_prefix", "label": "文件名前缀", "type": "text", "default": "frame"},
    ],
    "run": run,
})


if __name__ == "__main__":
    selfcheck()
