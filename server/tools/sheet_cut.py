#!/usr/bin/env python3
"""切割 AI 生成的动画 sprite sheet：网格切格 → 内缩避开网格线 → 泛洪法抠白底 → 逐帧输出透明 PNG。

usage: sheet_cut.py SHEET.png OUT_DIR PREFIX COLS ROWS [--inset 4] [--selfcheck]
输出 OUT_DIR/<prefix>_frame_N.png（N 从 0 起，行优先顺序）。
抠图算法与 cutout.py 相同：与边缘连通的近白区域才是背景，角色内部浅色不受影响。
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage


def cut_frame(img: Image.Image, col: int, row: int, cols: int, rows: int, inset: int) -> Image.Image:
    w, h = img.size
    cw, ch = w / cols, h / rows
    x0 = int(col * cw) + inset
    y0 = int(row * ch) + inset
    x1 = int((col + 1) * cw) - inset
    y1 = int((row + 1) * ch) - inset
    return img.crop((x0, y0, x1, y1))


def cut_sheet(img: Image.Image, cols: int, rows: int, inset: int) -> list[Image.Image]:
    """整张精灵图切成单帧（行优先顺序）。只切不抠：每帧和格子一样大，像素原样。"""
    w, h = img.size
    # 格子太小时内缩不能把格子吃光
    inset = max(0, min(inset, (w // cols - 1) // 2, (h // rows - 1) // 2))
    return [cut_frame(img, col, row, cols, rows, inset) for row in range(rows) for col in range(cols)]


def key_colour(rgb: np.ndarray, corner: int = 24) -> np.ndarray:
    """读四角中位色当背景 key 色（生图底色可能漂移，不写死）。"""
    patches = [rgb[:corner, :corner], rgb[:corner, -corner:], rgb[-corner:, :corner], rgb[-corner:, -corner:]]
    return np.median(np.concatenate([p.reshape(-1, 3) for p in patches]), axis=0)


def matte_background(
    frame: Image.Image,
    tight: float = 40.0,
    loose: float = 130.0,
    flood: float = 110.0,
    key: np.ndarray | None = None,
    trim: bool = True,
) -> Image.Image:
    """泛洪+渐变边缘抠图（v4）：
    1. 与边缘连通的近底色区域 = 背景 → 全透明（泛洪保证角色内部浅色不受影响）
    2. 只在「紧邻背景 3px 的过渡带」内做 alpha 渐变 + 反解前景色去底色污染
    3. 小片残留底色岛（泛洪漏掉的贴边杂色）→ 清扫为透明
    key 传入时全帧用同一底色基准（视频序列防闪烁的关键：整段视频一把尺子）；
    不传则读本帧四角。抠图前做轻度中值降噪，压视频压缩噪点带来的边缘抖动。
    trim=False 时只抠不裁：画布大小和内容位置都不变（「抠背景」工具用；要裁紧另走「裁透明边」）。
    """
    rgba = frame.convert('RGBA').filter(ImageFilter.MedianFilter(3))
    a = np.array(rgba).astype(np.float32)
    rgb = a[..., :3]
    if key is None:
        key = key_colour(rgb)
    dist = np.sqrt(((rgb - key) ** 2).sum(axis=2))

    near_key = dist < flood
    lab, _ = ndimage.label(near_key)
    edge_labels = set(lab[0, :]) | set(lab[-1, :]) | set(lab[:, 0]) | set(lab[:, -1])
    edge_labels.discard(0)
    bg = np.isin(lab, list(edge_labels))

    alpha_out = np.where(bg, 0.0, 255.0)
    # 过渡带 = 紧邻背景 3px 的角色边缘像素：alpha 按「离底色距离」渐变，避免硬边和白边
    zone = ndimage.binary_dilation(bg, iterations=3) & ~bg
    grad = np.clip((dist - tight) / (loose - tight), 0.0, 1.0)
    alpha_out[zone] = np.minimum(alpha_out[zone], grad[zone] * 255.0)

    # 残留岛清扫：不透明且颜色仍极近底色的孤立小片（泛洪被角色轮廓围住漏掉的底色）
    island = (alpha_out > 200) & (dist < tight)
    lab2, n2 = ndimage.label(island)
    if n2 > 0:
        sizes = ndimage.sum(island, lab2, range(1, n2 + 1))
        small = np.isin(lab2, [i + 1 for i, s in enumerate(sizes) if s < 80])
        alpha_out[small] = 0.0

    # despill：过渡带像素反解前景色（像素 = 前景×a + 底色×(1-a)），去掉底色污染。
    # 过渡带内即使 alpha 很高的像素（贴地边缘行）也做反解——它们往往是半底色混合，跳过会留色晕
    aa = np.maximum(alpha_out, 40.0)[..., None] / 255.0
    pure = np.clip((rgb - (1.0 - aa) * key) / np.maximum(aa, 0.16), 0, 255)
    rgb_out = np.where(((alpha_out >= 249) & ~zone)[..., None], rgb, pure)

    out = np.dstack([rgb_out.astype(np.uint8), alpha_out.astype(np.uint8)])
    res = Image.fromarray(out, 'RGBA')
    if not trim:
        return res
    bbox = res.getbbox()
    return res.crop(bbox) if bbox else res


def main() -> None:
    if '--selfcheck' in sys.argv:
        # 自检：生成 2x1 白底测试图，两个格子里各放一个色块，切割后应为 2 帧透明 PNG
        import tempfile
        sheet = Image.new('RGB', (400, 200), (255, 255, 255))
        sheet.paste(Image.new('RGB', (100, 100), (60, 120, 90)), (30, 30))
        sheet.paste(Image.new('RGB', (100, 100), (120, 60, 60)), (230, 30))
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 's.png'
            sheet.save(p)
            out = Path(d) / 'out'
            out.mkdir()
            frames = []
            for i in range(2):
                col, row = i % 2, i // 2
                f = matte_background(cut_frame(Image.open(p), col, row, 2, 1, 4))
                f.save(out / f'f{i}.png')
                frames.append(f)
            assert len(frames) == 2
            # 紧裁后每帧应≈色块尺寸，中心像素保持色块原色（白底被抠掉而不是糊上去）
            assert all(f.size[0] < 140 and f.size[1] < 140 for f in frames), '色块应被裁紧'
            arr0 = np.array(frames[0])
            center = arr0[arr0.shape[0] // 2, arr0.shape[1] // 2]
            assert abs(int(center[0]) - 60) < 30 and abs(int(center[1]) - 120) < 30, f'色块颜色应保留: {center}'
            near_white = (np.abs(arr0[..., :3].astype(np.float32) - 254).max(axis=2) < 10) & (arr0[..., 3] > 200)
            assert near_white.mean() == 0.0, '不应残留不透明的纯白底'
            print('selfcheck OK')
        return

    if len(sys.argv) < 6:
        print(__doc__)
        sys.exit(1)
    sheet_path, out_dir, prefix, cols, rows = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5])
    inset = 4
    if '--inset' in sys.argv:
        inset = int(sys.argv[sys.argv.index('--inset') + 1])

    img = Image.open(sheet_path).convert('RGB')
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    frames = []
    for row in range(rows):
        for col in range(cols):
            frames.append(matte_background(cut_frame(img, col, row, cols, rows, inset)))

    # 统一画布：以最大宽高建画布，每帧底部中心对齐（角色动画以脚底/盘坐底为锚，播放不抖）
    cw = max(f.size[0] for f in frames)
    ch = max(f.size[1] for f in frames)
    for n, f in enumerate(frames):
        canvas = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
        canvas.alpha_composite(f, ((cw - f.size[0]) // 2, ch - f.size[1]))
        canvas.save(out / f'{prefix}_frame_{n}.png')
    print(f'输出 {n + 1} 帧（统一画布 {cw}x{ch}，底部中心对齐）→ {out}/{prefix}_frame_*.png')


if __name__ == '__main__':
    main()
