"""帧插值工具定义：开始帧 + 结束帧 → 光流插值生成中间每一帧（输出含首尾共 count+2 帧）"""
import cv2
import numpy as np
from PIL import Image

from tools_registry import register


def interpolate(start: Image.Image, end: Image.Image, count: int) -> list:
    s = np.array(start.convert("RGBA"))
    e = np.array(end.convert("RGBA"))
    if s.shape != e.shape:  # 尺寸不一致 → 对齐到开始帧尺寸
        e = np.array(Image.fromarray(e).resize((s.shape[1], s.shape[0]), Image.LANCZOS))
    g0 = cv2.cvtColor(s[..., :3], cv2.COLOR_RGB2GRAY)
    g1 = cv2.cvtColor(e[..., :3], cv2.COLOR_RGB2GRAY)
    flow = cv2.calcOpticalFlowFarneback(g0, g1, None, 0.5, 3, 15, 3, 5, 1.2, 0)
    h, w = g0.shape
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    frames = [Image.fromarray(s, "RGBA")]
    for i in range(1, count + 1):
        t = i / (count + 1)
        w0 = cv2.remap(s, gx + flow[..., 0] * t, gy + flow[..., 1] * t,
                       cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
        w1 = cv2.remap(e, gx + flow[..., 0] * (t - 1), gy + flow[..., 1] * (t - 1),
                       cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
        mid = (w0.astype(np.float32) * (1 - t) + w1.astype(np.float32) * t).astype(np.uint8)
        frames.append(Image.fromarray(mid, "RGBA"))
    frames.append(Image.fromarray(e, "RGBA"))
    return frames


def run(files: list, params: dict) -> list:
    assert len(files) >= 2, "需要上传 2 张：第一张=开始帧，第二张=结束帧（按选择顺序）"
    count = int(params.get("count", 3))
    frames = interpolate(Image.open(files[0]), Image.open(files[1]), count)
    return [(f"interp_{i}.png", f) for i, f in enumerate(frames)]


register({
    "id": "interpolate",
    "name": "帧插值",
    "desc": "开始帧+结束帧 → 光流插值自动生成中间每一帧（第1张=开始帧，第2张=结束帧，按选择顺序；输出含首尾）",
    "multi": True,
    "params": [
        {"id": "count", "label": "中间帧数量", "type": "number", "default": 3},
    ],
    "run": run,
})
