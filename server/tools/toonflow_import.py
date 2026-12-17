#!/usr/bin/env python3
"""toonflow 画布 JSON → 游戏素材：解析分组帧序列 / 单图节点 → 清噪 → 统一画布 → assets。

usage:
  toonflow_import.py LIST <画布.json>                    # 列出所有分组/节点的帧数与规格
  toonflow_import.py SERIES <画布.json> <组名> <输出前缀> [--target-h 高] [--selfcheck]
      # 把某分组下按「图片生成 · 行-列」排序的帧序列接入 assets/characters/<前缀>_frame_N.png
      # （透明底帧直接用；白底单图用 --matte 抠图；碎片噪点自动清扫）
  toonflow_import.py SINGLE <画布.json> <节点名> <输出前缀> [--target-h 高] [--matte]
      # 把单个生图节点抠图（--matte 白底）后输出为 <前缀>_frame_0.png
输出统一画布（组内最大宽高，底部中心对齐）。
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).parent))
from sheet_cut import matte_background

ISLAND_MIN = 50  # 独立碎片小于此像素数视为噪点清除（主体通常数千像素，飘带断裂也远大于此）


def load_canvas(json_path: str) -> dict:
    d = json.load(open(json_path))
    nodes = d["nodes"]
    by_id = {n["id"]: n for n in nodes}

    def glabel(nid):
        n = by_id.get(nid)
        return n["data"]["label"] if n else "?"

    def top_group(nid):
        while nid in by_id and by_id[nid].get("parentNode"):
            nid = by_id[nid]["parentNode"]
        return glabel(nid) if nid in by_id else "?"

    series = {}  # 组名 → [(行,列,url)]
    singles = {}  # 生图节点名 → url
    for n in nodes:
        t = n.get("type")
        if t == "remote-imageNode":
            top = top_group(n.get("parentNode"))
            url = n["data"]["outputs"]["image"]["value"]["url"]
            lb = n["data"]["label"]  # 「图片生成 · R-C」
            rc = (0, 0)
            if "·" in lb:
                tail = lb.split("·")[1].strip()
                parts = tail.split("-")
                if len(parts) == 2 and all(p.strip().isdigit() for p in parts):
                    rc = (int(parts[0]), int(parts[1]))
            series.setdefault(top, []).append((rc, url))
        elif t == "remote-imageGenerationNode":
            out = n["data"]["outputs"].get("image", {}).get("value", {})
            if "url" in out:
                singles[n["data"]["label"]] = out["url"]
    for lst in series.values():
        lst.sort()
    return {"series": series, "singles": singles}


def clean_islands(img: Image.Image, keep_min: int = ISLAND_MIN, only_main: bool = False) -> Image.Image:
    """清除与主体不相连的杂物（雪花白点、光斑色块等）；贴主体的半透明边缘保留。
    only_main=True 时无论大小，只保留最大连通域（图标两态等干净主体场景用）。"""
    a = np.array(img)
    op = a[..., 3] > 10
    lab, cnt = ndimage.label(op)
    if cnt <= 1:
        return img
    sizes = ndimage.sum(op, lab, range(1, cnt + 1))
    main = int(np.argmax(sizes)) + 1
    main_zone = ndimage.binary_dilation(lab == main, iterations=3)
    if only_main:
        drop = (lab != main) & ~main_zone
    else:
        drop = (lab != main) & (sizes[np.clip(lab - 1, 0, None)] < keep_min) & ~main_zone
    a[..., 3][drop] = 0
    return Image.fromarray(a, "RGBA")


def unify(frames: list, prefix: str, out_dir: Path, target_h: int | None = None) -> tuple:
    if target_h:  # 统一等比缩放（组内帧大小应一致，缩放锚定高度）
        frames = [
            f.resize((max(1, round(f.size[0] * target_h / f.size[1])), target_h), Image.LANCZOS)
            for f in frames
        ]
    cw = max(f.size[0] for f in frames)
    ch = max(f.size[1] for f in frames)
    for n, f in enumerate(frames):
        canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        canvas.alpha_composite(f, ((cw - f.size[0]) // 2, ch - f.size[1]))
        canvas.save(out_dir / f"{prefix}_frame_{n}.png")
    return len(frames), cw, ch


def main() -> None:
    if "--selfcheck" in sys.argv:
        img = Image.new("RGBA", (60, 60), (0, 0, 0, 0))
        px = img.load()
        for x in range(20, 40):  # 主体 20x20
            for y in range(20, 40):
                px[x, y] = (100, 150, 120, 255)
        px[5, 5] = (255, 255, 255, 255)  # 碎片噪点 1px
        px[8, 30] = (255, 255, 255, 255)
        cleaned = clean_islands(img)
        a = np.array(cleaned)
        assert a[5, 5][3] == 0 and a[30, 8][3] == 0, "噪点 alpha 应被清零"
        assert a[..., 3].sum() == 20 * 20 * 255, "主体应完整保留"
        print("selfcheck OK")
        return

    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    mode, json_path = sys.argv[1], sys.argv[2]
    canvas = load_canvas(json_path)

    if mode == "LIST":
        for name, lst in canvas["series"].items():
            print(f"序列「{name}」: {len(lst)} 帧")
        for name in canvas["singles"]:
            print(f"单图「{name}」")
        return

    def flag(name: str):
        return name in sys.argv and sys.argv[sys.argv.index(name) + 1]

    out_dir = Path("assets/characters")
    out_dir.mkdir(parents=True, exist_ok=True)
    base = Path(json_path).parent  # 画布 JSON 里的 assets/<uuid>/ 相对于它所在目录

    if mode == "ROWS":
        # ROWS <json> <组名> <前缀> [--dirs right,up,down,upright,downright]
        # 行 i（1 起）→ <前缀>_<dirs[i]>_frame_N.png；行内按列排序，组内统一画布底部中心对齐
        group, prefix = sys.argv[3], sys.argv[4]
        dirs = (flag("--dirs") or "right,up,down,upright,downright").split(",")
        items = canvas["series"].get(group, [])
        assert items, f"画布里没有组「{group}」"
        base_url = base
        total = 0
        for row_idx, dir_name in enumerate(dirs, start=1):
            frames = []
            for rc, url in items:
                if rc[0] != row_idx:
                    continue
                img = Image.open(base_url / url).convert("RGBA")
                img = clean_islands(img, only_main=True)
                a = np.array(img)[..., 3]
                ys, xs = np.where(a > 0)
                if len(ys):
                    img = img.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
                frames.append(img)
            assert frames, f"组「{group}」第 {row_idx} 行没有帧"
            cw = max(f.size[0] for f in frames)
            ch = max(f.size[1] for f in frames)
            for n, f in enumerate(frames):
                cv = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
                cv.alpha_composite(f, ((cw - f.size[0]) // 2, ch - f.size[1]))
                cv.save(out_dir / f"{prefix}_{dir_name}_frame_{n}.png")
            total += len(frames)
            print(f"  {prefix}_{dir_name}: {len(frames)} 帧（画布 {cw}x{ch}）")
        print(f"「{group}」→ 共 {total} 帧")
        return

    if mode == "SERIES":
        group, prefix = sys.argv[3], sys.argv[4]
        target_h = int(flag("--target-h") or 0) or None
        matte = "--matte" in sys.argv
        urls = [url for rc, url in canvas["series"].get(group, [])]
        assert urls, f"画布里没有组「{group}」：先跑 LIST 看组名"
        frames = []
        for url in urls:
            img = Image.open(base / url).convert("RGBA")
            if matte:
                img = matte_background(img)
            img = clean_islands(img)
            frames.append(img)
        n, cw, ch = unify(frames, prefix, out_dir, target_h)
        print(f"「{group}」→ {prefix}_frame_0..{n-1}.png（{n} 帧，画布 {cw}x{ch}）")
    elif mode == "SINGLE":
        node, prefix = sys.argv[3], sys.argv[4]
        target_h = int(flag("--target-h") or 0) or None
        matte = "--matte" in sys.argv
        url = canvas["singles"].get(node)
        assert url, f"画布里没有节点「{node}」：先跑 LIST 看名字"
        img = Image.open(base / url).convert("RGBA")
        if matte:
            img = matte_background(img)
        img = clean_islands(img)
        n, cw, ch = unify([img], prefix, out_dir, target_h)
        print(f"「{node}」→ {prefix}_frame_0.png（画布 {cw}x{ch}）")
    else:
        print(__doc__)
        sys.exit(1)


if __name__ == "__main__":
    main()
