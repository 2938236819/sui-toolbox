"""帧插值工具定义：按动作顺序给一组关键帧，每相邻两张之间用光流补出过渡帧（关键帧原样保留）。

自检：python server/tool_defs/interpolate_tool.py
"""
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

if __name__ == "__main__":  # 直接运行本文件做自检时，要能找到上一级的 tools_registry
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tools_registry import register  # noqa: E402


def interpolate(start: Image.Image, end: Image.Image, count: int, win: int = 25) -> list:
    """两张之间补 count 张，输出含首尾共 count + 2 张。

    1. 光流：算出开始帧上每个像素挪到结束帧位置要走多远、往哪走
    2. 开始帧的内容按进度往前挪 t，结束帧的内容往回挪 1 - t —— 两张在中途汇合，再按进度混合
    透明底全程用预乘 alpha 运算，边缘不会发黑。win = 光流的窗口大小：大 = 相邻部分一起动，小 = 跟得住细小部件。
    """
    s = np.array(start.convert("RGBA"), dtype=np.float32)
    e = np.array(end.convert("RGBA"), dtype=np.float32)
    if s.shape != e.shape:  # 尺寸不一致 → 拉伸到开始帧尺寸
        end = end.convert("RGBA").resize((s.shape[1], s.shape[0]), Image.LANCZOS)
        e = np.array(end, dtype=np.float32)
    pre = lambda a: np.concatenate([a[..., :3] * (a[..., 3:4] / 255), a[..., 3:4]], axis=2)  # RGB 预乘 alpha
    ps, pe = pre(s), pre(e)
    gray = lambda p: cv2.cvtColor(p[..., :3].astype(np.uint8), cv2.COLOR_RGB2GRAY)
    flow = cv2.calcOpticalFlowFarneback(gray(ps), gray(pe), None, 0.5, 5, win, 3, 7, 1.5, 0)
    h, w = flow.shape[:2]
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    fx, fy = flow[..., 0], flow[..., 1]
    warp = lambda p, dx, dy: cv2.remap(p, gx + dx, gy + dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    frames = [Image.fromarray(s.astype(np.uint8), "RGBA")]
    for i in range(1, count + 1):
        t = i / (count + 1)
        m = warp(ps, -fx * t, -fy * t) * (1 - t) + warp(pe, fx * (1 - t), fy * (1 - t)) * t
        a = m[..., 3:4]
        rgb = np.where(a > 0, m[..., :3] / np.maximum(a, 1e-6) * 255, 0)  # 除回预乘，还原成普通 RGBA
        frames.append(Image.fromarray(np.concatenate([rgb, a], axis=2).clip(0, 255).astype(np.uint8), "RGBA"))
    frames.append(end)
    return frames


def sequence(keys: list, count: int, win: int = 25) -> list:
    """一组关键帧（按动作顺序）→ 完整帧序列：关键帧原样保留，每相邻两张之间补 count 张"""
    out = [keys[0]]
    cur = keys[0]
    for nxt in keys[1:]:
        seg = interpolate(cur, nxt, count, win)
        out += seg[1:]
        cur = seg[-1]  # 下一段从这张（可能已被拉伸过的）结束帧接上，段与段之间不会错位
    return out


def run(files: list, params: dict) -> list:
    assert len(files) >= 2, "至少要 2 张关键帧（按动作顺序上传）"
    count = max(0, int(params.get("count", 3)))
    win = int(min(200, max(3, params.get("win", 25))))
    frames = sequence([Image.open(f) for f in files], count, win)
    return [(f"interp_{i}.png", f) for i, f in enumerate(frames)]


def selfcheck() -> None:
    """方向对不对、边缘黑不黑、关键帧有没有被改动、多张关键帧张数对不对"""
    a, b, c = _sprite(30), _sprite(38), _sprite(30)  # 一块带纹理的色块：右移 8px，再移回来
    mid = np.array(interpolate(a, b, 1)[1])
    xs = np.where(mid[..., 3].max(axis=0) > 128)[0]  # 不透明的列
    assert len(xs) == 48 and abs(xs.mean() - 57.5) <= 1, \
        f"色块从 x=30 移到 x=38，中间帧应在正中（约 57.5）且整块实心，实际：不透明列 {len(xs)} 个（应 48），中心 {xs.mean() if len(xs) else '无'}：两张图没有在中途汇合"
    far = np.array(interpolate(a, _sprite(50), 1)[1])
    soft = far[(far[..., 3] > 20) & (far[..., 3] < 235)]  # 位移大时中间帧会有半透明边缘：颜色应还是原来的红，不能发黑
    assert len(soft) and soft[:, 0].mean() > 120, f"边缘发黑了：半透明像素的红色均值只有 {soft[:, 0].mean() if len(soft) else '无'}（应约 150）"
    seq = sequence([a, b, c], 2)
    assert len(seq) == 3 + 2 * 2, f"3 张关键帧每段补 2 张应是 7 帧，实际 {len(seq)}"
    assert np.array_equal(np.array(seq[0]), np.array(a)) and np.array_equal(np.array(seq[3]), np.array(b)), "关键帧必须原样保留"
    print("selfcheck OK")


def _sprite(x0: int, size: int = 48) -> Image.Image:
    """96×160 透明画布上一块带纹理的红色色块（随机噪点磨平）——纯色块内部没有纹理，光流判断不出它怎么动"""
    rng = np.random.default_rng(7)
    tex = cv2.GaussianBlur(rng.normal(0, 1, (size, size)).astype(np.float32), (0, 0), 2.0)
    tex = (tex - tex.min()) / (tex.max() - tex.min())
    rgba = np.zeros((96, 160, 4), np.uint8)
    rgba[24:24 + size, x0:x0 + size, 0] = (90 + tex * 150).astype(np.uint8)
    rgba[24:24 + size, x0:x0 + size, 1:3] = 60
    rgba[24:24 + size, x0:x0 + size, 3] = 255
    return Image.fromarray(rgba, "RGBA")


if __name__ == "__main__":
    selfcheck()


register({
    "id": "interpolate",
    "name": "帧插值",
    "desc": "按动作顺序给出 2 张或更多关键帧，自动补出每两张之间的过渡帧（光流插值）；关键帧越密，补出来的越准",
    "slots": [
        {"id": "keys", "label": "关键帧", "hint": "按动作先后顺序放，至少 2 张；几张图的尺寸和位置要一致（不一致的先用「帧对齐」处理）",
         "multi": True, "min": 2},
    ],
    "outputs": "关键帧原样保留，每相邻两张之间补 N 张（例如 3 张关键帧、每段补 3 张 → 共 9 张 PNG）",
    "anim": {},
    "params": [
        {"id": "count", "label": "每段补几张", "type": "number", "default": 3, "min": 1,
         "hint": "每相邻两张关键帧之间自动生成几张"},
        {"id": "win", "label": "动作平滑度", "type": "number", "default": 25, "min": 5, "max": 60,
         "hint": "大 = 相邻部分一起动，适合大块衣服；小 = 跟得住细小部件，适合丝带、发丝"},
    ],
    "run": run,
})
