"""挑选帧工具定义：从上一步的一组文件里挑出要留的、排好顺序，再交给下一步。

只挑不处理：留下的文件原样复制，画面不动。勾选和排序在前端完成；这里另有三个筛子：去掉空白帧、每隔几张留一张、倒序。

自检：python server/tool_defs/pick_frames_tool.py
"""
import json
import sys
from pathlib import Path

if __name__ == "__main__":  # 直接运行本文件做自检时，要能找到上一级的 tools_registry
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

from tools_registry import register  # noqa: E402


def is_blank(path) -> bool:
    """空白帧：看不见任何东西（全透明），或者整张几乎只有一种颜色——比如切精灵图切到的空格子。
    和「精灵预览」判断空白格的尺子一样：和左上角那个像素明显不同的像素不到 12 个就算空白。"""
    a = np.array(Image.open(path).convert("RGBA"), dtype=np.int16)
    diff = (np.abs(a - a[0, 0]).max(axis=2) > 40).sum()
    return diff < 12


def run(files: list, params: dict) -> list:
    n = len(files)
    order = params.get("order")
    if isinstance(order, str):  # 网页表单把选择存在隐藏输入框里，传来的是 JSON 字符串（空的 = 没设置）
        order = json.loads(order) if order.strip() else None
    keep, seen = [], set()
    for i in (range(n) if order is None else order):  # 没设置 = 全部，按原来的顺序；设置了空列表 = 一张都不留
        i = int(i)
        if 0 <= i < n and i not in seen:  # 重复的只算第一次，越界的不要
            seen.add(i)
            keep.append(i)
    if params.get("skip_blank"):
        keep = [i for i in keep if not is_blank(files[i])]
    every = max(1, int(params.get("every") or 1))
    if every > 1:
        keep = keep[::every]
    if params.get("reverse"):
        keep.reverse()
    if not keep:
        raise ValueError("一张都没留下：至少留一张，或者把筛子放宽一点")
    return [(f"{k + 1:03d}_{Path(files[i]).name}", Path(files[i]).read_bytes()) for k, i in enumerate(keep)]


def selfcheck() -> None:
    """按给的顺序留、去重、越界不管；空白帧筛得掉；隔张留、倒序；留下的文件一个字节都没变"""
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        paths = []
        for n, color in enumerate([(200, 40, 40), (255, 255, 255), (40, 40, 200), (0, 0, 0, 0), (40, 160, 90)]):
            img = Image.new("RGBA", (20, 20), color)
            if n != 1 and n != 3:  # 第 2、4 张是空白帧（纯白、全透明），其余每张里再画一块别的颜色，算有内容
                img.paste((250, 220, 60, 255), (5, 5, 15, 15))
            img.save(Path(d) / f"f{n}.png")
            paths.append(str(Path(d) / f"f{n}.png"))
        names = lambda results: [name for name, _ in results]
        assert names(run(paths, {"order": [2, 0, 2, 9]})) == ["001_f2.png", "002_f0.png"], "应按给的顺序留，重复和越界的不算"
        assert names(run(paths, {})) == [f"{i + 1:03d}_f{i}.png" for i in range(5)], "不指定 = 全部按原顺序"
        assert names(run(paths, {"skip_blank": True})) == ["001_f0.png", "002_f2.png", "003_f4.png"], "纯色块和全透明都算空白帧"
        assert names(run(paths, {"every": 2})) == ["001_f0.png", "002_f2.png", "003_f4.png"], "每隔 2 张留一张"
        assert names(run(paths, {"reverse": True})) == [f"{i + 1:03d}_f{4 - i}.png" for i in range(5)], "倒序"
        assert run(paths, {"order": [1]})[0][1] == Path(paths[1]).read_bytes(), "留下的文件应原样复制"
        try:
            run(paths, {"order": []}), AssertionError("没留任何一张应该报错")
        except ValueError:
            pass
    print("selfcheck OK")


register({
    "id": "pick-frames",
    "name": "挑选帧",
    "desc": "从上一步的一组文件里挑出要留的、排好顺序，再交给下一步。只挑不处理，文件原样复制",
    "slots": [
        {"id": "frames", "label": "上一步的文件", "hint": "接上游的「全部结果」，或一次选多张；下面可以勾选留哪些、排顺序",
         "multi": True, "min": 1},
    ],
    "outputs": "留下的文件按排好的顺序重新编号（001_、002_…），一张对一张，画面不变",
    "anim": {},  # 一次处理多张时，结果区直接播放
    "params": [
        {"id": "order", "label": "留下哪些、什么顺序", "type": "files", "slot": "frames",
         "hint": "点一下切换留不留；留着的有顺序号，可以用箭头挪动。不设置 = 全部按原顺序"},
        {"id": "skip_blank", "label": "去掉空白帧", "type": "checkbox", "default": False,
         "hint": "整张透明或几乎只有一个颜色的帧不留（比如切精灵图切到的空格子）"},
        {"id": "every", "label": "每隔几张留一张", "type": "number", "default": 1, "min": 1,
         "hint": "2 = 两张里留一张"},
        {"id": "reverse", "label": "倒序", "type": "checkbox", "default": False, "hint": "留下的文件倒过来排"},
    ],
    "run": run,
})


if __name__ == "__main__":
    selfcheck()
