#!/usr/bin/env python3
"""帧对齐工具：把一组透明 PNG 统一到同一画布，内容按锚点对齐。

usage:
  align_frames.py --anchor bottom-center <文件...>          # 底部中心（角色帧：脚贴地）
  align_frames.py --anchor center <文件...>                 # 内容中心（图标/框类）
  align_frames.py --anchor bottom-center --out <目录> --prefix <前缀> <文件...>
处理流程：压掉幽灵低透明像素 → alpha 精裁到内容 → （--ref 时先等比缩放到基准帧的内容高度）→ 统一画布 → 按锚点摆放。
跨组对齐：把不同动作（如行走+站立）的帧一起传入，即可消除切换时的位置跳动。
跨组统一比例：--ref 指定基准帧（如行走第 0 帧），站街帧会缩放到与行走相同的身高——AI 两组生成的人物大小不一致时用。
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def drop_ghost(img: Image.Image, floor: int = 30) -> Image.Image:
    a = np.array(img)
    a[..., 3][a[..., 3] < floor] = 0
    return Image.fromarray(a, "RGBA")


def alpha_crop(img: Image.Image) -> Image.Image:
    a = np.array(img)[..., 3]
    ys, xs = np.where(a > 0)
    if not len(ys):
        return img
    return img.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))


def align_images(imgs: list, anchor: str, ref_img: Image.Image | None = None) -> list:
    """内存版：输入 PIL Image 列表，输出对齐后的 Image 列表（API/网页用）"""
    imgs = [alpha_crop(drop_ghost(i)) for i in imgs]
    if ref_img is not None:  # 统一比例：所有帧内容等比缩放到基准帧的内容高度（如行走帧的身高）
        ref_c = alpha_crop(drop_ghost(ref_img))
        target_h = ref_c.size[1]
        imgs = [
            i.resize((max(1, round(i.size[0] * target_h / i.size[1])), target_h), Image.LANCZOS)
            for i in imgs
        ]
    cw = max(i.size[0] for i in imgs)
    ch = max(i.size[1] for i in imgs)
    out = []
    for i in imgs:
        canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        if anchor == "center":
            x, y = (cw - i.size[0]) // 2, (ch - i.size[1]) // 2
        else:  # bottom-center：脚底贴地
            x, y = (cw - i.size[0]) // 2, ch - i.size[1]
        canvas.alpha_composite(i, (x, y))
        out.append(canvas)
    return out


def align(files: list, anchor: str, ref: str | None = None) -> list:
    """文件版：CLI 用。内存版 align_images 供 API 调用。"""
    imgs = [Image.open(f).convert("RGBA") for f in files]
    ref_img = Image.open(ref).convert("RGBA") if ref else None
    return align_images(imgs, anchor, ref_img)


def main() -> None:
    if "--selfcheck" in sys.argv:
        # 两个内容大小不同的帧，bottom-center 对齐后底部应在同一水平线
        a = Image.new("RGBA", (40, 60), (0, 0, 0, 0))
        Image.new("RGBA", (30, 50), (200, 100, 80, 255)).save("/tmp/_a.png")  # 占位避免文件引用
        f1 = "/tmp/_af1.png"; f2 = "/tmp/_af2.png"
        Image.new("RGBA", (30, 50), (200, 100, 80, 255)).save(f1)
        Image.new("RGBA", (20, 30), (80, 160, 100, 255)).save(f2)
        out = align([f1, f2], "bottom-center")
        a1, a2 = np.array(out[0]), np.array(out[1])
        b1 = np.where(a1[..., 3] > 0)[0].max()
        b2 = np.where(a2[..., 3] > 0)[0].max()
        assert b1 == b2, f"底部应同一水平线: {b1} vs {b2}"
        c1 = np.where(a1[..., 3] > 0)[1]
        c2 = np.where(a2[..., 3] > 0)[1]
        assert abs((c1.min() + c1.max()) / 2 - (c2.min() + c2.max()) / 2) <= 1, "中心应水平对齐"
        print("selfcheck OK")
        return

    args = sys.argv[1:]
    anchor = "bottom-center"
    ref = None
    if "--anchor" in args:
        anchor = args[args.index("--anchor") + 1]
        args = args[:args.index("--anchor")] + args[args.index("--anchor") + 2:]
    if "--ref" in args:
        ref = args[args.index("--ref") + 1]
        i = args.index("--ref")
        args = args[:i] + args[i + 2:]
    out_dir = None
    prefix = None
    if "--out" in args:
        out_dir = Path(args[args.index("--out") + 1])
        prefix = args[args.index("--prefix") + 1]
        i = args.index("--out")
        args = args[:i] + args[i + 4:]
    if not args:
        print(__doc__)
        sys.exit(1)
    out = align(args, anchor, ref)
    for src, img in zip(args, out):
        if out_dir:
            img.save(Path(out_dir) / f"{prefix}_{Path(src).stem.rsplit('_frame_', 0)[0]}.png")
        else:
            img.save(src)  # 原地覆盖
    print(f"对齐 {len(out)} 帧（{anchor}）")


if __name__ == "__main__":
    main()
