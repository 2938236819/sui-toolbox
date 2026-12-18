"""裁透明边工具定义：去掉透明图片四周的透明留白，只留下有内容的部分。一张或多张。

只裁不抠、不对齐——每个工具只做一件事：抠背景用「抠背景」，多张裁完大小不一样要统一用「帧对齐」。

自检：python server/tool_defs/trim_alpha_tool.py
"""
import sys
from pathlib import Path

if __name__ == "__main__":  # 直接运行本文件做自检时，要能找到上一级的 tools_registry 和 tools/
    sys.path[:0] = [str(Path(__file__).resolve().parent.parent), str(Path(__file__).resolve().parent.parent / "tools")]

from PIL import Image  # noqa: E402

import trim_alpha  # noqa: E402
from tools_registry import register  # noqa: E402


def run(files: list, params: dict) -> list:
    padding = int(params.get("padding", 0))
    return [(f"{Path(path).stem}_trim.png", trim_alpha.trim_alpha(Image.open(path), padding)) for path in files]


def selfcheck() -> None:
    """一张和多张都各裁各的；文件名加 _trim；留边生效"""
    img = Image.new("RGBA", (100, 80), (0, 0, 0, 0))
    img.paste(Image.new("RGBA", (20, 10), (200, 40, 40, 255)), (30, 50))
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        img.save(Path(d) / "a_nobg.png")
        results = run([str(Path(d) / "a_nobg.png"), str(Path(d) / "a_nobg.png")], {"padding": 0})
    assert [name for name, _ in results] == ["a_nobg_trim.png"] * 2, "输出应一张对一张、文件名加 _trim"
    assert all(f.size == (20, 10) for _, f in results), f"应裁到内容大小 (20, 10)，实际 {[f.size for _, f in results]}"
    assert results[0][1].getpixel((0, 0)) == (200, 40, 40, 255), "内容像素应原样保留"
    print("selfcheck OK")


register({
    "id": "trim-alpha",
    "name": "裁透明边",
    "desc": "去掉透明图片四周的透明留白，只留下有内容的部分；一张或多张都行（比如抠完背景的一组帧）",
    "slots": [
        {"id": "image", "label": "透明底的图", "hint": "一张或一组透明底 PNG，比如「抠背景」的结果", "multi": True, "min": 1},
    ],
    "outputs": "每张输入对应一张 PNG，文件名加 _trim，四边裁到内容边缘；多张是各裁各的，大小可能不一样——要统一大小接「帧对齐」",
    "anim": {},  # 一次处理多张时，结果区直接播放
    "params": [
        {"id": "padding", "label": "四周留边", "type": "number", "default": 0, "min": 0,
         "hint": "内容四周再留几像素透明边"},
    ],
    "run": run,
})


if __name__ == "__main__":
    selfcheck()
